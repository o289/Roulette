import * as THREE from "three";
import { BOARD_METERS } from "../../../../shared/games/common/board/board-model.ts";
import type { RouletteBet } from "../../../../shared/games/common/board/board-model.ts";
import { RouletteBoardComponent } from "../../common/board/board-component.ts";
import { createChipVisualFactory } from "../../common/scene/chip-scene.ts";
import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import type { PlacedBetChip } from "../../../../shared/games/common/state/board-bets.ts";

type OnBetChange = (bet: RouletteBet | null) => void;

/** 単体デモ用の外枠。ボード描画、レイ判定、コイン配置はRouletteBoardComponentが担当する。 */
export class RouletteBoardScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private topView = false;
  private frame = 0;
  private disposed = false;
  private observer = new ResizeObserver(() => this.resize());
  private component: RouletteBoardComponent;
  private chipFactory = createChipVisualFactory();
  private fps = 0;
  private fpsFrames = 0;
  private fpsStarted = performance.now();

  constructor(
    private host: HTMLElement,
    onHover: OnBetChange,
    onSelect: OnBetChange,
  ) {
    this.scene.background = new THREE.Color("#070907");
    this.camera = new THREE.PerspectiveCamera(39, 1, 0.1, 20);
    this.camera.position.set(0.01, 1.73, 0.48);
    this.camera.lookAt(0, 0.01, 0);
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.chipFactory.setRenderer(this.renderer);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(this.renderer.domElement);
    this.addLighting();
    this.addTable();
    const boardRoot = new THREE.Group();
    boardRoot.position.y = 0.009;
    this.scene.add(boardRoot);
    this.component = new RouletteBoardComponent({
      camera: this.camera,
      canvas: this.renderer.domElement,
      root: boardRoot,
      chipFactory: this.chipFactory,
      diagnosticsEnabled: import.meta.env.DEV,
      onHover,
      onSelect,
    });
    this.resize();
    this.observer.observe(host);
    this.frame = requestAnimationFrame(this.animate);
  }

  private addLighting() {
    this.scene.add(new THREE.HemisphereLight(0xd4c49e, 0x07100b, 1.15));
    const key = new THREE.SpotLight(0xffd494, 50, 5, Math.PI / 3, 0.65, 1.2);
    key.position.set(-0.55, 1.8, 0.35);
    key.target.position.set(0, 0, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    this.scene.add(key, key.target);
    const fill = new THREE.SpotLight(0xc28a45, 22, 4, Math.PI / 2.4, 0.78, 1.4);
    fill.position.set(0.78, 1.05, -0.55);
    fill.target.position.set(0, 0, 0);
    this.scene.add(fill, fill.target);
  }
  private addTable() {
    const felt = new THREE.Mesh(
      new THREE.PlaneGeometry(3.35, 1.84),
      new THREE.MeshStandardMaterial({ color: 0x06271b, roughness: 0.96, metalness: 0.01 }),
    );
    felt.rotation.x = -Math.PI / 2;
    felt.position.y = -0.055;
    felt.receiveShadow = true;
    this.scene.add(felt);
    const underlay = new THREE.Mesh(
      new THREE.BoxGeometry(BOARD_METERS.width + 0.05, 0.045, BOARD_METERS.height + 0.05),
      new THREE.MeshStandardMaterial({ color: 0x24170e, roughness: 0.38, metalness: 0.24 }),
    );
    underlay.position.y = -0.014;
    underlay.castShadow = true;
    underlay.receiveShadow = true;
    this.scene.add(underlay);
    const edgeMaterial = new THREE.MeshStandardMaterial({
      color: 0xb78334,
      metalness: 0.78,
      roughness: 0.34,
    });
    for (const zSign of [-1, 1]) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(BOARD_METERS.width + 0.036, 0.004, 0.006),
        edgeMaterial,
      );
      strip.position.set(0, 0.0095, zSign * (BOARD_METERS.height / 2 + 0.021));
      this.scene.add(strip);
    }
  }
  captureImage() {
    this.renderer.render(this.scene, this.camera);
    this.renderer.domElement.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob),
          link = document.createElement("a");
        link.href = url;
        link.download = "bet-board.jpg";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      "image/jpeg",
      0.94,
    );
  }
  getDebugMetrics() {
    const rect = this.renderer.domElement.getBoundingClientRect(),
      size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    return {
      cssWidth: Math.round(rect.width),
      cssHeight: Math.round(rect.height),
      pixelWidth: size.x,
      pixelHeight: size.y,
      dpr: Number((size.x / Math.max(1, rect.width)).toFixed(2)),
    };
  }
  getDragDebug() {
    return this.component.getDragDebug();
  }
  setDebugOverlay(enabled: boolean) {
    this.component.setDebugOverlay(enabled);
  }
  getDebugDiagnostics() {
    return { ...this.component.getDebugDiagnostics(), fps: this.fps };
  }
  toggleTopView() {
    this.topView = !this.topView;
    this.resize();
    return this.topView;
  }
  async toggleFullscreen() {
    const target = (this.host.closest(".board-demo") as HTMLElement | null) ?? this.host;
    if (document.fullscreenElement === target) await document.exitFullscreen();
    else await target.requestFullscreen();
    this.resize();
  }
  setCommittedBets(items: readonly PlacedBetChip[]) {
    this.component.setCommittedBets(items);
  }
  setPreviewOwner(owner: ChipOwner) {
    this.component.setPreviewOwner(owner);
  }
  beginDrag(owner: ChipOwner) {
    this.component.beginDrag(owner);
  }
  previewAt(clientX: number, clientY: number) {
    return this.component.previewAt(clientX, clientY);
  }
  dropAt(clientX: number, clientY: number, accepting = true) {
    return this.component.dropAt(clientX, clientY, accepting);
  }
  cancelDrag() {
    this.component.cancelDrag();
  }

  private animate = () => {
    if (this.disposed) return;
    this.fpsFrames++;
    const now = performance.now();
    if (now - this.fpsStarted >= 1000) {
      this.fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsStarted));
      this.fpsFrames = 0;
      this.fpsStarted = now;
    }
    this.renderer.render(this.scene, this.camera);
    this.frame = requestAnimationFrame(this.animate);
  };
  private resize() {
    const width = this.host.clientWidth || 1,
      height = this.host.clientHeight || 1;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const aspect = width / height,
      halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const distance =
      Math.max(
        BOARD_METERS.width / (2 * Math.tan(halfFov) * aspect),
        BOARD_METERS.height / (2 * Math.tan(halfFov)),
      ) * 1.18;
    if (this.topView) {
      this.camera.up.set(0, 0, -1);
      this.camera.position.set(0, distance, 0.001);
      this.camera.lookAt(0, 0.009, 0);
    } else {
      this.camera.up.set(0, 1, 0);
      const direction = new THREE.Vector3(0.01, 1.72, 0.47).normalize();
      this.camera.position.copy(direction.multiplyScalar(Math.max(distance, 1.8)));
      this.camera.lookAt(0, 0.01, 0);
    }
    this.renderer.setSize(width, height, false);
  }
  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.component.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.chipFactory.dispose();
  }
}
