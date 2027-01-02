import type { RouletteViewSnapshot } from "../../../shared/games/roulette/roulette-protocol.ts";
import { EliminationOverlay } from "./presentation/deathmatch/elimination.tsx";
import { NoMoreBets } from "../common/presentation/no-more-bets.tsx";
import { JewelCounter, JewelReveal } from "./presentation/jewel-race/jewel-presentation.tsx";
import { ResultReveal } from "../common/presentation/result-reveal.tsx";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";

/**
 * ラウンドの演出を、脱落、受付終了、宝石、当選番号の順で出す。
 *
 * 使う部品:
 * - EliminationOverlay: 脱落の演出
 * - NoMoreBets: 受付終了の演出
 * - JewelCounter / JewelReveal: 宝石の数と、宝石を獲得した演出
 * - ResultReveal: 当選番号の演出
 */
export function RoundEffects({
  room,
  owner,
  audio,
  previewingBetClose,
  onBetCloseComplete,
  resultNumber,
  onRevealed,
}: {
  room: RouletteViewSnapshot | undefined;
  owner: ChipOwner;
  audio: AudioContext | null;
  /** 開発パネルから、受付終了の演出を流しているか。 */
  previewingBetClose: boolean;
  onBetCloseComplete(): void;
  /** まだ見せ終えていない当選番号。見せるものがなければ null。 */
  resultNumber: number | null;
  /** 当選番号(または宝石)の演出が終わった。 */
  onRevealed(): void;
}) {
  const roomRoundId = room?.round.id;
  const roomPhase = room?.round.phase;
  const match = room?.deathmatch;
  const elimination = match?.elimination;
  const ranked = match?.competition;
  const jewels = ranked?.jewels;
  const showJewel = resultNumber !== null && jewels?.reveal?.roundId === roomRoundId;
  const showJewelCounter =
    jewels &&
    (roomPhase === "open" ||
      roomPhase === "spinning" ||
      showJewel ||
      ranked?.presentation?.kind === "standings");
  return (
    <>
      {room && match && elimination && (
        <EliminationOverlay
          key={elimination.id}
          match={match}
          event={elimination}
          owner={owner}
          audio={audio}
        />
      )}
      {roomPhase === "closed" && <NoMoreBets context={audio} />}
      {previewingBetClose && <NoMoreBets context={audio} onComplete={onBetCloseComplete} />}
      {showJewelCounter && (
        <JewelCounter
          key={"jewel-count-" + (showJewel ? roomRoundId : "total")}
          progress={jewels}
          revealing={showJewel}
        />
      )}
      {showJewel && jewels && (
        <JewelReveal key={roomRoundId} progress={jewels} audio={audio} onComplete={onRevealed} />
      )}
      {resultNumber !== null && !showJewel && (
        <ResultReveal key={roomRoundId} number={resultNumber} onComplete={onRevealed} />
      )}
    </>
  );
}
