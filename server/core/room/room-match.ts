/**
 * 共通の部屋から、試合を持つゲームの部屋へ頼む操作(開始、次の試合、退出、中止、戻る)。
 * 返事を待つ間は、ほかの開始、戻る、NPCの操作を断る。
 * 開始の返事を待つ間は、退出を聞く部屋のホスト以外の退出も断る。
 */
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import type { RoomMessage } from "../../../shared/protocol.ts";
import { defaultRoomSettings } from "../casino-games/registry.ts";
import type { CasinoGameRoom, CasinoGameStart, MatchStatus } from "../casino-games/game-room.ts";
import type { SendRoomMessage } from "../ports/connection.ts";
import type { Scheduler } from "../ports/scheduler.ts";
import { ask } from "./ask.ts";
import { drawNpcPersonalities } from "./npc-roster.ts";
import { resetToFloor, type RoomState } from "./room-state.ts";

export type Seat = { owner: ChipOwner; token: string; send: SendRoomMessage | null };

type Accepted = Extract<RoomMessage, { type: "state" }>["accepted"];

/** 退出、中止、次の試合の返事を待つ時間。過ぎたら、連絡できないとする。 */
const REPLY_TIMEOUT_MS = 3_000;

export type RoomMatchHost = {
  state: RoomState;
  seats: Map<ChipOwner, Seat>;
  npcRandom(): number;
  after?: Scheduler["after"];
  isDeleted(): boolean;
  /** 今遊んでいるゲームの部屋。 */
  gameRoom(): CasinoGameRoom | undefined;
  npcCount(): number;
  save(): void;
  publishState(sender?: Seat, accepted?: Accepted): void;
  /** 部屋を閉じる。 */
  close(leaving: Seat): void;
};

export function createRoomMatch(host: RoomMatchHost) {
  const { state, seats, after } = host;
  let starting = false;
  let returning = false;
  /** 退出を問い合わせている席。この間に切断しても、席は空けない。 */
  const leaving = new Set<Seat>();
  const blocked = () => starting || returning || leaving.size > 0;
  const isHost = (seat: Seat) => seat.token === state.hostToken;

  const connectedMembers = () =>
    [...seats.values()].flatMap(({ owner, send, token }) => (send ? [{ owner, token }] : []));

  function releaseAbsentSeats(members: readonly ChipOwner[]) {
    for (const [owner, seat] of seats) {
      if (seat.send || members.includes(owner)) continue;
      seats.delete(owner);
      delete state.sessions[owner];
    }
  }

  const askStatus = (
    gameRoom: CasinoGameRoom,
    answered: (status: MatchStatus) => void,
    failed: () => void,
  ) => ask(() => gameRoom.status!(), answered, failed, after, REPLY_TIMEOUT_MS);

  /** 最初の開始と、次の試合。開始の印がある部屋では、次の試合として頼む。 */
  function start(
    seat: Seat,
    gameRoom: CasinoGameRoom,
    command: "startSelectedGame" | "startGame" | "rematch",
    reject: () => void,
  ) {
    const floor = state.floor;
    const members = connectedMembers();
    const replay = command === "rematch";
    const npcs =
      gameRoom.drawsNpcPersonalities && state.npcs && !replay
        ? drawNpcPersonalities(state.npcs, host.npcRandom)
        : state.npcs;
    const context: CasinoGameStart = {
      host: seat.owner,
      members,
      npcs,
      settings: floor.settings,
      replay,
    };

    const fail = () => {
      starting = false;
      reject();
    };
    const finish = () => {
      starting = false;
      releaseAbsentSeats(members.map(({ owner }) => owner));
      state.npcs = npcs;
      state.floor = { ...state.floor, started: true };
      state.round = { id: state.round.id + 1 };
      host.publishState(seat, command);
      gameRoom.afterStart?.();
    };
    starting = true;

    if (!floor.started) {
      ask(
        () => gameRoom.start(context),
        (started) => {
          if (!started) return fail();
          // 返事を待つ間に部屋が閉じたり、移ったりした場合は、始めた試合を片付ける。
          if (host.isDeleted() || state.floor !== floor) {
            starting = false;
            void gameRoom.reset?.();
            return;
          }
          finish();
        },
        fail,
      );
      return;
    }

    /** 返事がなければ、番号と段階を聞き直して、始まったかを見分ける。 */
    const requestNext = () => {
      const request = (state.request ?? 0) + 1;
      state.request = request;
      host.save();
      const answered = (started: boolean) => {
        if (host.isDeleted()) return;
        if (started) finish();
        else fail();
      };
      ask(
        () => gameRoom.next!({ ...context, request }),
        answered,
        () => {
          if (host.isDeleted()) return;
          askStatus(
            gameRoom,
            (status) => answered(status.request === request && status.phase === "playing"),
            () => {
              state.unanswered = { request, members: members.map(({ owner }) => owner) };
              host.save();
              fail();
            },
          );
        },
        after,
        REPLY_TIMEOUT_MS,
      );
    };

    const earlier = state.unanswered;
    if (!earlier) return requestNext();
    // 前に頼んだ試合が始まっていたかを、先に確かめる。今回の成功と取り違えない。
    askStatus(
      gameRoom,
      (status) => {
        if (host.isDeleted()) return;
        state.unanswered = undefined;
        if (status.request === earlier.request) {
          releaseAbsentSeats(earlier.members);
          host.publishState();
        }
        requestNext();
      },
      fail,
    );
  }

  /** 退出を反映する。部屋に残る人がいなくなる退出と、ホストの退出は、部屋を閉じる。 */
  function remove(seat: Seat, keepRoom: boolean) {
    if (((host.npcCount() || keepRoom) && seats.size === 1) || (isHost(seat) && !keepRoom)) {
      host.close(seat);
      return;
    }
    const wasHost = isHost(seat);
    seats.delete(seat.owner);
    delete state.sessions[seat.owner];
    seat.send?.({ type: "left" });
    seat.send = null;
    if (wasHost) state.hostToken = seats.values().next().value?.token;
    host.publishState();
  }

  /** 試合中の退出は、認めるかをゲームの部屋に聞く。 */
  function leave(seat: Seat, reject: () => void, left: () => void) {
    if (leaving.has(seat)) return reject();
    const gameRoom = host.gameRoom();
    // 開始の参加者は集めた後なので、ここで抜けると、いない人がゲームの部屋に残る。
    if (starting && !isHost(seat) && gameRoom?.leave) return reject();
    const done = (keepRoom: boolean) => {
      left();
      remove(seat, keepRoom);
    };
    if (!state.floor.started || !gameRoom?.leave) return done(false);
    leaving.add(seat);
    const nextHost = [...seats.values()].find((entry) => entry !== seat)?.owner;
    // 返事を待つ間に部屋が閉じたり、席がなくなったりしたら、何もしない。
    const gone = () => {
      leaving.delete(seat);
      return host.isDeleted() || seats.get(seat.owner) !== seat;
    };
    ask(
      () => gameRoom.leave!(seat.owner, nextHost),
      (reply) => {
        if (gone()) return;
        if (reply.allowed) done(reply.keepRoom);
        else reject();
      },
      () => {
        if (gone()) return;
        // 連絡できない時も、ホストは部屋を閉じて抜けられる。
        if (isHost(seat)) done(false);
        else reject();
      },
      after,
      REPLY_TIMEOUT_MS,
    );
  }

  /** ゲームの部屋の返事を待ってから、状態を戻す。 */
  function settle(
    gameRoom: CasinoGameRoom | undefined,
    call: (() => boolean | Promise<boolean>) | undefined,
    complete: () => void,
    reject: () => void,
    timeoutMs?: number,
  ) {
    const fail = () => {
      returning = false;
      reject();
    };
    returning = true;
    ask(
      () => call?.() ?? true,
      (allowed) => {
        if (!allowed) return fail();
        ask(
          () => gameRoom?.reset?.(),
          () => {
            returning = false;
            if (!host.isDeleted()) complete();
          },
          fail,
        );
      },
      fail,
      after,
      timeoutMs,
    );
  }

  return {
    start,
    leave,
    blocked,
    isStarting: () => starting,
    isLeaving: (seat: Seat) => leaving.has(seat),

    /** 進行中の試合をやめて、地図に戻る。ホストだけが使える。 */
    abort(seat: Seat, reject: () => void) {
      const gameRoom = host.gameRoom();
      if (!isHost(seat) || !state.floor.started || !gameRoom?.abort || blocked()) return reject();
      let settings: unknown;
      settle(
        gameRoom,
        () => {
          const read = (result: { settings: unknown } | false) => {
            if (result) settings = result.settings;
            return Boolean(result);
          };
          const result = gameRoom.abort!(state.floor.settings);
          return result instanceof Promise ? result.then(read) : read(result);
        },
        () => {
          resetToFloor(state, settings);
          host.publishState(seat, "abortMatch");
        },
        reject,
        REPLY_TIMEOUT_MS,
      );
    },

    /** 終わった試合を片付けて、地図に戻る。参加者、NPC、ルール設定は残す。 */
    returnToWaiting(seat: Seat, reject: () => void) {
      const gameRoom = host.gameRoom();
      if (!state.floor.started || !gameRoom?.next || blocked()) return reject();
      settle(
        gameRoom,
        gameRoom.canReturn,
        () => {
          resetToFloor(state, state.floor.settings ?? defaultRoomSettings());
          host.publishState(seat, "returnToWaiting");
        },
        reject,
      );
    },

    /** フロアに戻らず、遊んでいたゲームの待機画面(ルール設定)を開く。ホストだけが使える。 */
    returnToSettings(seat: Seat, reject: () => void) {
      const gameRoom = host.gameRoom();
      if (
        !isHost(seat) ||
        state.floor.phase !== "game" ||
        !state.floor.started ||
        !gameRoom?.next ||
        blocked()
      )
        return reject();
      settle(
        gameRoom,
        gameRoom.canReturn,
        () => {
          state.floor = { ...state.floor, started: false };
          state.round = { id: state.round.id + 1 };
          host.publishState(seat, "returnToSettings");
        },
        reject,
      );
    },

    /** フロアに戻る。始めた試合があれば、戻れるかを聞いて片付ける。 */
    returnToFloor(seat: Seat, transitionId: number, complete: () => void, reject: () => void) {
      if (
        !isHost(seat) ||
        transitionId !== state.floor.transitionId ||
        state.floor.phase !== "game" ||
        blocked()
      )
        return reject();
      const back = () => {
        if (state.floor.phase !== "game" || state.floor.transitionId !== transitionId) return;
        complete();
      };
      const gameRoom = host.gameRoom();
      if (state.floor.started && gameRoom?.canReturn)
        settle(gameRoom, gameRoom.canReturn, back, reject);
      else back();
    },
  };
}
