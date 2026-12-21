import type { NpcRoster } from "../../../shared/game-modes/npc.ts";
import { JEWELRY_WHEEL_SCALE, type RouletteVariant } from "../../../shared/roulette.ts";
import * as THREE from "three";
import { VictoryCoins } from "./victory-coins.ts";
import { PMREMGenerator } from "three";
import { TABLE_ANCHORS } from "./table-model.ts";
import { tableCameraEase } from "./table-camera-ease.ts";
import type { ChipDenomination, ChipOwner } from "../state/chip-model.ts";
import { createChipVisualFactory } from "./chip-scene.ts";
import { RouletteWheel, type SceneSnapshot } from "../wheel/wheel-component.ts";
import { RouletteBoardComponent } from "../board/board-component.ts";
import { applyBoardPrint } from "../board/board-print.ts";
import { NpcBetMotion } from "./npc-bet-motion.ts";
import { ChipSettlementScene, type SettlementStage } from "./chip-settlement-scene.ts";
import { disposeObjectTree, loadCasinoTable, loadDealerTray } from "./table-assets.ts";
import { loadCasinoEnvironment, type CasinoEnvironmentAreas } from "./casino-background.ts";
import type { PlacedBetChip } from "../state/board-bets.ts";
import { type SettlementPlan, planSettlement } from "../state/roulette-settlement.ts";
import { DollyScene } from "./dolly-scene.ts";
import { ROULETTE_SELECTED_CHIPS, SelectedChipScene } from "./selected-chip-scene.ts";
import wheelGeometry from "../wheel/wheel-geometry.json" with { type: "json" };

const WHEEL_FRAME_FRACTION = 0.9;
const WHEEL_TRANSITION_MS = 1000;

export type TableFocus = "table" | "wheel" | "board" | "result" | "background";
export class IntegratedTableScene {
  readonly ready: Promise<void>;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(44, 1, 0.01, 30);
  private readonly wheelCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 30);
  private activeCamera: THREE.Camera = this.camera;
  readonly wheel: RouletteWheel;
  readonly board: RouletteBoardComponent;
  readonly chipFactory = createChipVisualFactory();
  readonly snapshot: { current: SceneSnapshot | null } = { current: null };
  private resizeObserver: ResizeObserver;
  private frame = 0;
  private disposed = false;
  private lastTime = performance.now();
  private focus: TableFocus = "table";
  private focusBlend = 1;
  private focusStarted = performance.now();
  private focusDuration = 450;
  private onFocusComplete?: () => void;
  private targetPosition = new THREE.Vector3(0, 2.65, 3.15);
  private targetLook = new THREE.Vector3(0, 0, 0);
  private fromPosition = this.targetPosition.clone();
  private fromLook = this.targetLook.clone();
  private currentLook = this.targetLook.clone();
  private projectionBlend = 0;
  private fromProjectionBlend = 0;
  private halfViewHeight = 0;
  private fromHalfViewHeight = 0;
  private wheelHalfViewHeight = 0;
  private readonly orthographicProjection = new THREE.Matrix4();
  private table: THREE.Group | null = null;
  private boardInk: THREE.CanvasTexture | null = null;
  private casino: CasinoEnvironmentAreas | null = null;
  private backgroundLight: THREE.PointLight | null = null;
  private tableKeyLight: THREE.DirectionalLight | null = null;
  private tableFillLight: THREE.DirectionalLight | null = null;
  private readonly backgroundFog = new THREE.FogExp2("#120a08", 0.04);
  private backgroundVisible = true;
  private vipVisible = true;
  private farVisible = true;
  private backgroundLightsEnabled = true;
  private backgroundBrightness = 1;
  private backgroundWireframe = false;
  private environmentTarget: THREE.WebGLRenderTarget | null = null;
  private cameraUp = new THREE.Vector3(0, 1, 0);
  private targetUp = this.cameraUp.clone();
  private fromUp = this.cameraUp.clone();
  private readonly selectedChips = new SelectedChipScene(this.chipFactory, ROULETTE_SELECTED_CHIPS);
  private readonly dolly = new DollyScene();
  private readonly settlement: ChipSettlementScene;
  private readonly npcBets: NpcBetMotion;
  private onSettlementStage: ((stage: SettlementStage) => void) | null = null;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private fps = 0;
  private victoryCoins?: VictoryCoins;
  private fpsFrames = 0;
  private fpsStarted = performance.now();

  constructor(
    private host: HTMLElement,
    onSnapshot: (snapshot: SceneSnapshot) => void,
    private onHover?: (bet: import("../board/board-model.ts").RouletteBet | null) => void,
    remoteWheel = false,
    readonly variant?: RouletteVariant,
  ) {
    this.scene.background = new THREE.Color("#080907");
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(this.renderer.domElement);
    this.camera.position.set(0, 2.65, 3.15);
    this.camera.lookAt(0, 0, 0);
    document.addEventListener("visibilitychange", this.handleVisibility);
    this.lighting();
    this.wheel = new RouletteWheel(
      (snapshot) => {
        this.snapshot.current = snapshot;
        onSnapshot(snapshot);
      },
      remoteWheel,
      variant,
    );
    this.wheel.root.position.set(TABLE_ANCHORS.wheel.x, 0.074, TABLE_ANCHORS.wheel.z);
    this.scene.add(this.wheel.root);
    this.board = new RouletteBoardComponent({
      camera: this.camera,
      setPickRay: this.setPickRay,
      canvas: this.renderer.domElement,
      chipFactory: this.chipFactory,
      bindPointerHandlers: false,
      printOnFelt: true,
      variant,
      onHover: (bet) => this.onHover?.(bet),
      diagnosticsEnabled: import.meta.env.DEV && !remoteWheel,
    });
    this.board.root.position.set(TABLE_ANCHORS.board.x, 0, TABLE_ANCHORS.board.z);
    this.scene.add(this.board.root);
    this.npcBets = new NpcBetMotion(
      this.chipFactory,
      () => this.board.boardPlane.position.y,
      (bets, hidden) => this.board.setCommittedBets(bets, hidden),
      variant,
    );
    this.scene.add(this.npcBets.motion.root);
    this.settlement = new ChipSettlementScene(
      this.chipFactory,
      {
        boardY: () => this.board.boardPlane.position.y + this.board.root.position.y,
        updateBoard: (items, hidden, payout) => this.board.setCommittedBets(items, hidden, payout),
        placeDolly: (at, clearance, onCoin, audio) =>
          this.dolly.place(at, clearance, onCoin, audio),
        removeDolly: (clearance) => this.dolly.remove(clearance),
        resetDolly: () => this.dolly.reset(),
        stage: (stage) => this.onSettlementStage?.(stage),
      },
      this.scene,
      variant,
    );
    this.scene.add(this.selectedChips.root, this.dolly.root);
    this.ready = Promise.all([this.loadTable(), this.loadWheelEnvironment()]).then(() => undefined);
    this.resize();
    void this.loadCasinoBackground();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.frame = requestAnimationFrame(this.animate);
  }

  setCameraFocus(focus: TableFocus, onComplete?: () => void) {
    if (this.focus === focus && (focus === "wheel" || onComplete)) {
      if (this.focusBlend === 1) onComplete?.();
      else if (onComplete) this.onFocusComplete = onComplete;
      return;
    }
    this.onFocusComplete = onComplete;
    this.transitionTo(focus);
  }

  private transitionTo(focus: TableFocus) {
    const changingProjection = focus === "wheel" || this.projectionBlend > 0;
    const startDistance = this.camera.position.distanceTo(this.currentLook);
    this.fromHalfViewHeight =
      this.projectionBlend > 0
        ? this.halfViewHeight
        : startDistance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.fromProjectionBlend = this.projectionBlend;
    this.focusDuration = changingProjection ? WHEEL_TRANSITION_MS : 450;
    this.camera.fov = focus === "table" || focus === "background" ? 44 : 38;
    this.fromPosition.copy(this.camera.position);
    this.fromLook.copy(this.currentLook);
    this.fromUp.copy(this.camera.up);
    this.focus = focus;
    this.focusBlend = 0;
    this.focusStarted = performance.now();
    const tanVertical = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const horizontalFov = 2 * Math.atan(tanVertical * this.camera.aspect);
    if (focus === "result") {
      const ball = this.wheel.resultBallWorldPosition(new THREE.Vector3());
      this.targetLook.copy(ball);
      // 少し高い近距離の視点から、確定したポケットとボールを発表画面の中央に映す。
      this.targetPosition.copy(ball).add(new THREE.Vector3(0.38, 0.62, 0.92));
      this.targetUp.set(0, 1, 0);
    } else if (focus === "wheel") {
      this.targetLook.copy(this.wheel.root.position);
      this.targetPosition.copy(this.targetLook).setY(1.72);
      this.targetUp.set(0, 0, -1);
    } else if (focus === "background") {
      this.camera.fov = 58;
      this.targetPosition.set(0, 4.6, 7.4);
      this.targetLook.set(0, 1.0, -6.2);
      this.targetUp.set(0, 1, 0);
    } else if (focus === "board") {
      const distance = Math.max(
        2.25,
        0.82 / (2 * tanVertical),
        1.68 / (2 * Math.tan(horizontalFov / 2)),
      );
      this.targetPosition.set(0.4, distance, 0.06);
      this.targetLook.set(0.4, 0, 0.06);
      this.targetUp.set(0, 0, -1);
    } else {
      const distance = Math.max(
        3.5,
        2.15 / (2 * tanVertical),
        3.08 / (2 * Math.tan(horizontalFov / 2)),
      );
      this.targetPosition.set(0, distance * 0.42, distance * 0.92);
      this.targetLook.set(0, 0.38, -0.15);
      this.targetUp.set(0, 1, 0);
    }
    if (!changingProjection) this.camera.updateProjectionMatrix();
  }

  private updateCamera(now: number) {
    if (this.focusBlend >= 1) return;
    this.focusBlend = THREE.MathUtils.clamp((now - this.focusStarted) / this.focusDuration, 0, 1);
    const t = tableCameraEase(this.focusBlend);
    this.camera.position.lerpVectors(this.fromPosition, this.targetPosition, t);
    this.camera.up.lerpVectors(this.fromUp, this.targetUp, t).normalize();
    this.currentLook.lerpVectors(this.fromLook, this.targetLook, t);
    this.camera.lookAt(this.currentLook);
    this.projectionBlend = THREE.MathUtils.lerp(
      this.fromProjectionBlend,
      this.focus === "wheel" ? 1 : 0,
      t,
    );
    this.activeCamera = this.camera;

    if (this.projectionBlend === 1 && this.focusBlend === 1) {
      this.halfViewHeight = this.wheelHalfViewHeight;
      this.wheelCamera.position.copy(this.camera.position);
      this.wheelCamera.quaternion.copy(this.camera.quaternion);
      this.activeCamera = this.wheelCamera;
      return;
    }
    if (this.projectionBlend === 0) {
      if (this.fromProjectionBlend > 0) this.camera.updateProjectionMatrix();
      return;
    }

    const targetHeight =
      this.focus === "wheel"
        ? this.wheelHalfViewHeight
        : this.targetPosition.distanceTo(this.targetLook) *
          Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.halfViewHeight = THREE.MathUtils.lerp(this.fromHalfViewHeight, targetHeight, t);
    const { near, far, aspect, coordinateSystem, projectionMatrix, projectionMatrixInverse } =
      this.camera;
    const distance = this.camera.position.distanceTo(this.currentLook);
    const halfNearHeight = (this.halfViewHeight * near) / distance;
    const halfNearWidth = halfNearHeight * aspect;
    // 切り替え前に注視点を通る面で両方の投影を合わせる。
    projectionMatrix.makePerspective(
      -halfNearWidth,
      halfNearWidth,
      halfNearHeight,
      -halfNearHeight,
      near,
      far,
      coordinateSystem,
    );
    projectionMatrix.multiplyScalar(1 / distance);
    const halfWidth = this.halfViewHeight * aspect;
    this.orthographicProjection.makeOrthographic(
      -halfWidth,
      halfWidth,
      this.halfViewHeight,
      -this.halfViewHeight,
      near,
      far,
      coordinateSystem,
    );
    const perspective = projectionMatrix.elements;
    const orthographic = this.orthographicProjection.elements;
    for (let i = 0; i < perspective.length; i++) {
      perspective[i] = THREE.MathUtils.lerp(perspective[i], orthographic[i], this.projectionBlend);
    }
    projectionMatrixInverse.copy(projectionMatrix).invert();
  }

  setBets(bets: readonly PlacedBetChip[], npcRound?: { id: number; roster: NpcRoster }) {
    this.npcBets.setBets(bets, npcRound);
  }
  setBetAvailability(owner: ChipOwner, bets: readonly PlacedBetChip[]) {
    this.board.setBetAvailability(owner, bets);
  }
  clearBetHighlight() {
    this.board.showPayoutHighlights([]);
  }
  setBoardDebug(enabled: boolean) {
    this.board.setDebugOverlay(enabled);
  }
  setBackgroundVisible(enabled: boolean) {
    this.backgroundVisible = enabled;
    if (this.casino) this.casino.root.visible = enabled;
    if (this.backgroundLight)
      this.backgroundLight.visible = enabled && this.backgroundLightsEnabled;
  }
  setVipVisible(enabled: boolean) {
    this.vipVisible = enabled;
    if (this.casino) this.casino.vip.visible = enabled;
  }
  setCasinoFloorVisible(enabled: boolean) {
    this.farVisible = enabled;
    if (this.casino) {
      this.casino.middle.visible = enabled;
      this.casino.far.visible = enabled;
    }
  }
  setBackgroundLighting(enabled: boolean, brightness = 1) {
    this.backgroundLightsEnabled = enabled;
    this.backgroundBrightness = brightness;
    if (this.backgroundLight) {
      this.backgroundLight.intensity = 1.6 * brightness;
      this.backgroundLight.visible = enabled && this.backgroundVisible;
    }
    this.casino?.root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const standard = material as THREE.MeshStandardMaterial;
        standard.userData.casinoBaseEmissive ??= standard.emissiveIntensity;
        standard.emissiveIntensity = enabled
          ? standard.userData.casinoBaseEmissive * brightness
          : 0;
      }
    });
  }
  setTableLighting(brightness: number) {
    if (this.tableKeyLight) this.tableKeyLight.intensity = 2.4 * brightness;
    if (this.tableFillLight) this.tableFillLight.intensity = 0.75 * brightness;
  }
  setBackgroundFog(enabled: boolean, strength = 0.04) {
    this.backgroundFog.density = strength;
    this.scene.fog = enabled ? this.backgroundFog : null;
  }
  setBackgroundWireframe(enabled: boolean) {
    this.backgroundWireframe = enabled;
    this.casino?.root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material])
        (material as THREE.MeshStandardMaterial).wireframe = enabled;
    });
  }
  beginSelectedChipDrag(x: number, y: number, owner: ChipOwner) {
    if (!this.pointRayAt(x, y) || !this.selectedChips.beginDrag(this.raycaster.ray)) return false;
    this.board.beginDrag(owner, undefined, false);
    return true;
  }
  showSelectedChips(
    owner: ChipOwner,
    selection: readonly ChipDenomination[],
    audio: AudioContext | null,
  ) {
    this.selectedChips.show(owner, selection, audio);
  }
  async settleChips(
    chips: readonly PlacedBetChip[],
    number: number,
    audio: AudioContext | null,
    stage: (stage: SettlementStage) => void,
    isolatedStock = false,
  ) {
    const plan = planSettlement(chips, number, this.variant);
    return (await this.playSettlement(chips, plan, number, audio, stage, isolatedStock))
      ? plan
      : null;
  }

  async playSettlement(
    chips: readonly PlacedBetChip[],
    plan: SettlementPlan,
    number: number,
    audio: AudioContext | null,
    stage: (stage: SettlementStage) => void,
    isolatedStock = false,
    signal?: AbortSignal,
  ) {
    this.npcBets.clear();
    this.clearBetHighlight();
    this.onSettlementStage = stage;
    try {
      return await this.settlement.run(chips, plan, number, audio, isolatedStock, signal);
    } finally {
      this.onSettlementStage = null;
    }
  }
  pickBoardBet(x: number, y: number) {
    return this.board.hitAt(x, y);
  }
  tapBoardAt(x: number, y: number, expectedId: string) {
    return this.board.tapAt(x, y, expectedId);
  }
  previewBoardAt(x: number, y: number, overUi: boolean) {
    if (this.pointRayAt(x, y)) this.selectedChips.move(this.raycaster.ray);
    return this.board.previewAt(overUi ? -10000 : x, overUi ? -10000 : y);
  }
  dropBoardAt(x: number, y: number, accepting: boolean) {
    this.previewBoardAt(x, y, !accepting);
    this.selectedChips.endDrag();
    return this.board.dropAt(x, y, accepting);
  }
  cancelBoardDrag() {
    this.selectedChips.endDrag();
    this.board.cancelDrag();
  }
  pickBetStack(x: number, y: number) {
    return this.board.pickCommittedStack(x, y);
  }
  prepareSpinAudio() {
    this.wheel.prepareAudio();
  }
  spin() {
    this.wheel.spin();
  }
  reset() {
    this.npcBets.setBets([]);
    this.dolly.reset();
    this.wheel.reset();
  }
  async toggleFullscreen() {
    const target = this.host.closest(".integrated-demo") as HTMLElement | null;
    if (!target) return;
    if (document.fullscreenElement === target) await document.exitFullscreen();
    else await target.requestFullscreen();
    this.resize();
  }
  captureImage() {
    this.renderer.render(this.scene, this.activeCamera);
    this.renderer.domElement.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob),
          link = document.createElement("a");
        link.href = url;
        link.download = "roulette-table-integrated.jpg";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      "image/jpeg",
      0.94,
    );
  }
  showVictoryCoins(elapsed: number) {
    this.clearVictoryCoins();
    let cancelled = false;
    const initiated = performance.now();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    void this.chipFactory.ready
      .then(() => {
        const template = this.chipFactory.getCoinPrimitive();
        if (template && !cancelled && !this.disposed) {
          this.victoryCoins = new VictoryCoins(
            elapsed + performance.now() - initiated,
            reduced,
            template,
          );
        }
      })
      .catch(() => {
        /* 結果オーバーレイはコイン素材に依存しない。 */
      });
    return () => {
      cancelled = true;
      this.clearVictoryCoins();
    };
  }

  private clearVictoryCoins() {
    this.victoryCoins?.dispose();
    this.victoryCoins = undefined;
  }

  getMetrics() {
    return {
      cssWidth: this.host.clientWidth,
      cssHeight: this.host.clientHeight,
      pixelWidth: this.renderer.domElement.width,
      pixelHeight: this.renderer.domElement.height,
      dpr: this.renderer.getPixelRatio(),
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      fps: this.fps,
    };
  }
  dispose() {
    this.disposed = true;
    this.clearVictoryCoins();
    document.removeEventListener("visibilitychange", this.handleVisibility);
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.npcBets.dispose();
    this.settlement.dispose();
    this.dolly.dispose();
    this.selectedChips.dispose();
    this.board.dispose();
    this.wheel.root.removeFromParent();
    this.wheel.dispose();
    this.chipFactory.dispose();
    disposeObjectTree(this.scene);
    this.boardInk?.dispose();
    this.environmentTarget?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private async loadWheelEnvironment() {
    const texture = await this.wheel.initialize();
    if (this.disposed) {
      texture.dispose();
      throw new Error("シーンが破棄されたため初期化を中止しました");
    }
    const pmrem = new PMREMGenerator(this.renderer);
    try {
      this.environmentTarget = pmrem.fromEquirectangular(texture);
      this.scene.environment = this.environmentTarget.texture;
    } finally {
      texture.dispose();
      pmrem.dispose();
    }
  }
  private async loadTable() {
    const model = await loadCasinoTable();
    if (this.disposed) {
      disposeObjectTree(model);
      throw new Error("シーンが破棄されたため初期化を中止しました");
    }
    this.table = model;
    this.scene.add(model);
    this.boardInk = applyBoardPrint(model, this.variant);
    const dealerTray = await loadDealerTray();
    if (this.disposed) {
      disposeObjectTree(dealerTray);
      throw new Error("シーンが破棄されたため初期化を中止しました");
    }
    this.table.traverse((object) => {
      if (object.name.startsWith("Dealer_Tray")) object.visible = false;
    });
    this.scene.add(dealerTray);
  }
  private async loadCasinoBackground() {
    try {
      const environment = await loadCasinoEnvironment();
      if (this.disposed) {
        disposeObjectTree(environment.root);
        return;
      }
      this.casino = environment;
      environment.root.visible = this.backgroundVisible;
      environment.vip.visible = this.vipVisible;
      environment.middle.visible = this.farVisible;
      environment.far.visible = this.farVisible;
      this.setBackgroundWireframe(this.backgroundWireframe);
      this.setBackgroundLighting(this.backgroundLightsEnabled, this.backgroundBrightness);
      if (this.backgroundLight)
        this.backgroundLight.visible = this.backgroundVisible && this.backgroundLightsEnabled;
      this.scene.add(environment.root);
    } catch (error) {
      if (!this.disposed) console.error("VIP casino background failed to load", error);
    }
  }
  private lighting() {
    this.scene.add(new THREE.HemisphereLight(0xf0e5ce, 0x16100b, 1.05));
    const key = new THREE.DirectionalLight(0xffdfaa, 2.4);
    key.position.set(-2.6, 3.5, 1.8);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    this.tableKeyLight = key;
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0x9fae9e, 0.75);
    fill.position.set(2.5, 2.2, -2);
    this.tableFillLight = fill;
    this.scene.add(fill);
    const background = new THREE.PointLight(0xffb968, 1.6 * this.backgroundBrightness, 12, 2);
    background.position.set(0, 1.8, -3);
    background.visible = this.backgroundVisible && this.backgroundLightsEnabled;
    this.backgroundLight = background;
    this.scene.add(background);
  }
  private resize() {
    const w = this.host.clientWidth || 1,
      h = this.host.clientHeight || 1;
    const aspect = (this.camera.aspect = w / h);
    const halfHeight =
      (wheelGeometry.outerRadius * (this.variant === "jewelry" ? JEWELRY_WHEEL_SCALE : 1)) /
      (WHEEL_FRAME_FRACTION * Math.min(1, aspect));
    this.wheelHalfViewHeight = halfHeight;
    if (this.activeCamera === this.wheelCamera) this.halfViewHeight = halfHeight;
    this.wheelCamera.left = -halfHeight * aspect;
    this.wheelCamera.right = halfHeight * aspect;
    this.wheelCamera.top = halfHeight;
    this.wheelCamera.bottom = -halfHeight;
    this.wheelCamera.updateProjectionMatrix();
    const dpr = Math.min(devicePixelRatio, Math.sqrt(5_000_000 / (w * h)));
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    if (this.focus !== "wheel" && this.projectionBlend === 0) this.transitionTo(this.focus);
  }
  private animate = (now = performance.now()) => {
    if (this.disposed) return;
    const dt = Math.max(0, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.wheel.advance(dt);
    this.updateCamera(now);
    this.settlement.update(now);
    this.npcBets.motion.update(now);
    this.dolly.update(now);
    this.selectedChips.update(now);
    if (this.focusBlend === 1 && this.onFocusComplete) {
      const complete = this.onFocusComplete;
      this.onFocusComplete = undefined;
      complete();
    }
    if (!this.victoryCoins?.render(this.renderer, now, this.camera.aspect)) {
      if (this.victoryCoins) this.clearVictoryCoins();
      this.renderer.render(this.scene, this.activeCamera);
    }
    this.fpsFrames++;
    if (now - this.fpsStarted >= 500) {
      this.fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsStarted));
      this.fpsFrames = 0;
      this.fpsStarted = now;
    }
    this.frame = requestAnimationFrame(this.animate);
  };
  private handleVisibility = () => {
    this.lastTime = performance.now();
  };

  private setPickRay = (raycaster: THREE.Raycaster, point: THREE.Vector2) => {
    const camera = this.activeCamera;
    camera.updateMatrixWorld(true);
    if (this.projectionBlend === 0 || camera === this.wheelCamera) {
      raycaster.setFromCamera(point, camera);
      return;
    }
    // 投影が切替途中でも、2点を逆投影して正しいレイを求める。
    const { origin, direction } = raycaster.ray;
    origin.set(point.x, point.y, -1).unproject(camera);
    direction.set(point.x, point.y, 1).unproject(camera).sub(origin).normalize();
    raycaster.camera = camera;
  };

  private pointRayAt(x: number, y: number) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    this.pointer.set(
      ((x - rect.left) / rect.width) * 2 - 1,
      -((y - rect.top) / rect.height) * 2 + 1,
    );
    this.setPickRay(this.raycaster, this.pointer);
    return true;
  }
}
