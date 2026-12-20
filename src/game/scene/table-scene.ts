import * as THREE from "three";
import { createChipVisualFactory } from "./chip-scene.ts";
import { createTrayChipLayout, disposeObjectTree, loadCasinoTable } from "./table-assets.ts";

type CameraMode = "oblique" | "overhead";

export class TableDemoScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private chipFactory = createChipVisualFactory();
  private resizeObserver = new ResizeObserver(() => this.resize());
  private frame = 0;
  private disposed = false;
  private mode: CameraMode = "oblique";

  constructor(private host: HTMLElement) {
    this.scene.background = new THREE.Color("#080907");
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.01, 20);
    this.setCamera("oblique");
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.chipFactory.setRenderer(this.renderer);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(this.renderer.domElement);
    this.lighting();
    void this.loadTableModel();
    this.buildTrays();
    this.resize();
    this.resizeObserver.observe(host);
    this.frame = requestAnimationFrame(this.animate);
  }

  setCamera(mode: CameraMode) {
    this.mode = mode;
    if (mode === "overhead") {
      this.camera.up.set(0, 0, -1);
      this.camera.position.set(0, 3.5, 0.01);
      this.camera.lookAt(0, 0, 0);
    } else {
      this.camera.up.set(0, 1, 0);
      this.camera.position.set(-2.4, 2.05, 2.45);
      this.camera.lookAt(0, -0.08, 0);
    }
  }

  get cameraMode() {
    return this.mode;
  }

  captureImage() {
    this.renderer.render(this.scene, this.camera);
    this.renderer.domElement.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob),
          link = document.createElement("a");
        link.href = url;
        link.download = "roulette-table.jpg";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      "image/jpeg",
      0.94,
    );
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.traverseDispose(this.scene);
    this.chipFactory.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private lighting() {
    this.scene.add(new THREE.HemisphereLight(0xf0e5ce, 0x16100b, 1.05));
    const key = new THREE.DirectionalLight(0xffdfaa, 2.4);
    key.position.set(-2.6, 3.5, 1.8);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0001;
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0x9fae9e, 0.75);
    fill.position.set(2.5, 2.2, -2);
    this.scene.add(fill);
    const glint = new THREE.PointLight(0xd28a43, 8, 2.8);
    glint.position.set(-1.1, 0.5, 0.45);
    this.scene.add(glint);
  }

  private async loadTableModel() {
    try {
      const model = await loadCasinoTable();
      if (this.disposed) {
        disposeObjectTree(model);
        return;
      }
      this.scene.add(model);
    } catch (error) {
      if (!this.disposed) console.error("Casino table model failed to load", error);
    }
  }

  private buildTrays() {
    this.scene.add(createTrayChipLayout(this.chipFactory));
  }

  private traverseDispose(object: THREE.Object3D) {
    object.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.userData.sharedChipAsset) return;
      if (mesh.geometry && mesh.geometry !== undefined) mesh.geometry.dispose();
      const materials = mesh.material
        ? Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material]
        : [];
      materials.forEach((material) => {
        const mat = material as THREE.MeshStandardMaterial;
        if (mat.map && (mat.map as THREE.Texture).image instanceof HTMLCanvasElement)
          mat.map.dispose();
        material.dispose();
      });
    });
  }

  private animate = () => {
    if (this.disposed) return;
    this.renderer.render(this.scene, this.camera);
    this.frame = requestAnimationFrame(this.animate);
  };
  private resize() {
    const w = this.host.clientWidth || 1,
      h = this.host.clientHeight || 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }
}
