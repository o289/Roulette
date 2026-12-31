import type { SplenderPhase } from "../../../shared/games/splender-roulette/splender-roulette.ts";

export type PhaseAnnouncement = "bet" | "splender";

/**
 * 段階の移り変わりから、出す案内を決める。
 * SPLENDER の案内は、配当の後(誰も賭けずに配当がない時は、BET受付の後)の最初の手番だけ。前の段階がない時(画面を開いた直後、再接続の直後)は出さない。
 */
export function phaseAnnouncement(
  previous: SplenderPhase | null,
  current: SplenderPhase,
): PhaseAnnouncement | null {
  if (previous === null) return null;
  if (current === "betting") return previous === "betting" ? null : "bet";
  const afterBets = previous === "payout" || previous === "betting";
  return afterBets && current === "choosing" ? "splender" : null;
}

/** 案内のベルの音。`at` は演出の開始からの秒数、`freq` は高さ(Hz)。 */
const BELLS = {
  bet: [
    { at: 0.62, freq: 784, volume: 0.5 },
    { at: 0.8, freq: 659, volume: 0.4 },
  ],
  splender: [
    { at: 0.56, freq: 988, volume: 0.35 },
    { at: 0.68, freq: 1319, volume: 0.35 },
    { at: 0.8, freq: 1976, volume: 0.3 },
  ],
} as const;

export function announceBells(kind: PhaseAnnouncement) {
  return BELLS[kind];
}
