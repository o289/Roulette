import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createRoomRegistry } from "../../server/dev/room-registry.ts";
import { selectGameMode } from "../../shared/games/roulette/settings.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import type { RoomMessage, RoomRequest } from "../../shared/protocol.ts";

const RED = "outside:1-3-5-7-9-12-14-16-18-19-21-23-25-27-30-32-34-36";

/** 開発サーバーの時計は Node のタイマーを直接使うため偽物にできないので、実時間で待つ。 */
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("開発サーバーの部屋は回転まで進み、ホストが退出すると一覧から消えて回転も止まる", async () => {
  const deleted: string[] = [];
  const registry = createRoomRegistry({ error: () => {} }, undefined, {
    onDelete: (roomId) => deleted.push(roomId),
  });
  const { roomId, token } = registry.create()!;
  const { room, runtime } = registry.get(roomId)!;
  const sent: RoomMessage[] = [];
  const connect = (session?: string) => {
    const messages: RoomMessage[] = session ? sent : [];
    const connection = room.connect((message) => messages.push(message), runtime.playRound);
    const send = (request: RoomRequest) => connection.receive(JSON.stringify(request));
    send({ type: "join", token: session });
    return send;
  };
  const host = connect(token);
  const guest = connect();
  const roundId = () =>
    (
      [...sent].reverse().find((message) => message.type === "state") as Extract<
        RoomMessage,
        { type: "state" }
      >
    ).state.round.id;
  host({
    type: "updateSelectedGameSettings",
    gameId: "roulette",
    roundId: 1,
    settings: selectGameMode(undefined, SIMPLE),
  });
  host({ type: "startGame", roundId: 1 });
  for (const send of [host, guest]) {
    send({ type: "place", roundId: roundId(), betId: RED, values: [100, 100, 100] });
    send({ type: "confirmBet", roundId: roundId() });
  }
  const frames = () => sent.filter((message) => message.type === "wheel").length;
  for (let step = 0; step < 100 && !frames(); step++) await sleep(100);
  assert.ok(frames());
  host({ type: "leave" });
  assert.equal(registry.get(roomId), undefined);
  assert.deepEqual(deleted, [roomId]);
  const stopped = frames();
  await sleep(500);
  assert.equal(frames(), stopped);
  registry.dispose();
}, 30_000);
