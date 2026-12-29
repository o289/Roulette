import { canEndPractice, endPracticeSettings } from "./modes/practice/rules.ts";
import { createRouletteProgress, type RoundDriver, type Seat } from "./progress.ts";
import { createRouletteGameRoom } from "./engine.ts";
import { createDedicatedRoom } from "../../room/dedicated-room.ts";
import {
  createWaitingRoomState,
  resetGameToWaiting,
  roomSnapshot,
  type RoomState,
} from "../../room/room-state.ts";
import { parseRoomRequest } from "../../websocket/handle-message.ts";
import { broadcast } from "../../websocket/broadcast.ts";
import type { CasinoGameMember } from "../../casino-games/game-room.ts";
import type { RoomMessage, RoomRequest } from "../../../../shared/protocol.ts";
import type { GameSettings } from "../../../../shared/games/roulette/settings.ts";
import type { NpcRoster } from "../../../../shared/games/common/npc.ts";
import { CHIP_OWNERS, type ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";

const owners = Object.keys(CHIP_OWNERS) as ChipOwner[];
/** まだつないでいない参加者の仮の接続。最初の受付の間だけ、その人の確定も待つ。 */
const notJoinedYet = () => {};

/** 共通の部屋が、ROULETTE の卓を始める時に渡す内容。 */
export type RouletteTableSeed = {
  host: ChipOwner;
  members: readonly CasinoGameMember[];
  npcs: NpcRoster | undefined;
  settings: GameSettings;
};

/** 開始の内容から、卓の状態を作る。 */
export function newRouletteTableState({ host, members, npcs, settings }: RouletteTableSeed) {
  const state = createWaitingRoomState(members.find(({ owner }) => owner === host)!.token);
  state.sessions = Object.fromEntries(members.map(({ owner, token }) => [owner, token]));
  state.room = { phase: "waiting", settings };
  state.npcs = npcs;
  return state;
}

/**
 * ROULETTE の卓(専用の部屋)。開始の内容で試合を始め、BETから結果までを進める。
 * 待機の画面の操作(設定、NPC、フロア)は、共通の部屋が持つ。
 *
 * 使う部品:
 * - createDedicatedRoom: 接続、再接続、保存と配信
 * - createRouletteProgress: BET、回転、精算、モードごとの進行
 * - createRouletteGameRoom: 試合の開始
 */
export function createRouletteTableRoom(
  state: RoomState,
  save: (state: RoomState) => void,
  {
    now = Date.now,
    random = Math.random,
    npcRandom = Math.random,
    onDelete,
  }: {
    now?: () => number;
    random?: () => number;
    npcRandom?: () => number;
    onDelete?: () => void;
  } = {},
) {
  let driver: RoundDriver | undefined;
  const seats = new Map<ChipOwner, Seat>(
    owners.flatMap((owner) => {
      const token = state.sessions[owner];
      return token ? [[owner, { owner, token, send: null }] as const] : [];
    }),
  );
  const connected = () => [...seats.values()].filter((seat) => seat.send);
  /** joining: 参加の返事を送る時は、まだ接続中にする前なので、その人も参加者に含める。 */
  const snapshot = (owner: ChipOwner, joining?: ChipOwner) =>
    roomSnapshot(
      state,
      owner,
      [
        ...owners.filter((id) => id === joining || seats.get(id)?.send),
        ...owners.filter((id) => state.npcs?.[id]),
      ],
      now(),
    );
  const view = (owner: ChipOwner): RoomMessage => ({ type: "state", state: snapshot(owner) });
  const rejected: RoomMessage = { type: "error", code: "rejected" };

  const room = createDedicatedRoom<ChipOwner, RoomRequest, RoomMessage>(null, {
    read: parseRoomRequest,
    unreadable: { type: "error", code: "invalid" },
    join(request) {
      if (request.type !== "join") return { error: { type: "error", code: "invalid" } };
      const seat = [...seats.values()].find((entry) => entry.token === request.token);
      return seat
        ? { id: seat.owner, token: seat.token }
        : { error: { type: "error", code: "full" } };
    },
    joined: (token, id) => ({ type: "joined", token, state: snapshot(id, id) }),
    replaced: { type: "error", code: "replaced" },
    entered(id, send) {
      const seat = seats.get(id)!;
      // 精算の演出の途中で入り直した人は、待たない。
      const unfinished = roulette.dropPlayback(seat);
      seat.send = send;
      return () => void roulette.finishPlayback(unfinished);
    },
    command,
    disconnected(id) {
      const seat = seats.get(id);
      if (!seat) return;
      seat.send = null;
      roulette.playerDisconnected(seat);
    },
    view,
    save: () => save(state),
  });

  const roulette = createRouletteProgress({
    state,
    seats,
    now,
    random,
    npcRandom,
    isDeleted: room.isDisposed,
    driver: () => driver,
    publishState(sender, accepted) {
      // 最初の受付が締め切られたら、つないでいない人は、切断した人と同じに扱う。
      if (state.round.phase === "closed")
        for (const seat of seats.values()) if (seat.send === notJoinedYet) seat.send = null;
      room.publish((id) => ({
        type: "state",
        state: snapshot(id),
        accepted: id === sender?.owner ? accepted : undefined,
      }));
      roulette.afterPublish();
    },
  });
  const engine = createRouletteGameRoom({
    state,
    now,
    npcRandom,
    readDriver: () => driver,
    prepareRound: (replay) => roulette.prepareRound(replay),
    scheduleDeadline: () => roulette.scheduleDeadline(),
  });

  /** 試合を始める。members のいない席は、始めた時に空ける。 */
  function start(host: ChipOwner, members: readonly CasinoGameMember[], replay: boolean) {
    const started = engine.start({
      host,
      members,
      npcs: state.npcs,
      settings: undefined,
      replay,
    });
    if (started !== true) return false;
    for (const [owner] of seats) {
      if (members.some((member) => member.owner === owner)) continue;
      seats.delete(owner);
      delete state.sessions[owner];
    }
    return true;
  }

  function leave(seat: Seat) {
    const keepsRoom = roulette.keepsRoomOnLeave(seat);
    // NPC がいる部屋と、残す部屋は、最後の1人が抜けたら閉じる。
    const closesWithLast = owners.some((id) => state.npcs?.[id]) || keepsRoom;
    if ((closesWithLast && seats.size === 1) || (seat.token === state.hostToken && !keepsRoom)) {
      roulette.stopNpcs();
      roulette.stop();
      broadcast(seats.values(), (entry) => ({ type: entry === seat ? "left" : "roomClosed" }));
      seats.clear();
      room.dispose();
      onDelete?.();
      return;
    }
    const { owner } = seat;
    seats.delete(owner);
    delete state.sessions[owner];
    seat.send?.({ type: "left" });
    seat.send = null;
    room.drop(owner);
    const wasAwaiting = roulette.dropPlayback(seat);
    if (keepsRoom) {
      if (seat.token === state.hostToken) state.hostToken = seats.values().next().value?.token;
      if (roulette.finishPlayback(wasAwaiting)) return;
    } else if (roulette.playerLeft(owner, wasAwaiting)) return;
    room.publish();
    roulette.afterPublish();
  }

  function command(id: ChipOwner, request: RoomRequest, send: (reply: RoomMessage) => void) {
    const seat = seats.get(id);
    if (!seat || request.type === "join") return;
    if (request.type === "leave") {
      if (
        (request.roundId !== undefined && request.roundId !== state.round.id) ||
        roulette.forbidsLeave(seat)
      )
        return send(rejected);
      return leave(seat);
    }
    if (request.type === "settlementDone") {
      if (state.round.id === request.roundId) roulette.finishPlayback(roulette.dropPlayback(seat));
      return;
    }
    const isHost = seat.token === state.hostToken;
    if (request.type === "endPractice") {
      if (!canEndPractice(isHost, state.practice)) return send(rejected);
      roulette.cancelRound();
      resetGameToWaiting(state, endPracticeSettings(state.room?.settings));
      room.publish((owner) => ({
        type: "state",
        state: snapshot(owner),
        accepted: owner === id ? "endPractice" : undefined,
      }));
      return;
    }
    if (request.roundId !== state.round.id) return send(rejected);
    if (request.type === "startGame" || request.type === "rematch") {
      const members = connected().map(({ owner, token }) => ({ owner, token }));
      if (!isHost || !start(id, members, request.type === "rematch")) return send(rejected);
      room.publish((owner) => ({
        type: "state",
        state: snapshot(owner),
        accepted: owner === id ? request.type : undefined,
      }));
      roulette.afterPublish();
      roulette.scheduleDeadline();
      return;
    }
    if (state.room?.phase !== "playing") return send(rejected);
    switch (request.type) {
      case "selectBluffVote":
      case "confirmBluffVote":
      case "closeBluffVote":
        if (!roulette.handleBluffCommand(seat, request, isHost)) send(rejected);
        return;
      case "start":
        if (!roulette.handleStart(seat, isHost)) send(rejected);
        return;
      case "place":
      case "undo":
      case "exchange":
      case "confirmBet":
        if (!roulette.handleBet(seat, request)) send(rejected);
        return;
      default:
        send(rejected);
    }
  }

  return {
    connect: room.connect,
    /** 共通の部屋から渡された内容で、試合を始める。始められない時は false。 */
    startFromCommon() {
      if (state.room?.phase !== "waiting") return false;
      const host = [...seats.values()].find((seat) => seat.token === state.hostToken);
      if (!host) return false;
      const members = [...seats.values()].map(({ owner, token }) => ({ owner, token }));
      for (const seat of seats.values()) seat.send ??= notJoinedYet;
      if (!start(host.owner, members, false)) return false;
      room.publish();
      roulette.afterPublish();
      roulette.scheduleDeadline();
      return true;
    },
    getPhase: () => state.room?.phase ?? "waiting",
    bindRoundDriver(next: RoundDriver) {
      driver = next;
      roulette.resume();
      return () => {
        if (driver === next) {
          roulette.suspend();
          driver = undefined;
        }
      };
    },
    dispose() {
      roulette.suspend();
      room.dispose();
    },
    rouletteVariant: roulette.rouletteVariant,
    advance: roulette.advance,
    publishWheel: roulette.publishWheel,
    failSpin: roulette.failSpin,
    beginSettlement: roulette.beginSettlement,
    expireSettlement: roulette.expireSettlement,
    expireBetting: roulette.expireBetting,
    expireElimination: roulette.expireElimination,
    expirePresentation: roulette.expirePresentation,
    expireBluff: roulette.expireBluff,
    bluffTransitionTime: roulette.bluffTransitionTime,
    bluffSpin: roulette.bluffSpin,
    acceptBluffSpin: roulette.acceptBluffSpin,
    rejectBluffSpin: roulette.rejectBluffSpin,
  };
}
