import * as THREE from "three";
import { createChipVisualFactory } from "../../common/scene/chip-scene.ts";
import {
  CHIP_DENOMINATIONS,
  CHIP_OWNERS,
  type ChipOwner,
  type ChipRecord,
} from "../../../../shared/games/common/state/chip-model.ts";

export type ChipBenchmarkMetrics = {
  fps: number;
  p95: number;
  drawCalls: number;
  triangles: number;
  dpr: number;
  width: number;
  height: number;
};
const OWNERS = Object.keys(CHIP_OWNERS) as ChipOwner[];

export class ChipBenchmarkScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 0.01, 2);
  private factory = createChipVisualFactory();
  private layout = this.factory.createLayout([]);
  private frame = 0;
  private disposed = false;
  private assetReady = false;
  private last = performance.now();
  private lastReport = 0;
  private samples: number[] = [];
  private observer = new ResizeObserver(() => this.resize());
  constructor(
    private host: HTMLElement,
    private report: (metrics: ChipBenchmarkMetrics) => void,
  ) {
    this.scene.background = new THREE.Color("#080907");
    this.camera.position.set(0.04, 0.62, 0.67);
    this.camera.lookAt(0, 0.02, 0);
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.factory.setRenderer(this.renderer);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    host.appendChild(this.renderer.domElement);
    this.scene.add(new THREE.HemisphereLight(0xf2ead9, 0x17251a, 1.8));
    const light = new THREE.DirectionalLight(0xffd08c, 2.5);
    light.position.set(-0.3, 0.7, 0.3);
    light.castShadow = true;
    this.scene.add(light);
    const felt = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 0.43),
      new THREE.MeshStandardMaterial({ color: 0x12351f, roughness: 1 }),
    );
    felt.rotation.x = -Math.PI / 2;
    this.scene.add(felt);
    this.scene.add(this.layout);
    this.resize();
    this.observer.observe(host);
    this.frame = requestAnimationFrame(this.animate);
    this.factory.ready.then((ready) => {
      if (!this.disposed) this.assetReady = ready;
    });
  }
  setCount(count: number) {
    const specs = [];
    const perStack = 10,
      cols = 10;
    for (let start = 0; start < count; start += perStack) {
      const chips: ChipRecord[] = Array.from(
        { length: Math.min(perStack, count - start) },
        (_, i) => ({
          id: `bench-${start + i}`,
          owner: OWNERS[(start + i) % OWNERS.length],
          denomination: CHIP_DENOMINATIONS[(start + i) % CHIP_DENOMINATIONS.length],
          location: "benchmark",
        }),
      );
      const column = Math.floor(start / perStack) % cols,
        row = Math.floor(start / perStack / cols);
      specs.push({ chips, x: (column - 4.5) * 0.046, z: (row - 4.5) * 0.046 });
    }
    this.factory.replaceLayout(this.layout, specs);
  }
  resetSamples() {
    this.samples = [];
  }
  private animate = () => {
    if (this.disposed) return;
    const now = performance.now(),
      dt = now - this.last;
    this.last = now;
    this.samples.push(dt);
    if (this.samples.length > 120) this.samples.shift();
    this.renderer.render(this.scene, this.camera);
    const info = this.renderer.info.render;
    if (this.assetReady && this.samples.length > 10 && now - this.lastReport > 250) {
      this.lastReport = now;
      const sorted = [...this.samples].sort((a, b) => a - b);
      this.report({
        fps: 1000 / (this.samples.reduce((a, b) => a + b, 0) / this.samples.length),
        p95: sorted[Math.floor(sorted.length * 0.95)] ?? dt,
        drawCalls: info.calls,
        triangles: info.triangles,
        dpr: this.renderer.getPixelRatio(),
        width: this.renderer.domElement.width,
        height: this.renderer.domElement.height,
      });
    }
    this.frame = requestAnimationFrame(this.animate);
  };
  private resize() {
    const w = this.host.clientWidth || 1,
      h = this.host.clientHeight || 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }
  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.factory.dispose();
  }
}
