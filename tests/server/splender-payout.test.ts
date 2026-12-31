// 配当は、決まった秒数ではなく、遊んでいる人の演出が終わった時に、次の手番へ進む。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  createSplenderRoom,
  newSplenderRoom,
} from "../../server/core/games/splender-roulette/room.ts";
import type {
  SplenderCommand,
  SplenderPublicState,
  SplenderReply,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import { createVirtualScheduler } from "./helpers/virtual-scheduler.ts";

type Virtual = ReturnType<typeof createVirtualScheduler>;

async function stepUntil(virtual: Virtual, done: () => boolean) {
  let idle = 0;
  for (let count = 0; count < 20000 && !done(); count++) {
    if (await virtual.step()) {
      idle = 0;
      continue;
    }
    // タイマーがない間は、物理演算の初期化(非同期)を、実時間で待つ。
    assert.ok(++idle < 500, "タイマーが現れなかった");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(done(), "制限の回数までに、条件を満たさなかった");
}

function join(room: ReturnType<typeof createSplenderRoom>, token: string | null) {
  let state: SplenderPublicState | undefined;
  let joined = "";
  let errors = 0;
  const connection = room.connect((reply: SplenderReply) => {
    if (reply.type === "state") state = reply.state;
    if (reply.type === "joined") joined = reply.token;
    if (reply.type === "error") errors++;
  });
  connection.receive(JSON.stringify({ type: "join", name: "テスト", token }));
  return {
    view: () => state!,
    token: () => joined,
    errors: () => errors,
    disconnect: () => connection.disconnect(),
    send(command: SplenderCommand) {
      const { gameId, round, revision } = state!;
      connection.receive(JSON.stringify({ type: "command", gameId, round, revision, command }));
    },
  };
}

/** 人間2人とNPC1人の試合を、配当の段階まで進める。 */
async function toPayout() {
  const virtual = createVirtualScheduler();
  const seed = newSplenderRoom("host-token");
  seed.settings.npcPreferences = ["balanced"];
  const room = createSplenderRoom(seed, virtual.scheduler, () => {});
  const host = join(room, "host-token");
  const guest = join(room, null);
  host.send({ type: "start" });
  host.send({ type: "confirmBet" });
  guest.send({ type: "confirmBet" });
  await stepUntil(virtual, () => host.view().phase === "payout");
  return { virtual, room, host, guest };
}

const done: SplenderCommand = { type: "settlementDone" };

test("SPLENDERは、遊んでいる全員の配当の演出が終わると、待ち時間なしで手番へ進む", async () => {
  const { virtual, room, host, guest } = await toPayout();
  const before = virtual.scheduler.now();
  host.send(done);
  guest.send(done);
  assert.equal(host.view().phase, "choosing");
  assert.equal(virtual.scheduler.now(), before);
  room.dispose();
});

test("SPLENDERは、配当の演出が終わっていない人がいる間は、手番へ進まない", async () => {
  const { room, host, guest } = await toPayout();
  host.send(done);
  assert.equal(guest.view().phase, "payout");
  assert.equal(host.errors(), 0);
  room.dispose();
});

test("SPLENDERは、同じ人から配当の演出の終わりが2回届いても、1人分として数える", async () => {
  const { room, host } = await toPayout();
  host.send(done);
  host.send(done);
  assert.equal(host.view().phase, "payout");
  assert.equal(host.errors(), 0);
  room.dispose();
});

test("SPLENDERは、演出が終わっていない人が切断すると、残りの人が終わっていれば進む", async () => {
  const { room, host, guest } = await toPayout();
  host.send(done);
  guest.disconnect();
  assert.equal(host.view().phase, "choosing");
  room.dispose();
});

test("SPLENDERは、配当の途中で入り直した人の演出を待たない", async () => {
  const { room, host, guest } = await toPayout();
  const token = guest.token();
  guest.disconnect();
  const again = join(room, token);
  host.send(done);
  assert.equal(again.view().phase, "choosing");
  room.dispose();
});

test("SPLENDERは、配当でない時に届いた演出の終わりを、エラーにせず無視する", async () => {
  const { room, host, guest } = await toPayout();
  host.send(done);
  guest.send(done);
  const revision = host.view().revision;
  guest.send(done);
  assert.equal(host.view().phase, "choosing");
  assert.equal(host.view().revision, revision);
  assert.equal(guest.errors(), 0);
  room.dispose();
});
