import { useMemo } from "react";
import {
  DOUBLE_ZERO,
  EUROPEAN_RED_NUMBERS,
  jewelPocket,
  pocketLabel,
  type RouletteVariant,
} from "../../../../shared/roulette.ts";
import { getBoardBet } from "../../board/board-model.ts";
import { betOutcomes, type BetOutcome } from "../../state/bet-outcome.ts";
import type { PlacedBetChip } from "../../state/board-bets.ts";
import type { ChipOwner } from "../../state/chip-model.ts";
import { BET_GUIDE, grossBetMultiplier } from "../bet-guide-data.ts";
import "../../../styles/bet-outcome.css";

const number = new Intl.NumberFormat("ja-JP");
const signed = (value: number) =>
  value > 0 ? "+" + number.format(value) : value < 0 ? "−" + number.format(-value) : "±0";
const color = (pocket: number) =>
  jewelPocket(pocket)?.color ??
  (pocket === 0 || pocket === DOUBLE_ZERO
    ? "#1f7a4d"
    : EUROPEAN_RED_NUMBERS.has(pocket)
      ? "#b3202a"
      : "#17151a");

type Props = {
  bets: readonly PlacedBetChip[];
  owner: ChipOwner;
  variant: RouletteVariant;
  /** 一覧の下に添える注意書き。 */
  note?: string;
};

/** ルーレット視点で出す「当たり目」の一覧。自分のBETがなければ何も出さない。 */
export function BetOutcomePanel({ bets, owner, variant, note }: Props) {
  const view = useMemo(() => betOutcomes(bets, owner, variant), [bets, owner, variant]);
  if (!view) return null;
  const at = new Map(view.outcomes.map((outcome) => [outcome.pocket, outcome]));
  const zeros = [0, DOUBLE_ZERO].filter((pocket) => at.has(pocket));
  const others = view.outcomes.filter(({ pocket }) => !zeros.includes(pocket));
  const cell = (outcome: BetOutcome, className = "") => (
    <li
      key={outcome.pocket}
      className={`bet-outcome-cell is-${outcome.result} ${
        outcome.net === view.maxNet && view.maxNet > 0 ? "is-best" : ""
      } ${className}`}
    >
      <span>
        <i style={{ background: color(outcome.pocket) }} />
        <b>{pocketLabel(outcome.pocket)}</b>
      </span>
      <span>{outcome.result === "lose" ? "" : signed(outcome.net)}</span>
    </li>
  );
  const count = (result: BetOutcome["result"]) =>
    view.outcomes.filter((outcome) => outcome.result === result).length;
  return (
    <section className="bet-outcome" aria-label="当たり目">
      <header>
        <h2>当たり目</h2>
        <span>BET合計 {number.format(view.total)}</span>
      </header>
      <ul className="bet-outcome-bets">
        {view.bets.map(({ betId, amount }) => {
          const bet = getBoardBet(betId, variant)!;
          const name = BET_GUIDE.find((entry) => entry.id === bet.type)?.name ?? "";
          return (
            <li key={betId}>
              <span>
                {bet.label} {name} <small>({grossBetMultiplier(bet)}倍)</small>
              </span>
              <span>{number.format(amount)}</span>
            </li>
          );
        })}
      </ul>
      <p className="bet-outcome-summary">
        <span>
          プラスになる確率{" "}
          <b>
            {view.winCount}/{view.outcomes.length}
          </b>
        </span>
        <span>
          最大 <b>{signed(view.maxNet)}</b>
        </span>
      </p>
      <ul className="bet-outcome-grid">
        {/* 0の行を埋めて、下の番号の列がずれないようにする。 */}
        {zeros.map((pocket, index) =>
          cell(
            at.get(pocket)!,
            zeros.length === 1 ? "is-wide" : index === zeros.length - 1 ? "is-double" : "",
          ),
        )}
        {others.map((outcome) => cell(outcome))}
      </ul>
      <p className="bet-outcome-legend">
        <span className="is-win">プラス {view.winCount}</span>
        <span className="is-partial">一部戻る(プラスなし) {count("partial")}</span>
        <span className="is-lose">全部失う {count("lose")}</span>
      </p>
      <p className="bet-outcome-note">
        数字は、その番号が出た時の収支(戻る額 − BET合計)
        {note && <span>{note}</span>}
      </p>
    </section>
  );
}
