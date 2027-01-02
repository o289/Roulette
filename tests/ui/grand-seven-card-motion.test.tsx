// @vitest-environment jsdom
import assert from "node:assert/strict";
import * as THREE from "three";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import { GRAND_SEVEN_FACES, type GrandSevenFace } from "../../shared/games/grand-seven/cards.ts";
import type { GrandSevenEvent } from "../../shared/games/grand-seven/events.ts";
import type { GrandSevenPublicState } from "../../shared/games/grand-seven/protocol.ts";
import { createGrandSevenCards } from "../../src/games/grand-seven/scene/card-visual.ts";
import { cardSlot, dealerSlot, pileSpot } from "../../src/games/grand-seven/scene/layout.ts";
import { GrandSevenTableScene } from "../../src/games/grand-seven/scene/table-scene.ts";
import { resetServerClock } from "../../src/network/server-clock.ts";
import { card, dealer, player, publicState, step } from "../helpers/grand-seven-state.ts";

// 3Dの描画と素材の読み込みだけを代わりにして、本番の卓と札の部品を動かし、
// 札の3Dの位置・向き・大きさ・絵を確かめる。札の形は、本物の `card.glb` を読む。

/** 最後に描いた場面と視点。 */
const drawn = vi.hoisted(() => ({}) as { scene?: unknown; camera?: unknown });

vi.mock("three", async (original) => {
  const three = await original<typeof import("three")>();
  return {
    ...three,
    WebGLRenderer: class {
      domElement = document.createElement("canvas");
      info = { render: { calls: 0, triangles: 0 } };
      setPixelRatio() {}
      setSize() {}
      render(scene: unknown, camera: unknown) {
        drawn.scene = scene;
        drawn.camera = camera;
      }
      dispose() {}
      forceContextLoss() {}
    },
    PMREMGenerator: class {
      fromScene = () => ({ texture: null, dispose() {} });
      dispose() {}
    },
    // 画像の代わりに、読んだ場所を名前にしたテクスチャを返す。
    TextureLoader: class {
      loadAsync = async (url: string) => Object.assign(new three.Texture(), { name: url });
    },
  };
});
vi.mock("three/addons/environments/RoomEnvironment.js", () => ({
  RoomEnvironment: class {
    traverse() {}
    dispose() {}
  },
}));
vi.mock("three/addons/loaders/GLTFLoader.js", async (original) => {
  const { GLTFLoader } = await original<typeof import("three/addons/loaders/GLTFLoader.js")>();
  const { Group } = await import("three");
  const { readFile } = await import("node:fs/promises");
  return {
    GLTFLoader: class {
      async loadAsync(url: string) {
        if (url !== "/grand-seven/card.glb") return { scene: new Group() };
        const file = await readFile(`${process.cwd()}/public${url}`);
        // テストの環境の ArrayBuffer に移す(移さないと、GLB と判定されない)。
        return new GLTFLoader().parseAsync(new Uint8Array(file).buffer, "");
      }
    },
  };
});
vi.mock("../../src/games/grand-seven/scene/room-scene.ts", async () => {
  const { Group } = await import("three");
  return { loadGrandSevenRoom: async () => new Group() };
});
vi.mock("../../src/games/common/scene/chip-scene.ts", async () => {
  const { Group } = await import("three");
  const nothing = () => {};
  return {
    createChipVisualFactory: () => ({
      ready: Promise.resolve(true),
      setRenderer: nothing,
      createLayout: () => new Group(),
      replaceLayout: nothing,
      releaseLayout: nothing,
      dispose: nothing,
    }),
  };
});

const START = 1_000_000;
const faceUrl = (name: string) => `/grand-seven/faces/${name}.webp`;
let frames: FrameRequestCallback[] = [];
let now = 0;
let scenes: GrandSevenTableScene[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  resetServerClock();
  frames = [];
  now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  scenes.forEach((scene) => scene.dispose());
  scenes = [];
  resetServerClock();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function redraw() {
  for (const callback of frames.splice(0)) callback(now);
}

/** `before` を並べて視点が落ち着いた後に、`after` の出来事を再生する。返すのは、その時刻への移動。 */
async function playCue(before: GrandSevenPublicState, after: GrandSevenPublicState) {
  // 前の卓を閉じて、時計を始めに戻す(1つのテストで2回再生する時)。
  scenes.splice(0).forEach((previous) => previous.dispose());
  frames = [];
  now = 0;
  const host = document.createElement("div");
  Object.defineProperties(host, { clientWidth: { value: 1280 }, clientHeight: { value: 720 } });
  const scene = new GrandSevenTableScene(host);
  scenes.push(scene);
  await scene.ready;
  scene.setView(before);
  now = 1_000;
  redraw();
  const resting = cardsOnTable();

  const startedAt = after.step!.startedAt;
  vi.setSystemTime(startedAt);
  scene.play(after, after.step!);
  return {
    resting,
    at(ms: number) {
      vi.setSystemTime(startedAt + ms);
      now = 1_000 + ms;
      redraw();
    },
  };
}

const isMesh = (node: THREE.Object3D): node is THREE.Mesh => node instanceof THREE.Mesh;
const mapName = (mesh: THREE.Mesh) => (mesh.material as THREE.MeshBasicMaterial).map?.name;
const centerY = (mesh: THREE.Mesh) => {
  mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox!.getCenter(new THREE.Vector3()).y;
};

/** 札1枚の、表の面と裏の面(形の上下で見分ける)。 */
function sidesOf(object: THREE.Object3D) {
  const painted = object.children.filter(isMesh).filter((mesh) => mapName(mesh));
  assert.equal(painted.length, 2, "札には、絵の付いた面が2つある");
  const [back, front] = painted.sort((a, b) => centerY(a) - centerY(b));
  return { front: front!, back: back! };
}

/** 描いた場面にある札(山は含めない)。 */
function cardsOnTable() {
  const found: { face: string; position: THREE.Vector3; object: THREE.Object3D }[] = [];
  (drawn.scene as THREE.Scene).traverse((node) => {
    const meshes = node.children.filter(isMesh);
    if (meshes.length !== 3 || meshes.some((mesh) => mesh instanceof THREE.InstancedMesh)) return;
    found.push({
      face: mapName(sidesOf(node).front)!,
      position: node.position.clone(),
      object: node,
    });
  });
  return found;
}

/** 表の絵が `face` の札の、今の位置・向き・大きさ。 */
function look(face: GrandSevenFace | "back") {
  const matches = cardsOnTable().filter((entry) => entry.face === faceUrl(face));
  assert.equal(matches.length, 1, `${face} の札は1枚`);
  const { object } = matches[0]!;
  const { front, back } = sidesOf(object);
  const camera = drawn.camera as THREE.PerspectiveCamera;
  const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(object.quaternion);
  front.geometry.computeBoundingBox();
  const size = front.geometry.boundingBox!.getSize(new THREE.Vector3());
  const distance = camera.position.distanceTo(object.position);
  return {
    object,
    position: object.position.clone(),
    quaternion: object.quaternion.clone(),
    scale: object.scale.x,
    /** 表の向きが、真上と、カメラの正面にどれだけ近いか(1 で一致、-1 で反対)。 */
    up: normal.y,
    toViewer: normal.dot(new THREE.Vector3(0, 0, 1).applyQuaternion(camera.quaternion)),
    frontDrawn: front.visible,
    backDrawn: back.visible,
    screen: object.position.clone().project(camera),
    /** 長い辺が、その距離で見える高さに占める割合。 */
    heightRatio:
      (Math.max(size.x, size.z) * object.scale.y) /
      (2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))),
  };
}

function near(actual: number, expected: number, what: string, tolerance = 1e-3) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${what}: ${expected} のはずが ${actual} だった`,
  );
}

function nearPoint(actual: THREE.Vector3, expected: THREE.Vector3Like, what: string) {
  near(actual.x, expected.x, `${what} (x)`);
  near(actual.y, expected.y, `${what} (y)`);
  near(actual.z, expected.z, `${what} (z)`);
}

/** 山の上の札の高さは、0.012 に、1枚 0.00192 の枚数ぶんを足したもの。 */
const onPile = (pile: "playerDeck" | "discard", count: number) =>
  new THREE.Vector3(pileSpot(pile).x, 0.012 + count * 0.00192, pileSpot(pile).z);
/** 山札は、12枚ぶんの山として見せる。 */
const overDeck = () => onPile("playerDeck", 12);

// 動きの1/3の時刻の進み(ゆるやかな加減速)と、その時の弧の高さ。
const P = 7 / 27;
const ARC = 0.1 * Math.sin(Math.PI * P);

const turnY = (angle: number) =>
  new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle);
const turnZ = (angle: number) =>
  new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle);
/** 中央の札の向き(表がカメラの正面)。 */
const facingCamera = () =>
  (drawn.camera as THREE.Camera).quaternion
    .clone()
    .multiply(
      new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(1, 0, 0),
        THREE.MathUtils.degToRad(90),
      ),
    );
/** 自分の席を見ている時の中央は、画面の真ん中で、カメラから 1.875。 */
const center = () => {
  const camera = drawn.camera as THREE.Camera;
  return new THREE.Vector3(0, 0, -1.875).applyQuaternion(camera.quaternion).add(camera.position);
};

/** `from` から `to` へ移る動きの、1/3の時刻の位置。 */
function arcPoint(from: THREE.Vector3Like, to: THREE.Vector3Like) {
  const point = new THREE.Vector3().copy(from).lerp(new THREE.Vector3().copy(to), P);
  point.y += ARC;
  return point;
}

function sameTurn(actual: THREE.Quaternion, expected: THREE.Quaternion, what: string) {
  const angle = actual.angleTo(expected);
  assert.ok(angle <= 1e-3, `${what}: 向きが ${angle} ラジアンずれている`);
}

/** 裏向きのまま、山札から中央へ向かう途中。 */
function leavingDeck(face: GrandSevenFace) {
  const moving = look(face);
  nearPoint(moving.position, arcPoint(overDeck(), center()), "中央へ向かう途中の位置");
  sameTurn(
    moving.quaternion,
    new THREE.Quaternion().slerp(facingCamera(), P).multiply(turnZ(Math.PI)),
    "中央へ向かう途中",
  );
  near(moving.scale, 1, "中央へ向かう途中の大きさ");
}

test("GRAND SEVENの引いたカードは、山札から裏向きで中央へ出て、表で大きく見え、置き場に表で着く", async () => {
  const drawnCard = card("c2", "n07");
  const held = card("c1", "n03");
  const event: GrandSevenEvent = {
    type: "draw",
    to: "red",
    source: "turn",
    card: drawnCard,
    result: "kept",
  };
  const players = (numbers: (typeof held)[]) => [
    player("red", { numbers }),
    player("blue"),
    player("green"),
  ];
  // 自分の番の間は、視点は自分の席のまま動かない。
  const { at } = await playCue(
    publicState({ players: players([held]) }),
    publicState({ players: players([held, drawnCard]), step: step(1, event, START + 2_000) }),
  );

  at(0);
  nearPoint(look("n07").position, overDeck(), "山札の上");
  near(look("n07").up, -1, "山札では裏向き");

  at(153);
  leavingDeck("n07");

  at(459);
  const out = look("n07");
  near(out.screen.x, 0, "画面の中央 (x)");
  near(out.screen.y, 0, "画面の中央 (y)");
  near(out.toViewer, -1, "中央へ出た時は裏向き");
  assert.equal(out.backDrawn, true, "裏の面を描く");
  near(out.scale, 1, "台の大きさ");

  at(561);
  const turning = look("n07");
  nearPoint(turning.position, center(), "めくる途中は中央");
  sameTurn(turning.quaternion, facingCamera().multiply(turnZ(Math.PI * (1 - P))), "めくる途中");
  assert.deepEqual([turning.frontDrawn, turning.backDrawn], [true, true], "表裏とも描く");
  const halfwayScale = turning.scale;

  at(765);
  const shown = look("n07");
  near(shown.toViewer, 1, "中央で表");
  assert.equal(shown.frontDrawn, true, "表の面を描く");
  near(shown.heightRatio, 0.3, "中央の大きさ");
  near(shown.screen.x, 0, "画面の中央 (x)");
  near(shown.screen.y, 0, "画面の中央 (y)");
  sameTurn(shown.quaternion, facingCamera(), "中央で表");
  near(shown.position.distanceTo((drawn.camera as THREE.Camera).position), 1.875, "中央の距離");
  near(halfwayScale, THREE.MathUtils.lerp(1, shown.scale, P), "めくる途中の大きさ");

  for (const ms of [900, 1_071]) {
    at(ms);
    const held = look("n07");
    nearPoint(held.position, shown.position, `${ms}ms の位置`);
    near(held.scale, shown.scale, `${ms}ms の大きさ`);
    near(held.toViewer, 1, `${ms}ms の向き`);
  }

  // 置き場は、赤の席(0番)の数字の2枚目。1529ms は、動きの終わり際。
  const slot = cardSlot(0, "number", 1);
  at(1_224);
  const returning = look("n07");
  nearPoint(returning.position, arcPoint(center(), slot), "置き場へ向かう途中の位置");
  sameTurn(returning.quaternion, facingCamera().slerp(turnY(slot.yaw), P), "置き場へ向かう途中");
  near(returning.scale, THREE.MathUtils.lerp(shown.scale, 1, P), "置き場へ向かう途中の大きさ");

  for (const ms of [1_529, 1_530]) {
    at(ms);
    const landed = look("n07");
    nearPoint(landed.position, slot, `${ms}ms は置き場`);
    sameTurn(landed.quaternion, turnY(slot.yaw), `${ms}ms は席の向き`);
    near(landed.up, 1, `${ms}ms は表`);
    assert.equal(landed.frontDrawn, true, "表の面を描く");
    near(landed.scale, 1, `${ms}ms は等倍`);
  }
});

test("GRAND SEVENの伏せたカードは、置き場でその場でめくられる", async () => {
  const open = card("c1", "n03");
  const hidden = card("c2", "n07");
  const event: GrandSevenEvent = { type: "dealerReveal", card: hidden, result: "kept" };
  const base = { phase: "dealer" as const, active: null };
  const { at, resting } = await playCue(
    publicState({
      ...base,
      dealer: dealer({ numbers: [open], hole: { id: hidden.id, face: null } }),
    }),
    publicState({
      ...base,
      dealer: dealer({ numbers: [open, hidden] }),
      step: step(1, event, START + 2_000),
    }),
  );
  const hole = resting.find((entry) => entry.face === faceUrl("back"))!;
  nearPoint(hole.position, dealerSlot("number", 1), "伏せた札の置き場");

  at(0);
  near(look("n07").up, -1, "始めは裏向き");
  nearPoint(look("n07").position, hole.position, "始めの位置");

  at(240);
  const turning = look("n07");
  nearPoint(turning.position, hole.position, "めくる途中の位置");
  sameTurn(turning.quaternion, turnZ(Math.PI * (1 - P)), "めくる途中");
  assert.deepEqual([turning.frontDrawn, turning.backDrawn], [true, true], "表裏とも描く");
  near(turning.scale, 1, "めくる途中の大きさ");

  for (const ms of [719, 720]) {
    at(ms);
    const turned = look("n07");
    near(turned.up, 1, `${ms}ms で表`);
    assert.equal(turned.frontDrawn, true, "表の面を描く");
    nearPoint(turned.position, hole.position, "位置は変わらない");
  }
});

test("GRAND SEVENの配るカードは、弧を描いて置き場に着く", async () => {
  const dealt = card("c1", "n07");
  const event: GrandSevenEvent = {
    type: "draw",
    to: "red",
    source: "deal",
    card: dealt,
    result: "kept",
  };
  const base = { phase: "dealing" as const, active: null };
  const { at } = await playCue(
    publicState(base),
    publicState({
      ...base,
      players: [player("red", { numbers: [dealt] }), player("blue"), player("green")],
      step: step(1, event, START + 2_000),
    }),
  );
  const { yaw } = cardSlot(0, "number", 0);
  const slot = new THREE.Vector3().copy(cardSlot(0, "number", 0));

  at(0);
  const start = look("n07").position;
  nearPoint(start, overDeck(), "山札の上");

  at(200);
  const moving = look("n07");
  nearPoint(moving.position, arcPoint(overDeck(), slot), "配る途中の位置");
  sameTurn(moving.quaternion, turnY(P * yaw).multiply(turnZ(Math.PI * (1 - P))), "配る途中");
  near(moving.scale, 1, "配る途中の大きさ");

  at(300);
  const middle = start.clone().lerp(slot, 0.5);
  middle.y += 0.1;
  nearPoint(look("n07").position, middle, "中間は、直線より 0.1 高い");

  // 599ms は、動きの終わり際。
  for (const ms of [599, 600]) {
    at(ms);
    nearPoint(look("n07").position, slot, `${ms}ms は置き場`);
    sameTurn(look("n07").quaternion, turnY(yaw), `${ms}ms は席の向き`);
    near(look("n07").scale, 1, `${ms}ms は等倍`);
  }
});

/** 灰色の切り替えは、材質が描画の時に渡す値で決まる。 */
function grayValue(mesh: THREE.Mesh) {
  const shader = {
    uniforms: {} as Record<string, { value: number }>,
    fragmentShader: THREE.ShaderLib.basic.fragmentShader,
  };
  const material = mesh.material as THREE.MeshBasicMaterial;
  material.onBeforeCompile(shader as never, undefined as never);
  assert.ok(
    shader.fragmentShader.split("uGray").length > 2,
    "灰色の値を、宣言するだけでなく、色の計算に使う",
  );
  return shader.uniforms.uGray!;
}

/** 表と裏の面の灰色の値。 */
function grayOf(face: GrandSevenFace) {
  const { front, back } = sidesOf(look(face).object);
  return [grayValue(front).value, grayValue(back).value];
}

test("GRAND SEVENのBUSTになるカードは早く置き場に着いてその席の札だけが灰色になり、SECOND CHANCEで引いた札は捨て札へ向かう", async () => {
  const held = card("c1", "n03");
  const drawnCard = card("c2", "n07");
  const blue = player("blue", { numbers: [card("c3", "n05")] });
  // 緑は、この出来事より前に BUST している。
  const green = player("green", { numbers: [card("c4", "n09")], status: "bust" });
  const red = player("red", { numbers: [held] });
  const draw = { type: "draw", to: "red", source: "turn", card: drawnCard } as const;
  const bust = await playCue(
    publicState({ players: [red, blue, green] }),
    publicState({
      players: [
        player("red", { numbers: [held], status: "bust", bustCard: drawnCard }),
        blue,
        green,
      ],
      step: step(1, { ...draw, result: "bust" }, START + 2_000),
    }),
  );
  const slot = cardSlot(0, "number", 1);

  bust.at(171);
  leavingDeck("n07");

  bust.at(855);
  const shownScale = look("n07").scale;
  near(look("n07").heightRatio, 0.3, "中央の大きさ");

  bust.at(1_368);
  const returning = look("n07");
  nearPoint(returning.position, arcPoint(center(), slot), "置き場へ向かう途中の位置");
  sameTurn(returning.quaternion, facingCamera().slerp(turnY(slot.yaw), P), "置き場へ向かう途中");
  near(returning.scale, THREE.MathUtils.lerp(shownScale, 1, P), "置き場へ向かう途中の大きさ");

  for (const ms of [1_709, 1_710]) {
    bust.at(ms);
    const landed = look("n07");
    nearPoint(landed.position, slot, `${ms}ms は置き場の2枚目`);
    sameTurn(landed.quaternion, turnY(slot.yaw), `${ms}ms は表で席の向き`);
    near(landed.scale, 1, `${ms}ms は等倍`);
  }

  for (const [ms, own] of [
    [2_009, 0],
    [2_010, 1],
  ] as const) {
    bust.at(ms);
    assert.deepEqual(grayOf("n03"), [own, own], `${ms}ms の元の札`);
    assert.deepEqual(grayOf("n07"), [own, own], `${ms}ms の引いた札`);
    assert.deepEqual(grayOf("n05"), [0, 0], `${ms}ms の青の札`);
    assert.deepEqual(grayOf("n09"), [1, 1], `${ms}ms の、先に BUST した緑の札`);
  }

  // SECOND CHANCE で捨てる札も、同じ割り付けで早く着く。着く先は捨て札で、裏向きになる。
  const second = card("c6", "second");
  const saved = await playCue(
    publicState({
      discard: 0,
      players: [player("red", { numbers: [held], secondChance: second })],
    }),
    publicState({
      discard: 2,
      players: [red],
      step: step(1, { ...draw, result: "secondChance", used: second }, START + 2_000),
    }),
  );

  saved.at(144);
  leavingDeck("n07");

  saved.at(720);
  const savedScale = look("n07").scale;
  near(look("n07").heightRatio, 0.3, "中央の大きさ");

  saved.at(1_152);
  const leaving = look("n07");
  nearPoint(leaving.position, arcPoint(center(), onPile("discard", 2)), "捨て札へ向かう途中の位置");
  sameTurn(
    leaving.quaternion,
    facingCamera()
      .slerp(new THREE.Quaternion(), P)
      .multiply(turnZ(Math.PI * P)),
    "捨て札へ向かう途中",
  );
  near(leaving.scale, THREE.MathUtils.lerp(savedScale, 1, P), "捨て札へ向かう途中の大きさ");

  saved.at(1_440);
  assert.equal(
    cardsOnTable().filter((entry) => entry.face === faceUrl("n07")).length,
    0,
    "1440ms で捨て札に着き、札は残らない",
  );
});

/** 解放した回数を数える。 */
function watch(items: Iterable<unknown>) {
  const counts = new Map<unknown, number>();
  for (const item of items) {
    counts.set(item, 0);
    (item as THREE.Texture).addEventListener("dispose", () =>
      counts.set(item, counts.get(item)! + 1),
    );
  }
  return {
    released: () => [...counts.values()].filter((count) => count > 0).length,
    size: counts.size,
  };
}

test("GRAND SEVENの札は、表と裏に正しい絵が付き、灰色と山の枚数を切り替えられ、閉じると形・材質・画像を解放する", async () => {
  const cards = await createGrandSevenCards();
  const maps = new Set<THREE.Texture>();
  const checkPicture = (mesh: THREE.Mesh, name: string) => {
    const map = (mesh.material as THREE.MeshBasicMaterial).map!;
    assert.equal(map.name, faceUrl(name));
    assert.equal(map.flipY, false, `${name} の絵の上下`);
    assert.equal(map.colorSpace, THREE.SRGBColorSpace, `${name} の色`);
    maps.add(map);
  };
  for (const face of [...GRAND_SEVEN_FACES, null]) {
    const visual = cards.create(face);
    const { front, back } = sidesOf(visual.object);
    checkPicture(front, face ?? "back");
    checkPicture(back, "back");
    visual.dispose();
  }
  assert.equal(maps.size, GRAND_SEVEN_FACES.length + 1);

  const first = cards.create("n07");
  const second = cards.create("n08");
  const grays = (object: THREE.Object3D) => {
    const { front, back } = sidesOf(object);
    return [grayValue(front), grayValue(back)];
  };
  const firstGray = grays(first.object);
  const secondGray = grays(second.object);
  const values = (list: { value: number }[]) => list.map((gray) => gray.value);
  assert.deepEqual(values(firstGray), [0, 0]);
  first.setGray(true);
  assert.deepEqual(values(firstGray), [1, 1]);
  assert.deepEqual(values(secondGray), [0, 0], "ほかの札は灰色にしない");
  first.setGray(false);
  assert.deepEqual(values(firstGray), [0, 0]);

  const pile = cards.createPile(12);
  const sides = pile.object.children.find(
    (node): node is THREE.InstancedMesh => node instanceof THREE.InstancedMesh,
  )!;
  const top = pile.object.children.filter(isMesh).find((mesh) => mesh !== sides)!;
  checkPicture(top, "back");
  // 1枚ぶんの高さは、厚さ 0.0012 の 1.6倍。
  for (const count of [12, 5, 1]) {
    pile.setCount(count);
    assert.equal(pile.object.visible, true);
    assert.equal(sides.count, count, "側面の数");
    near(top.position.y, count * 0.00192, `${count}枚の上の面の高さ`, 1e-9);
    near(pile.height(count), count * 0.00192, `${count}枚の山の高さ`, 1e-9);
  }
  pile.setCount(0);
  assert.equal(pile.object.visible, false, "0枚で消える");

  const parts = first.object.children.filter(isMesh);
  for (const mesh of [...parts, top, sides])
    assert.equal((mesh.material as THREE.Material).toneMapped, false, "色を画面の明るさで変えない");
  const geometries = watch(parts.map((mesh) => mesh.geometry));
  const textures = watch(maps);
  const ownMaterials = watch(
    [first, second].flatMap((visual) => {
      const { front, back } = sidesOf(visual.object);
      return [front.material, back.material];
    }),
  );
  const sharedMaterials = watch([
    top.material,
    parts.find((mesh) => !mapName(mesh))!.material as THREE.Material,
  ]);
  const instances = watch([sides]);

  const table = new THREE.Group();
  table.add(first.object);
  first.dispose();
  assert.equal(first.object.parent, null, "閉じた札は、台から外れる");
  assert.equal(ownMaterials.released(), 2, "閉じた札の材質だけを解放する");
  assert.equal(geometries.released() + textures.released() + sharedMaterials.released(), 0);

  second.dispose();
  pile.dispose();
  cards.dispose();
  assert.equal(geometries.released(), 3, "形");
  assert.equal(ownMaterials.released(), ownMaterials.size, "札の材質");
  assert.equal(sharedMaterials.released(), 2, "側面と山の材質");
  assert.equal(textures.released(), GRAND_SEVEN_FACES.length + 1, "画像");
  assert.equal(instances.released(), 1, "山の側面");
});
