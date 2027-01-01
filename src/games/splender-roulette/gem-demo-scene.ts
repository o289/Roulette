import * as THREE from "three";
import { GEM_CHIP_AMOUNT } from "../../../shared/games/common/state/roulette-settlement.ts";
import type { ChipDenomination } from "../../../shared/games/common/state/chip-model.ts";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RouletteBoardComponent } from "../common/board/board-component.ts";
import { BOARD_METERS, type RouletteBet } from "../../../shared/games/common/board/board-model.ts";
import {
  CHIP_DIAMETER_M,
  CHIP_THICKNESS_M,
} from "../../../shared/games/common/state/chip-model.ts";
import type { PlacedBetChip } from "../../../shared/games/common/state/board-bets.ts";
import { createGemBoardVisuals, type GemChipVisuals } from "./gem-chip.ts";
import {
  GEM_CHIP_ORDER,
  type GemChipKind,
} from "../../../shared/games/splender-roulette/gem-kinds.ts";

export type GemPlacedChip = PlacedBetChip & { kind: GemChipKind };

export class GemDemoScene {
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private camera = new THREE.OrthographicCamera(0.5, 0.5, 0.5, 0.5, 0.01, 20);
  private scene = new THREE.Scene();
  private gallery = new THREE.Group();
  private galleryStacks = new THREE.Group();
  private boardRoot = new THREE.Group();
  private board: RouletteBoardComponent;
  private environment: THREE.WebGLRenderTarget;
  private table = new THREE.Mesh(
    new THREE.PlaneGeometry(5, 5),
    new THREE.MeshStandardMaterial({ color: "#16110d", roughness: 0.68, metalness: 0.04 }),
  );
  private items = new Map<string, GemChipKind>();
  private dragging: GemChipKind = "emerald";
  private view: "gallery" | "board" = "gallery";
  private topView = false;
  private showStacks = false;
  private pendingFrame = 0;
  private observer = new ResizeObserver(() => this.resize());

  constructor(
    private host: HTMLElement,
    private visuals: GemChipVisuals,
    onHover: (bet: RouletteBet | null) => void,
    onSelect: (bet: RouletteBet | null) => void,
  ) {
    const { renderer, scene, boardRoot } = this;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.transmissionResolutionScale = 0.5;
    renderer.domElement.setAttribute("aria-label", "宝石チップとサンプルBET盤の3D表示");
    host.appendChild(renderer.domElement);

    const studio = new RoomEnvironment();
    const generator = new THREE.PMREMGenerator(renderer);
    this.environment = generator.fromScene(studio, 0.025);
    scene.environment = this.environment.texture;
    studio.dispose();
    generator.dispose();
    scene.background = new THREE.Color("#211d1b");
    this.table.rotation.x = -Math.PI / 2;
    this.table.position.y = -0.001;
    scene.add(this.table, this.gallery, this.galleryStacks, boardRoot);
    this.galleryStacks.visible = false;
    this.addLight("#fff1d8", 1.22, [-0.8, 1.25, 0.7]);
    this.addLight("#d5e3ff", 0.55, [0.9, 0.55, -0.7]);

    const pitch = CHIP_DIAMETER_M * 1.26;
    GEM_CHIP_ORDER.forEach((kind, index) => {
      const chip = visuals.createChip(kind);
      chip.position.x = (index - (GEM_CHIP_ORDER.length - 1) / 2) * pitch;
      this.gallery.add(chip);
      for (let layer = 0; layer < 4; layer++) {
        const stacked = visuals.createChip(kind);
        stacked.position.set(chip.position.x, layer * CHIP_THICKNESS_M, 0);
        this.galleryStacks.add(stacked);
      }
    });

    const factory = createGemBoardVisuals(
      visuals,
      (record) => this.items.get(record.id) ?? this.dragging,
    );
    this.board = new RouletteBoardComponent({
      camera: this.camera,
      canvas: renderer.domElement,
      root: boardRoot,
      chipFactory: factory,
      bindPointerHandlers: false,
      onHover,
      onSelect,
    });
    this.setView("gallery");
    this.observer.observe(host);
  }

  private addLight(color: string, intensity: number, position: [number, number, number]) {
    const light = new THREE.DirectionalLight(color, intensity);
    light.position.set(...position);
    this.scene.add(light);
  }

  setView(view: "gallery" | "board") {
    this.cancelDrag();
    this.view = view;
    this.setGalleryStacks(this.showStacks);
    this.boardRoot.visible = view === "board";
    this.resize();
  }

  setGalleryStacks(showStacks: boolean) {
    this.showStacks = showStacks;
    this.gallery.visible = this.view === "gallery" && !showStacks;
    this.galleryStacks.visible = this.view === "gallery" && showStacks;
    this.draw();
  }

  setTopView(topView: boolean) {
    this.topView = topView;
    this.resize();
  }

  setBets(items: readonly GemPlacedChip[]) {
    this.items = new Map(items.map(({ id, kind }) => [id, kind]));
    this.board.setCommittedBets(items);
    this.draw();
  }

  beginDrag(kind: GemChipKind) {
    this.dragging = kind;
    this.board.beginDrag("red", [GEM_CHIP_AMOUNT as ChipDenomination]);
  }

  previewAt(x: number, y: number) {
    const bet = this.board.previewAt(x, y);
    this.draw();
    return bet;
  }

  dropAt(x: number, y: number) {
    const bet = this.board.dropAt(x, y);
    this.draw();
    return bet;
  }

  pickAt(x: number, y: number) {
    const bet = this.board.hitAt(x, y);
    if (bet) this.board.tapAt(x, y, bet.id);
    this.draw();
    return bet;
  }

  cancelDrag() {
    this.board.cancelDrag();
    this.draw();
  }

  private resize() {
    const width = Math.max(this.host.clientWidth, 1);
    const height = Math.max(this.host.clientHeight, 1);
    const aspect = width / height;
    const gallery = this.view === "gallery";
    const minimumWidth = gallery ? CHIP_DIAMETER_M * 8.65 : BOARD_METERS.width * 1.08;
    const minimumHeight = gallery ? 0.083 : BOARD_METERS.height * 1.09;
    const halfHeight = Math.max(minimumHeight, minimumWidth / aspect) / 2;
    this.camera.left = -halfHeight * aspect;
    this.camera.right = halfHeight * aspect;
    this.camera.top = halfHeight;
    this.camera.bottom = -halfHeight;
    this.camera.position.set(0, this.topView ? 2 : 1.42, this.topView ? 0 : 1);
    this.camera.up.set(0, this.topView ? 0 : 1, this.topView ? -1 : 0);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.draw();
  }

  private draw() {
    if (this.pendingFrame) return;
    this.pendingFrame = requestAnimationFrame(() => {
      this.pendingFrame = 0;
      this.renderer.render(this.scene, this.camera);
    });
  }

  dispose() {
    this.observer.disconnect();
    cancelAnimationFrame(this.pendingFrame);
    this.board.dispose();
    this.visuals.dispose();
    this.table.geometry.dispose();
    this.table.material.dispose();
    this.environment.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
