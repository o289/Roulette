import type { OutgoingMessage } from "../../../server/core/ports/connection.ts";
import type { RoomMessage } from "../../../shared/protocol.ts";
/**
 * ROULETTE の卓だけを作る準備と、共通の部屋に卓への連絡先を差し込む準備(#247)。
 */
import assert from "node:assert/strict";
import { createRoom } from "../../../server/core/room/room-service.ts";
import { createWaitingRoomState } from "../../../server/core/room/room-state.ts";
import { createRouletteRoom, newRouletteRoom } from "../../../server/core/games/roulette/room.ts";
import { createDevDedicatedRooms } from "../../../server/dev/dedicated-rooms.ts";
import type { CasinoGameBindings } from "../../../server/core/casino-games/registry.ts";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import type { NpcRoster } from "../../../shared/games/common/npc.ts";
import { SIMPLE } from "../../../shared/games/roulette/modes/simple.ts";
import { selectGameMode, type GameSettings } from "../../../shared/games/roulette/settings.ts";
import type { RouletteSnapshotFields } from "../../../shared/games/roulette/roulette-protocol.ts";
import type { CasinoFloorSnapshot } from "../../../shared/protocol.ts";

export const ROOM = "ABC123";
export const RED_TOKEN = "11111111-1111-4111-8111-111111111111";
export const BLUE_TOKEN = "22222222-2222-4222-8222-222222222222";

/** 知らせを、テストで読みやすい形にしたもの。 */
export type Notice = {
  type: string;
  code?: string;
  token?: string;
  accepted?: string;
  state?: RouletteSnapshotFields & {
    owner: ChipOwner;
    role?: string;
    players?: ChipOwner[];
    npcs?: NpcRoster;
    floor?: CasinoFloorSnapshot;
    round: RouletteSnapshotFields["round"];
  };
};

type Connectable = {
  connect(send: (reply: OutgoingMessage | RoomMessage) => void): {
    receive(raw: string): void;
    disconnect(): void;
  };
};

/** 部屋か卓につないで、参加する。 */
export function enter(target: Connectable, token?: string) {
  const sent: Notice[] = [];
  const connection = target.connect((reply) =>
    sent.push(JSON.parse(JSON.stringify(reply)) as Notice),
  );
  const request = (value: object) => connection.receive(JSON.stringify(value));
  request({ type: "join", name: "参加者", token });
  const latest = () => [...sent].reverse().find((notice) => notice.state)!.state!;
  return {
    sent,
    latest,
    last: () => sent.at(-1),
    token: sent.find((notice) => notice.type === "joined")?.token,
    request,
    /** 今の回の番号を付けて、命令を送る。 */
    send: (command: { type: string; [key: string]: unknown }) =>
      request({ ...command, roundId: latest().round.id }),
    disconnect: () => connection.disconnect(),
  };
}

export type Client = ReturnType<typeof enter>;

/** 卓の状態の知らせを比べる形。配った時刻は、毎回変わるので外す。 */
export function withoutTime(notice: unknown) {
  const { serverTime: _, ...rest } = structuredClone(notice) as { serverTime?: number };
  return rest;
}

const idleScheduler = { now: () => 1_000, after: () => () => {}, every: () => () => {} };

export const simpleSettings = selectGameMode(undefined, SIMPLE);

/** 2人(red がホスト)の開始の内容で作った卓。時間と回転は進まない。 */
export function rouletteTable({
  settings = simpleSettings,
  npcs,
}: { settings?: GameSettings; npcs?: NpcRoster } = {}) {
  const state = newRouletteRoom({
    host: "red",
    members: [
      { owner: "red", token: RED_TOKEN },
      { owner: "blue", token: BLUE_TOKEN },
    ],
    npcs,
    settings,
    replay: false,
  });
  const table = createRouletteRoom(state, idleScheduler, () => {}, {
    now: idleScheduler.now,
    wheel: false,
  });
  table.bindRoundDriver({ after: () => () => {}, playRound() {}, cancelRound() {} });
  assert.equal(table.startFromCommon(), true);
  return { state, table };
}

type Transport = NonNullable<CasinoGameBindings["roulette"]>;

/**
 * 共通の部屋と、本物の卓。`override` で、卓への頼みと返事を差し替える。
 * 返事の待ち時間の予約は、`expire` を呼んだ時に時間切れにする。
 */
export function commonWithTable(override: (real: Transport) => Partial<Transport> = () => ({})) {
  const dedicated = createDevDedicatedRooms(idleScheduler);
  const real = dedicated.bindings(ROOM).roulette!;
  const timers = new Set<{ ms: number; run(): void }>();
  let deleted = 0;
  const state = createWaitingRoomState(RED_TOKEN);
  const room = createRoom(state, undefined, {
    casinoGames: { roulette: { ...real, ...override(real) } },
    now: () => 1_000,
    after(ms, run) {
      const timer = { ms, run };
      timers.add(timer);
      return () => void timers.delete(timer);
    },
    onDelete() {
      deleted++;
      dedicated.discard(ROOM);
    },
  });
  const host = enter(room, RED_TOKEN);
  const guest = enter(room);
  return {
    state,
    room,
    host,
    guest,
    dedicated,
    deleted: () => deleted,
    /** 卓の接続。共通の部屋と同じ合言葉で入る。 */
    table: (player: Client) => {
      const table = dedicated.find("roulette", ROOM);
      assert.ok(table, "卓がない");
      return enter(table, player.token);
    },
    start(settings: GameSettings = simpleSettings) {
      host.send({ type: "updateSelectedGameSettings", gameId: "roulette", settings });
      host.send({ type: "startGame" });
      assert.equal(state.floor.started, true, "開始していない");
    },
    /** 3秒以内の予約(返事の待ち時間)を、時間切れにする。 */
    async expire() {
      await settle();
      for (const timer of [...timers])
        if (timer.ms <= 3_000) {
          timers.delete(timer);
          timer.run();
        }
      await settle();
    },
  };
}

export const settle = () => new Promise((resolve) => setImmediate(resolve));

/** 返事を好きな時に届けるための約束。 */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}
