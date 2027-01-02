import type { Scheduler } from "../../server/core/ports/scheduler.ts";
import { createRoom } from "../../server/core/room/room-service.ts";
import {
  createRoomState,
  createWaitingRoomState,
  type RoomState,
} from "../../server/core/room/room-state.ts";
import { createWheelRuntime } from "../../server/core/games/roulette/wheel-runtime.ts";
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
  /** 最新の卓の状態。まだ受け取っていなければ undefined。 */
  state(): RoomSnapshot | undefined;
  subscribeState(listener: () => void): () => void;
  /** 本番と同じコマンドを、いまのラウンドへ送る。 */
  send(command: RoomCommand): boolean;
  dispose(): void;
};

/**
 * ルーレットの卓に、すでに着席している状態の卓。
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

/** 本番の部屋を作った直後と同じ、ホストがいて、ルール設定と NPC の追加ができる卓。 */
function hostedRoomState(hostToken: string): RoomState {
  const waiting = createWaitingRoomState(hostToken);
  return { ...waiting, floor: { ...seatedRoomState().floor, settings: waiting.floor.settings } };
}

/**
 * ブラウザの中だけで動く卓(開発パネル用)。
 * 本番の卓と同じサーバーコア(`createRoom` と、物理演算でホイールを回す `createWheelRuntime`)を使い、
 * メッセージは WebSocket と同じく JSON にして、非同期で受け渡す。出目はコアの物理演算が決める。
 * 本番のビルドには含めない(開発パネルからだけ読み込む)。
 */
export function createLocalRoom(
  scheduler: Scheduler = browserScheduler,
  { hosted = false }: { hosted?: boolean } = {},
): LocalRoom {
  const hostToken = hosted ? crypto.randomUUID() : undefined;
  const room = createRoom(hostToken ? hostedRoomState(hostToken) : seatedRoomState());
  const runtime = createWheelRuntime(room, console, scheduler);
  let subscriber: { onMessage: (message: RoomMessage) => void } | undefined;
  let joined: Extract<RoomMessage, { type: "joined" }> | undefined;
  let latest: RoomSnapshot | undefined;
  let disposed = false;
  const stateListeners = new Set<() => void>();

  // 返信は、ネットワークと同じく、送った処理が終わってから届ける(画面の「送信中」の状態が先に立つ)。
  const deliver = (message: RoomMessage) => {
    queueMicrotask(() => {
      if (!disposed) subscriber?.onMessage(message);
    });
  };
  const connection = room.connect((raw) => {
    const message = JSON.parse(JSON.stringify(raw)) as RoomMessage;
    if (message.type === "joined") joined = message;
    if (message.type === "joined" || message.type === "state") {
      latest = message.state;
      for (const listener of stateListeners) listener();
    }
    deliver(message);
  }, runtime.playRound);
  const request = (value: RoomRequest) => connection.receive(JSON.stringify(value));
  request({ type: "join", token: hostToken });

  const entry: EnteredRoom = {
    roomId: "LOCAL",
    connection: {
      send(command, roundId) {
        request({ ...command, roundId });
        return true;
      },
      endPractice() {
        request({ type: "endPractice" });
        return true;
      },
      leave(roundId) {
        request({ type: "leave", roundId });
        return true;
      },
      completeSettlement(roundId) {
        request({ type: "settlementDone", roundId });
      },
      close() {
        // 寿命は `dispose` が決める。
      },
    },
    subscribe(onMessage) {
      subscriber = { onMessage };
      // 本番の `enterRoom` と同じく、購読した時点の最新の状態を、最初に渡す。
      if (joined && latest) deliver({ ...joined, state: latest });
      return () => {
        if (subscriber?.onMessage === onMessage) subscriber = undefined;
      };
    },
  };

  return {
    entry,
    state: () => latest,
    subscribeState(listener) {
      stateListeners.add(listener);
      return () => void stateListeners.delete(listener);
    },
    send(command) {
      if (!latest) return false;
      request({ ...command, roundId: latest.round.id });
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      subscriber = undefined;
      runtime.dispose();
      connection.disconnect();
      stateListeners.clear();
    },
  };
}
