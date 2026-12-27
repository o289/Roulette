import * as THREE from "three";
import { CARD_LEVELS, type CardFace } from "../../../shared/games/splender-roulette/card-face.ts";
import { CARD_THICKNESS, type CardVisuals } from "./card-visual.ts";

export type CardDemoView = "front" | "back" | "deck";
const LEVEL_SPACING = 0.087;

export class CardDemoScene {
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-0.2, 0.2, 0.11, -0.11, 0.01, 10);
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private hostObserver = new ResizeObserver(() => this.resize());
  private table = new THREE.Mesh(
    new THREE.PlaneGeometry(3, 3),
    new THREE.MeshStandardMaterial({ color: "#1c1512", roughness: 0.6 }),
  );
  private pieces: ReturnType<CardVisuals["back"]>[] = [];
  private revision = 0;
  private frame = 0;
  private disposed = false;
  private view: CardDemoView = "front";

  constructor(
    private host: HTMLElement,
    private visuals: CardVisuals,
  ) {
    this.scene.background = new THREE.Color("#1c1512");
    this.scene.add(new THREE.HemisphereLight("#ffdca9", "#241d24", 2.9));
    this.table.rotation.x = -Math.PI / 2;
    this.table.position.y = -0.001;
    this.scene.add(this.table);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.domElement.setAttribute("aria-label", "Lv1〜Lv3のサンプルカード");
    host.appendChild(this.renderer.domElement);
    this.hostObserver.observe(host);
    this.resize();
  }

  async show(samples: readonly CardFace[], view: CardDemoView) {
    const revision = ++this.revision;
    const pieces: typeof this.pieces = [];
    try {
      for (const level of CARD_LEVELS) {
        const x = (level - 2) * LEVEL_SPACING;
        if (view === "front") {
          const sample = samples.find((card) => card.level === level);
          if (!sample) continue;
          const face = await this.visuals.face(sample);
          face.object.position.x = x;
          pieces.push(face);
        } else {
          const piece = view === "deck" ? this.visuals.deck(level, 12) : this.visuals.back(level);
          piece.object.position.x = x;
          if (view === "back") {
            piece.object.rotation.x = Math.PI;
            piece.object.position.y = CARD_THICKNESS;
          }
          pieces.push(piece);
        }
      }
    } catch (error) {
      pieces.forEach((piece) => piece.dispose());
      throw error;
    }

    if (this.disposed || revision !== this.revision) {
      pieces.forEach((piece) => piece.dispose());
      return;
    }
    this.removePieces();
    this.pieces = pieces;
    this.scene.add(...pieces.map((piece) => piece.object));
    this.view = view;
    this.resize();
  }

  private removePieces() {
    for (const piece of this.pieces) {
      this.scene.remove(piece.object);
      piece.dispose();
    }
  }

  private resize() {
    const width = Math.max(this.host.clientWidth, 1);
    const height = Math.max(this.host.clientHeight, 1);
    const aspect = width / height;
    const halfHeight = Math.max(0.112, 0.27 / aspect) / 2;
    this.camera.left = -halfHeight * aspect;
    this.camera.right = halfHeight * aspect;
    this.camera.top = halfHeight;
    this.camera.bottom = -halfHeight;
    const deck = this.view === "deck";
    this.camera.position.set(0, deck ? 0.38 : 0.5, deck ? 0.48 : 0);
    this.camera.up.set(0, deck ? 1 : 0, deck ? 0 : -1);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderer.render(this.scene, this.camera);
    });
  }

  dispose() {
    this.disposed = true;
    this.hostObserver.disconnect();
    cancelAnimationFrame(this.frame);
    this.removePieces();
    this.table.geometry.dispose();
    this.table.material.dispose();
    this.visuals.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
