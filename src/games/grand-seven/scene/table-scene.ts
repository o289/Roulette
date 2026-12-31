import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { CHIP_PLAYER_NUMBERS } from "../../../../shared/games/common/state/chip-model.ts";
import type { StackSpec } from "../../../../shared/games/common/board/stack-spec.ts";
import type {
  GrandSevenSeat,
  GrandSevenStep,
} from "../../../../shared/games/grand-seven/events.ts";
import type { GrandSevenPublicState } from "../../../../shared/games/grand-seven/protocol.ts";
import type { GrandSevenFace } from "../../../../shared/games/grand-seven/cards.ts";
import { serverNow } from "../../../network/server-clock.ts";
import { createChipVisualFactory } from "../../common/scene/chip-scene.ts";
import { disposeObjectTree } from "../../common/scene/table-assets.ts";
import { tableCameraEase } from "../../common/scene/table-camera-ease.ts";
import { loadVictoryCoins, type VictoryCoins } from "../../common/scene/victory-coins.ts";
import {
  BET_CHIP_COLORS,
  finalLayout,
  planCue,
  type CardMove,
  type ChipMove,
  type CuePlan,
  type FinalLayout,
  type Place,
} from "../presentation/effect-plan.ts";
import { createGrandSevenCards, type GrandSevenCardVisual } from "./card-visual.ts";
import { CHIP_SCALE, betStacks, trayStacks } from "./chip-layout.ts";
import {
  LAYOUT,
  betSpot,
  cardSlot,
  dealerSlot,
  onFelt,
  pileSpot,
  seatSpot,
  shownPileCards,
  type PileName,
} from "./layout.ts";
import { loadGrandSevenRoom } from "./room-scene.ts";
import { cameraFocus, cameraPose, cueFocus, type CameraPose } from "./table-camera.ts";
import { createTableEffects } from "./table-effects.ts";

export type SeatAnchors = Partial<Record<GrandSevenSeat, { x: number; y: number }>>;

const CAMERA_MOVE_MS = 600;
/** 中央で大きく見せる時の、画面の高さに対する札の長さ。 */
const CENTER_CARD_HEIGHT = 0.3;
const PILES: readonly PileName[] = ["dealerDeck", "playerDeck", "discard"];
const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);
const TO_CAMERA = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const seatNumber = (seat: GrandSevenSeat) =>
  seat === "dealer" ? null : CHIP_PLAYER_NUMBERS[seat] - 1;

type Pose = { position: THREE.Vector3; turn: THREE.Quaternion; scale: number };
type MovingChips = { move: ChipMove; group: THREE.Group };
type Playback = { step: GrandSevenStep; plan: CuePlan; chips: MovingChips[] };

/**
 * GRAND SEVEN の卓。状態のとおりに並べ、出来事の間は札とチップを動かす。
 *
 * このファイルは400行を超えるが、分けていない。視点、札とチップの配置、後始末が、同じ状態
 * (描画面、今の視点、再生中の動き)を読み書きする1つの持ち主で、分けるとその状態を受け渡す
 * 境目が増えるため。状態に依存しない計算(置き場、視点の姿勢、動きの計画、チップの積み方)は、
 * 別のファイルに分けてある。
 */
export class GrandSevenTableScene {
  readonly ready: Promise<void>;
  private readonly renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(27, 16 / 9, 0.05, 40);
  private readonly chipFactory = createChipVisualFactory();
  private readonly chips = new THREE.Group();
  private readonly cardLayer = new THREE.Group();
  private readonly effects = createTableEffects(seatNumber);
  private readonly cards = new Map<string, { visual: GrandSevenCardVisual; face: string }>();
  private piles = new Map<PileName, { setCount(count: number): void; dispose(): void }>();
  private pileHeight: (count: number) => number = () => 0;
  private cardFactory: Awaited<ReturnType<typeof createGrandSevenCards>> | null = null;
  private table: THREE.Group | null = null;
  private room: THREE.Group | null = null;
  private environment: THREE.WebGLRenderTarget | null = null;
  private state: GrandSevenPublicState | null = null;
  private layout: FinalLayout | null = null;
  private playback: Playback | null = null;
  private chipKey = "";
  private anchorKey = "";
  private focus: "table" | number = "table";
  private cameraMove: { from: CameraPose; started: number } | null = null;
  private pose: CameraPose = cameraPose("table", 16 / 9);
  private coins: VictoryCoins | null = null;
  private cancelCoins: (() => void) | null = null;
  private frame = 0;
  private frameMs = 0;
  private disposed = false;
  private readonly observer = new ResizeObserver(() => this.resize());

  constructor(
    private readonly host: HTMLElement,
    private readonly options: { onAnchors?(anchors: SeatAnchors): void } = {},
  ) {
    this.scene.background = new THREE.Color("#1e1210");
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.82;
    this.renderer.domElement.setAttribute("aria-label", "GRAND SEVENの卓");
    const key = new THREE.DirectionalLight("#ffe9c6", 1.7);
    key.position.set(-1.6, 3, 1.4);
    const fill = new THREE.DirectionalLight("#cfd8ff", 0.5);
    fill.position.set(2.4, 1.6, -1.5);
    this.scene.add(new THREE.HemisphereLight("#f4ecd8", "#20140f", 1.3), key, fill);
    this.scene.add(this.chips, this.cardLayer, this.effects.root);
    this.chips.scale.setScalar(CHIP_SCALE);
    this.chipFactory.setRenderer(this.renderer);
    host.append(this.renderer.domElement);
    this.observer.observe(host);
    this.resize();
    this.ready = this.load();
  }

  private async load() {
    const [table, room, cards, chipsReady] = await Promise.all([
      new GLTFLoader().loadAsync("/grand-seven/table.glb"),
      loadGrandSevenRoom(),
      createGrandSevenCards(),
      this.chipFactory.ready,
    ]);
    if (this.disposed) {
      disposeObjectTree(table.scene);
      disposeObjectTree(room);
      cards.dispose();
      return;
    }
    this.table = table.scene;
    this.cardFactory = cards;
    this.room = room;
    this.scene.add(table.scene, room);
    if (!chipsReady) throw new Error("チップのモデルを読み込めませんでした");
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const studio = new RoomEnvironment();
    this.environment = pmrem.fromScene(studio, 0.04);
    studio.dispose();
    pmrem.dispose();
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.45;
    for (const name of PILES) {
      const pile = cards.createPile(shownPileCards(name, Number.MAX_SAFE_INTEGER));
      const spot = pileSpot(name);
      pile.object.position.set(spot.x, 0.008, spot.z);
      this.scene.add(pile.object);
      this.piles.set(name, pile);
      this.pileHeight = pile.height;
    }
    this.show();
  }

  /** `state` のとおりに並べる(再生していた動きは、そこで終える)。 */
  setView(state: GrandSevenPublicState) {
    this.stopPlayback();
    this.state = state;
    this.layout = finalLayout(state);
    this.show();
  }

  /** `state` を最後の形にして、`step` の動きを今の時刻から再生する。 */
  play(state: GrandSevenPublicState, step: GrandSevenStep) {
    this.stopPlayback();
    this.state = state;
    const plan = planCue(state, step, { now: serverNow(), reducedMotion: reducedMotion() });
    this.layout = plan.final;
    const chips = plan.moves
      .filter((move) => move.kind === "chip")
      .map((move) => {
        const group = this.chipFactory.createLayout(
          betStacks(move.amount, move.color, { x: 0, z: 0 }),
        );
        group.scale.setScalar(CHIP_SCALE);
        group.visible = false;
        this.scene.add(group);
        return { move, group };
      });
    this.playback = { step, plan, chips };
    const { event } = step;
    if (event.type === "finished" && event.winners.includes(state.me))
      this.cancelCoins = loadVictoryCoins(
        this.chipFactory,
        Math.max(0, serverNow() - step.startedAt),
        () => !this.disposed,
        (coins) => {
          this.coins = coins;
          this.requestFrame();
        },
      );
    this.show();
  }

  /** 部屋を出し入れする(確認画面で、部屋のある・なしを比べる)。 */
  setRoomVisible(visible: boolean) {
    if (this.room) this.room.visible = visible;
    this.requestFrame();
  }

  stats() {
    const { calls, triangles } = this.renderer.info.render;
    return { calls, triangles, frameMs: this.frameMs };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.stopPlayback();
    this.cards.forEach(({ visual }) => visual.dispose());
    this.cards.clear();
    this.piles.forEach((pile) => pile.dispose());
    this.cardFactory?.dispose();
    if (this.table) disposeObjectTree(this.table);
    if (this.room) disposeObjectTree(this.room);
    this.effects.dispose();
    this.chipFactory.dispose();
    this.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private stopPlayback() {
    this.playback?.chips.forEach(({ group }) => this.chipFactory.releaseLayout(group));
    this.playback = null;
    this.cancelCoins?.();
    this.cancelCoins = null;
    this.coins?.dispose();
    this.coins = null;
  }

  /** 読み込みか状態が変わった後に、視点を決めて描く。 */
  private show() {
    if (!this.cardFactory) return;
    if (!this.state) return this.requestFrame();
    const playing = this.playback;
    const focus =
      playing && serverNow() < playing.step.startedAt + playing.plan.durationMs
        ? cueFocus(playing.step.event, this.state.me)
        : cameraFocus(this.state);
    if (focus !== this.focus) {
      this.cameraMove = reducedMotion() ? null : { from: this.pose, started: performance.now() };
      this.focus = focus;
    }
    this.requestFrame();
    if (!this.cameraMove) this.emitAnchors();
  }

  private requestFrame() {
    if (this.frame || this.disposed) return;
    this.frame = requestAnimationFrame(this.render);
  }

  private readonly render = () => {
    this.frame = 0;
    if (this.disposed) return;
    const started = performance.now();
    const moving = this.updateCamera(started);
    const elapsed = this.playback ? serverNow() - this.playback.step.startedAt : 0;
    const playing = !!this.playback && elapsed < this.playback.plan.durationMs;
    this.arrange(playing ? elapsed : Number.POSITIVE_INFINITY);
    const aspect = this.camera.aspect;
    if (this.coins && !this.coins.render(this.renderer, started, aspect)) {
      this.coins.dispose();
      this.coins = null;
    }
    if (!this.coins) this.renderer.render(this.scene, this.camera);
    this.frameMs = performance.now() - started;
    if (moving || playing || this.coins) this.requestFrame();
  };

  private updateCamera(now: number) {
    const goal = cameraPose(this.focus, this.camera.aspect);
    const move = this.cameraMove;
    const progress = move ? clamp((now - move.started) / CAMERA_MOVE_MS) : 1;
    const eased = tableCameraEase(progress);
    const mix = (from: THREE.Vector3Like, to: THREE.Vector3Like) =>
      new THREE.Vector3().copy(from).lerp(to, eased);
    this.pose = move
      ? {
          position: mix(move.from.position, goal.position),
          target: mix(move.from.target, goal.target),
          fov: THREE.MathUtils.lerp(move.from.fov, goal.fov, eased),
        }
      : goal;
    this.camera.position.copy(this.pose.position);
    this.camera.lookAt(new THREE.Vector3().copy(this.pose.target));
    this.camera.fov = this.pose.fov;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    if (move && progress === 1) {
      this.cameraMove = null;
      this.emitAnchors();
    }
    return progress < 1;
  }

  private emitAnchors() {
    if (!this.options.onAnchors || !this.state) return;
    this.updateCamera(performance.now());
    const anchors: SeatAnchors = {};
    const add = (seat: GrandSevenSeat, spot: THREE.Vector3Like) => {
      const point = new THREE.Vector3().copy(spot).project(this.camera);
      const x = (point.x + 1) / 2;
      const y = (1 - point.y) / 2;
      // 画面の外の席は、その方向の端に寄せる(画面の部品が、仮の位置に置き直さないようにする)。
      // 席の札が切れたり、下の操作のボタンや右上の欄に隠れたりしない範囲にする。
      const inside = x >= 0 && x <= 1 && y >= 0 && y <= 1;
      const left = THREE.MathUtils.clamp(x, 0.05, 0.95);
      const top = inside ? Math.min(y, 0.78) : THREE.MathUtils.clamp(y, 0.34, 0.7);
      let place = left > 0.84 ? Math.max(top, 0.34) : top;
      // 端に寄せた札どうしが同じ位置にならないように、下へずらす。
      const taken = () =>
        Object.values(anchors).some(
          (other) => Math.abs(other.x - left) < 0.07 && Math.abs(other.y - place) < 0.1,
        );
      while (!inside && place < 0.78 && taken()) place += 0.11;
      anchors[seat] = { x: left, y: place };
    };
    for (const player of this.state.players)
      // 席の札は、BETの置き場に重ねないように、PLAYER の文字の少し手前に置く。
      add(player.id, seatSpot(CHIP_PLAYER_NUMBERS[player.id] - 1, 0, 0.47));
    add("dealer", onFelt(0, 0.56));
    // 同じ位置は知らせ直さない(受け取った画面の描き直しが、繰り返しにならない)。
    const key = JSON.stringify(anchors);
    if (key === this.anchorKey) return;
    this.anchorKey = key;
    this.options.onAnchors(anchors);
  }

  private resize() {
    const width = this.host.clientWidth || 1;
    const height = this.host.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.requestFrame();
    if (!this.cameraMove) this.emitAnchors();
  }

  /** `elapsed` の時点の、札、山、チップ、輪を置く。 */
  private arrange(elapsed: number) {
    const { state, layout, cardFactory, playback } = this;
    if (!cardFactory) return;
    if (!state || !layout) return this.arrangeWaiting();
    const plan = playback?.plan;
    const cardMoves = new Map<string, CardMove[]>();
    for (const move of plan?.moves ?? [])
      if (move.kind === "card") cardMoves.set(move.id, [...(cardMoves.get(move.id) ?? []), move]);
    cardMoves.forEach((moves) => moves.sort((a, b) => a.startMs - b.startMs));

    const shown = new Set<string>();
    const bust = plan?.effects.find((effect) => effect.name === "bust");
    const visualOf = (id: string, face: GrandSevenFace | null) => {
      let entry = this.cards.get(id);
      if (entry && entry.face !== (face ?? "")) {
        entry.visual.dispose();
        entry = undefined;
      }
      if (!entry) {
        entry = { visual: cardFactory.create(face), face: face ?? "" };
        this.cards.set(id, entry);
        this.cardLayer.add(entry.visual.object);
      }
      shown.add(id);
      return entry.visual;
    };
    const place = (visual: GrandSevenCardVisual, pose: Pose, faceAmount: number) => {
      visual.object.position.copy(pose.position);
      const roll = new THREE.Quaternion().setFromAxisAngle(FORWARD, Math.PI * (1 - faceAmount));
      visual.object.quaternion.copy(pose.turn).multiply(roll);
      visual.object.scale.setScalar(pose.scale);
      visual.object.visible = true;
      visual.showSides(faceAmount > 0, faceAmount < 1);
    };

    for (const card of layout.cards) {
      if (cardMoves.get(card.id)?.some((move) => elapsed < move.endMs)) continue;
      const visual = visualOf(card.id, card.face);
      const seat = seatNumber(card.seat);
      place(
        visual,
        this.poseOf({
          at: "seat",
          seat: card.seat,
          seatIndex: seat ?? undefined,
          zone: card.zone,
          index: card.index,
        }),
        card.face === null ? 0 : 1,
      );
      visual.setGray(
        card.gray && (!bust || bust.seat !== card.seat || elapsed >= bust.startMs + 300),
      );
    }
    for (const [id, moves] of cardMoves) {
      if (elapsed >= moves.at(-1)!.endMs) continue;
      const visual = visualOf(id, moves[0]!.face);
      const move = moves.filter((m) => m.startMs <= elapsed).at(-1) ?? moves[0]!;
      const progress = tableCameraEase(
        clamp((elapsed - move.startMs) / (move.endMs - move.startMs || 1)),
      );
      const from = this.poseOf(move.from);
      const to = this.poseOf(move.to);
      // 大きさは、直前の動きの終わりの値から変える。
      const previous = moves[moves.indexOf(move) - 1];
      const scaleOf = (scale: number) => 1 + (scale - 1) * (this.centerScale() - 1);
      const position = from.position.clone().lerp(to.position, progress);
      if (move.from.at !== move.to.at) position.y += Math.sin(Math.PI * progress) * 0.1;
      const faceFrom = move.fromFaceUp ? 1 : 0;
      place(
        visual,
        {
          position,
          turn: from.turn.clone().slerp(to.turn, progress),
          scale: THREE.MathUtils.lerp(scaleOf(previous?.scale ?? 1), scaleOf(move.scale), progress),
        },
        THREE.MathUtils.lerp(faceFrom, move.faceUp ? 1 : 0, progress),
      );
      visual.setGray(false);
    }
    // 卓からなくなった札は捨てる(ラウンドを重ねても増え続けない)。
    for (const [id, { visual }] of this.cards)
      if (!shown.has(id)) {
        visual.dispose();
        this.cards.delete(id);
      }

    this.piles.get("dealerDeck")?.setCount(shownPileCards("dealerDeck", state.deck.dealer));
    this.piles.get("playerDeck")?.setCount(shownPileCards("playerDeck", state.deck.player));
    this.piles.get("discard")?.setCount(shownPileCards("discard", state.discard));
    this.arrangeChips(elapsed);
    this.effects.update(
      plan?.effects ?? [],
      elapsed,
      layout.cards,
      state.players.filter((p) => p.frozen).map((p) => p.id),
    );
  }

  /** 状態が届く前(待機画面)は、山札を積み、捨て札を空にして、トレイのチップを並べる。 */
  private arrangeWaiting() {
    for (const name of PILES) {
      const count = name === "discard" ? 0 : Number.MAX_SAFE_INTEGER;
      this.piles.get(name)?.setCount(shownPileCards(name, count));
    }
    this.arrangeChips(Number.POSITIVE_INFINITY);
  }

  private arrangeChips(elapsed: number) {
    const moving = this.playback?.chips ?? [];
    const stacks: StackSpec[] = [...trayStacks()];
    for (const { seat, seatIndex, kind, amount } of this.layout?.chips ?? []) {
      const arriving = moving.some(
        ({ move }) =>
          move.to.at === "bet" &&
          move.to.seat === seat &&
          move.to.kind === kind &&
          elapsed < move.endMs,
      );
      if (!arriving)
        stacks.push(...betStacks(amount, BET_CHIP_COLORS[kind], betSpot(seatIndex, kind)));
    }
    const key = JSON.stringify(stacks.map((s) => [s.x, s.z, s.chips.length]));
    if (key !== this.chipKey) {
      this.chipKey = key;
      this.chipFactory.replaceLayout(
        this.chips,
        stacks.map((stack) => ({
          ...stack,
          x: stack.x / CHIP_SCALE,
          z: stack.z / CHIP_SCALE,
          uprightY: stack.uprightY === undefined ? undefined : stack.uprightY / CHIP_SCALE,
        })),
      );
    }
    for (const { move, group } of moving) {
      group.visible = elapsed >= move.showFromMs && elapsed < move.endMs;
      if (!group.visible) continue;
      const progress = tableCameraEase(
        clamp((elapsed - move.startMs) / (move.endMs - move.startMs || 1)),
      );
      group.position
        .copy(this.poseOf(move.from).position)
        .lerp(this.poseOf(move.to).position, progress);
      group.position.y += Math.sin(Math.PI * progress) * 0.08;
    }
  }

  /** 中央で大きく見せる時の倍率(今の視点で、画面の高さの一定の割合になる)。 */
  private centerScale() {
    const distance = this.camera.position.distanceTo(this.centerPosition());
    const visible = 2 * distance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    return (visible * CENTER_CARD_HEIGHT) / LAYOUT.card.length;
  }

  private centerPosition() {
    return new THREE.Vector3().copy(this.pose.target).lerp(this.camera.position, 0.25);
  }

  private poseOf(place: Place): Pose {
    const flat = (spot: { x: number; y: number; z: number }, yaw = 0): Pose => ({
      position: new THREE.Vector3(spot.x, spot.y, spot.z),
      turn: new THREE.Quaternion().setFromAxisAngle(UP, yaw),
      scale: 1,
    });
    const { at, seatIndex, zone = "number", index = 0, kind = "bet" } = place;
    if (at === "seat") {
      const slot =
        seatIndex === undefined
          ? dealerSlot(zone === "action" ? "number" : zone, index)
          : cardSlot(
              seatIndex,
              zone,
              index,
              zone === "bonus"
                ? this.layout?.cards.filter((c) => c.seatIndex === seatIndex && c.zone === zone)
                    .length || undefined
                : undefined,
            );
      return flat(slot, slot.yaw);
    }
    if (at === "center")
      return {
        position: this.centerPosition(),
        turn: this.camera.quaternion.clone().multiply(TO_CAMERA),
        scale: 1,
      };
    if (at === "bet") return flat(betSpot(seatIndex!, kind));
    if (at === "player") return flat(seatSpot(seatIndex!, 0, 0.45));
    if (at === "tray") return flat(onFelt(0, LAYOUT.tray.y + LAYOUT.tray.length / 2, 0.03));
    const name: PileName = at;
    const spot = pileSpot(name);
    const count = shownPileCards(
      name,
      name === "discard" ? (this.state?.discard ?? 0) : Number.MAX_SAFE_INTEGER,
    );
    return flat({ ...spot, y: 0.012 + this.pileHeight(count) });
  }
}
