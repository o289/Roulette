import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createDevDedicatedRooms } from "../../server/dev/dedicated-rooms.ts";
import { createRoomRegistry } from "../../server/dev/room-registry.ts";
import { nodeScheduler } from "../../server/dev/runtime.ts";
import { selectGameMode } from "../../shared/games/roulette/settings.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import type {
  ViewMessage as RoomMessage,
  ViewRequest as RoomRequest,
} from "./helpers/roulette-view.ts";

const RED = "outside:1-3-5-7-9-12-14-16-18-19-21-23-25-27-30-32-34-36";

/** 開発サーバーの時計は Node のタイマーを直接使うため偽物にできないので、実時間で待つ。 */
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("開発サーバーの部屋は回転まで進み、ホストが退出すると一覧から消えて回転も止まる", async () => {
  const deleted: string[] = [];
  const dedicated = createDevDedicatedRooms(nodeScheduler);
  const registry = createRoomRegistry({ error: () => {} }, undefined, {
    games: dedicated.bindings,
    onDelete(roomId) {
      deleted.push(roomId);
      dedicated.discard(roomId);
    },
  });
  const { roomId, token } = registry.create()!;
  const { room } = registry.get(roomId)!;
  const sent: RoomMessage[] = [];
  /** 共通の部屋に入り、試合が始まったら同じ合言葉で卓につなぐ。 */
  const connect = (session?: string) => {
    const messages: RoomMessage[] = [];
    const connection = room.connect((message) => messages.push(message as unknown as RoomMessage));
    const send = (request: RoomRequest) => connection.receive(JSON.stringify(request));
    send({ type: "join", token: session });
    const joined = messages.find((message) => message.type === "joined")!;
    return { send, token: joined.token };
  };
  const host = connect(token);
  const guest = connect();
  host.send({
    type: "updateSelectedGameSettings",
    gameId: "roulette",
    roundId: 1,
    settings: selectGameMode(undefined, SIMPLE),
  });
  host.send({ type: "startGame", roundId: 1 });
  const seats = [host, guest].map((player, index) => {
    const messages: RoomMessage[] = index === 0 ? sent : [];
    const connection = dedicated
      .find("roulette", roomId)!
      .connect((message) => messages.push(message as unknown as RoomMessage));
    const send = (request: RoomRequest) => connection.receive(JSON.stringify(request));
    send({ type: "join", token: player.token });
    return send;
  });
  const roundId = () =>
    (
      [...sent].reverse().find((message) => message.type === "state") as Extract<
        RoomMessage,
        { type: "state" }
      >
    ).state.round.id;
  for (const send of seats) {
    send({ type: "place", roundId: roundId(), betId: RED, values: [100, 100, 100] });
    send({ type: "confirmBet", roundId: roundId() });
  }
  const frames = () => sent.filter((message) => message.type === "wheel").length;
  for (let step = 0; step < 100 && !frames(); step++) await sleep(100);
  assert.ok(frames());
  host.send({ type: "leave" });
  assert.equal(registry.get(roomId), undefined);
  assert.deepEqual(deleted, [roomId]);
  const stopped = frames();
  await sleep(500);
  assert.equal(frames(), stopped);
  registry.dispose();
}, 30_000);
