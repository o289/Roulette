import type { RouletteVariant } from "../../../../shared/games/common/roulette.ts";
import * as THREE from "three";
import {
  BOARD_METERS,
  BOARD_TEXTURE_SIZE,
  getBoardBet,
  resolveBoardBet,
  type Point,
  type RouletteBet,
} from "../../../../shared/games/common/board/board-model.ts";
import {
  blockedJewelryBetCategories,
  jewelryBetCategory,
  type JewelryBetCategory,
} from "../../../../shared/games/common/roulette-rules.ts";
import {
  createBoardTextureCanvas,
  drawBoardHighlight,
  drawBoardAvailability,
  drawBoardDebugOverlay,
} from "./board-texture.ts";
import { createChipVisualFactory } from "../scene/chip-scene.ts";
import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import {
  CHIP_DIAMETER_M,
  CHIP_THICKNESS_M,
  type ChipDenomination,
} from "../../../../shared/games/common/state/chip-model.ts";
import { boardTexturePointFromLocal } from "../../../../shared/games/common/board/board-world.ts";
import type { PlacedBetChip } from "../../../../shared/games/common/state/board-bets.ts";
import {
  layoutBetChips,
  stackRayDistance,
  type BetStackLayout,
  type StraightPayoutLayout,
} from "../../../../shared/games/common/board/board-chip-layout.ts";

type BoardChipVisuals = Pick<
  ReturnType<typeof createChipVisualFactory>,
  "createStack" | "replaceStack" | "createLayout" | "replaceLayout" | "dispose"
>;

export type BoardComponentOptions = {
  camera: THREE.Camera;
  setPickRay?: (raycaster: THREE.Raycaster, point: THREE.Vector2) => void;
  canvas: HTMLCanvasElement;
  root?: THREE.Group;
  chipFactory?: BoardChipVisuals;
  onHover?: (bet: RouletteBet | null) => void;
  onSelect?: (bet: RouletteBet | null) => void;
  /** トレイドラッグ制御など呼び出し側がポインター入力を転送する場合はfalseにする。 */
  bindPointerHandlers?: boolean;
  diagnosticsEnabled?: boolean;
  printOnFelt?: boolean;
  variant?: RouletteVariant;
};

/** 独立したルーレットBET面、レイ判定、ハイライト、コイン積み上げ。 */
export class RouletteBoardComponent {
  readonly root: THREE.Group;
  readonly boardPlane: THREE.Mesh<
    THREE.PlaneGeometry,
    THREE.MeshBasicMaterial | THREE.MeshStandardMaterial
  >;
  private setPickRay: NonNullable<BoardComponentOptions["setPickRay"]>;
  private canvas: HTMLCanvasElement;
  private overlayCanvas: HTMLCanvasElement;
  private overlayTexture: THREE.CanvasTexture;
  private debugCanvas: HTMLCanvasElement;
  private debugTexture: THREE.CanvasTexture;
  private debugPlane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private dragging = false;
  private renderDragPreview = true;
  private previewOwner: ChipOwner = "red";
  private previewDenominations: readonly ChipDenomination[] | null = null;
  private betRestrictions: readonly JewelryBetCategory[] = [];
  private dimmedBets: readonly RouletteBet[] = [];
  /** 直前の位置にあった、暗くて置けないマス。注意文を出す時に使う。 */
  blockedBet: RouletteBet | null = null;
  private readonly dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0));
  private readonly dragPoint = new THREE.Vector3();
  private previewBet: RouletteBet | null = null;
  private activeBet: RouletteBet | null = null;
  private hoveredBet: RouletteBet | null = null;
  private committedCounts = new Map<string, number>();
  private straightPayout?: StraightPayoutLayout;
  private hiddenCommittedChips?: ReadonlySet<string>;
  private betLayouts = new Map<
    string,
    { bet: RouletteBet; items: readonly PlacedBetChip[]; placement: BetStackLayout }
  >();
  private readonly hoverRay = new THREE.Ray();
  private readonly inverseBoard = new THREE.Matrix4();
  private debugOverlay = false;
  private lastCandidates: readonly RouletteBet[] = [];
  private lastPoint: Point | null = null;
  private lastClientPoint: { x: number; y: number } | null = null;
  private lastAnchorDistance = 0;
  private lastResolvedBet: RouletteBet | null = null;
  private resolveMicros = 0;
  private diagnosticsEnabled: boolean;
  private onHover: (bet: RouletteBet | null) => void;
  private onSelect: (bet: RouletteBet | null) => void;
  private chipFactory: BoardChipVisuals;
  private ownsChipFactory: boolean;
  private previewChip: THREE.Group;
  private committedChips: THREE.Group;
  private bound: boolean;
  private dragDebug = {
    start: 0,
    move: 0,
    drop: 0,
    cancel: 0,
    previewId: "—",
    finalId: "—",
    reject: "—",
  };

  constructor(private readonly options: BoardComponentOptions) {
    this.setPickRay =
      options.setPickRay ??
      ((raycaster, point) => {
        options.camera.updateMatrixWorld(true);
        raycaster.setFromCamera(point, options.camera);
      });
    this.canvas = options.canvas;
    this.root = options.root ?? new THREE.Group();
    this.onHover = options.onHover ?? (() => {});
    this.onSelect = options.onSelect ?? (() => {});
    this.diagnosticsEnabled = options.diagnosticsEnabled ?? false;
    this.chipFactory = options.chipFactory ?? createChipVisualFactory();
    this.ownsChipFactory = !options.chipFactory;
    const boardMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
    if (!options.printOnFelt) {
      const texture = new THREE.CanvasTexture(
        createBoardTextureCanvas({ variant: options.variant }),
      );
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      boardMaterial.map = texture;
    }
    this.boardPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(BOARD_METERS.width, BOARD_METERS.height),
      boardMaterial,
    );
    this.boardPlane.rotation.x = -Math.PI / 2;
    this.boardPlane.position.y = 0.0005;
    this.boardPlane.visible = !options.printOnFelt;
    this.root.add(this.boardPlane);
    this.overlayCanvas = makeCanvas();
    this.overlayTexture = makeTexture(this.overlayCanvas);
    const overlay = new THREE.Mesh(
      new THREE.PlaneGeometry(BOARD_METERS.width, BOARD_METERS.height),
      new THREE.MeshBasicMaterial({
        map: this.overlayTexture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    overlay.rotation.x = -Math.PI / 2;
    overlay.position.y = 0.0015;
    this.root.add(overlay);
    this.debugCanvas = makeCanvas();
    this.debugTexture = makeTexture(this.debugCanvas);
    this.debugPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(BOARD_METERS.width, BOARD_METERS.height),
      new THREE.MeshBasicMaterial({
        map: this.debugTexture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.debugPlane.rotation.x = -Math.PI / 2;
    this.debugPlane.position.y = 0.0025;
    this.debugPlane.visible = false;
    this.root.add(this.debugPlane);
    this.previewChip = this.chipFactory.createStack(
      [{ id: "board-selection-chip", owner: "red", location: "board-selection" }],
      0,
      0,
    );
    this.previewChip.visible = false;
    this.committedChips = this.chipFactory.createLayout([]);
    this.root.add(this.previewChip, this.committedChips);
    this.bound = options.bindPointerHandlers ?? true;
    if (this.bound) {
      this.canvas.addEventListener("pointermove", this.handlePointerMove);
      this.canvas.addEventListener("pointerleave", this.handlePointerLeave);
      this.canvas.addEventListener("pointerdown", this.handlePointerDown);
    }
  }

  setCommittedBets(
    items: readonly PlacedBetChip[],
    hidden?: ReadonlySet<string>,
    payout?: StraightPayoutLayout,
  ) {
    const grouped = new Map<string, PlacedBetChip[]>();
    for (const item of items) {
      const group = grouped.get(item.betId);
      if (group) group.push(item);
      else grouped.set(item.betId, [item]);
    }

    const layouts = new Map<
      string,
      { bet: RouletteBet; items: readonly PlacedBetChip[]; placement: BetStackLayout }
    >();
    let changed =
      grouped.size !== this.betLayouts.size ||
      this.hiddenCommittedChips !== hidden ||
      this.straightPayout !== payout;
    for (const [id, stack] of grouped) {
      const cached = this.betLayouts.get(id);
      if (
        payout === this.straightPayout &&
        cached?.items.length === stack.length &&
        cached.items.every((chip, i) => chip === stack[i])
      ) {
        layouts.set(id, cached);
      } else {
        const bet = getBoardBet(id, this.options.variant);
        if (!bet) continue;
        changed = true;
        layouts.set(id, { bet, items: stack, placement: layoutBetChips(bet, stack, payout) });
      }
    }
    if (!changed && layouts.size === this.betLayouts.size) return;
    this.hiddenCommittedChips = hidden;
    this.straightPayout = payout;
    this.betLayouts = layouts;
    this.committedCounts = new Map([...layouts].map(([id, entry]) => [id, entry.items.length]));
    const stacks = [...layouts.values()].flatMap((entry) => entry.placement.stacks);
    this.chipFactory.replaceLayout(
      this.committedChips,
      hidden
        ? stacks.map((stack) => ({
            ...stack,
            chips: stack.chips.filter((coin) => !hidden.has(coin.id)),
          }))
        : stacks,
    );
    this.committedChips.position.y = this.boardPlane.position.y;
    if (this.dragging && this.renderDragPreview && this.previewBet)
      this.positionSnappedPreview(this.previewBet);
  }

  setBetAvailability(
    owner: ChipOwner,
    items: readonly { owner: ChipOwner; betId: string }[],
    dimmed: readonly RouletteBet[] = [],
  ) {
    if (this.options.variant !== "jewelry") return;
    const owned = items.filter((item) => item.owner === owner);
    const next = blockedJewelryBetCategories(owned);
    if (
      next.length === this.betRestrictions.length &&
      next.every((category, index) => category === this.betRestrictions[index]) &&
      dimmed.length === this.dimmedBets.length &&
      dimmed.every((bet, index) => bet.id === this.dimmedBets[index]?.id)
    )
      return;
    this.betRestrictions = next;
    this.dimmedBets = dimmed;
    this.updateHighlight(this.hoveredBet ?? this.activeBet);
  }

  cancelActivePointer() {
    this.cancelDrag();
  }

  pickCommittedStack(clientX: number, clientY: number) {
    if (this.dragging || !this.betLayouts.size || !this.setPointerRay(clientX, clientY))
      return null;
    this.hoverRay
      .copy(this.raycaster.ray)
      .applyMatrix4(this.inverseBoard.copy(this.root.matrixWorld).invert());
    const { origin, direction } = this.hoverRay;
    let closest = Infinity;
    let picked: RouletteBet | null = null;
    for (const { bet, placement } of this.betLayouts.values()) {
      for (const stack of placement.stacks) {
        const distance = stackRayDistance(origin, direction, stack, this.boardPlane.position.y);
        if (distance < closest) {
          closest = distance;
          picked = bet;
        }
      }
    }
    return picked;
  }
  setPreviewOwner(owner: ChipOwner) {
    if (owner === this.previewOwner) return;
    this.previewOwner = owner;
    if (this.dragging) {
      this.rebuildPreview();
      if (this.previewBet) this.positionSnappedPreview(this.previewBet);
    }
  }
  getDragDebug() {
    return { ...this.dragDebug };
  }
  beginDrag(owner: ChipOwner, denominations?: readonly ChipDenomination[], renderPreview = true) {
    if (this.diagnosticsEnabled) {
      this.dragDebug.start++;
      this.dragDebug.reject = "—";
    }
    this.dragging = true;
    this.renderDragPreview = renderPreview;
    this.previewOwner = owner;
    this.previewDenominations = denominations ?? null;
    this.previewBet = null;
    this.previewChip.visible = false;
    if (renderPreview) this.rebuildPreview();
  }
  previewAt(clientX: number, clientY: number) {
    if (!this.dragging) return null;
    if (this.diagnosticsEnabled) this.dragDebug.move++;
    const bet = this.hitAt(clientX, clientY, this.previewBet?.id);
    if (bet?.id !== this.previewBet?.id) {
      this.previewBet = bet;
      this.dragDebug.previewId = bet?.id ?? "—";
      this.updateHighlight(bet ?? this.activeBet);
      this.onHover(bet);
      if (bet && this.renderDragPreview) this.positionSnappedPreview(bet);
    }
    this.previewChip.visible =
      this.renderDragPreview && (!!bet || this.positionFreePreview(clientX, clientY));
    return bet;
  }

  private positionSnappedPreview(bet: RouletteBet) {
    const committed = this.betLayouts.get(bet.id);
    const placed = committed?.items ?? [];
    const provisional = (this.previewDenominations ?? [1]).map((amount, index) => ({
      id: `preview:${index}`,
      owner: this.previewOwner,
      betId: bet.id,
      amount,
    }));
    const stack = layoutBetChips(bet, [...placed, ...provisional]).stacks.find((item) =>
      item.chips.some((chip) => chip.id === "preview:0"),
    );
    if (!stack) return;
    let height = stack.chips.findIndex((chip) => chip.id === "preview:0");
    for (const occupied of committed?.placement.stacks ?? []) {
      if (Math.hypot(occupied.x - stack.x, occupied.z - stack.z) < CHIP_DIAMETER_M + 0.001) {
        height = Math.max(height, occupied.chips.length);
      }
    }
    this.previewChip.position.set(
      stack.x,
      this.boardPlane.position.y + height * CHIP_THICKNESS_M,
      stack.z,
    );
  }

  private rebuildPreview() {
    const chips = this.previewDenominations?.map((denomination, index) => ({
      id: `moving-chip-${index}`,
      owner: this.previewOwner,
      denomination,
      location: "board-drag",
    })) ?? [{ id: "board-selection-chip", owner: this.previewOwner, location: "board-drag" }];
    this.chipFactory.replaceStack(this.previewChip, chips, 0, 0);
  }

  private positionFreePreview(clientX: number, clientY: number) {
    if (!this.previewDenominations) return false;
    const rect = this.canvas.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom)
      return false;
    this.dragPlane.constant = -this.root.getWorldPosition(this.dragPoint).y;
    const point = this.raycaster.ray.intersectPlane(this.dragPlane, this.dragPoint);
    if (!point) return false;
    this.root.worldToLocal(point);
    this.previewChip.position.set(point.x, 0.016, point.z);
    return true;
  }
  dropAt(clientX: number, clientY: number, accepting = true) {
    if (!this.dragging) return null;
    if (this.diagnosticsEnabled) this.dragDebug.drop++;
    const latest = this.previewBet,
      finalBet = this.hitAt(clientX, clientY, latest?.id ?? null);
    this.dragDebug.finalId = finalBet?.id ?? "—";
    this.dragDebug.reject = !accepting
      ? "reception/UI"
      : !latest
        ? "no preview"
        : !finalBet
          ? "outside"
          : finalBet.id !== latest.id
            ? "id mismatch"
            : "—";
    const accepted = accepting && latest && finalBet?.id === latest.id ? latest : null;
    this.dragging = false;
    this.previewBet = null;
    this.onHover(null);
    if (accepted) this.selectBet(accepted);
    else this.updateHighlight(this.activeBet);
    this.previewChip.visible = false;
    return accepted;
  }
  cancelDrag() {
    if (!this.dragging) return;
    if (this.diagnosticsEnabled) this.dragDebug.cancel++;
    this.dragging = false;
    this.previewBet = null;
    this.onHover(null);
    this.updateHighlight(this.activeBet);
    this.previewChip.visible = false;
  }
  getDebugDiagnostics() {
    const bet = this.lastResolvedBet;
    return {
      point: this.lastPoint,
      clientPoint: this.lastClientPoint,
      candidates: this.lastCandidates,
      bet,
      anchorDistance: this.lastAnchorDistance,
      resolveMicros: this.resolveMicros,
      stackCount: bet ? (this.committedCounts.get(bet.id) ?? 0) : 0,
    };
  }
  showPayoutHighlights(bets: readonly RouletteBet[]) {
    this.activeBet = null;
    this.updateHighlight(null);
    for (const bet of bets)
      drawBoardHighlight(this.overlayCanvas, bet, false, this.options.variant);
  }
  setDebugOverlay(enabled: boolean) {
    this.debugOverlay = enabled;
    this.debugPlane.visible = enabled;
    if (enabled) {
      drawBoardDebugOverlay(this.debugCanvas, this.options.variant);
      this.debugTexture.needsUpdate = true;
    }
  }
  getDebugOverlay() {
    return this.debugOverlay;
  }

  private handlePointerMove = (event: PointerEvent) => {
    const bet = this.hitAt(event.clientX, event.clientY);
    if (sameBet(this.hoveredBet, bet)) return;
    this.hoveredBet = bet;
    this.onHover(bet);
    this.updateHighlight(bet ?? this.activeBet);
    this.canvas.style.cursor = bet ? "crosshair" : "default";
  };
  private handlePointerLeave = () => {
    this.hoveredBet = null;
    this.onHover(null);
    this.updateHighlight(this.activeBet);
    this.canvas.style.cursor = "default";
  };
  private selectBet(bet: RouletteBet | null) {
    this.activeBet = bet;
    this.onSelect(bet);
    this.updateHighlight(bet);
  }
  private handlePointerDown = (event: PointerEvent) => {
    this.selectBet(this.hitAt(event.clientX, event.clientY));
    this.previewChip.visible = false;
  };

  tapAt(x: number, y: number, expectedId: string): RouletteBet | null {
    const bet = this.hitAt(x, y);
    if (!bet || bet.id !== expectedId) return null;
    this.selectBet(bet);
    return bet;
  }
  private setPointerRay(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    this.pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.root.updateMatrixWorld(true);
    this.setPickRay(this.raycaster, this.pointer);
    return true;
  }

  hitAt(clientX: number, clientY: number, previousId?: string | null): RouletteBet | null {
    this.blockedBet = null;
    if (this.diagnosticsEnabled) this.lastClientPoint = { x: clientX, y: clientY };
    if (!this.setPointerRay(clientX, clientY)) return null;
    const hit = this.raycaster.intersectObject(this.boardPlane, false)[0];
    if (!hit) {
      this.lastPoint = null;
      this.lastCandidates = [];
      this.lastResolvedBet = null;
      this.lastAnchorDistance = 0;
      this.resolveMicros = 0;
      return null;
    }
    const local = this.boardPlane.worldToLocal(hit.point.clone());
    const point = boardTexturePointFromLocal(local);
    const start = this.diagnosticsEnabled ? performance.now() : 0,
      result = resolveBoardBet(point, previousId ?? this.hoveredBet?.id, this.options.variant);
    if (this.diagnosticsEnabled) this.resolveMicros = (performance.now() - start) * 1000;
    const blocked =
      result.bet &&
      this.options.variant === "jewelry" &&
      (this.betRestrictions.includes(jewelryBetCategory(result.bet.id)) ||
        this.dimmedBets.some(({ id }) => id === result.bet?.id));
    const bet = blocked ? null : result.bet;
    this.blockedBet = blocked ? result.bet : null;
    this.lastPoint = point;
    this.lastCandidates = result.candidates;
    this.lastResolvedBet = bet;
    this.lastAnchorDistance = bet ? Math.hypot(point.x - bet.anchor.x, point.y - bet.anchor.y) : 0;
    return bet;
  }
  /** 盤の上に重ねる、盤を継承した部品の描画。 */
  protected drawDecoration(_canvas: HTMLCanvasElement, _variant: RouletteVariant) {}
  /** 今の強調のまま、描き直す。 */
  protected refreshHighlight() {
    this.updateHighlight(this.previewBet ?? this.hoveredBet ?? this.activeBet);
  }
  private updateHighlight(bet: RouletteBet | null) {
    drawBoardAvailability(
      this.overlayCanvas,
      this.betRestrictions,
      this.options.variant ?? "european",
      this.dimmedBets,
    );
    this.drawDecoration(this.overlayCanvas, this.options.variant ?? "european");
    drawBoardHighlight(this.overlayCanvas, bet, false, this.options.variant);
    this.overlayTexture.needsUpdate = true;
  }
  dispose() {
    if (this.bound) {
      this.canvas.removeEventListener("pointermove", this.handlePointerMove);
      this.canvas.removeEventListener("pointerleave", this.handlePointerLeave);
      this.canvas.removeEventListener("pointerdown", this.handlePointerDown);
    }
    this.root.remove(this.boardPlane, this.previewChip, this.committedChips, this.debugPlane);
    this.boardPlane.geometry.dispose();
    this.boardPlane.material.dispose();
    (this.boardPlane.material.map as THREE.Texture | null)?.dispose();
    this.debugPlane.geometry.dispose();
    this.debugPlane.material.dispose();
    const overlay = this.root.children.find(
      (child) =>
        child instanceof THREE.Mesh &&
        child.material instanceof THREE.MeshBasicMaterial &&
        child.material.map === this.overlayTexture,
    ) as THREE.Mesh | undefined;
    if (overlay) {
      this.root.remove(overlay);
      overlay.geometry.dispose();
      const material = overlay.material;
      if (Array.isArray(material)) material.forEach((item) => item.dispose());
      else material.dispose();
    }
    this.overlayTexture.dispose();
    this.debugTexture.dispose();
    if (this.ownsChipFactory) this.chipFactory.dispose();
  }
}
function makeCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = BOARD_TEXTURE_SIZE.width;
  canvas.height = BOARD_TEXTURE_SIZE.height;
  return canvas;
}
function makeTexture(canvas: HTMLCanvasElement) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
function sameBet(a: RouletteBet | null, b: RouletteBet | null) {
  return a === b || (!!a && !!b && a.id === b.id);
}
