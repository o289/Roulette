import { MATCH_CHIP_LIMIT } from "../../../shared/games/roulette/chip-limits.ts";
import type { ChipCounts } from "../../../shared/games/common/state/player-chip-wallet.ts";
import { BetAmountControls } from "../common/presentation/bet-amount-controls.tsx";
import { ChipLimitNotice } from "./presentation/chip-limit-notice/chip-limit-notice.tsx";
import { SpectatorPanel } from "./presentation/deathmatch/elimination.tsx";
import type { PlacedBetChip } from "../../../shared/games/common/state/board-bets.ts";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import type { RoomSession } from "../../game/use-room-session.ts";
import type { useBetInput } from "./use-bet-input.ts";
import type { useBetState } from "./use-bet-state.ts";
import type { useTableCamera } from "./use-table-camera.ts";
import type { useTableSceneState } from "./use-table-stage.ts";

/**
 * 卓の操作欄。コインの上限の知らせ、指しているマス、コインの操作、回すボタン、観戦パネルを出す。
 *
 * 使う部品:
 * - ChipLimitNotice: コインの上限を知らせる
 * - BetAmountControls: コインを選ぶ、戻す、消す、両替、説明の操作
 * - SpectatorPanel: 脱落した人の観戦の欄
 */
export function TableControls({
  session,
  bet,
  input,
  camera,
  hover,
  owner,
  held,
  bets,
  betInputReady,
  exchangeAvailable,
  controlsShown,
  enableGameAudio,
}: {
  session: Pick<RoomSession, "room" | "roomPending" | "chipLimited" | "send" | "setRoomStatus">;
  bet: Pick<
    ReturnType<typeof useBetState>,
    | "open"
    | "dragging"
    | "round"
    | "updateRound"
    | "phase"
    | "pointer"
    | "setExchangeOpen"
    | "setChipHover"
    | "setGuideOpen"
  >;
  input: Pick<ReturnType<typeof useBetInput>, "addCoin" | "undo">;
  camera: Pick<ReturnType<typeof useTableCamera>, "hideBetControls" | "betControlsBlockedByCamera">;
  hover: ReturnType<typeof useTableSceneState>["hover"];
  owner: ChipOwner;
  held: ChipCounts;
  bets: readonly PlacedBetChip[];
  betInputReady: boolean;
  exchangeAvailable: boolean;
  /** 試合結果と待機の画面がない。 */
  controlsShown: boolean;
  enableGameAudio(): void;
}) {
  const { room, roomPending, chipLimited, send, setRoomStatus } = session;
  const { open, dragging, round, updateRound, phase, pointer } = bet;
  const { hideBetControls, betControlsBlockedByCamera } = camera;
  const { selected: selection } = round.wallets[owner];
  const roomPhase = room?.round.phase;
  const match = room?.deathmatch;
  const eliminated = room && match?.players[room.owner]?.eliminated;
  const practicing = Boolean(room?.practice);
  return (
    <>
      {controlsShown && !hideBetControls && !eliminated && roomPhase !== "finished" && (
        <section className="integrated-controls">
          {chipLimited && open && (
            <ChipLimitNotice limit={practicing ? undefined : MATCH_CHIP_LIMIT} />
          )}
          {hover && (
            <div className="integrated-bet">
              <b>{hover.label}</b>
              <span>
                {hover.numbers.length} numbers · {hover.multiplier}:1
              </span>
            </div>
          )}
          <BetAmountControls
            owner={owner}
            held={held}
            unlimited={practicing}
            selection={selection}
            locked={!open || !betInputReady}
            dragging={dragging}
            canUndo={selection.length > 0 || bets.some((chip) => chip.owner === owner)}
            onAdd={input.addCoin}
            onUndo={input.undo}
            onClear={() => updateRound({ type: "clear", owner })}
            onExchange={
              exchangeAvailable
                ? () => {
                    if (!betInputReady || dragging) return;
                    setRoomStatus("");
                    bet.setExchangeOpen(true);
                  }
                : undefined
            }
            onGuide={() => {
              if (
                phase.current === "open" &&
                !pointer.current &&
                !betControlsBlockedByCamera.current
              ) {
                bet.setChipHover(null);
                bet.setGuideOpen(true);
              }
            }}
          />
          {(!room?.room || (roomPhase === "retry" && room.role === "host")) && (
            <div className="integrated-actions">
              <button
                type="button"
                disabled={
                  roomPending || dragging || (roomPhase !== "open" && roomPhase !== "retry")
                }
                onClick={() => {
                  enableGameAudio();
                  send({ type: "start" });
                }}
              >
                {roomPhase === "retry" ? "もう一度回す" : "ルーレットを回す"}
              </button>
            </div>
          )}
        </section>
      )}
      {!hideBetControls && eliminated && match && !match.result && <SpectatorPanel match={match} />}
    </>
  );
}
