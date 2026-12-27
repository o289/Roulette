import * as THREE from "three";
import { NOBLE_TILE_THICKNESS, NOBLE_TILE_WIDTH } from "./noble-artwork.ts";
import { type NobleFace } from "../../../shared/games/splender-roulette/noble-face.ts";
import type { NobleVisuals } from "./noble-visual.ts";

const SLOT_PITCH = NOBLE_TILE_WIDTH + 0.013;

export class NobleDemoScene {
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-0.24, 0.24, 0.12, -0.12, 0.01, 3);
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private observer = new ResizeObserver(() => this.resize());
  private pickRay = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private board = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.MeshStandardMaterial({ color: "#181514", roughness: 0.52 }),
  );
  private borderGeometry = new THREE.BufferGeometry();
  private border = new THREE.LineBasicMaterial({ color: "#a8834f" });
  private highlight = new THREE.LineBasicMaterial({ color: "#ffe0a5" });
  private frames = new THREE.Group();
  private tiles = new THREE.Group();
  private assets: Awaited<ReturnType<NobleVisuals["createTile"]>>[] = [];
  private currentId: string | null = null;
  private top = true;
  private back = false;
  private disposed = false;
  private revision = 0;
  private frame = 0;

  constructor(
    private host: HTMLElement,
    private visuals: NobleVisuals,
  ) {
    this.scene.background = new THREE.Color("#171211");
    this.scene.add(new THREE.HemisphereLight("#ffe5c1", "#29213b", 2.45));
    const light = new THREE.DirectionalLight("#ffe2b9", 1.4);
    light.position.set(-0.4, 1, 0.9);
    this.scene.add(light, this.board, this.frames, this.tiles);
    this.board.rotation.x = -Math.PI / 2;
    this.board.position.y = -0.001;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.domElement.setAttribute("aria-label", "配置枠に並ぶ7枚の貴族タイル");
    host.appendChild(this.renderer.domElement);

    const half = NOBLE_TILE_WIDTH / 2 + 0.0035;
    this.borderGeometry.setFromPoints([
      new THREE.Vector3(-half, 0, -half),
      new THREE.Vector3(half, 0, -half),
      new THREE.Vector3(half, 0, half),
      new THREE.Vector3(-half, 0, half),
    ]);
    this.observer.observe(host);
    this.resize();
  }

  async show(data: readonly NobleFace[]) {
    const revision = ++this.revision;
    const next: typeof this.assets = [];
    const results = await Promise.allSettled(data.map((tile) => this.visuals.createTile(tile)));
    for (const result of results) {
      if (result.status === "fulfilled") next.push(result.value);
    }
    if (this.disposed || revision !== this.revision || next.length !== results.length) {
      next.forEach((asset) => asset.dispose());
      if (!this.disposed && revision === this.revision)
        throw new Error("Noble tile artwork unavailable");
      return;
    }
    this.assets.forEach((asset) => asset.dispose());
    this.assets = next;
    this.tiles.clear();
    this.frames.clear();
    next.forEach(({ object }, index) => {
      const x = (index - (next.length - 1) / 2) * SLOT_PITCH;
      object.position.x = x;
      this.tiles.add(object);
      const frame = new THREE.LineLoop(this.borderGeometry, this.border);
      frame.position.set(x, 0, 0);
      frame.userData.nobleId = object.userData.nobleId;
      this.frames.add(frame);
    });
    this.setBack(this.back);
    this.select(this.currentId);
  }

  select(id: string | null) {
    this.currentId = id;
    this.frames.children.forEach((node) => {
      if (!(node instanceof THREE.LineLoop)) return;
      node.material = node.userData.nobleId === id ? this.highlight : this.border;
      node.position.y = node.userData.nobleId === id ? 0.0009 : 0;
    });
    this.draw();
  }

  setTop(top: boolean) {
    this.top = top;
    this.resize();
  }

  setBack(back: boolean) {
    this.back = back;
    for (const { object } of this.assets) {
      object.rotation.x = back ? Math.PI : 0;
      object.position.y = back ? NOBLE_TILE_THICKNESS : 0;
    }
    this.draw();
  }

  pick(clientX: number, clientY: number): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    this.pointer.set(
      ((clientX - rect.left) * 2) / rect.width - 1,
      1 - ((clientY - rect.top) * 2) / rect.height,
    );
    this.camera.updateMatrixWorld();
    this.tiles.updateMatrixWorld(true);
    this.pickRay.setFromCamera(this.pointer, this.camera);
    let hit: THREE.Object3D | null =
      this.pickRay.intersectObjects(this.tiles.children, true)[0]?.object ?? null;
    while (hit && hit !== this.tiles) {
      if (typeof hit.userData.nobleId === "string") return hit.userData.nobleId;
      hit = hit.parent;
    }
    return null;
  }

  private resize() {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    const aspect = width / height;
    const halfHeight = Math.max(0.108, (SLOT_PITCH * 7 + 0.025) / aspect) / 2;
    this.camera.left = -halfHeight * aspect;
    this.camera.right = halfHeight * aspect;
    this.camera.top = halfHeight;
    this.camera.bottom = -halfHeight;
    this.camera.position.set(0, 0.38, this.top ? 0 : 0.24);
    this.camera.up.set(0, this.top ? 0 : 1, this.top ? -1 : 0);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.draw();
  }

  private draw() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderer.render(this.scene, this.camera);
    });
  }

  dispose() {
    this.disposed = true;
    this.observer.disconnect();
    cancelAnimationFrame(this.frame);
    this.assets.forEach((asset) => asset.dispose());
    this.visuals.dispose();
    this.borderGeometry.dispose();
    this.border.dispose();
    this.highlight.dispose();
    this.board.geometry.dispose();
    this.board.material.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
