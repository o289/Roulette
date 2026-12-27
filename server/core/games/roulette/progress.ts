import { DEFAULT_ROULETTE_VARIANT } from "../../../../shared/games/common/roulette.ts";
import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import { participants } from "../../game-modes/deathmatch/rules.ts";
import { createBetting } from "./betting.ts";
import { createBluffFlow } from "./bluff-flow.ts";
import type { RoomContext, RoomHost, Seat } from "./context.ts";
import { createMatchFlow } from "./match-flow.ts";

export type { Accepted, RoomHost, RoundDriver, Seat } from "./context.ts";

/** ROULETTEの進行の入口。共通の部屋は、ここだけを呼ぶ。 */
export function createRouletteProgress(room: RoomHost) {
  const { state, now, publishState, driver } = room;
  const livePlayers = () =>
    state.deathmatch
      ? participants(state.deathmatch)
          .filter(([, player]) => !player.eliminated)
          .map(([owner]) => owner)
      : [];
  const rouletteVariant = () => state.room?.settings.variant ?? DEFAULT_ROULETTE_VARIANT;
  const context: RoomContext = { ...room, livePlayers, rouletteVariant };

  const betting = createBetting(context);
  const bluff = createBluffFlow(context, {
    advance: (action) => flow.advance(action),
    awaitingPlaybackCount: () => flow.awaitingPlayback.size,
    scheduleDeadline: betting.scheduleDeadline,
  });
  const flow = createMatchFlow(context, {
    scheduleDeadline: betting.scheduleDeadline,
    prepareBluffRound: bluff.prepareBluffRound,
    startDiscussion: bluff.startDiscussion,
    bluffFunds: bluff.bluffFunds,
  });

  function stopTimers() {
    betting.stopDeadline();
    flow.stopPresentation();
    bluff.stopBluff();
  }

  /** 進行中の回を捨てる時に使う。回転と演出の待ちも取り消す。 */
  function cancelRound() {
    driver()?.cancelRound?.();
    flow.awaitingPlayback.clear();
  }

  /** 試合後の片付けと、部屋の削除で使う。 */
  function stop() {
    cancelRound();
    stopTimers();
  }

  /** 参加者の精算の演出を待つのをやめる。待っていた場合は true。 */
  const dropPlayback = (seat: Seat) => flow.awaitingPlayback.delete(seat);

  /** 最後の1人の演出が終わっていれば、次に進む。進んだ場合は true。 */
  const finishPlayback = (dropped: boolean) =>
    dropped && flow.awaitingPlayback.size === 0 && Boolean(flow.advance("next"));

  /** 観戦中や順位戦の結果画面では、抜けても部屋を閉じない。 */
  function keepsRoomOnLeave(seat: Seat) {
    const spectator =
      state.room?.phase === "playing" &&
      state.deathmatch &&
      Object.keys(state.npcs ?? {}).length > 0 &&
      state.deathmatch.players[seat.owner]?.eliminated &&
      participants(state.deathmatch).every(
        ([owner, player]) => state.npcs?.[owner] || player.eliminated,
      );
    const rankedResults = Boolean(
      state.deathmatch?.competition && state.room?.phase === "finished",
    );
    return Boolean(spectator) || rankedResults;
  }

  /**
   * 試合中のゲストの退出は断る。抜けると、投票先・最少人数・順位表が崩れる。
   * 脱落した人は結果に関わらないので抜けられる。練習には崩れる結果がない。
   */
  const forbidsLeave = (seat: Seat) =>
    state.room?.phase === "playing" &&
    !state.practice &&
    seat.token !== state.hostToken &&
    !state.deathmatch?.players[seat.owner]?.eliminated;

  /** 抜けた参加者を試合から外す。状態の配信まで済んだ場合は true。 */
  function playerLeft(owner: ChipOwner, wasAwaiting: boolean) {
    const removeBets = () => {
      state.ledger = {
        ...state.ledger,
        bets: state.ledger.bets.filter((bet) => bet.owner !== owner),
      };
    };
    if (state.practice) {
      state.practice = {
        ...state.practice,
        confirmed: state.practice.confirmed.filter((confirmed) => confirmed !== owner),
      };
      if (state.round.phase === "open") {
        removeBets();
        if (betting.closePracticeBetting()) return true;
      }
    }
    if (state.room?.phase === "playing" && state.deathmatch) {
      const players = { ...state.deathmatch.players };
      delete players[owner];
      state.deathmatch = { ...state.deathmatch, players };
      const survivors = participants(state.deathmatch).filter(([, player]) => !player.eliminated);
      if (survivors.length <= 1 && !state.deathmatch.result) {
        stop();
        state.ledger = { ...state.ledger, bets: [] };
        state.settlement = null;
        const { elimination: _, ...match } = state.deathmatch;
        const winners = survivors.map(([winner]) => winner);
        state.deathmatch = {
          ...match,
          endsAt: null,
          finishedAt: now(),
          result: { kind: winners.length ? "win" : "draw", winners },
        };
        state.round = { ...state.round, phase: "finished" };
        state.room = { ...state.room, phase: "finished" };
      } else if (state.round.phase === "open") {
        removeBets();
        if (survivors.every(([, player]) => player.confirmed) && betting.closeMatchBetting())
          return true;
      }
    }
    if (finishPlayback(wasAwaiting)) return true;
    return bluff.removeVotesFor(owner);
  }

  /** 切断した参加者を待たずに、進められるところまで進める。 */
  function playerDisconnected(seat: Seat) {
    finishPlayback(dropPlayback(seat));
    // 練習は期限がないので、残りの全員が確定済みならここで締め切る。
    betting.closePracticeBetting();
  }

  /** ゲーム開始の時に、前の回の予約を片付ける。 */
  function prepareRound(replay: boolean) {
    bluff.stopBluff();
    if (replay) cancelRound();
    if (state.room?.settings.mode === "bluff") bluff.prepareBluffRound();
  }

  /** 回転と時間の係がつながった時に、予約を入れ直す。 */
  function resume() {
    betting.scheduleDeadline();
    flow.scheduleElimination();
    flow.schedulePresentation();
    bluff.scheduleBluff();
    if (state.round.phase === "bluffPreparing") driver()?.prepareBluff?.(state.round.id);
    betting.syncNpcs();
  }

  /** 係が外れる時に、予約を取り消す。 */
  function suspend() {
    betting.stopNpcs();
    stopTimers();
  }

  /** 回転の開始とやり直し。受け付けられない場合は false。 */
  function handleStart(seat: Seat, isHost: boolean, startRound?: (roundId: number) => void) {
    if (isHost && state.round.phase === "retry" && state.bluff && !state.bluff.spin) {
      state.round = { id: state.round.id, phase: "bluffPreparing" };
      driver()?.prepareBluff?.(state.round.id);
      publishState(seat, "start");
      return true;
    }
    const managed = state.deathmatch || state.practice;
    if (managed && (!isHost || state.round.phase !== "retry")) return false;
    const play = managed ? driver()?.playRound : startRound;
    if (!play || !flow.advance("close", seat)) return false;
    play(state.round.id);
    return true;
  }

  return {
    rouletteVariant,
    afterPublish: betting.syncNpcs,
    stopNpcs: betting.stopNpcs,
    stop,
    cancelRound,
    resume,
    suspend,
    prepareRound,
    keepsRoomOnLeave,
    forbidsLeave,
    playerLeft,
    playerDisconnected,
    dropPlayback,
    finishPlayback,
    handleStart,
    handleBet: betting.handleBet,
    handleBluffCommand: bluff.handleBluffCommand,
    scheduleDeadline: betting.scheduleDeadline,
    expireBetting: betting.expireBetting,
    expireElimination: flow.expireElimination,
    expirePresentation: flow.expirePresentation,
    advance: (action: "spin" | "result") => flow.advance(action),
    beginSettlement: flow.beginSettlement,
    expireSettlement: flow.expireSettlement,
    publishWheel: flow.publishWheel,
    failSpin: flow.failSpin,
    expireBluff: bluff.expireBluff,
    bluffTransitionTime: bluff.bluffTransitionTime,
    bluffSpin: bluff.bluffSpin,
    acceptBluffSpin: bluff.acceptBluffSpin,
    rejectBluffSpin: bluff.rejectBluffSpin,
  };
}
