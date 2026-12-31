// 共通のBETの流れ(`server/core/betting/bet-flow.ts`)を、2種類の台帳のアダプターで確かめる。
// ROULETTE の台帳(チップ1枚ずつ)と、SPLENDER の台帳(まとめた形)が、同じ関数で動くこと。
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { chipStake, type BetCommand } from "../../shared/games/common/bet-command.ts";
import { JEWEL_POCKETS } from "../../shared/games/common/roulette.ts";
import { ALL_JEWELS_BET_ID } from "../../shared/games/common/roulette-rules.ts";
import { canTargetBet, runBetCommand, type BetBook } from "../../server/core/betting/bet-flow.ts";
import { applyBetCommand } from "../../server/core/games/roulette/bets.ts";
import {
  splenderBook,
  emptyBalance,
  type Wallet,
} from "../../server/core/games/splender-roulette/betting.ts";
import { createPlayerRound } from "../../shared/games/common/state/player-chip-wallet.ts";
import type { SplenderGemAsset } from "../../shared/games/splender-roulette/splender-roulette.ts";

const ruby = `straight:${JEWEL_POCKETS[0].id}`;
const sapphire = `straight:${JEWEL_POCKETS[1].id}`;

// ---- ROULETTE の台帳: `applyBetCommand`(中で共通の流れを呼ぶ) ----

test("ROULETTE の台帳でも、宝石盤の区分の排他と、取り消し後の切替が、共通の流れで判定される", () => {
  const start = createPlayerRound();
  const place = (ledger: typeof start, betId: string) =>
    applyBetCommand(ledger, "red", { type: "place", betId, values: [10] }, false, "jewelry");
  let ledger = place(start, ruby);
  assert.equal(ledger.bets.length, 1);
  ledger = place(ledger, ruby); // 同じ区分への追加は受け付ける
  assert.equal(ledger.bets.length, 2);
  assert.equal(place(ledger, sapphire), ledger); // 別の宝石は拒否(同じ台帳を返す)
  assert.equal(place(ledger, "straight:12"), ledger); // 通常のBETも拒否
  assert.equal(place(ledger, ALL_JEWELS_BET_ID), ledger);
  const undone = applyBetCommand(applyBetCommand(ledger, "red", { type: "undo" }), "red", {
    type: "undo",
  });
  assert.equal(undone.bets.length, 0);
  assert.equal(place(undone, ALL_JEWELS_BET_ID).bets.length, 1);
});

// ---- 同じ流れを、2つの台帳に通す ----

type Gem = SplenderGemAsset;
const walletBook = (): BetBook<Wallet, Gem> => splenderBook(() => `bet-${Math.random()}`);
const wallet = (): Wallet => ({ bets: [], balance: { ...emptyBalance(10000), ruby: 5 } });

test("SPLENDER の台帳: 置く、取り消す、確定が、共通の流れで動く", () => {
  const book = walletBook();
  const place: BetCommand<Gem> = { type: "place", betId: "straight:1", stake: chipStake([1000]) };
  const placed = runBetCommand(book, wallet(), "red", place, "jewelry");
  assert.ok(placed && !placed.confirmed);
  assert.equal(placed.state.bets.length, 1);
  assert.equal(placed.state.balance.coin[1000], 9);

  const confirmed = runBetCommand(book, placed.state, "red", { type: "confirmBet" }, "jewelry");
  assert.ok(confirmed?.confirmed);
  assert.equal(confirmed.state, placed.state); // 確定は、台帳を変えない

  const undone = runBetCommand(book, placed.state, "red", { type: "undo" }, "jewelry");
  assert.ok(undone);
  assert.equal(undone.state.bets.length, 0);
  assert.equal(undone.state.balance.coin[1000], 10);
  assert.equal(runBetCommand(book, wallet(), "red", { type: "undo" }, "jewelry"), null);
});

test("SPLENDER の台帳: 宝石のBETは、保有を超える個数と、固有の規則で拒否される", () => {
  const book = walletBook();
  const gem = (betId: string, asset: Gem, count: number): BetCommand<Gem> => ({
    type: "place",
    betId,
    stake: { asset, count },
  });
  const first = runBetCommand(book, wallet(), "red", gem("straight:1", "ruby", 5), "jewelry");
  assert.ok(first);
  assert.equal(first.state.balance.ruby, 0);
  // 保有を超える個数、資産の固定(宝石の後にコイン)、万能宝石の外側BETは拒否される。
  assert.equal(runBetCommand(book, wallet(), "red", gem("straight:1", "ruby", 6), "jewelry"), null);
  assert.equal(
    runBetCommand(
      book,
      first.state,
      "red",
      { type: "place", betId: "straight:2", stake: chipStake([1000]) },
      "jewelry",
    ),
    null,
  );
  assert.equal(
    runBetCommand(
      book,
      { bets: [], balance: { ...emptyBalance(0), wild: 3 } },
      "red",
      gem("outside:red", "wild", 1),
      "jewelry",
    ),
    null,
  );
});

test("SPLENDER の台帳でも、宝石盤の区分の排他は、ROULETTE と同じ判定で効く", () => {
  const book = walletBook();
  const coin = (betId: string): BetCommand<Gem> => ({
    type: "place",
    betId,
    stake: chipStake([1000]),
  });
  const first = runBetCommand(book, wallet(), "red", coin(ruby), "jewelry");
  assert.ok(first);
  assert.ok(runBetCommand(book, first.state, "red", coin(ruby), "jewelry")); // 同じ区分は追加できる
  assert.equal(runBetCommand(book, first.state, "red", coin(sapphire), "jewelry"), null);
  assert.equal(runBetCommand(book, first.state, "red", coin("straight:12"), "jewelry"), null);
  assert.equal(runBetCommand(book, first.state, "red", coin(ALL_JEWELS_BET_ID), "jewelry"), null);
});

test("BET先の判定(canTargetBet)は、台帳に関係なく、盤にないBET先を拒否する", () => {
  assert.equal(canTargetBet([], "red", "straight:99", "jewelry"), false);
  assert.equal(canTargetBet([], "red", "straight:17", "jewelry"), true);
  assert.equal(canTargetBet([{ betId: ruby }], "red", sapphire, "jewelry"), false);
  // 宝石盤でない方式では、区分の排他は効かない(宝石のBET先は、そもそも盤にない)。
  assert.equal(canTargetBet([{ betId: "straight:11" }], "red", "straight:12", "european"), true);
  assert.equal(canTargetBet([{ betId: ruby }], "red", sapphire, "european"), false);
});
