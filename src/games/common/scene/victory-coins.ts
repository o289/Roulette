import * as THREE from "three";
import { MATCH_OUTCOME_MS } from "../../../../shared/round-timing.ts";

const BURST_COUNT = 20;
const RAIN_COUNT = 28;
const TOTAL = BURST_COUNT + RAIN_COUNT;
const SPARK_COUNT = 24;

export class VictoryCoins {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  private readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly sparkPositions = new Float32Array(SPARK_COUNT * 3);
  private readonly sparks = new THREE.Points(
    new THREE.BufferGeometry(),
    new THREE.PointsMaterial({
      color: 0xffdc91,
      size: 3.2,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.7,
    }),
  );
  private readonly matrix = new THREE.Matrix4();
  private readonly pose = new THREE.Object3D();
  private readonly start: number;
  private aspect = 0;

  constructor(
    elapsed: number,
    private readonly reduced: boolean,
    private readonly template: { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 },
  ) {
    this.start = performance.now() - elapsed;
    this.mesh = new THREE.InstancedMesh(
      template.geometry,
      new THREE.MeshStandardMaterial({
        color: 0xf9c158,
        metalness: 0.27,
        roughness: 0.36,
        emissive: 0x835416,
        emissiveIntensity: 0.33,
      }),
      TOTAL,
    );
    this.scene.background = new THREE.Color(0x171006);
    this.camera.position.z = 4;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.mesh, new THREE.HemisphereLight(0xffe1a1, 0x75440c, 2.2));
    const key = new THREE.DirectionalLight(0xffedbb, 3);
    key.position.set(-2, 1.5, 3);
    this.scene.add(key);
    this.sparks.geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(this.sparkPositions, 3).setUsage(THREE.DynamicDrawUsage),
    );
    this.sparks.frustumCulled = false;
    this.scene.add(this.sparks);
    for (let index = 0; index < TOTAL; index++) {
      this.mesh.setColorAt(index, new THREE.Color(index % 3 === 0 ? 0xffe3a3 : 0xc79234));
    }
  }

  render(renderer: THREE.WebGLRenderer, now: number, aspect: number) {
    const elapsed = Math.max(0, now - this.start);
    if (elapsed >= MATCH_OUTCOME_MS) return false;
    if (aspect !== this.aspect) {
      this.aspect = aspect;
      this.camera.left = -aspect;
      this.camera.right = aspect;
      this.camera.updateProjectionMatrix();
    }
    const time = this.reduced ? 1.75 : elapsed / 1000;
    let count = 0;
    for (let index = 0; index < TOTAL; index++) {
      const spread = ((index * 73) % 101) / 100;
      const angle = index * 2.399963;
      const size = 0.58 + spread * 0.5;
      const burst = index < BURST_COUNT;
      const age = time - (burst ? 0 : 0.7 + (index % 12) * 0.115);
      if (age < 0 || (burst && age > 1.7)) continue;
      const x = burst
        ? Math.cos(angle) * age * (0.7 + spread * 0.8) * aspect
        : (spread * 2 - 1) * aspect + 0.06 * Math.sin(age + angle);
      const y = burst
        ? Math.sin(angle) * age * 1.25 - 0.55 * age * age
        : 1.14 - ((age * (0.73 + spread * 0.78)) % 2.32);
      if (Math.abs(y) > 1.12) continue;
      this.pose.position.set(x, y, 0);
      this.pose.rotation.set(age * 3 + angle, angle, age * 2);
      this.pose.scale.setScalar(size * 2.7);
      this.pose.updateMatrix();
      this.mesh.setMatrixAt(
        count++,
        this.matrix.multiplyMatrices(this.pose.matrix, this.template.matrix),
      );
    }
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
    for (let index = 0; index < SPARK_COUNT; index++) {
      const angle = index * 2.399963;
      const distance = (time * (0.6 + (index % 5) * 0.07) + index * 0.11) % 1.8;
      this.sparkPositions[index * 3] = Math.cos(angle) * distance * aspect;
      this.sparkPositions[index * 3 + 1] = Math.sin(angle) * distance;
    }
    this.sparks.geometry.attributes.position.needsUpdate = true;
    renderer.render(this.scene, this.camera);
    return true;
  }

  dispose() {
    this.mesh.dispose();
    this.mesh.material.dispose();
    this.sparks.geometry.dispose();
    this.sparks.material.dispose();
  }
}

type CoinSource = {
  ready: Promise<unknown>;
  getCoinPrimitive(): { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 } | undefined;
};

/**
 * コイン素材の読み込みを待ってから、勝利のコイン演出(`VictoryCoins`)を作る。
 * ROULETTE と SPLENDER ROULETTE の舞台で共通に使う。戻り値の関数で、作る前の呼び出しを取り消せる。
 */
export function loadVictoryCoins(
  source: CoinSource,
  elapsed: number,
  isAlive: () => boolean,
  accept: (coins: VictoryCoins) => void,
) {
  let cancelled = false;
  const initiated = performance.now();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  void source.ready
    .then(() => {
      const template = source.getCoinPrimitive();
      if (template && !cancelled && isAlive()) {
        accept(new VictoryCoins(elapsed + performance.now() - initiated, reduced, template));
      }
    })
    .catch(() => {
      /* 結果オーバーレイはコイン素材に依存しない。 */
    });
  return () => {
    cancelled = true;
  };
}
