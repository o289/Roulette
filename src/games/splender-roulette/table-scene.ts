import * as THREE from "three";
import { GEM_CHIP_AMOUNT } from "../../../shared/games/common/state/roulette-settlement.ts";
import type { ChipDenomination } from "../../../shared/games/common/state/chip-model.ts";
import type { WheelPhysicsState } from "../../../shared/games/common/wheel/wheel-physics.ts";
import { RouletteWheel, type SceneSnapshot } from "../common/wheel/wheel-component.ts";
import { createWheelFlow, snapFirstAndStopped } from "../common/wheel/wheel-flow.ts";
import { loadDealerTray, disposeObjectTree } from "../common/scene/table-assets.ts";
import { TABLE_ANCHORS, TABLE_SIZE } from "../common/scene/table-model.ts";
import { createChipVisualFactory, type ChipLayoutFactory } from "../common/scene/chip-scene.ts";
import type { StackSpec } from "../../../shared/games/common/board/stack-spec.ts";
import {
  createSelectedChipLayout,
  PLAYER_CHIP_EXIT_Z,
} from "../common/scene/selected-chip-layout.ts";
import {
  ChipSettlementScene,
  type SettlementGeometry,
} from "../common/scene/chip-settlement-scene.ts";
import { DollyScene } from "../common/scene/dolly-scene.ts";
import { SelectedChipScene } from "../common/scene/selected-chip-scene.ts";
import { loadVictoryCoins, type VictoryCoins } from "../common/scene/victory-coins.ts";
import { RouletteBoardComponent } from "../common/board/board-component.ts";
import { BOARD_METERS, type RouletteBet } from "../../../shared/games/common/board/board-model.ts";
import type { PlacedBetChip } from "../../../shared/games/common/state/board-bets.ts";
import {
  CHIP_DIAMETER_M,
  CHIP_THICKNESS_M,
  type ChipOwner,
  type ChipRecord,
} from "../../../shared/games/common/state/chip-model.ts";
import {
  createGemBoardVisuals,
  GEM_CHIP_KINDS,
  loadGemChipVisuals,
  type GemChipVisuals,
} from "./gem-chip.ts";
import {
  GEM_CHIP_ORDER,
  type GemChipKind,
} from "../../../shared/games/splender-roulette/gem-kinds.ts";
import { loadCardVisuals, type CardVisuals } from "./card-visual.ts";
import { loadNobleVisuals, type NobleVisuals } from "./noble-visual.ts";
import { loadSplenderTableModel } from "./table-materials.ts";
import {
  buildGemTrays,
  buildTableMarket,
  type TableChipKind,
  type TableMarket,
  type TableMarketData,
} from "./table-market.ts";
import { loadSplenderRoom } from "./splender-room.ts";
import type { SplenderArea } from "./splender-area.ts";
import type { CardFace, CardLevel } from "../../../shared/games/splender-roulette/card-face.ts";
import type { NobleFace } from "../../../shared/games/splender-roulette/noble-face.ts";
import dealerTray from "../common/scene/dealer-tray-layout.json" with { type: "json" };
import { planSplenderSettlement } from "./splender-settlement.ts";
import {
  canSwitchTableView,
  DEMO_PHASES,
  SPLENDER_TABLE_LAYOUT,
  SplenderTableCamera,
  type SplenderView,
  type TablePreviewPhase,
} from "./table-camera.ts";
import { splenderPixelRatio } from "./room-visibility.ts";
import type { SelectedChip } from "./splender-chip-selection.ts";

export type TablePlacedChip = PlacedBetChip & { kind: TableChipKind };
export type TableHit =
  | { card: CardFace }
  | { noble: NobleFace }
  | { gem: GemChipKind }
  | { deck: CardLevel }
  | { bet: RouletteBet }
  | null;

const layout = SPLENDER_TABLE_LAYOUT;
const SELECTED_LOCATION = "selected-chips:";
/** フェルトの手前の縁からテーブルの縁までの幅(ROULETTE と同じ)。 */
const RAIL_MARGIN = 0.16;

export class SplenderTableScene {
  readonly scene = new THREE.Scene();
  readonly renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  readonly ready: Promise<void>;
  readonly wheel: RouletteWheel;
  private readonly wheelFlow: ReturnType<typeof createWheelFlow>;
  private controls: SplenderTableCamera;
  private coins = createChipVisualFactory();
  private board: RouletteBoardComponent | undefined;
  private market: TableMarket | undefined;
  private cardVisuals: CardVisuals | undefined;
  private nobleVisuals: NobleVisuals | undefined;
  private marketGeneration = 0;
  private trays: THREE.Group | undefined;
  private gemVisuals: GemChipVisuals | undefined;
  private kinds = new Map<string, TableChipKind>();
  private dragKind: TableChipKind = "emerald";
  private selected: SelectedChipScene<SelectedChip> | undefined;
  private settlement: ChipSettlementScene | undefined;
  // 使っていない間は隠し、ディーラー側の奥から出して、奥へ戻す。
  private dolly = new DollyScene({ ...layout.dolly, y: TABLE_SIZE.feltY });
  private settleAbort: AbortController | undefined;
  private settling: Promise<unknown> = Promise.resolve();
  private victoryCoins: VictoryCoins | undefined;
  private pendingSelection: { chips: readonly SelectedChip[]; owner: ChipOwner } | undefined;
  private phase: TablePreviewPhase = "waiting";
  private focus: SplenderView | "result" = "table";
  private latest: SceneSnapshot | null = null;
  private spinning = false;
  private frame = 0;
  private lastFrame = performance.now();
  private disposed = false;
  private cleanups: (() => void)[] = [];
  private observer = new ResizeObserver(() => this.resize());
  private ray = new THREE.Raycaster();
  private pointer = new THREE.Vector2();

  constructor(
    private host: HTMLElement,
    data: TableMarketData,
    onWheelState: (value: SceneSnapshot) => void,
    onBetHover: (value: RouletteBet | null) => void,
    private room = false,
    private online = false,
    private area?: SplenderArea,
  ) {
    this.controls = new SplenderTableCamera(room);
    this.scene.background = new THREE.Color("#1e1210");
    this.scene.environmentIntensity = room ? 0.66 : 1;
    this.setPixelRatio(false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.97;
    this.renderer.transmissionResolutionScale = 0.5;
    this.renderer.domElement.setAttribute("aria-label", "SPLENDER ROULETTE専用卓");
    this.coins.setRenderer(this.renderer);
    host.append(this.renderer.domElement);
    this.ready = this.load(data, onBetHover);
    this.renderer.shadowMap.enabled = room;
    this.renderer.shadowMap.autoUpdate = false;

    if (!room) {
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(50, 50),
        new THREE.MeshStandardMaterial({ color: "#1c1012", roughness: 0.93 }),
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = -0.801;
      this.scene.add(floor, new THREE.HemisphereLight("#f2e4c2", "#1b1314", 1.24));
      this.cleanups.push(() => disposeObjectTree(floor));
    }
    if (!room) this.light("#ffe0a8", 2.6, [-2.6, 3.5, 1.8]);
    this.light("#aabbb7", room ? 0.44 : 0.8, [2.5, 2.2, -2]);
    this.light("#ffe9c6", room ? 0.88 : 1.55, [1.48, 2.6, 0.1]);
    const trayLight = new THREE.SpotLight("#ffd493", 3.8, 3, Math.PI / 4, 0.7, 1.4);
    trayLight.position.set(1.72, 0.85, -0.63);
    trayLight.target.position.set(1.72, 0, -0.5);
    this.scene.add(trayLight, trayLight.target);
    this.wheel = new RouletteWheel(
      (snapshot) => {
        this.latest = snapshot;
        this.spinning = snapshot.state === "回転中";
        onWheelState(snapshot);
      },
      online,
      "jewelry",
    );
    this.wheelFlow = createWheelFlow(this.wheel, snapFirstAndStopped);
    this.wheel.root.position.set(layout.wheel.x, layout.wheel.y, layout.wheel.z);
    this.scene.add(this.wheel.root);
    this.observer.observe(host);
    this.resize();
  }

  private light(color: string, intensity: number, from: [number, number, number]) {
    const lamp = new THREE.DirectionalLight(color, intensity);
    lamp.position.set(...from);
    this.scene.add(lamp);
  }

  private async load(data: TableMarketData, onBetHover: (bet: RouletteBet | null) => void) {
    // Allow the constructor to finish wiring the wheel before starting asset work.
    await Promise.resolve();
    const [table, tray, gemVisuals, cards, nobles, hdr, room] = await Promise.allSettled([
      loadSplenderTableModel(),
      loadDealerTray(),
      loadGemChipVisuals(),
      loadCardVisuals(),
      loadNobleVisuals(),
      this.wheel.initialize(),
      this.room ? loadSplenderRoom(this.area) : Promise.resolve(null),
    ]);
    const own = <T>(result: PromiseSettledResult<T>, dispose: (value: T) => void) => {
      if (result.status === "fulfilled") {
        if (this.disposed) dispose(result.value);
        else this.cleanups.push(() => dispose(result.value));
        return result.value;
      }
      return null;
    };
    const ownTable = own(table, (value) => value.dispose());
    const ownTray = own(tray, disposeObjectTree);
    const ownGems = own(gemVisuals, (value) => value.dispose());
    const ownCards = own(cards, (value) => value.dispose());
    const ownNobles = own(nobles, (value) => value.dispose());
    const ownRoom = own(room, (value) => value?.dispose());
    if (hdr.status === "fulfilled") {
      try {
        if (!this.disposed) {
          const pmrem = new THREE.PMREMGenerator(this.renderer);
          try {
            const env = pmrem.fromEquirectangular(hdr.value);
            this.cleanups.push(() => env.dispose());
            this.scene.environment = env.texture;
          } finally {
            pmrem.dispose();
          }
        }
      } finally {
        hdr.value.dispose();
      }
    }
    if (this.disposed) return;
    if (!ownTable || !ownTray || !ownGems || !ownCards || !ownNobles || hdr.status === "rejected") {
      throw new Error("専用卓のアセットを読み込めませんでした");
    }
    if (this.room && !ownRoom) throw new Error("専用室のアセットを読み込めませんでした");
    if (ownRoom) {
      this.scene.add(ownRoom.root);
      ownTable.model.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.castShadow = true;
          object.receiveShadow = true;
        }
      });
      this.renderer.shadowMap.needsUpdate = true;
    }
    ownTray.position.set(
      layout.dealerTray.x - TABLE_ANCHORS.dealerTray.x,
      0,
      layout.dealerTray.z - TABLE_ANCHORS.dealerTray.z,
    );
    if (this.room) {
      this.gemVisuals = ownGems;
      this.gemVisuals.setRefractive(this.focus !== "table");
    }
    const trays = buildGemTrays(ownGems);
    this.trays = trays.group;
    this.cleanups.push(trays.dispose);
    this.scene.add(ownTable.model, ownTray, this.trays, this.dolly.root);
    void this.coins.ready.then(() => this.draw());
    this.cardVisuals = ownCards;
    this.nobleVisuals = ownNobles;
    await this.updateMarket(data);
    if (this.disposed) return;
    const kinds = (chip: ChipRecord): TableChipKind =>
      chip.location === "dealer"
        ? "coin"
        : chip.location.startsWith(SELECTED_LOCATION)
          ? (chip.location.slice(SELECTED_LOCATION.length) as TableChipKind)
          : (this.kinds.get(chip.id) ?? this.dragKind);
    const gems = createGemBoardVisuals(ownGems, (chip) => {
      const kind = kinds(chip);
      return kind === "coin" ? "wild" : kind;
    });
    const replaceLayout = (group: THREE.Group, stacks: readonly StackSpec[]) => {
      const coinStacks: StackSpec[] = [],
        gemStacks: StackSpec[] = [];
      for (const stack of stacks) {
        // ディーラートレイの溝に縦に並べるコインは、山の形のまま、コインとして描く。
        if (stack.uprightY !== undefined) {
          coinStacks.push(stack);
          continue;
        }
        stack.chips.forEach((chip, index) => {
          const part = {
            ...stack,
            chips: [chip],
            baseY: (stack.baseY ?? 0) + index * CHIP_THICKNESS_M,
          };
          (kinds(chip) === "coin" ? coinStacks : gemStacks).push(part);
        });
      }
      if (!group.children.length) group.add(new THREE.Group(), new THREE.Group());
      this.coins.replaceLayout(group.children[0] as THREE.Group, coinStacks);
      gems.replaceLayout(group.children[1] as THREE.Group, gemStacks);
    };
    const createLayout = (stacks: readonly StackSpec[]) => {
      const group = new THREE.Group();
      replaceLayout(group, stacks);
      return group;
    };
    this.board = new RouletteBoardComponent({
      variant: "jewelry",
      camera: this.controls.camera,
      canvas: this.renderer.domElement,
      bindPointerHandlers: false,
      printOnFelt: true,
      onHover: onBetHover,
      chipFactory: {
        createLayout,
        replaceLayout,
        createStack: (chips, x, z) => createLayout([{ chips, x, z }]),
        replaceStack: (group, chips, x, z) => replaceLayout(group, [{ chips, x, z }]),
        dispose: () => {},
      },
    });
    this.board.root.position.set(layout.board.x, 0, layout.board.z);
    this.scene.add(this.board.root);
    // 選択したチップの置き場。ボードの手前の空きに、コインと宝石チップを並べる。
    const chipLayoutFactory: ChipLayoutFactory = {
      createLayout,
      replaceLayout,
      createStack: (chips, x, z) => createLayout([{ chips, x, z }]),
      releaseLayout: (group) => {
        const [coins] = group.children;
        if (coins instanceof THREE.Group) this.coins.releaseLayout(coins);
        group.clear();
      },
    };
    this.selected = new SelectedChipScene(chipLayoutFactory, {
      layout: createSelectedChipLayout<SelectedChip>(
        {
          board: {
            x: layout.board.x,
            z: layout.board.z,
            width: BOARD_METERS.width,
            depth: BOARD_METERS.height,
          },
          feltNearEdge: layout.outline.halfDepth - RAIL_MARGIN,
        },
        (chip, id, owner) => ({
          id,
          owner,
          location: SELECTED_LOCATION + chip.kind,
          ...(chip.kind === "coin" ? { denomination: chip.value } : {}),
        }),
      ),
      feltY: TABLE_SIZE.feltY + 0.001,
    });
    this.scene.add(this.selected.root);
    this.settlement = this.createSettlement(chipLayoutFactory);
    if (this.pendingSelection)
      this.selected.show(this.pendingSelection.owner, this.pendingSelection.chips, null);
    this.draw();
  }

  /**
   * 配当段階の演出(回収と配当)。ROULETTE と同じ `ChipSettlementScene` を、この卓の位置で動かす。
   * ディーラートレイのコインの在庫の表示も、この演出が持つ。
   */
  private createSettlement(factory: ChipLayoutFactory) {
    const board = this.board;
    if (!board) return undefined;
    const geometry: SettlementGeometry = {
      board: { x: layout.board.x, z: layout.board.z },
      // 専用卓のトレイは共通モデルを移動して使うため、トレイ中心からの差分で溝に合わせる。
      dealerOffset: {
        x: layout.dealerTray.x - dealerTray.centerX,
        z: layout.dealerTray.z - dealerTray.centerZ,
      },
      playerExitZ: PLAYER_CHIP_EXIT_Z,
      gems: {
        kindOf: (id) => {
          const kind = this.kinds.get(id);
          return kind && kind !== "coin" ? kind : undefined;
        },
        slot: (kind) => this.gemSlot(kind),
      },
    };
    return new ChipSettlementScene(
      factory,
      {
        boardY: () => board.boardPlane.position.y + board.root.position.y,
        updateBoard: (items, hidden, payout) => {
          board.setCommittedBets(items, hidden, payout);
          this.draw();
        },
        placeDolly: (at, clearance, onCoin, audio) =>
          this.dolly.place(at, clearance, onCoin, audio),
        removeDolly: (clearance) => this.dolly.remove(clearance),
        resetDolly: () => this.dolly.reset(),
        stage: () => this.draw(),
      },
      this.scene,
      "jewelry",
      geometry,
    );
  }

  /** 宝石トレイの、宝石の種類ごとの溝の中(チップを出し入れする位置)。 */
  private gemSlot(kind: string) {
    const { gems } = layout;
    const index = GEM_CHIP_ORDER.indexOf(kind as GemChipKind);
    const frontZ = gems.z + gems.depth / 2 - gems.frontInset;
    return {
      x: kind === "wild" ? gems.wildX : gems.firstX + index * gems.pitch,
      y: gems.baseY + (gems.chipScale * CHIP_DIAMETER_M) / 2,
      z: frontZ - 3 * gems.chipScale * CHIP_THICKNESS_M,
    };
  }

  /**
   * 配当段階の演出を再生する。終わる(または、止められる)と、解決する。
   * 前の演出が残っていれば、止めて、後始末を待ってから始める。
   */
  async playSettlement(
    chips: readonly TablePlacedChip[],
    pocket: number,
    audio: AudioContext | null,
  ) {
    this.cancelSettlement();
    await this.settling;
    const settlement = this.settlement;
    if (!settlement || this.disposed) return false;
    const abort = new AbortController();
    this.settleAbort = abort;
    const { plan, payoutKinds } = planSplenderSettlement(chips, pocket);
    for (const [id, kind] of payoutKinds) this.kinds.set(id, kind);
    this.draw();
    const task = settlement.run(chips, plan, pocket, audio, false, abort.signal);
    this.settling = task.catch(() => undefined);
    try {
      return await task;
    } finally {
      if (this.settleAbort === abort) this.settleAbort = undefined;
      this.draw();
    }
  }

  cancelSettlement() {
    this.settleAbort?.abort();
    this.settleAbort = undefined;
  }

  async updateMarket(data: TableMarketData) {
    if (!this.cardVisuals || !this.nobleVisuals) return;
    const version = ++this.marketGeneration;
    const updated = await buildTableMarket(this.cardVisuals, this.nobleVisuals, data);
    if (this.disposed || version !== this.marketGeneration) {
      updated.dispose();
      return;
    }
    this.market?.root.removeFromParent();
    this.market?.dispose();
    this.market = updated;
    this.scene.add(updated.root);
    this.draw();
  }

  receiveWheel(frame: WheelPhysicsState) {
    if (!this.online) return;
    this.wheelFlow.receive(frame);
    if (frame.finished && this.focus === "result") this.moveTo("result");
    this.draw();
  }

  resetOnlineWheel() {
    if (!this.online) return;
    this.wheelFlow.newRound();
    this.draw();
  }

  /** 画面の操作で、ホイールの音を使えるようにする。 */
  prepareSpinAudio() {
    this.wheelFlow.prepareAudio();
  }

  /** 通信が切れた時に、回転の再生と音を止める。 */
  pauseOnlineWheel() {
    this.wheelFlow.pause();
  }

  setPhase(phase: TablePreviewPhase, keepView = false, view: SplenderView | null = null) {
    this.phase = phase;
    this.cancelBet();
    this.cancelSelectedChipDrag();
    if (phase === "spinning" && !this.spinning && !this.online) this.wheel.spin();
    if (!keepView) this.moveTo(view ?? DEMO_PHASES[phase].focus);
  }

  setManualView(view: SplenderView | "result") {
    if (!canSwitchTableView(this.phase)) return false;
    if (view !== this.focus) this.moveTo(view);
    return true;
  }

  private moveTo(focus: SplenderView | "result") {
    this.focus = focus;
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450;
    const position =
      focus === "result" && this.latest?.result != null
        ? this.wheel.resultBallWorldPosition(new THREE.Vector3())
        : undefined;
    const now = performance.now();
    this.controls.setFocus(focus, now, duration, position);
    const moving = this.controls.update(now);
    this.setPixelRatio(focus === "table" && moving);
    this.gemVisuals?.setRefractive(focus !== "table" || moving);
    this.draw();
  }

  setPlacedChips(chips: readonly TablePlacedChip[]) {
    this.kinds = new Map(chips.map(({ id, kind }) => [id, kind]));
    this.board?.setCommittedBets(chips);
    this.draw();
  }

  private canBet() {
    return this.phase === "betting" && (this.focus === "board" || this.focus === "table");
  }

  beginBet(kind: TableChipKind) {
    if (!this.board || !this.canBet()) return false;
    this.dragKind = kind;
    this.board.beginDrag("red", [GEM_CHIP_AMOUNT as ChipDenomination]);
    return true;
  }

  previewBet(x: number, y: number) {
    if (!this.canBet()) return null;
    const bet = this.board?.previewAt(x, y);
    this.draw();
    return bet;
  }

  placeBet(x: number, y: number, accepting: boolean) {
    const bet = this.board?.dropAt(x, y, accepting && this.canBet());
    this.draw();
    return bet;
  }

  cancelBet() {
    this.board?.cancelDrag();
    this.draw();
  }

  /** 選択したチップを、ボードの手前の置き場へ並べる。増えたときは滑って入る。 */
  showSelectedChips(
    chips: readonly SelectedChip[],
    owner: ChipOwner,
    audio: AudioContext | null = null,
  ) {
    this.pendingSelection = { chips, owner };
    this.selected?.show(owner, chips, audio);
    this.draw();
  }

  /** 置けないマスを盤で暗くする。 */
  setBetAvailability(
    owner: ChipOwner,
    bets: readonly { owner: ChipOwner; betId: string }[],
    dimmed: readonly RouletteBet[],
  ) {
    this.board?.setBetAvailability(owner, bets, dimmed);
    this.draw();
  }

  /** 直前の位置にあった、暗くて置けないマス。 */
  get blockedBet() {
    return this.board?.blockedBet ?? null;
  }

  /** 置き場の山をつかむ。つかめたらボードへの配置を始める。 */
  beginSelectedChipDrag(x: number, y: number) {
    const ray = this.pointRay(x, y);
    if (!ray || !this.board || !this.canBet() || !this.selected?.beginDrag(ray)) return false;
    this.board.beginDrag("red", undefined, false);
    this.draw();
    return true;
  }

  /** 指している位置に積まれたチップがある賭け場所(ROULETTE の卓と同じ)。 */
  pickBetStack(x: number, y: number) {
    return this.board?.pickCommittedStack(x, y) ?? null;
  }

  previewSelectedChipDrag(x: number, y: number) {
    const ray = this.pointRay(x, y);
    if (ray) this.selected?.move(ray);
    const bet = this.board?.previewAt(x, y) ?? null;
    this.draw();
    return bet;
  }

  dropSelectedChipDrag(x: number, y: number, accepting: boolean) {
    this.previewSelectedChipDrag(x, y);
    this.selected?.endDrag();
    const bet = this.board?.dropAt(x, y, accepting && this.canBet()) ?? null;
    this.draw();
    return bet;
  }

  cancelSelectedChipDrag() {
    this.selected?.endDrag();
    this.board?.cancelDrag();
    this.draw();
  }

  private pointRay(clientX: number, clientY: number) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    this.pointer.set(
      ((clientX - rect.left) * 2) / rect.width - 1,
      1 - ((clientY - rect.top) * 2) / rect.height,
    );
    this.scene.updateMatrixWorld(true);
    this.ray.setFromCamera(this.pointer, this.controls.camera);
    return this.ray.ray;
  }

  selectNoble(id: string | null) {
    this.market?.highlightNoble(id);
    this.draw();
  }

  pick(clientX: number, clientY: number): TableHit {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    this.pointer.set(
      ((clientX - rect.left) * 2) / rect.width - 1,
      1 - ((clientY - rect.top) * 2) / rect.height,
    );
    this.scene.updateMatrixWorld(true);
    this.ray.setFromCamera(this.pointer, this.controls.camera);
    const objects = [...(this.market?.pickables.children ?? []), ...(this.trays?.children ?? [])];
    let nearest: THREE.Object3D | null =
      this.ray.intersectObjects(objects, true).at(0)?.object ?? null;
    while (nearest) {
      const { card, noble, gemKind, deckLevel } = nearest.userData;
      if (card) return { card };
      if (noble) return { noble };
      if (deckLevel === 1 || deckLevel === 2 || deckLevel === 3) return { deck: deckLevel };
      if (typeof gemKind === "string" && Object.hasOwn(GEM_CHIP_KINDS, gemKind))
        return { gem: gemKind as GemChipKind };
      nearest = nearest.parent;
    }
    const bet = this.canBet() && this.board ? this.board.hitAt(clientX, clientY) : null;
    if (bet) {
      this.board?.tapAt(clientX, clientY, bet.id);
      this.draw();
      return { bet };
    }
    return null;
  }

  getMetrics() {
    const { calls, triangles } = this.renderer.info.render;
    return { calls, triangles };
  }

  private resize() {
    const width = Math.max(1, this.host.clientWidth),
      height = Math.max(1, this.host.clientHeight);
    const now = performance.now();
    this.controls.resize(width / height, now);
    const moving = this.controls.update(now);
    this.setPixelRatio(this.focus === "table" && moving);
    this.renderer.setSize(width, height, false);
    this.draw();
  }

  private setPixelRatio(movingToTable: boolean) {
    const ratio = splenderPixelRatio(window.devicePixelRatio || 1, movingToTable);
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
  }

  private draw() {
    if (this.disposed || this.frame) return;
    this.frame = requestAnimationFrame((now) => {
      this.frame = 0;
      const animated = this.controls.update(now);
      if (!animated && this.focus === "table") {
        this.setPixelRatio(false);
        this.gemVisuals?.setRefractive(false);
      }
      if (this.spinning)
        this.wheel.advance(Math.min(0.08, Math.max(0, (now - this.lastFrame) / 1000)));
      this.lastFrame = now;
      this.selected?.update(now);
      this.settlement?.update(now);
      this.dolly.update(now);
      const canvas = this.renderer.domElement;
      if (
        !this.victoryCoins?.render(
          this.renderer,
          now,
          canvas.clientWidth / Math.max(1, canvas.clientHeight),
        )
      ) {
        if (this.victoryCoins) this.clearVictoryCoins();
        this.renderer.render(this.scene, this.controls.camera);
      }
      if (
        animated ||
        this.spinning ||
        this.selected?.animating ||
        this.settlement?.active ||
        this.victoryCoins
      )
        this.draw();
    });
  }

  /** 勝敗の演出で、勝者に出すコイン演出。ROULETTE と同じ演出(`VictoryCoins`)を使う。 */
  showVictoryCoins(elapsed: number) {
    this.clearVictoryCoins();
    const cancel = loadVictoryCoins(
      this.coins,
      elapsed,
      () => !this.disposed,
      (coins) => {
        this.victoryCoins = coins;
        this.draw();
      },
    );
    return () => {
      cancel();
      this.clearVictoryCoins();
    };
  }

  private clearVictoryCoins() {
    this.victoryCoins?.dispose();
    this.victoryCoins = undefined;
  }

  dispose() {
    this.disposed = true;
    this.clearVictoryCoins();
    this.observer.disconnect();
    cancelAnimationFrame(this.frame);
    this.cancelSettlement();
    this.settlement?.dispose();
    this.dolly.dispose();
    this.selected?.dispose();
    this.board?.dispose();
    this.wheel.dispose();
    this.coins.dispose();
    this.market?.dispose();
    this.cleanups.reverse().forEach((clean) => clean());
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
