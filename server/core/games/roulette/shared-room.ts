/**
 * 共通の部屋で動く間の ROULETTE の部品。共通の部屋は、進行をここから呼ぶ。
 */
import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import { DEFAULT_GAME_SETTINGS } from "../../../../shared/games/roulette/settings.ts";
import type { RoomCommand } from "../../../../shared/protocol.ts";
import { resetGameToWaiting } from "../../room/room-state.ts";
import { canReleaseSeat } from "./bets.ts";
import { canEndPractice, endPracticeSettings } from "./modes/practice/rules.ts";
import { createRouletteProgress, type RoomHost, type Seat } from "./progress.ts";
import { confirmRoomSettings } from "./room-settings.ts";

export function createRouletteSharedRoom(host: RoomHost) {
  const { state, publishState } = host;
  const progress = createRouletteProgress(host);

  function endPractice(seat: Seat) {
    progress.cancelRound();
    resetGameToWaiting(state, endPracticeSettings(state.room?.settings));
    publishState(seat, "endPractice");
  }

  /** 試合後の片付け。参加者・NPC・ルール設定を残して、待機状態にする。 */
  function resetFinishedMatch() {
    if (state.room?.phase !== "finished" || state.round.phase !== "finished") return false;
    progress.stop();
    resetGameToWaiting(state, state.room.settings);
    return true;
  }

  return {
    /** 時間と回転の係が呼ぶもの。共通の部屋は、そのまま公開する。 */
    driverCalls: {
      expireBetting: progress.expireBetting,
      expireElimination: progress.expireElimination,
      expirePresentation: progress.expirePresentation,
      advance: progress.advance,
      beginSettlement: progress.beginSettlement,
      expireSettlement: progress.expireSettlement,
      publishWheel: progress.publishWheel,
      failSpin: progress.failSpin,
      expireBluff: progress.expireBluff,
      bluffTransitionTime: progress.bluffTransitionTime,
      bluffSpin: progress.bluffSpin,
      acceptBluffSpin: progress.acceptBluffSpin,
      rejectBluffSpin: progress.rejectBluffSpin,
    },
    rouletteVariant: progress.rouletteVariant,
    resume: progress.resume,
    suspend: progress.suspend,
    prepareRound: progress.prepareRound,
    scheduleDeadline: progress.scheduleDeadline,
    afterPublish: progress.afterPublish,
    keepsRoomOnLeave: progress.keepsRoomOnLeave,
    forbidsLeave: progress.forbidsLeave,
    playerLeft: progress.playerLeft,
    playerDisconnected: progress.playerDisconnected,
    dropPlayback: progress.dropPlayback,
    finishPlayback: progress.finishPlayback,

    /** 部屋を閉じる時に、NPCと予約を止める。 */
    close() {
      progress.stopNpcs();
      progress.stop();
    },

    /** 試合の途中の席を残すモード(順位戦と練習)。新しい人も入れない。 */
    holdsSeats: () => Boolean(state.deathmatch || state.practice),
    /** 切れた人の席を空けてよいか。 */
    canReleaseSeat: (owner: ChipOwner) =>
      state.room?.phase === "waiting" || canReleaseSeat(state.ledger, owner),

    /** 精算の演出が終わった知らせ。 */
    settlementDone(seat: Seat, roundId: number | undefined) {
      if (state.round.id === roundId) progress.finishPlayback(progress.dropPlayback(seat));
    },

    /** 地図からゲームに入れる状態か。 */
    canEnterGame: () => state.round.phase === "open" && !state.ledger.bets.length,

    /** フロアに戻れる状態か(試合の後か、BETのない待機)。 */
    canReturnToFloor() {
      const finished = state.room?.phase === "finished" && state.round.phase === "finished";
      const idleWaiting =
        state.room?.phase === "waiting" &&
        state.round.phase === "open" &&
        state.ledger.bets.length === 0;
      return finished || idleWaiting;
    },

    /** フロアに戻る時の片付け。ルール設定は既定に戻す。 */
    resetForFloor() {
      resetGameToWaiting(state, DEFAULT_GAME_SETTINGS);
    },

    resetFinishedMatch,

    returnToWaiting(seat: Seat) {
      if (!resetFinishedMatch()) return false;
      publishState(seat, "returnToWaiting");
      return true;
    },

    /** 練習の終了。受け付けられない場合は false。 */
    handleEndPractice(seat: Seat, isHost: boolean) {
      if (!canEndPractice(isHost, state.practice)) return false;
      endPractice(seat);
      return true;
    },

    /** 待機中のルール設定。受け付けられない場合は false。 */
    updateSettings(seat: Seat, isHost: boolean, settings: unknown) {
      if (!state.room) return false;
      const room = confirmRoomSettings(state.room, isHost ? "host" : "participant", settings);
      if (!room) return false;
      state.room = room;
      if (room.settings.mode === "practice") state.npcs = undefined;
      publishState(seat, "updateSettings");
      return true;
    },

    /** 練習では、NPCを操作できない。 */
    forbidsNpc: () => state.room?.settings.mode === "practice",

    /** 試合中の命令(BLUFFの投票、回転、BET)。受け付けられない場合は false。 */
    handleMatchCommand(
      seat: Seat,
      command: RoomCommand,
      isHost: boolean,
      startRound?: (roundId: number) => void,
    ) {
      if (state.room?.phase === "waiting" || state.room?.phase === "finished") return false;

      if (
        command.type === "selectBluffVote" ||
        command.type === "confirmBluffVote" ||
        command.type === "closeBluffVote"
      )
        return progress.handleBluffCommand(seat, command, isHost);
      if (command.type === "start") return progress.handleStart(seat, isHost, startRound);
      return progress.handleBet(seat, command);
    },
  };
}
