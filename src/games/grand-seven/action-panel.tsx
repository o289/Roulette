import { useState } from "react";
import type {
  GrandSevenCommand,
  GrandSevenPublicState,
} from "../../../shared/games/grand-seven/protocol.ts";
import { DENOMINATIONS_FROM_FIVE } from "../../../shared/games/common/state/chip-model.ts";
import { BetAmountControls } from "../common/presentation/bet-amount-controls.tsx";
import { formatChips } from "./chip-format.ts";
import { useReached } from "./use-shown-state.ts";

/** 追加BET(チップ選択)、DRAW、CASH OUT。FLIP THREE の受付では「ドロー開始」を出す。 */
export function GrandSevenActionPanel({
  state,
  payout,
  connected,
  send,
}: {
  state: GrandSevenPublicState;
  /** 画面に出している配当額(演出の間は前の値)。 */
  payout: number;
  connected: boolean;
  send(command: GrandSevenCommand): void;
}) {
  const [chosen, setChosen] = useState<number | null>(null);
  // `mine` は readyAt の前後で変わらないので、時刻と合わせて判断する。
  const open = useReached(state.readyAt) && connected;
  const { pendingBet, canBet, maxBet, canDraw, canCashOut } = state.mine;
  const flip = state.phase === "flipThreeBet";
  // 開いたチップ選択は、同じ操作の回の間だけ残す。
  const choosing = pendingBet > 0 || (chosen === state.decision && canBet);
  const held = (value: number) => Math.floor(maxBet / value);
  return (
    <div className="gs-actions">
      {choosing && (
        <div className="gs-box gs-chips">
          <BetAmountControls
            owner={state.me}
            denominations={DENOMINATIONS_FROM_FIVE}
            showHeld={false}
            held={{
              2.5: 0,
              5: held(5),
              10: held(10),
              25: held(25),
              100: held(100),
              500: held(500),
              1000: held(1000),
            }}
            selection={[]}
            total={{ label: "BET予定金額", value: formatChips(pendingBet) }}
            hasSelection={pendingBet > 0}
            canUndo={pendingBet > 0}
            locked={!open}
            denominationsDisabled={!canBet}
            dragging={false}
            onAdd={(value) => send({ type: "betChip", value })}
            onUndo={() => send({ type: "undoBet" })}
            onClear={() => send({ type: "clearBet" })}
          />
        </div>
      )}
      <div className="gs-action-buttons">
        <button
          type="button"
          className="gs-add-bet"
          disabled={!open || !canBet}
          aria-expanded={choosing}
          onClick={() => setChosen(choosing ? null : state.decision)}
        >
          <span>追加BET</span>
          <small>{pendingBet > 0 ? `未確定 ${formatChips(pendingBet)}` : "6枚の時だけ"}</small>
        </button>
        <button
          type="button"
          className="gs-draw"
          disabled={!open || !canDraw}
          onClick={() => send({ type: "draw" })}
        >
          {flip ? (
            <span>ドロー開始</span>
          ) : (
            <>
              <span>DRAW</span>
              <small>もう1枚引く</small>
            </>
          )}
        </button>
        {!flip && (
          <button
            type="button"
            className="gs-cash-out"
            disabled={!open || !canCashOut}
            onClick={() => send({ type: "cashOut" })}
          >
            <span>CASH OUT</span>
            <small>確定 {formatChips(payout)}</small>
          </button>
        )}
      </div>
    </div>
  );
}
