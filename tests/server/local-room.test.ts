import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { playSampleRound } from "../../src/app/dev-lab/sample-round.ts";
import { createLocalRoom } from "../../src/network/local-room.ts";
import { createVirtualScheduler } from "./helpers/virtual-scheduler.ts";

type Reply = {
  type: string;
  accepted?: string;
  state?: { round: { id: number; phase: string }; bets: unknown[] };
};

/** 画面と同じように、ブラウザの中の卓につなぐ。 */
function connectTable(local: ReturnType<typeof createLocalRoom>) {
  const received: Reply[] = [];
  const connection = local.entry.connectDedicated!({
    gameId: "roulette",
    onMessage: (reply: unknown) => received.push(reply as Reply),
    onRetry: () => {},
  });
  return { received, connection };
}

test("ブラウザ内の卓は、購読時に最新の状態を渡し、返信は送った処理が終わってから届く", async () => {
  const virtual = createVirtualScheduler();
  const local = createLocalRoom(virtual.scheduler);
  const { received, connection } = connectTable(local);
  assert.equal(received.length, 0, "接続の直後は、まだ届かない");
  await nextTurn();
  assert.equal(received[0]?.type, "joined");
  const first = received.find((reply) => reply.state)!;
  assert.deepEqual(first.state!.round, { id: 1, phase: "open" });

  const before = received.length;
  assert.equal(
    connection.send({ type: "place", betId: "straight:17", values: [10], roundId: 1 }),
    true,
  );
  assert.equal(received.length, before, "送った処理の中では、返信は届かない");
  await nextTurn();
  const reply = received[received.length - 1]!;
  assert.equal(reply.type, "state");
  assert.equal(reply.accepted, "place");
  assert.equal(reply.state!.bets.length, 1);
  local.dispose();
});

test("開発パネルのサンプルのBETを置いて始めると、本番と同じ進行で、精算と次のラウンドまで進む", async () => {
  const virtual = createVirtualScheduler();
  const local = createLocalRoom(virtual.scheduler);
  const { received, connection } = connectTable(local);
  await nextTurn();

  playSampleRound(local);
  const placed = local.state();
  assert.ok(placed);
  assert.equal(placed.round.phase, "closed", "BETを置いて、ラウンドが始まる");
  // 複数の枠に置かれる(出目は指定しない)。
  assert.ok(new Set(placed.bets.map((chip) => chip.betId)).size >= 6);

  for (let i = 0; i < 20_000 && local.state()?.round.phase !== "settling"; i++) {
    if (!(await virtual.step())) await nextTurn();
  }
  const settling = local.state();
  assert.ok(settling && settling.round.phase === "settling");
  assert.ok("number" in settling.round && Number.isInteger(settling.round.number));
  assert.ok(settling.settlement, "精算の計画が届く");
  const placedBetIds = new Set(placed.bets.map((chip) => chip.betId));
  for (const { bet } of settling.settlement.winning) assert.ok(placedBetIds.has(bet.id));
  assert.ok(received.filter((message) => message.type === "wheel").length > 30);

  connection.post({ type: "settlementDone", roundId: settling.round.id });
  await nextTurn();
  const next = local.state();
  assert.deepEqual(next?.round, { id: 2, phase: "open" });
  assert.deepEqual(next?.bets, []);
  local.dispose();
});

test("廃棄した卓は、購読者へメッセージを届けない", async () => {
  const virtual = createVirtualScheduler();
  const local = createLocalRoom(virtual.scheduler);
  const { received, connection } = connectTable(local);
  await nextTurn();
  local.dispose();
  const count = received.length;
  connection.send({ type: "place", betId: "straight:17", values: [10], roundId: 1 });
  await nextTurn();
  assert.equal(received.length, count);
});

test("開発パネルの招待の卓で、NPCを追加して開始すると、試合中になる", async () => {
  const local = createLocalRoom(createVirtualScheduler().scheduler, { hosted: true });
  await nextTurn();
  local.send({ type: "addNpc" });
  local.send({ type: "startGame" });
  assert.equal(local.state()?.room?.phase, "playing");
  local.dispose();
});
