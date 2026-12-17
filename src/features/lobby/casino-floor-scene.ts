import * as THREE from 'three';
import { CASINO_GAMES, type CasinoGameId } from '../../../shared/casino-games.ts';

export type FloorCardBounds = { left: number; top: number; width: number; height: number };
export type FloorCardLayout = Record<CasinoGameId, FloorCardBounds>;

const FLOOR_WIDTH = 18;
const FLOOR_DEPTH = 14;
const ZONES = { x: 5.5, z: [-4, 0, 4] as const };
const GOLD = 0xc8a45f;
const carpetColors: Record<CasinoGameId, number> = {
  roulette: 0x3b1117, 'splender-roulette': 0x28151b, craps: 0x203125,
  blackjack: 0x152a26, baccarat: 0x22203b, poker: 0x38291a,
};

export class CasinoFloorScene {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-10, 10, 8, -8, .1, 80);
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  private readonly observer: ResizeObserver;
  private readonly zones = new Map<CasinoGameId, THREE.Group>();
  private frame = 0;
  private disposed = false;
  private width = 1;
  private height = 1;

  constructor(private readonly host: HTMLElement, private readonly onLayout?: (layout: FloorCardLayout) => void) {
    this.scene.background = new THREE.Color(0x100d0a);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.host.appendChild(this.renderer.domElement);
    this.camera.position.set(0, 22, 0.001);
    this.camera.up.set(0, 0, -1);
    this.camera.lookAt(0, 0, 0);
    this.scene.add(new THREE.HemisphereLight(0xffe3b3, 0x23140e, 2));
    const sun = new THREE.DirectionalLight(0xffd58a, 2.2);
    sun.position.set(-5, 12, 5);
    this.scene.add(sun);
    this.buildFloor();
    this.buildZones();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.host);
    this.resize();
  }

  private buildFloor() {
    this.addBox(this.scene, [0, -.12, 0], [FLOOR_WIDTH, .2, FLOOR_DEPTH], 0x17130f, false);
    this.addBox(this.scene, [0, 0, 0], [2.45, .035, FLOOR_DEPTH - .35], 0x30251c, false);
    for (const x of [-1.32, 1.32]) this.addBox(this.scene, [x, .025, 0], [.035, .025, FLOOR_DEPTH - .45], GOLD, false);
    for (const z of [-6.65, 6.65]) this.addBox(this.scene, [0, .02, z], [FLOOR_WIDTH - .35, .035, .035], GOLD, false);
    for (const x of [-8.55, 8.55]) this.addBox(this.scene, [x, .02, 0], [.035, .035, FLOOR_DEPTH - .35], GOLD, false);
  }

  private buildZones() {
    for (const game of CASINO_GAMES) {
      const group = new THREE.Group();
      const x = game.placement.side === 'left' ? -ZONES.x : ZONES.x;
      const z = ZONES.z[game.placement.order];
      group.position.set(x, 0, z);
      this.addBox(group, [0, .03, 0], [5.4, .06, 3.65], carpetColors[game.id], false);
      this.addBox(group, [0, .067, -1.79], [5.4, .035, .045], GOLD, false);
      this.addBox(group, [0, .067, 1.79], [5.4, .035, .045], GOLD, false);
      this.addBox(group, [-2.67, .067, 0], [.045, .035, 3.6], GOLD, false);
      this.addBox(group, [2.67, .067, 0], [.045, .035, 3.6], GOLD, false);
      this.buildTables(group, game.id);
      if (!game.enterable) this.buildRope(group);
      this.scene.add(group);
      this.zones.set(game.id, group);
    }
  }

  private buildTables(parent: THREE.Group, id: CasinoGameId) {
    for (const x of [-1.65, 0, 1.65]) {
      const table = new THREE.Group();
      table.position.set(x, .11, 0);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(.58, .64, .18, 12), new THREE.MeshStandardMaterial({ color: id === 'roulette' ? 0x1c4b38 : 0x30261a, roughness: .72 }));
      top.castShadow = false; top.receiveShadow = true; table.add(top);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(.16, .2, .48, 8), new THREE.MeshStandardMaterial({ color: 0x705329, metalness: .62, roughness: .35 }));
      foot.position.y = -.3; table.add(foot);
      parent.add(table);
    }
  }

  private buildRope(parent: THREE.Group) {
    const material = new THREE.MeshStandardMaterial({ color: GOLD, metalness: .7, roughness: .28 });
    for (const x of [-1.8, 0, 1.8]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(.055, .075, .72, 8), material);
      post.position.set(x, .43, 1.48); parent.add(post);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(.11, 8, 6), material);
      ball.position.set(x, .82, 1.48); parent.add(ball);
    }
    const ropeMaterial = new THREE.MeshStandardMaterial({ color: 0x6d1220, roughness: .9 });
    for (const x of [-.9, .9]) {
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, 1.05, 6), ropeMaterial);
      rope.rotation.z = Math.PI / 2; rope.position.set(x, .58, 1.48); parent.add(rope);
    }
  }

  private addBox(parent: THREE.Object3D, position: [number, number, number], size: [number, number, number], color: number, shadows = true) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshStandardMaterial({ color, roughness: .78, metalness: color === GOLD ? .6 : 0 }));
    mesh.position.set(...position); mesh.castShadow = shadows; mesh.receiveShadow = true; parent.add(mesh);
    return mesh;
  }

  private resize() {
    if (this.disposed) return;
    this.width = Math.max(1, this.host.clientWidth);
    this.height = Math.max(1, this.host.clientHeight);
    const aspect = this.width / this.height;
    const halfH = 7.6;
    this.camera.left = -halfH * aspect; this.camera.right = halfH * aspect;
    this.camera.top = halfH; this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height, false);
    this.render();
    this.publishLayout();
  }

  private publishLayout() {
    const result = {} as FloorCardLayout;
    for (const game of CASINO_GAMES) {
      const group = this.zones.get(game.id)!;
      const point = new THREE.Vector3(group.position.x, .08, group.position.z).project(this.camera);
      const x = (point.x * .5 + .5) * this.width;
      const y = (-point.y * .5 + .5) * this.height;
      const scale = Math.min(this.width / 18, this.height / 14);
      result[game.id] = { left: x - 2.4 * scale, top: y - .42 * scale, width: 4.8 * scale, height: .84 * scale };
    }
    this.onLayout?.(result);
  }

  setHovered(id?: CasinoGameId) {
    for (const [gameId, group] of this.zones) group.scale.setScalar(gameId === id ? 1.025 : 1);
    this.render(); this.publishLayout();
  }

  zoomTo(id?: CasinoGameId, duration = 550): Promise<void> {
    const start = performance.now();
    const fromZoom = this.camera.zoom;
    const fromX = this.camera.position.x;
    const fromZ = this.camera.position.z;
    const target = id ? this.zones.get(id)!.position : new THREE.Vector3(0, 0, 0);
    const toZoom = id ? 1.75 : 1;
    return new Promise((resolve) => {
      const tick = (now: number) => {
        if (this.disposed) { resolve(); return; }
        const t = Math.min(1, (now - start) / duration);
        const eased = t * t * (3 - 2 * t);
        this.camera.zoom = THREE.MathUtils.lerp(fromZoom, toZoom, eased);
        this.camera.position.x = THREE.MathUtils.lerp(fromX, id ? target.x : 0, eased);
        this.camera.position.z = THREE.MathUtils.lerp(fromZ, id ? target.z : 0, eased);
        this.camera.lookAt(this.camera.position.x, 0, this.camera.position.z);
        this.camera.updateProjectionMatrix(); this.render(); this.publishLayout();
        if (t < 1) this.frame = requestAnimationFrame(tick); else resolve();
      };
      this.frame = requestAnimationFrame(tick);
    });
  }

  private render() { if (!this.disposed) this.renderer.render(this.scene, this.camera); }

  dispose() {
    if (this.disposed) return;
    this.disposed = true; cancelAnimationFrame(this.frame); this.observer.disconnect();
    const geometries = new Set<THREE.BufferGeometry>(); const materials = new Set<THREE.Material>();
    this.scene.traverse((node) => { if (node instanceof THREE.Mesh) { geometries.add(node.geometry); for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material); } });
    geometries.forEach((geometry) => geometry.dispose()); materials.forEach((material) => material.dispose());
    this.renderer.dispose(); this.renderer.domElement.remove(); this.zones.clear();
  }
}
