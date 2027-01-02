import type { ReactNode } from "react";
import type { DeathmatchState } from "../../../shared/games/roulette/public-room-state.ts";
import type { RouletteViewSnapshot } from "../../../shared/games/roulette/roulette-protocol.ts";
import type { RouletteSession } from "./roulette-session.ts";
import {
  TargetAssets,
  showTargetAssets,
} from "./presentation/target-race/target-race-presentation.tsx";
import {
  FinalRoundBanner,
  RankedLeaderboard,
} from "./presentation/standings/ranked-presentation.tsx";
import { BluffPresentation } from "./presentation/bluff/bluff-presentation.tsx";
import { MatchControls } from "./presentation/deathmatch/match-controls.tsx";
import { hidesMatchControls } from "./presentation/bet-outcome/bet-outcome-layout.ts";
import { PracticeChipCount } from "./presentation/chip-limit-notice/chip-limit-notice.tsx";
import type { PlacedBetChip } from "../../../shared/games/common/state/board-bets.ts";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";

/**
 * 練習モードの欄(BET確定の人数、置いた枚数、確定と終了のボタン)を出す。
 *
 * 使う部品:
 * - PracticeChipCount: 自分が置いたコインの枚数を出す
 */
export function PracticePanel({
  practice,
  bets,
  owner,
  betting,
  confirmed,
  confirmDisabled,
  onConfirm,
  endButton,
}: {
  practice: NonNullable<RouletteViewSnapshot["practice"]>;
  bets: readonly PlacedBetChip[];
  owner: ChipOwner;
  /** BET受付中か。 */
  betting: boolean;
  confirmed: boolean;
  confirmDisabled: boolean;
  onConfirm(): void;
  endButton: ReactNode;
}) {
  return (
    <aside className="match-controls practice-controls" aria-label="プラクティスモード">
      <h2>PRACTICE MODE</h2>
      <p>プラクティスモード</p>
      <p>
        BET確定 {practice.confirmed.length} / {practice.playerCount}
      </p>
      <PracticeChipCount count={bets.filter((chip) => chip.owner === owner).length} />
      {betting && (
        <button
          className="match-confirm"
          type="button"
          disabled={confirmDisabled}
          onClick={onConfirm}
        >
          {confirmed ? "BET確定済み" : "BETを確定"}
        </button>
      )}
      {endButton}
    </aside>
  );
}

/**
 * モードごとの表示を、条件に合う時に出す。
 *
 * 使う部品:
 * - TargetAssets: 目標額を出す(showTargetAssets が出す段階を決める)
 * - RankedLeaderboard: 順位表を出す
 * - FinalRoundBanner: 最終ラウンドの帯を出す
 * - BluffPresentation: BLUFF の役割、投票、結果の画面を出す
 * - MatchControls: デスマッチの操作欄を出す(hidesMatchControls が隠すかを決める)
 */
export function ModeOverlays({
  session,
  owner,
  bets,
  audio,
  bluffOverlay,
  outcomeShown,
  resultShown,
  canBet,
}: {
  session: Pick<RouletteSession, "room" | "roomPending" | "roomStatus" | "send">;
  owner: ChipOwner;
  bets: readonly PlacedBetChip[];
  audio: AudioContext | null;
  /** BLUFF の画面が、卓を覆っているか。 */
  bluffOverlay: boolean;
  /** 当たり目の一覧を出しているか。 */
  outcomeShown: boolean;
  /** 試合結果の画面を出しているか。 */
  resultShown: boolean;
  canBet: boolean;
}) {
  const { room, roomPending, roomStatus, send } = session;
  const roomPhase = room?.round.phase;
  const match: DeathmatchState | undefined = room?.deathmatch;
  const ranked = match?.competition;
  const presentation = ranked?.presentation;
  const elimination = match?.elimination;
  const bluffView = room?.bluff;
  return (
    <>
      {match &&
        ranked?.targetAssets !== undefined &&
        showTargetAssets(roomPhase, presentation?.kind === "standings") && (
          <TargetAssets amount={ranked.targetAssets} round={match.roundNumber} />
        )}
      {match && ranked && (
        <RankedLeaderboard
          owner={owner}
          match={match}
          visible={
            !resultShown &&
            !elimination &&
            (roomPhase === "open" || presentation?.kind === "standings")
          }
          audio={audio}
        />
      )}
      {presentation?.kind === "finalRound" && (
        <FinalRoundBanner key={presentation.id} event={presentation} audio={audio} />
      )}
      {room && bluffView && (
        <BluffPresentation
          view={bluffView}
          owner={room.owner}
          npcs={room.npcs}
          round={match?.roundNumber ?? 1}
          pocket={"number" in room.round ? room.round.number : undefined}
          active={match?.players[room.owner]?.eliminated === false}
          host={room.role === "host"}
          pending={roomPending}
          error={roomStatus}
          send={send}
          audio={audio}
        />
      )}
      {room?.deathmatch &&
        !bluffOverlay &&
        !elimination &&
        !resultShown &&
        !presentation &&
        !hidesMatchControls({ outcomeShown, ranked: Boolean(ranked), bets, owner }) && (
          <MatchControls state={room} canBet={canBet} send={send} />
        )}
    </>
  );
}
