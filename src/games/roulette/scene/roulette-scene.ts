import * as THREE from "three";
import { RouletteWheel } from "../../common/wheel/wheel-component.ts";
import type { SceneSnapshot } from "../../common/wheel/wheel-component.ts";
import { disposeMeshes } from "../../common/wheel/roulette-model.ts";
export type { SceneSnapshot } from "../../common/wheel/wheel-component.ts";
const DRAWING_PIXEL_BUDGET = 5_000_000;

export class RouletteScene {
  private renderer: THREE.WebGLRenderer;
  private environmentTarget: THREE.WebGLRenderTarget | null = null;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private wheel: RouletteWheel;
  private frame = 0;
  private previousFrameTime = 0;
  private cameraProgress = 1;
  private cameraMotionStarted = 0;
  private cameraFromPosition = new THREE.Vector3();
  private cameraTargetPosition = new THREE.Vector3();
  private cameraFromLook = new THREE.Vector3();
  private cameraTargetLook = new THREE.Vector3();
  private restoreCameraPosition = new THREE.Vector3();
  private restoreCameraLook = new THREE.Vector3();
  private cameraIsAtResult = false;
  private onSnapshot: (snapshot: SceneSnapshot) => void;
  private disposed = false;
  private profileStart = 0;
  private profileFrames = 0;
  private observer = new ResizeObserver(() => this.resize());
  private visibilityChanged = () => {
    this.previousFrameTime = performance.now();
  };

  constructor(
    private host: HTMLElement,
    onSnapshot: (snapshot: SceneSnapshot) => void,
    private readonly profile = false,
  ) {
    this.onSnapshot = onSnapshot;
    this.wheel = new RouletteWheel(onSnapshot);
    this.scene.background = new THREE.Color("#080b09");
    this.camera = new THREE.PerspectiveCamera(33, 1, 0.1, 40);
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.86;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(this.renderer.domElement);
    this.addLighting();
    this.addTable();
    this.scene.add(this.wheel.root);
    this.resize();
    this.observer.observe(host);
    document.addEventListener("visibilitychange", this.visibilityChanged);
    void this.initialize().catch((error: unknown) => {
      if (this.disposed) return;
      console.error(error);
      this.onSnapshot({
        state: "読込エラー",
        elapsed: 0,
        rotorSpeed: 0,
        ballSpeed: 0,
        result: null,
      });
    });
    this.previousFrameTime = performance.now();
    this.frame = requestAnimationFrame(this.animate);
  }

  private addLighting() {
    this.scene.add(new THREE.HemisphereLight(0xffead6, 0x101a16, 0.44));
    const key = new THREE.SpotLight(0xffdfb7, 17, 4, Math.PI / 3, 0.8, 1.55);
    key.position.set(-0.66, 1.26, 0.65);
    key.target.position.set(0, 0.07, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.65;
    key.shadow.camera.far = 2.4;
    key.shadow.bias = -0.00015;
    key.shadow.normalBias = 0.001;
    this.scene.add(key, key.target);
    const fill = new THREE.SpotLight(0xfff3e0, 8, 3, Math.PI / 3, 0.76, 1.6);
    fill.position.set(0.8, 1.16, -0.72);
    fill.target.position.set(0, 0.1, 0);
    this.scene.add(fill, fill.target);
  }

  private addTable() {
    const felt = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshStandardMaterial({ color: 0x06140e, roughness: 0.92, metalness: 0.01 }),
    );
    felt.rotation.x = -Math.PI / 2;
    felt.position.y = -0.075;
    felt.receiveShadow = true;
    this.scene.add(felt);
  }

  private async initialize() {
    const environment = await this.wheel.initialize();
    if (this.disposed) {
      environment.dispose();
      return;
    }
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    try {
      this.environmentTarget = pmrem.fromEquirectangular(environment);
      this.scene.environment = this.environmentTarget.texture;
      this.scene.environmentIntensity = 0.78;
    } finally {
      environment.dispose();
      pmrem.dispose();
    }
  }

  spin() {
    this.wheel.spin();
  }

  reset() {
    this.wheel.reset();
  }

  focusWinningPocket() {
    if (!this.cameraIsAtResult) {
      this.restoreCameraPosition.copy(this.camera.position);
      this.restoreCameraLook.copy(
        this.camera
          .getWorldDirection(new THREE.Vector3())
          .multiplyScalar(2)
          .add(this.camera.position),
      );
    }
    const ball = this.wheel.resultBallWorldPosition(new THREE.Vector3());
    this.cameraIsAtResult = true;
    this.moveCameraTo(ball.clone().add(new THREE.Vector3(0.34, 0.46, 0.8)), ball);
  }

  restoreCameraFocus() {
    if (!this.cameraIsAtResult) return;
    this.cameraIsAtResult = false;
    this.moveCameraTo(this.restoreCameraPosition, this.restoreCameraLook);
  }

  private moveCameraTo(position: THREE.Vector3, look: THREE.Vector3) {
    this.cameraFromPosition.copy(this.camera.position);
    this.cameraFromLook.copy(
      this.camera
        .getWorldDirection(new THREE.Vector3())
        .multiplyScalar(2)
        .add(this.camera.position),
    );
    this.cameraTargetPosition.copy(position);
    this.cameraTargetLook.copy(look);
    this.cameraMotionStarted = performance.now();
    this.cameraProgress = 0;
  }

  captureImage() {
    this.renderer.render(this.scene, this.camera);
    this.renderer.domElement.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob),
          link = document.createElement("a");
        link.href = url;
        link.download = "roulette-wheel.jpg";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      "image/jpeg",
      0.94,
    );
  }

  private animate = (timestamp: number) => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.animate);
    // 表示中の経過時間をすべて保持する。WheelPhysicsが固定の480Hz刻みに分割する。
    const dt = Math.max((timestamp - this.previousFrameTime) / 1000, 0);
    this.previousFrameTime = timestamp;
    this.wheel.advance(dt);
    if (this.cameraProgress < 1) {
      this.cameraProgress = Math.min(1, (timestamp - this.cameraMotionStarted) / 450);
      const t = this.cameraProgress * this.cameraProgress * (3 - 2 * this.cameraProgress);
      this.camera.position.lerpVectors(this.cameraFromPosition, this.cameraTargetPosition, t);
      this.camera.lookAt(this.cameraFromLook.clone().lerp(this.cameraTargetLook, t));
    }
    this.renderer.render(this.scene, this.camera);
    if (this.profile) this.measureRendering(timestamp);
  };

  private measureRendering(timestamp: number) {
    if (!this.profileStart) {
      this.profileStart = timestamp;
      return;
    }
    this.profileFrames++;
    const elapsed = timestamp - this.profileStart;
    if (elapsed < 2000) return;
    const fps = ((this.profileFrames * 1000) / elapsed).toFixed(1);
    const { calls, triangles } = this.renderer.info.render;
    const { width, height } = this.renderer.domElement;
    this.host.setAttribute(
      "aria-label",
      `3Dルーレット · ${fps} FPS · ${calls} calls · ${triangles} triangles · ${width} × ${height}`,
    );
    this.profileStart = timestamp;
    this.profileFrames = 0;
  }

  private resize() {
    const width = this.host.clientWidth || 1,
      height = this.host.clientHeight || 1;
    this.camera.aspect = width / height;
    const distance = Math.max(1, 1.28 / this.camera.aspect);
    if (!this.cameraIsAtResult && this.cameraProgress >= 1) {
      this.camera.position.set(0.21 * distance, 1.33 * distance, 1.03 * distance);
      this.camera.lookAt(0, 0.055, 0);
    }
    this.camera.updateProjectionMatrix();
    // Retina画面では鮮明さを保ちつつ、大きな表示領域での処理負荷を抑える。
    const pixelRatio = Math.max(
      1,
      Math.min(devicePixelRatio, 2, Math.sqrt(DRAWING_PIXEL_BUDGET / (width * height))),
    );
    if (pixelRatio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    document.removeEventListener("visibilitychange", this.visibilityChanged);
    this.wheel.dispose();
    this.wheel.root.removeFromParent();
    disposeMeshes(this.scene);
    this.environmentTarget?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
