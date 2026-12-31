import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vite-plus/test";
import * as THREE from "three";

// 演出の再生は、ブラウザの機能(画面の描画用のキャンバスなど)を使うので、テストでは、何もしない代わりのものを用意する。
const context: unknown = new Proxy(
  {},
  {
    get: (_target, key) => {
      if (key === "measureText") return () => ({ width: 10 });
      return () => ({ addColorStop() {} });
    },
    set: () => true,
  },
);
Object.assign(globalThis, {
  matchMedia: () => ({ matches: false }),
  document: {
    createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => context }),
  },
});
const { ChipSettlementScene } =
  await import("../../src/games/common/scene/chip-settlement-scene.ts");
const { planSettlement } = await import("../../shared/games/common/state/roulette-settlement.ts");
import type { SettlementGeometry } from "../../src/games/common/scene/chip-settlement-scene.ts";
import type { PlacedBetChip } from "../../shared/games/common/state/board-bets.ts";

const round = (value: number) => Number(value.toFixed(4));

function createHarness() {
  const trace: unknown[] = [];
  const factory = {
    createStack(chips: readonly { id: string; denomination?: number }[], x: number, z: number) {
      trace.push([
        "stack",
        chips.map((c) => `${c.id}:${c.denomination ?? ""}`).join(","),
        round(x),
        round(z),
      ]);
      return new THREE.Group();
    },
    createLayout(stacks: readonly unknown[]) {
      trace.push(["layout", stacks.length]);
      return new THREE.Group();
    },
    replaceLayout(
      _group: THREE.Group,
      stacks: readonly { x: number; z: number; chips: readonly unknown[] }[],
    ) {
      trace.push([
        "replace",
        stacks.map((s) => `${round(s.x)},${round(s.z)},${s.chips.length}`).join(" "),
      ]);
    },
    releaseLayout(group: THREE.Group) {
      trace.push([
        "release",
        round(group.position.x),
        round(group.position.y),
        round(group.position.z),
      ]);
    },
  };
  const hosts = {
    boardY: () => 0.0727,
    updateBoard: (
      chips: readonly PlacedBetChip[],
      hidden?: ReadonlySet<string>,
      payout?: { betId: string },
    ) =>
      trace.push([
        "board",
        chips.map((c) => c.id).join(","),
        hidden ? [...hidden].sort().join(",") : "",
        payout?.betId ?? "",
      ]),
    placeDolly: async (
      at: { x: number; y: number; z: number },
      clearance: number,
      onCoin: boolean,
    ) => {
      trace.push(["dolly", round(at.x), round(at.y), round(at.z), round(clearance), onCoin]);
    },
    removeDolly: async (clearance: number) => {
      trace.push(["removeDolly", round(clearance)]);
    },
    resetDolly: () => trace.push(["resetDolly"]),
    stage: (stage: string) => trace.push(["stage", stage]),
  };
  return { trace, factory, hosts };
}

async function play(
  chips: readonly PlacedBetChip[],
  number: number,
  geometry?: SettlementGeometry,
) {
  const { trace, factory, hosts } = createHarness();
  const scene = new ChipSettlementScene(
    factory as never,
    hosts as never,
    new THREE.Scene(),
    "jewelry",
    geometry,
  );
  const timer = setInterval(() => scene.update(performance.now()), 4);
  try {
    const ok = await scene.run(chips, planSettlement(chips, number, "jewelry"), number, null);
    return { ok, trace: trace.slice() };
  } finally {
    clearInterval(timer);
    scene.dispose();
  }
}

const OUTSIDE = "outside:1-2-3-4-5-6-7-8-9-10-11-12-13-14-15-16-17-18";
const mixed: PlacedBetChip[] = [
  { id: "a1", owner: "red", betId: "straight:15", amount: 100 },
  { id: "a2", owner: "red", betId: "straight:15", amount: 10 },
  { id: "b1", owner: "blue", betId: "straight:15", amount: 1000 },
  { id: "c1", owner: "red", betId: "straight:3", amount: 100 },
  { id: "c2", owner: "blue", betId: "straight:3", amount: 10 },
  { id: "d1", owner: "red", betId: OUTSIDE, amount: 100 },
  { id: "d2", owner: "blue", betId: OUTSIDE, amount: 10 },
];

test("ROULETTE's settlement plays exactly the recorded sequence (regression guard)", async () => {
  const { ok, trace } = await play(mixed, 15);
  assert.equal(ok, true);
  const expected = JSON.parse(
    readFileSync(new URL("./fixtures/roulette-settlement-trace.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(JSON.parse(JSON.stringify(trace)), expected);
});

test("gem chips go back to the gem tray and never touch the dealer stock", async () => {
  const slot = { x: 1.2, y: 0.05, z: -0.4 };
  const gems = {
    kindOf: (id: string) => (id.startsWith("g") ? "ruby" : undefined),
    slot: () => slot,
  };
  const geometry: SettlementGeometry = {
    board: { x: 0, z: 0 },
    dealerOffset: { x: 0.3, z: -0.2 },
    playerExitZ: 1.5,
    gems,
  };
  const losing: PlacedBetChip[] = [
    { id: "g1", owner: "red", betId: "straight:3", amount: 1 },
    { id: "g2", owner: "red", betId: "straight:3", amount: 1 },
  ];
  const { ok, trace } = await play(losing, 15, geometry);
  assert.equal(ok, true);
  // ディーラーの在庫が変わるのは、最初の表示と、最後の片付けだけ(宝石では、在庫の数を変えない)。
  const dealerEvents = trace.filter((event) => (event as unknown[])[0] === "replace");
  assert.ok(dealerEvents.length <= 2);
  const arrived = trace.filter(
    (event) =>
      (event as unknown[])[0] === "release" &&
      (event as number[])[1] === slot.x &&
      (event as number[])[3] === slot.z,
  );
  assert.ok(arrived.length >= 1);
});
