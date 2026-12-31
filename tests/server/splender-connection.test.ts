import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  createSplenderRoom,
  newSplenderRoomFromSeed,
} from "../../server/core/games/splender-roulette/room.ts";
import { type SplenderReply } from "../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import { createVirtualScheduler } from "./helpers/virtual-scheduler.ts";

/** 共通の部屋から開始した直後の専用卓。参加者は、まだ誰も接続していない。 */
function startedRoom() {
  const scheduler = createVirtualScheduler();
  const room = createSplenderRoom(
    newSplenderRoomFromSeed({
      host: "red",
      members: [
        { id: "red", token: "red-token", name: "ホスト" },
        { id: "blue", token: "blue-token", name: "参加者" },
      ],
      settings: defaultSplenderSettings(),
    }),
    scheduler.scheduler,
    () => {},
    () => 0.42,
    true,
  );
  assert.ok(room.startFromCommon());

  function connect(token: string) {
    const replies: SplenderReply[] = [];
    const connection = room.connect((reply) => replies.push(reply));
    connection.receive(JSON.stringify({ type: "join", name: "参加者", token }));
    const state = () => {
      const message = [...replies].reverse().find((reply) => reply.type === "state");
      assert.ok(message && message.type === "state");
      return message.state;
    };
    const command = (value: object) => {
      const { gameId, round, revision } = state();
      connection.receive(
        JSON.stringify({ type: "command", gameId, round, revision, command: value }),
      );
    };
    return { state, command };
  }

  async function untilPayout(watch: ReturnType<typeof connect>) {
    watch.command({ type: "place", betId: "straight:1", bet: { asset: "coin", values: [1000] } });
    watch.command({ type: "confirmBet" });
    let idle = 0;
    for (let count = 0; count < 6000 && watch.state().phase !== "payout"; count++) {
      if (await scheduler.step()) {
        idle = 0;
        continue;
      }
      // 物理演算の初期化(非同期)は、実時間で待つ。
      assert.ok(++idle < 500, "タイマーが現れなかった");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(watch.state().phase, "payout");
  }

  return { room, connect, untilPayout };
}

const player = (state: { players: readonly { id: string; connected: boolean }[] }, id: string) =>
  state.players.find((entry) => entry.id === id)!;

test("SPLENDERの開始直後は、接続していない参加者を「接続中」にしない", () => {
  const table = startedRoom();
  const red = table.connect("red-token");
  assert.equal(player(red.state(), "red").connected, true);
  assert.equal(player(red.state(), "blue").connected, false);
  table.room.dispose();
});

test("一度も接続していない参加者がいても、他の全員が見終われば配当から先へ進む", async () => {
  const table = startedRoom();
  const red = table.connect("red-token");
  await table.untilPayout(red);
  red.command({ type: "settlementDone" });
  assert.notEqual(red.state().phase, "payout");
  table.room.dispose();
});

test("開始の後に接続した参加者の演出は、完了を待つ", async () => {
  const table = startedRoom();
  const red = table.connect("red-token");
  const blue = table.connect("blue-token");
  assert.equal(player(red.state(), "blue").connected, true);
  await table.untilPayout(red);
  red.command({ type: "settlementDone" });
  assert.equal(red.state().phase, "payout");
  blue.command({ type: "settlementDone" });
  assert.notEqual(red.state().phase, "payout");
  table.room.dispose();
});
