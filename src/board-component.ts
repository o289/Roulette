import * as THREE from 'three';
import { BOARD_METERS, BOARD_TEXTURE_SIZE, getBoardBet, resolveBoardBet, type Point, type RouletteBet } from './board-model.ts';
import { createBoardTextureCanvas, drawBoardHighlight, drawBoardDebugOverlay } from './board-texture.ts';
import { createChipVisualFactory } from './chip-scene.ts';
import type { ChipOwner } from './chip-model.ts';
import { CHIP_THICKNESS_M } from './chip-model.ts';
import { boardAnchorToLocal, boardTexturePointFromLocal } from './board-world.ts';
import type { PlacedBetChip } from './board-bets.ts';

export type BoardComponentOptions = {
  camera: THREE.Camera;
  setPickRay?: (raycaster: THREE.Raycaster, point: THREE.Vector2) => void;
  canvas: HTMLCanvasElement;
  root?: THREE.Group;
  chipFactory?: ReturnType<typeof createChipVisualFactory>;
  onHover?: (bet: RouletteBet | null) => void;
  onSelect?: (bet: RouletteBet | null) => void;
  /** Set false when the host (such as a tray drag controller) forwards pointer input. */
  bindPointerHandlers?: boolean;
  diagnosticsEnabled?: boolean;
  transparentOutsideMarkings?: boolean;
};

/** Independent roulette betting surface, raycaster, highlights and chip stacks. */
export class RouletteBoardComponent {
  readonly root: THREE.Group;
  readonly boardPlane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial | THREE.MeshStandardMaterial>;
  private setPickRay: NonNullable<BoardComponentOptions['setPickRay']>;
  private canvas: HTMLCanvasElement;
  private overlayCanvas: HTMLCanvasElement;
  private overlayTexture: THREE.CanvasTexture;
  private debugCanvas: HTMLCanvasElement;
  private debugTexture: THREE.CanvasTexture;
  private debugPlane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private dragging = false;
  private previewOwner: ChipOwner = 'red';
  private previewBet: RouletteBet | null = null;
  private activeBet: RouletteBet | null = null;
  private hoveredBet: RouletteBet | null = null;
  private committedCounts = new Map<string, number>();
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
  private chipFactory: ReturnType<typeof createChipVisualFactory>;
  private ownsChipFactory: boolean;
  private previewChip: THREE.Group;
  private committedChips: THREE.Group;
  private bound: boolean;
  private dragDebug = { start: 0, move: 0, drop: 0, cancel: 0, previewId: '—', finalId: '—', reject: '—' };

  constructor(options: BoardComponentOptions) {
    this.setPickRay = options.setPickRay ?? ((raycaster, point) => {
      options.camera.updateMatrixWorld(true);
      raycaster.setFromCamera(point, options.camera);
    });
    this.canvas = options.canvas;
    this.root = options.root ?? new THREE.Group();
    this.onHover = options.onHover ?? (() => {}); this.onSelect = options.onSelect ?? (() => {});
    this.diagnosticsEnabled = options.diagnosticsEnabled ?? false;
    this.chipFactory = options.chipFactory ?? createChipVisualFactory(); this.ownsChipFactory = !options.chipFactory;
    const canvas = createBoardTextureCanvas({ transparent: options.transparentOutsideMarkings });
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
    const boardMaterial = options.transparentOutsideMarkings
      ? new THREE.MeshStandardMaterial({ map: texture, transparent: true, alphaTest: .01, roughness: .92, metalness: 0 })
      : new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
    this.boardPlane = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_METERS.width, BOARD_METERS.height), boardMaterial);
    this.boardPlane.rotation.x = -Math.PI / 2; this.boardPlane.position.y = 0.0005; this.boardPlane.receiveShadow = !!options.transparentOutsideMarkings; this.root.add(this.boardPlane);
    this.overlayCanvas = makeCanvas(); this.overlayTexture = makeTexture(this.overlayCanvas);
    const overlay = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_METERS.width, BOARD_METERS.height), new THREE.MeshBasicMaterial({ map: this.overlayTexture, transparent: true, depthWrite: false, toneMapped: false }));
    overlay.rotation.x = -Math.PI / 2; overlay.position.y = 0.0015; this.root.add(overlay);
    this.debugCanvas = makeCanvas(); this.debugTexture = makeTexture(this.debugCanvas);
    this.debugPlane = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_METERS.width, BOARD_METERS.height), new THREE.MeshBasicMaterial({ map: this.debugTexture, transparent: true, depthWrite: false, toneMapped: false }));
    this.debugPlane.rotation.x = -Math.PI / 2; this.debugPlane.position.y = 0.0025; this.debugPlane.visible = false; this.root.add(this.debugPlane);
    this.previewChip = this.chipFactory.createStack([{ id: 'board-selection-chip', owner: 'red', location: 'board-selection' }], 0, 0);
    this.previewChip.visible = false; this.committedChips = this.chipFactory.createLayout([]); this.root.add(this.previewChip, this.committedChips);
    this.bound = options.bindPointerHandlers ?? true;
    if (this.bound) {
      this.canvas.addEventListener('pointermove', this.handlePointerMove);
      this.canvas.addEventListener('pointerleave', this.handlePointerLeave);
      this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    }
  }

  setCommittedBets(items: readonly PlacedBetChip[]) {
    const grouped = new Map<string, PlacedBetChip[]>();
    for (const item of items) grouped.set(item.betId, [...(grouped.get(item.betId) ?? []), item]);
    this.committedCounts = new Map([...grouped].map(([id, stack]) => [id, stack.length]));
    const layouts = [...grouped].flatMap(([id, stack]) => {
      const bet = getBoardBet(id); if (!bet) return [];
      return [{ x: boardX(bet), z: boardZ(bet), chips: stack.map((item) => ({ id: item.id, owner: item.owner, location: `board-${bet.id}` })) }];
    });
    this.chipFactory.replaceLayout(this.committedChips, layouts);
    this.committedChips.position.y = this.boardPlane.position.y;
  }
  setPreviewOwner(owner: ChipOwner) { this.previewOwner = owner; if (this.dragging && this.previewBet) this.placePreview(this.previewBet); }
  getDragDebug() { return { ...this.dragDebug }; }
  beginDrag(owner: ChipOwner) { if (this.diagnosticsEnabled) { this.dragDebug.start++; this.dragDebug.reject = '—'; } this.dragging = true; this.previewOwner = owner; this.previewBet = null; this.previewChip.visible = false; }
  previewAt(clientX: number, clientY: number) {
    if (!this.dragging) return null;
    if (this.diagnosticsEnabled) this.dragDebug.move++;
    const bet = this.hitAt(clientX, clientY, this.previewBet?.id); if (bet?.id === this.previewBet?.id) return bet;
    this.previewBet = bet; this.dragDebug.previewId = bet?.id ?? '—'; this.updateHighlight(bet ?? this.activeBet);
    if (bet) this.placePreview(bet); else this.previewChip.visible = false;
    this.onHover(bet); return bet;
  }
  dropAt(clientX: number, clientY: number, accepting = true) {
    if (!this.dragging) return null;
    if (this.diagnosticsEnabled) this.dragDebug.drop++;
    const latest = this.previewBet, finalBet = this.hitAt(clientX, clientY, latest?.id ?? null);
    this.dragDebug.finalId = finalBet?.id ?? '—';
    this.dragDebug.reject = !accepting ? 'reception/UI' : !latest ? 'no preview' : !finalBet ? 'outside' : finalBet.id !== latest.id ? 'id mismatch' : '—';
    const accepted = accepting && latest && finalBet?.id === latest.id ? latest : null;
    this.dragging = false; this.previewBet = null; this.onHover(null);
    if (accepted) { this.activeBet = accepted; this.onSelect(accepted); }
    this.updateHighlight(this.activeBet); this.previewChip.visible = false; return accepted;
  }
  cancelDrag() { if (!this.dragging) return; if (this.diagnosticsEnabled) this.dragDebug.cancel++; this.dragging = false; this.previewBet = null; this.onHover(null); this.updateHighlight(this.activeBet); this.previewChip.visible = false; }
  getDebugDiagnostics() { const bet = this.lastResolvedBet; return { point: this.lastPoint, clientPoint: this.lastClientPoint, candidates: this.lastCandidates, bet, anchorDistance: this.lastAnchorDistance, resolveMicros: this.resolveMicros, stackCount: bet ? (this.committedCounts.get(bet.id) ?? 0) : 0 }; }
  setDebugOverlay(enabled: boolean) { this.debugOverlay = enabled; this.debugPlane.visible = enabled; if (enabled) { drawBoardDebugOverlay(this.debugCanvas); this.debugTexture.needsUpdate = true; } }
  getDebugOverlay() { return this.debugOverlay; }

  private handlePointerMove = (event: PointerEvent) => {
    const bet = this.hitAt(event.clientX, event.clientY); if (sameBet(this.hoveredBet, bet)) return;
    this.hoveredBet = bet; this.onHover(bet); this.updateHighlight(bet ?? this.activeBet); this.canvas.style.cursor = bet ? 'crosshair' : 'default';
  };
  private handlePointerLeave = () => { this.hoveredBet = null; this.onHover(null); this.updateHighlight(this.activeBet); this.canvas.style.cursor = 'default'; };
  private handlePointerDown = (event: PointerEvent) => {
    const bet = this.hitAt(event.clientX, event.clientY); this.activeBet = bet; this.onSelect(bet); this.updateHighlight(bet); this.previewChip.visible = false;
  };
  private placePreview(bet: RouletteBet) {
    this.previewChip.position.set(0, this.boardPlane.position.y + (this.committedCounts.get(bet.id) ?? 0) * CHIP_THICKNESS_M, 0);
    this.chipFactory.replaceStack(this.previewChip, [{ id: 'board-selection-chip', owner: this.previewOwner, location: `board-preview-${bet.id}` }], boardX(bet), boardZ(bet)); this.previewChip.visible = true;
  }
  private hitAt(clientX: number, clientY: number, previousId?: string | null): RouletteBet | null {
    if (this.diagnosticsEnabled) this.lastClientPoint = { x: clientX, y: clientY };
    const rect = this.canvas.getBoundingClientRect(); if (!rect.width || !rect.height) return null;
    this.pointer.set((clientX - rect.left) / rect.width * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.root.updateMatrixWorld(true); this.setPickRay(this.raycaster, this.pointer);
    const hit = this.raycaster.intersectObject(this.boardPlane, false)[0];
    if (!hit) { this.lastPoint = null; this.lastCandidates = []; this.lastResolvedBet = null; this.lastAnchorDistance = 0; this.resolveMicros = 0; return null; }
    const local = this.boardPlane.worldToLocal(hit.point.clone());
    const point = boardTexturePointFromLocal(local);
    const start = this.diagnosticsEnabled ? performance.now() : 0, result = resolveBoardBet(point, previousId ?? this.hoveredBet?.id);
    if (this.diagnosticsEnabled) this.resolveMicros = (performance.now() - start) * 1000;
    this.lastPoint = point; this.lastCandidates = result.candidates; this.lastResolvedBet = result.bet;
    this.lastAnchorDistance = result.bet ? Math.hypot(point.x - result.bet.anchor.x, point.y - result.bet.anchor.y) : 0; return result.bet;
  }
  private updateHighlight(bet: RouletteBet | null) { drawBoardHighlight(this.overlayCanvas, bet); this.overlayTexture.needsUpdate = true; }
  dispose() {
    if (this.bound) { this.canvas.removeEventListener('pointermove', this.handlePointerMove); this.canvas.removeEventListener('pointerleave', this.handlePointerLeave); this.canvas.removeEventListener('pointerdown', this.handlePointerDown); }
    this.root.remove(this.boardPlane, this.previewChip, this.committedChips, this.debugPlane);
    this.boardPlane.geometry.dispose(); this.boardPlane.material.dispose(); (this.boardPlane.material.map as THREE.Texture | null)?.dispose();
    this.debugPlane.geometry.dispose(); this.debugPlane.material.dispose();
    const overlay = this.root.children.find((child) => child instanceof THREE.Mesh && child.material instanceof THREE.MeshBasicMaterial && child.material.map === this.overlayTexture) as THREE.Mesh | undefined;
    if (overlay) { this.root.remove(overlay); overlay.geometry.dispose(); const material = overlay.material; if (Array.isArray(material)) material.forEach((item) => item.dispose()); else material.dispose(); }
    this.overlayTexture.dispose(); this.debugTexture.dispose();
    if (this.ownsChipFactory) this.chipFactory.dispose();
  }
}
function makeCanvas() { const canvas = document.createElement('canvas'); canvas.width = BOARD_TEXTURE_SIZE.width; canvas.height = BOARD_TEXTURE_SIZE.height; return canvas; }
function makeTexture(canvas: HTMLCanvasElement) { const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8; return texture; }
function boardX(bet: RouletteBet) { return boardAnchorToLocal(bet.anchor).x; }
function boardZ(bet: RouletteBet) { return boardAnchorToLocal(bet.anchor).z; }
function sameBet(a: RouletteBet | null, b: RouletteBet | null) { return a === b || (!!a && !!b && a.id === b.id); }
