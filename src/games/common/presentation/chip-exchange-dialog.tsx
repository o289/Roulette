import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  CHIP_AMOUNT_UNIT,
  CHIP_DENOMINATIONS,
  type ChipDenomination,
  type ChipOwner,
} from "../../../../shared/games/common/state/chip-model.ts";
import {
  exchangeStep,
  quoteExchange,
} from "../../../../shared/games/common/state/chip-exchange.ts";
import {
  countChips,
  type ChipCounts,
} from "../../../../shared/games/common/state/player-chip-wallet.ts";
import { ChipSwatch } from "./chip-swatch.tsx";
import { MatchCountdown } from "./match-countdown.tsx";
import "../../../styles/chip-exchange.css";

export type ExchangeOrder = { from: ChipDenomination; to: ChipDenomination; count: number };
type Props = {
  /** 操作しているプレイヤー。チップの色は金額で決まるので、見た目には使わない。 */
  owner: ChipOwner;
  held: ChipCounts;
  selection: readonly ChipDenomination[];
  assets: number;
  endsAt?: number;
  pending: boolean;
  serverError?: string;
  onExchange(order: ExchangeOrder): boolean;
  onDismiss(): void;
};

const format = new Intl.NumberFormat("ja-JP");
const coins = (count: number) => format.format(count) + "枚";

export function ChipExchangeDialog({
  held,
  selection,
  assets,
  endsAt,
  pending,
  serverError,
  onExchange,
  onDismiss,
}: Props) {
  const reserved = useMemo(() => countChips(selection), [selection]);
  const available = (value: ChipDenomination) => Math.max(0, held[value] - reserved[value]);
  const [from, setFrom] = useState<ChipDenomination>(() =>
    available(100) > 0 ? 100 : (CHIP_DENOMINATIONS.find((value) => available(value) > 0) ?? 100),
  );
  const [to, setTo] = useState<ChipDenomination>(from === 5 ? 10 : 5);
  const [input, setInput] = useState("1");
  const [failed, setFailed] = useState(false);
  const submitted = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const count = /^\d+$/.test(input) ? Number(input) : NaN;
  const step = exchangeStep(from, to);
  const max = Math.floor(available(from) / step) * step;
  const quote = quoteExchange(held, from, to, count, reserved[from]);
  let error = "";
  if (input && !quote) {
    if (!Number.isSafeInteger(count) || count < 1)
      error = "両替枚数は1以上の整数を入力してください。";
    else if (count > available(from)) error = "両替に使える枚数を超えています。";
    else error = `${coins(step)}単位で指定してください。`;
  }

  useLayoutEffect(() => {
    const current = dialog.current;
    const previous = document.activeElement;
    current?.showModal();
    return () => {
      current?.close();
      if (previous instanceof HTMLElement && previous.isConnected && !previous.matches(":disabled"))
        previous.focus();
    };
  }, []);

  function changePair(nextSource: ChipDenomination, nextTarget: ChipDenomination) {
    const unit = exchangeStep(nextSource, nextTarget);
    const maximum = Math.floor(available(nextSource) / unit) * unit;
    const candidate = Number.isSafeInteger(count) ? Math.floor(count / unit) * unit : unit;
    setFrom(nextSource);
    setTo(nextTarget);
    setInput(maximum ? String(Math.min(maximum, Math.max(unit, candidate))) : "");
    setFailed(false);
  }

  function changeCount(next: string) {
    submitted.current = false;
    setInput(next);
    setFailed(false);
  }

  const amount = (value: ChipDenomination) => {
    const total = from * count;
    return Number.isSafeInteger(total) &&
      count > 0 &&
      count <= available(from) &&
      total % value === 0
      ? coins(total / value)
      : "両替不可";
  };
  return (
    <dialog
      ref={dialog}
      className="chip-exchange"
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!quote || pending || submitted.current) return;
          submitted.current = true;
          if (onExchange({ from, to, count })) setInput("");
          else {
            submitted.current = false;
            setFailed(true);
          }
        }}
      >
        <header className="chip-exchange-header">
          <h2 id={title}>CHIP EXCHANGE</h2>
          <p>コイン両替</p>
          <button type="button" aria-label="両替を閉じる" onClick={onDismiss}>
            ×
          </button>
        </header>
        <div className="chip-exchange-asset">
          <span>保有資産</span>
          <strong>{format.format(assets)}</strong>
          {endsAt !== undefined && (
            <span className="chip-exchange-timer">
              BET受付 <MatchCountdown endsAt={endsAt} />
            </span>
          )}
        </div>
        <fieldset disabled={pending}>
          <legend>両替するコイン</legend>
          <div className="chip-exchange-options">
            {CHIP_DENOMINATIONS.map((value) => (
              <button
                type="button"
                key={value}
                disabled={available(value) === 0}
                aria-pressed={value === from}
                aria-label={`${format.format(value)}を両替元に選択`}
                onClick={() => {
                  submitted.current = false;
                  changePair(value, value === to ? (value === 5 ? 10 : 5) : to);
                }}
              >
                <ChipSwatch value={value} />
                <span>両替可 {coins(available(value))}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset disabled={pending}>
          <legend>両替枚数</legend>
          <div className="chip-exchange-quantity">
            <button
              type="button"
              aria-label="両替枚数を減らす"
              disabled={!Number.isSafeInteger(count) || count <= step}
              onClick={() =>
                changeCount(
                  String(Math.max(step, Math.min(max, Math.ceil(count / step) * step - step))),
                )
              }
            >
              −
            </button>
            <input
              id={title + "-count"}
              aria-label="両替枚数"
              inputMode="numeric"
              value={input}
              aria-invalid={Boolean(error)}
              onChange={(event) => changeCount(event.target.value)}
            />
            <button
              type="button"
              aria-label="両替枚数を増やす"
              disabled={!max || count >= max}
              onClick={() =>
                changeCount(
                  String(
                    Math.max(
                      step,
                      Math.floor((Number.isSafeInteger(count) ? count : 0) / step) * step + step,
                    ),
                  ),
                )
              }
            >
              ＋
            </button>
            <button type="button" disabled={!max} onClick={() => changeCount(String(max))}>
              MAX
            </button>
          </div>
          <p className="chip-exchange-range">
            単位 {coins(step)} · 最大 {coins(max)}
          </p>
        </fieldset>
        <fieldset disabled={pending}>
          <legend>受け取るコイン</legend>
          <div className="chip-exchange-options">
            {/* 2.5は、端数やあまりが出た時だけ配るので、両替では受け取れない。 */}
            {CHIP_DENOMINATIONS.filter((value) => value !== from && value !== CHIP_AMOUNT_UNIT).map(
              (value) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={value === to}
                  aria-label={`${format.format(value)}を両替先に選択`}
                  onClick={() => {
                    submitted.current = false;
                    changePair(from, value);
                  }}
                >
                  <ChipSwatch value={value} />
                  <span>{amount(value)}</span>
                </button>
              ),
            )}
          </div>
        </fieldset>
        <div className="chip-exchange-total">
          <span>両替金額</span>
          <strong>{quote ? format.format(quote.amount) : "—"}</strong>
        </div>
        <section className="chip-exchange-preview" aria-label="両替後の保有枚数">
          <h3>両替後の保有枚数</h3>
          {[from, to].map((value) => (
            <p key={value}>
              <b>{format.format(value)}</b>
              <span>
                {coins(held[value])} <i aria-hidden="true">→</i>{" "}
                <strong>{quote ? coins(quote.held[value]) : "—"}</strong>
              </span>
            </p>
          ))}
        </section>
        {(error || failed || serverError) && (
          <p role="alert" className="chip-exchange-error">
            {error || serverError || "両替できませんでした。もう一度お試しください。"}
          </p>
        )}
        <button className="chip-exchange-confirm" type="submit" disabled={!quote || pending}>
          {pending ? "反映中…" : "両替を確定"}
        </button>
      </form>
    </dialog>
  );
}
