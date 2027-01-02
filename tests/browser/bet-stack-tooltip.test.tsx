// 賭け場所に重ねた内訳が、BETの欄に重ならず、画面からはみ出さないことを確かめる。
// 本番の部品とCSSを本物のブラウザで描いて測る。卓の3Dは使わず、指した位置を直接渡す。
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, test } from "vite-plus/test";
import { page } from "vite-plus/test/browser/context";
import { getBoardBet } from "../../shared/games/common/board/board-model.ts";
import {
  CHIP_DENOMINATIONS,
  CHIP_OWNERS,
  DENOMINATIONS_FROM_FIVE,
  type ChipOwner,
} from "../../shared/games/common/state/chip-model.ts";
import type { SplenderPublicState } from "../../shared/games/splender-roulette/splender-roulette.ts";
import { BetAmountControls } from "../../src/games/common/presentation/bet-amount-controls.tsx";
import { BetStackTooltip } from "../../src/games/common/presentation/bet-stack-tooltip.tsx";
import { GEM_CHIP_KINDS } from "../../src/games/splender-roulette/gem-chip.ts";
import { summarizeSplenderBets } from "../../src/games/splender-roulette/splender-stack-summary.ts";
import "../../src/styles/style.css";
import "../../src/styles/splender-table-demo.css";
import "../../src/styles/splender-game.css";

afterEach(cleanup);

const SIZES = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
];
const OWNERS = (Object.keys(CHIP_OWNERS) as ChipOwner[]).slice(0, 6);
const HELD = { 2.5: 10, 5: 10, 10: 10, 25: 10, 100: 10, 500: 10, 1000: 10 };
const noop = () => {};

/** 6人がコインと宝石を別々に賭けて、内訳の行が最も多くなる組み合わせ。 */
const splenderBets = OWNERS.map((owner, index) => ({
  id: owner,
  owner,
  betId: "straight:1",
  asset: (["coin", "ruby", "sapphire", "emerald", "diamond", "wild"] as const)[index]!,
  amount: index ? 3 : 1_000_000,
})) as SplenderPublicState["bets"];

const rouletteBets = OWNERS.map((owner) => ({
  id: owner,
  owner,
  betId: "straight:1",
  amount: 1_000_000,
}));

function Panel({ splender }: { splender: boolean }) {
  return (
    <section className={`integrated-controls${splender ? " splender-bet-controls" : ""}`}>
      <div className="integrated-bet">
        <b>17</b>
        <span>1 numbers · 35:1</span>
      </div>
      <BetAmountControls
        owner="red"
        held={HELD}
        selection={[]}
        locked={false}
        dragging={false}
        canUndo
        denominations={splender ? DENOMINATIONS_FROM_FIVE : CHIP_DENOMINATIONS}
        extraOptions={
          splender
            ? Object.entries(GEM_CHIP_KINDS).map(([key, gem]) => ({
                key,
                label: "◆",
                name: gem.label,
                ariaLabel: gem.label,
                held: 10,
                selected: 0,
                onAdd: noop,
              }))
            : undefined
        }
        onAdd={noop}
        onUndo={noop}
        onClear={noop}
        onExchange={noop}
        onGuide={noop}
      />
      {splender ? (
        <div className="splender-bet-confirm">
          <span>BETなし</span>
          <button type="button">NO BETを確定</button>
        </div>
      ) : (
        <div className="integrated-actions">
          <button type="button">BETを確定</button>
        </div>
      )}
    </section>
  );
}

const boxOf = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
const overlaps = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

for (const game of ["ROULETTE", "SPLENDER ROULETTE"]) {
  const splender = game !== "ROULETTE";
  test(`${game} の内訳は、盤のどこに重ねても、BETの欄に重ならず画面に収まる`, async () => {
    for (const size of SIZES) {
      await page.viewport(size.width, size.height);
      const show = (x: number, y: number) => (
        <>
          <Panel splender={splender} />
          {splender ? (
            <BetStackTooltip
              hover={{ bet: getBoardBet("straight:1", "jewelry")!, x, y }}
              chips={splenderBets}
              summarize={summarizeSplenderBets}
            />
          ) : (
            <BetStackTooltip
              hover={{ bet: getBoardBet("straight:1")!, x, y }}
              chips={rouletteBets}
            />
          )}
        </>
      );
      const { rerender, unmount } = render(show(0, 0));
      // 盤の上端から下の段・外側・宝石の枠(画面の高さの約3分の2)まで、横は画面の端まで。
      const panelTop = boxOf(".integrated-bet").top;
      for (const fx of [0, 0.25, 0.4, 0.5, 0.6, 0.75, 1])
        for (const y of [0, size.height * 0.3, size.height * 0.55, panelTop - 2]) {
          rerender(show(size.width * fx, y));
          await expect
            .poll(() => {
              const tip = boxOf(".bet-stack-tooltip");
              return {
                overlapsPanel: [".integrated-controls", ".integrated-bet"].some((part) =>
                  overlaps(tip, boxOf(part)),
                ),
                outside:
                  tip.left < 0 || tip.top < 0 || tip.right > size.width || tip.bottom > size.height,
              };
            })
            .toEqual({ overlapsPanel: false, outside: false });
        }
      unmount();
    }
  });
}
