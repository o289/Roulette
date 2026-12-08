import * as THREE from 'three';
import { PMREMGenerator } from 'three';
import { TABLE_ANCHORS } from './table-model.ts';
import type { ChipOwner } from './chip-model.ts';
import { createChipVisualFactory } from './chip-scene.ts';
import { RouletteWheel, type SceneSnapshot } from './wheel-component.ts';
import { RouletteBoardComponent } from './board-component.ts';
import { createTrayChipLayout, disposeObjectTree, loadCasinoTable, trayTargets } from './table-assets.ts';
import { loadCasinoEnvironment, type CasinoEnvironmentAreas } from './casino-background.ts';
import type { PlacedBetChip } from './board-bets.ts';

export type TableFocus = 'table' | 'wheel' | 'board' | 'result' | 'background';
export class IntegratedTableScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(44, 1, .01, 30);
  readonly wheel: RouletteWheel;
  readonly board: RouletteBoardComponent;
  readonly chipFactory = createChipVisualFactory();
  readonly snapshot: { current: SceneSnapshot | null } = { current: null };
  private resizeObserver: ResizeObserver;
  private frame = 0;
  private disposed = false;
  private lastTime = performance.now();
  private focus: TableFocus = 'table';
  private focusBlend = 1;
  private focusStarted = performance.now();
  private targetPosition = new THREE.Vector3(0, 2.65, 3.15);
  private targetLook = new THREE.Vector3(0, 0, 0);
  private fromPosition = this.targetPosition.clone();
  private fromLook = this.targetLook.clone();
  private table: THREE.Group | null = null;
  private casino: CasinoEnvironmentAreas | null = null;
  private backgroundLight: THREE.PointLight | null = null;
  private tableKeyLight: THREE.DirectionalLight | null = null;
  private tableFillLight: THREE.DirectionalLight | null = null;
  private readonly backgroundFog = new THREE.FogExp2('#120a08', .04);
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
  private trayTargets: THREE.Mesh[] = [];
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private fps = 0;
  private fpsFrames = 0;
  private fpsStarted = performance.now();

  constructor(private host: HTMLElement, onSnapshot: (snapshot: SceneSnapshot) => void, private onHover?: (bet: import('./board-model.ts').RouletteBet | null) => void) {
    this.scene.background = new THREE.Color('#080907');
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = .92;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(this.renderer.domElement);
    this.camera.position.set(0, 2.65, 3.15); this.camera.lookAt(0, 0, 0);
    document.addEventListener('visibilitychange', this.handleVisibility);
    this.lighting();
    this.wheel = new RouletteWheel((snapshot) => { this.snapshot.current = snapshot; onSnapshot(snapshot); });
    this.wheel.root.position.set(TABLE_ANCHORS.wheel.x, .074, TABLE_ANCHORS.wheel.z); this.scene.add(this.wheel.root);
    this.board = new RouletteBoardComponent({ camera: this.camera, canvas: this.renderer.domElement, chipFactory: this.chipFactory, bindPointerHandlers: false, transparentOutsideMarkings: true, onHover: (bet) => this.onHover?.(bet), diagnosticsEnabled: import.meta.env.DEV && new URLSearchParams(location.search).get('debug') === '1' });
    this.board.root.position.set(TABLE_ANCHORS.board.x, 0, TABLE_ANCHORS.board.z); this.scene.add(this.board.root);
    void this.loadTable(); void this.loadWheelEnvironment(); this.buildTrays(); this.resize();
    void this.loadCasinoBackground();
    this.resizeObserver = new ResizeObserver(() => this.resize()); this.resizeObserver.observe(host);
    this.frame = requestAnimationFrame(this.animate);
  }

  setCameraFocus(focus: TableFocus) {
    this.camera.fov = focus === 'table' || focus === 'background' ? 44 : 38;
    this.camera.updateProjectionMatrix();
    this.fromPosition.copy(this.camera.position); this.fromLook.copy(this.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(2).add(this.camera.position));
    this.fromUp.copy(this.camera.up); this.focus = focus; this.focusBlend = 0; this.focusStarted = performance.now();
    const tanVertical = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const horizontalFov = 2 * Math.atan(tanVertical * this.camera.aspect);
    if (focus === 'result') {
      const ball = this.wheel.resultBallWorldPosition(new THREE.Vector3());
      this.targetLook.copy(ball);
      // A close, elevated angle puts the confirmed pocket and ball in the center of the reveal shot.
      this.targetPosition.copy(ball).add(new THREE.Vector3(.38, .62, .92));
      this.targetUp.set(0, 1, 0);
    } else if (focus === 'wheel') {
      this.targetPosition.set(-1.12, 1.72, 1.48); this.targetLook.set(-.79, .04, 0); this.targetUp.set(0, 1, 0);
    } else if (focus === 'background') {
      this.camera.fov = 58; this.camera.updateProjectionMatrix();
      this.targetPosition.set(0, 4.6, 7.4); this.targetLook.set(0, 1.0, -6.2); this.targetUp.set(0, 1, 0);
    } else if (focus === 'board') {
      const distance = Math.max(2.25, .82 / (2 * tanVertical), 1.68 / (2 * Math.tan(horizontalFov / 2)));
      this.targetPosition.set(.4, distance, .06); this.targetLook.set(.4, 0, .06); this.targetUp.set(0, 0, -1);
    } else {
      const distance = Math.max(3.5, 2.15 / (2 * tanVertical), 3.08 / (2 * Math.tan(horizontalFov / 2)));
      this.targetPosition.set(0, distance * .42, distance * .92); this.targetLook.set(0, .38, -.15); this.targetUp.set(0, 1, 0);
    }
  }
  setBets(bets: readonly PlacedBetChip[]) { this.board.setCommittedBets(bets); }
  setBoardDebug(enabled: boolean) { this.board.setDebugOverlay(enabled); }
  setBackgroundVisible(enabled: boolean) { this.backgroundVisible = enabled; if (this.casino) this.casino.root.visible = enabled; if (this.backgroundLight) this.backgroundLight.visible = enabled && this.backgroundLightsEnabled; }
  setVipVisible(enabled: boolean) { this.vipVisible = enabled; if (this.casino) this.casino.vip.visible = enabled; }
  setCasinoFloorVisible(enabled: boolean) { this.farVisible = enabled; if (this.casino) { this.casino.middle.visible = enabled; this.casino.far.visible = enabled; } }
  setBackgroundLighting(enabled: boolean, brightness = 1) {
    this.backgroundLightsEnabled = enabled; this.backgroundBrightness = brightness;
    if (this.backgroundLight) { this.backgroundLight.intensity = 1.6 * brightness; this.backgroundLight.visible = enabled && this.backgroundVisible; }
    this.casino?.root.traverse((object) => {
      const mesh = object as THREE.Mesh; if (!mesh.isMesh) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const standard = material as THREE.MeshStandardMaterial;
        standard.userData.casinoBaseEmissive ??= standard.emissiveIntensity;
        standard.emissiveIntensity = enabled ? standard.userData.casinoBaseEmissive * brightness : 0;
      }
    });
  }
  setTableLighting(brightness: number) { if (this.tableKeyLight) this.tableKeyLight.intensity = 2.4 * brightness; if (this.tableFillLight) this.tableFillLight.intensity = .75 * brightness; }
  setBackgroundFog(enabled: boolean, strength = .04) { this.backgroundFog.density = strength; this.scene.fog = enabled ? this.backgroundFog : null; }
  setBackgroundWireframe(enabled: boolean) { this.backgroundWireframe = enabled; this.casino?.root.traverse((object) => { const mesh = object as THREE.Mesh; if (!mesh.isMesh) return; for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) (material as THREE.MeshStandardMaterial).wireframe = enabled; }); }
  setPreviewOwner(owner: ChipOwner) { this.board.setPreviewOwner(owner); }
  beginBoardDrag(owner: ChipOwner) { this.board.beginDrag(owner); }
  previewBoardAt(x: number, y: number) { return this.board.previewAt(x, y); }
  dropBoardAt(x: number, y: number, accepting: boolean) { return this.board.dropAt(x, y, accepting); }
  cancelBoardDrag() { this.board.cancelDrag(); }
  spin() { this.wheel.spin(); }
  reset() { this.wheel.reset(); }
  async toggleFullscreen() { const target = this.host.closest('.integrated-demo') as HTMLElement | null; if (!target) return; if (document.fullscreenElement === target) await document.exitFullscreen(); else await target.requestFullscreen(); this.resize(); }
  captureImage() { this.renderer.render(this.scene, this.camera); this.renderer.domElement.toBlob((blob) => { if (!blob) return; const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = 'roulette-table-integrated.jpg'; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }, 'image/jpeg', .94); }
  getMetrics() { return { cssWidth: this.host.clientWidth, cssHeight: this.host.clientHeight, pixelWidth: this.renderer.domElement.width, pixelHeight: this.renderer.domElement.height, dpr: this.renderer.getPixelRatio(), calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, fps: this.fps }; }
  dispose() { this.disposed = true; document.removeEventListener('visibilitychange', this.handleVisibility); cancelAnimationFrame(this.frame); this.resizeObserver.disconnect(); this.board.dispose(); this.wheel.root.removeFromParent(); this.wheel.dispose(); this.chipFactory.dispose(); disposeObjectTree(this.scene); this.environmentTarget?.dispose(); this.renderer.dispose(); this.renderer.domElement.remove(); }

  private async loadWheelEnvironment() {
    try { const texture = await this.wheel.initialize(); if (this.disposed) { texture.dispose(); return; } const pmrem = new PMREMGenerator(this.renderer); try { this.environmentTarget = pmrem.fromEquirectangular(texture); this.scene.environment = this.environmentTarget.texture; } finally { texture.dispose(); pmrem.dispose(); } }
    catch (error) { if (!this.disposed) console.error('Integrated roulette wheel failed to load', error); }
  }
  private async loadTable() {
    try { const model = await loadCasinoTable(); if (this.disposed) { disposeObjectTree(model); return; } this.table = model; this.scene.add(this.table); }
    catch (error) { if (!this.disposed) console.error('Integrated casino table model failed to load', error); }
  }
  private async loadCasinoBackground() {
    try {
      const environment = await loadCasinoEnvironment();
      if (this.disposed) { disposeObjectTree(environment.root); return; }
      this.casino = environment;
      environment.root.visible = this.backgroundVisible;
      environment.vip.visible = this.vipVisible;
      environment.middle.visible = this.farVisible;
      environment.far.visible = this.farVisible;
      this.setBackgroundWireframe(this.backgroundWireframe);
      this.setBackgroundLighting(this.backgroundLightsEnabled, this.backgroundBrightness);
      if (this.backgroundLight) this.backgroundLight.visible = this.backgroundVisible && this.backgroundLightsEnabled;
      this.scene.add(environment.root);
    } catch (error) { if (!this.disposed) console.error('VIP casino background failed to load', error); }
  }
  private buildTrays() {
    this.trayTargets = trayTargets(); this.trayTargets.forEach((target) => this.scene.add(target));
    this.scene.add(createTrayChipLayout(this.chipFactory));
  }
  private lighting() {
    this.scene.add(new THREE.HemisphereLight(0xf0e5ce, 0x16100b, 1.05));
    const key = new THREE.DirectionalLight(0xffdfaa, 2.4); key.position.set(-2.6, 3.5, 1.8); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); this.tableKeyLight = key; this.scene.add(key);
    const fill = new THREE.DirectionalLight(0x9fae9e, .75); fill.position.set(2.5, 2.2, -2); this.tableFillLight = fill; this.scene.add(fill);
    const background = new THREE.PointLight(0xffb968, 1.6 * this.backgroundBrightness, 12, 2); background.position.set(0, 1.8, -3); background.visible = this.backgroundVisible && this.backgroundLightsEnabled; this.backgroundLight = background; this.scene.add(background);
  }
  private resize() { const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1; this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); const dpr = Math.min(devicePixelRatio, Math.sqrt(5_000_000 / (w * h))); this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false); this.setCameraFocus(this.focus); }
  private animate = (now = performance.now()) => {
    if (this.disposed) return;
    const dt = Math.max(0, (now - this.lastTime) / 1000); this.lastTime = now; this.wheel.advance(dt);
    if (this.focusBlend < 1) { this.focusBlend = Math.min(1, (now - this.focusStarted) / 450); const t = this.focusBlend * this.focusBlend * (3 - 2 * this.focusBlend); this.camera.position.lerpVectors(this.fromPosition, this.targetPosition, t); this.camera.up.lerpVectors(this.fromUp, this.targetUp, t).normalize(); this.camera.lookAt(this.fromLook.clone().lerp(this.targetLook, t)); }
    this.renderer.render(this.scene, this.camera); this.fpsFrames++; if (now - this.fpsStarted >= 500) { this.fps = Math.round(this.fpsFrames * 1000 / (now - this.fpsStarted)); this.fpsFrames = 0; this.fpsStarted = now; } this.frame = requestAnimationFrame(this.animate);
  };
  private handleVisibility = () => { this.lastTime = performance.now(); };

  pickTray(x: number, y: number) {
    const rect = this.renderer.domElement.getBoundingClientRect(); this.pointer.set((x - rect.left) / rect.width * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1); this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.trayTargets, false)[0]; return hit?.object.userData.kind === 'player' ? hit.object.userData.owner as ChipOwner : null;
  }
}
