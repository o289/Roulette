import { useLayoutEffect, useRef } from "react";
import { NPC_PERSONALITIES } from "../../../shared/games/common/npc.ts";
import type { GrandSevenPublicState } from "../../../shared/games/grand-seven/protocol.ts";

const HEADINGS = [
  "順位",
  "プレイヤー",
  "所持",
  "BET",
  "倍率",
  "配当額",
  "累計BET",
  "SECOND CHANCE",
  "NPCの性格",
];
const exact = (value: number) => value.toLocaleString("ja-JP");

/** 全員の公開情報の一覧。数は省略せずに出す。 */
export function GrandSevenStandingsDialog({
  state,
  onClose,
}: {
  state: GrandSevenPublicState;
  onClose(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="gs-standings"
      aria-label="順位"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2>順位</h2>
      <table>
        <thead>
          <tr>
            {HEADINGS.map((heading) => (
              <th scope="col" key={heading}>
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...state.players]
            .sort((a, b) => a.rank - b.rank)
            .map((player) => (
              <tr key={player.id}>
                <td>{player.rank}</td>
                <th scope="row">{player.name}</th>
                <td>{exact(player.balance)}</td>
                <td>{exact(player.bet)}</td>
                <td>{player.multiplier}倍</td>
                <td>{exact(player.payout)}</td>
                <td>{exact(player.totalBet)}</td>
                <td>{player.secondChance ? "保有" : "—"}</td>
                <td>{player.npc ? NPC_PERSONALITIES[player.npc.personality] : "—"}</td>
              </tr>
            ))}
        </tbody>
      </table>
      <button type="button" onClick={onClose}>
        閉じる
      </button>
    </dialog>
  );
}
