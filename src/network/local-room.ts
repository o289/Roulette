import type { Scheduler } from "../../server/core/ports/scheduler.ts";
import type { CasinoGameBindings } from "../../server/core/casino-games/registry.ts";
import type { RoomConnection } from "../../server/core/ports/connection.ts";
import { createRoom } from "../../server/core/room/room-service.ts";
import {
  createRoomState,
  createWaitingRoomState,
  type RoomState,
} from "../../server/core/room/room-state.ts";
import { createRouletteRoom } from "../../server/core/games/roulette/room.ts";
import { createRouletteState } from "../../server/core/games/roulette/room-state.ts";
import { createDevDedicatedRooms } from "../../server/dev/dedicated-rooms.ts";
import { tableView, waitingView } from "../games/roulette/roulette-view-state.ts";
import type {
  RouletteCommand,
  RouletteTableMessage,
  RouletteTableSnapshot,
  RouletteViewSnapshot,
} from "../../shared/games/roulette/roulette-protocol.ts";
import type { RoomCommand, RoomMessage, RoomRequest, RoomSnapshot } from "../../shared/protocol.ts";
import type { EnteredRoom } from "./room-client.ts";

/** ブラウザの時計とタイマーで、サーバーコアの時間による進行を動かす。 */
export const browserScheduler: Scheduler = {
  now: () => performance.now(),
  after(delayMs, callback) {
    const timer = setTimeout(callback, delayMs);
    return () => clearTimeout(timer);
  },
  every(intervalMs, callback) {
    const timer = setInterval(callback, intervalMs);
    return () => clearInterval(timer);
  },
};

export type LocalRoom = {
  /** `IntegratedTableDemo` の `entry` へ渡す。本番の `enterRoom` の戻り値と同じ形。 */
  entry: EnteredRoom;
  /** 共通の部屋と卓を、画面と同じように1つにまとめた状態。まだ受け取っていなければ undefined。 */
  state(): RouletteViewSnapshot | undefined;
  subscribeState(listener: () => void): () => void;
  /** 本番と同じコマンドを、いまのラウンドへ送る。卓の命令は卓へ、ほかは共通の部屋へ送る。 */
  send(command: RoomCommand | RouletteCommand): boolean;
  dispose(): void;
};

const ROOM_ID = "LOCAL";
const TABLE_COMMANDS: Record<RouletteCommand["type"], true> = {
  place: true,
  undo: true,
  start: true,
  confirmBet: true,
  exchange: true,
  selectBluffVote: true,
  confirmBluffVote: true,
  closeBluffVote: true,
};

/**
 * ルーレットの卓に、すでに着席している状態の部屋。
 * 本番では、フロアで「ゲームに入る」を選び、全員の準備が終わると、この状態(`game`)になる。
 */
function seatedRoomState(): RoomState {
  const state = createRoomState();
  state.floor = {
    phase: "game",
    transitionId: 1,
    targetGameId: "roulette",
    status: "ready",
    required: ["red"],
    ready: ["red"],
  };
  return state;
}

/** 本番の部屋を作った直後と同じ、ホストがいて、ルール設定と NPC の追加ができる部屋。 */
function hostedRoomState(hostToken: string): RoomState {
  const waiting = createWaitingRoomState(hostToken);
  return { ...waiting, floor: { ...seatedRoomState().floor, settings: waiting.floor.settings } };
}

/**
 * ブラウザの中だけで動く部屋と卓(開発パネル用)。
 * 本番と同じサーバーコア(共通の部屋と、物理演算でホイールを回す ROULETTE の卓)を使い、
 * メッセージは WebSocket と同じく JSON にして、非同期で受け渡す。出目はコアの物理演算が決める。
 * `hosted` でなければ、参加者を決めずに、BET から始まる卓を開く。
 * 本番のビルドには含めない(開発パネルからだけ読み込む)。
 */
export function createLocalRoom(
  scheduler: Scheduler = browserScheduler,
  { hosted = false }: { hosted?: boolean } = {},
): LocalRoom {
  const token = crypto.randomUUID();
  const initial = hosted ? hostedRoomState(token) : seatedRoomState();
  if (!hosted) {
    initial.floor = { ...initial.floor, started: true };
    initial.sessions = { red: token };
  }

  let disposed = false;
  let commonSubscriber: { onMessage: (message: RoomMessage) => void } | undefined;
  let joined: Extract<RoomMessage, { type: "joined" }> | undefined;
  let common: RoomSnapshot | undefined;
  let table: RoomConnection | undefined;
  let tableState: RouletteTableSnapshot | undefined;
  const tableSubscribers = new Set<{ onMessage(reply: unknown): void }>();
  let view: RouletteViewSnapshot | undefined;
  const stateListeners = new Set<() => void>();

  function update() {
    view =
      common &&
      (common.floor?.started && tableState ? tableView(common, tableState) : waitingView(common));
    for (const listener of stateListeners) listener();
  }

  // 返信は、ネットワークと同じく、送った処理が終わってから届ける(画面の「送信中」の状態が先に立つ)。
  const later = (run: () => void) =>
    queueMicrotask(() => {
      if (!disposed) run();
    });
  const copy = <Message>(message: Message) => JSON.parse(JSON.stringify(message)) as Message;

  function openTable(room: {
    connect(send: (message: RouletteTableMessage) => void): RoomConnection;
  }) {
    table = room.connect((raw) => {
      const message = copy(raw);
      if (message.type === "state") {
        tableState = message.state;
        update();
      }
      for (const subscriber of tableSubscribers)
        later(() => {
          if (tableSubscribers.has(subscriber)) subscriber.onMessage(message);
        });
    });
    table.receive(JSON.stringify({ type: "join", token }));
  }

  function closeTable() {
    table?.disconnect();
    table = undefined;
    tableState = undefined;
  }

  const dedicated = createDevDedicatedRooms(scheduler);
  const transport = dedicated.bindings(ROOM_ID).roulette!;
  const casinoGames: CasinoGameBindings = {
    roulette: {
      ...transport,
      start(seed) {
        closeTable();
        void transport.start(seed);
        openTable(dedicated.find("roulette", ROOM_ID)! as Parameters<typeof openTable>[0]);
      },
      reset() {
        closeTable();
        return transport.reset();
      },
    },
  };
  const room = createRoom(initial, undefined, { casinoGames, after: scheduler.after });
  const fixedTable = hosted ? undefined : createRouletteRoom(createRouletteState(), scheduler);

  const connection = room.connect((raw) => {
    const message = copy(raw) as RoomMessage;
    if (message.type === "joined") joined = message;
    if (message.type === "joined" || message.type === "state") {
      common = message.state;
      update();
    }
    later(() => commonSubscriber?.onMessage(message));
  });
  const request = (value: RoomRequest) => connection.receive(JSON.stringify(value));
  request({ type: "join", token });
  if (fixedTable) openTable(fixedTable);

  const tableRequest = (message: object) => {
    if (disposed || !table) return false;
    table.receive(JSON.stringify(message));
    return true;
  };

  const entry: EnteredRoom = {
    roomId: ROOM_ID,
    connection: {
      send(command, roundId) {
        request({ ...command, roundId });
        return true;
      },
      abortMatch() {
        request({ type: "abortMatch" });
        return true;
      },
      leave(roundId) {
        request({ type: "leave", roundId });
        return true;
      },
      close() {
        // 寿命は `dispose` が決める。
      },
    },
    subscribe(onMessage) {
      commonSubscriber = { onMessage };
      // 本番の `enterRoom` と同じく、購読した時点の最新の状態を、最初に渡す。
      if (joined && common) {
        const first = { ...joined, state: common };
        later(() => commonSubscriber?.onMessage(first));
      }
      return () => {
        if (commonSubscriber?.onMessage === onMessage) commonSubscriber = undefined;
      };
    },
    connectDedicated({ onMessage }) {
      const subscriber = { onMessage };
      tableSubscribers.add(subscriber);
      later(() => {
        if (!tableSubscribers.has(subscriber)) return;
        onMessage({ type: "joined", token });
        if (tableState) onMessage({ type: "state", state: tableState });
      });
      return {
        send: tableRequest,
        post: tableRequest,
        close() {
          tableSubscribers.delete(subscriber);
        },
      };
    },
  };

  return {
    entry,
    state: () => view,
    subscribeState(listener) {
      stateListeners.add(listener);
      return () => void stateListeners.delete(listener);
    },
    send(command) {
      if (!view) return false;
      if (Object.hasOwn(TABLE_COMMANDS, command.type))
        return tableRequest({ ...command, roundId: view.round.id });
      request({ ...(command as RoomCommand), roundId: common!.round.id });
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      commonSubscriber = undefined;
      tableSubscribers.clear();
      closeTable();
      fixedTable?.dispose();
      dedicated.dispose();
      connection.disconnect();
      stateListeners.clear();
    },
  };
}
