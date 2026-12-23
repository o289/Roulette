import type { BluffView } from "../../../../shared/game-modes/bluff.ts";
import type { NpcRoster } from "../../../../shared/game-modes/npc.ts";
import { CHIP_OWNERS, type ChipOwner } from "../../state/chip-model.ts";
import { playerLabel } from "../deathmatch/elimination.tsx";
import "../../../styles/bluff.css";

const number = new Intl.NumberFormat("ja-JP");
const signed = (value: number) =>
  value > 0
    ? "+" + number.format(value)
    : value < 0
      ? "−" + number.format(-value)
      : "±0";
const tone = (value: number) =>
  value > 0 ? "bluff-gain" : value < 0 ? "bluff-loss" : "";

type Props = {
  view: Extract<BluffView, { stage: "identity" }>;
  owner: ChipOwner;
  npcs?: NpcRoster;
};

/** 正体発表で出す、全員分の収支の内訳。金額はサーバーから受け取った値を表示するだけ。 */
export function BluffBreakdown({ view, owner, npcs }: Props) {
  return (
    <div className="bluff-breakdown">
      <table>
        <thead>
          <tr>
            <th>プレイヤー</th>
            <th>BET</th>
            <th>推理</th>
            <th>配当</th>
            <th>推理による増減</th>
            <th>チップの移動</th>
            <th>収支</th>
          </tr>
        </thead>
        <tbody>
          {view.results.map((row) => {
            const liar = row.owner === view.liar;
            const success = view.correct.includes(row.owner);
            const caught = liar && view.correct.length > 0;
            const bets =
              view.evidence.find((item) => item.owner === row.owner)?.bets ??
              [];
            return (
              <tr
                key={row.owner}
                className={row.owner === owner ? "bluff-self" : undefined}
              >
                <th scope="row">
                  <span className="bluff-player">
                    <i style={{ background: CHIP_OWNERS[row.owner].color }} />
                    {playerLabel(row.owner, npcs?.[row.owner], false)}
                    {row.owner === owner && "（自分）"}
                    {liar && "（うそつき）"}
                  </span>
                </th>
                <td>
                  {bets
                    .map((bet) => bet.label + " " + number.format(bet.stake))
                    .join("、")}
                  <small>（{row.payout > 0 ? "当たり" : "外れ"}）</small>
                </td>
                <td
                  className={
                    (liar ? !caught : success) ? "bluff-gain" : "bluff-loss"
                  }
                >
                  {liar
                    ? caught
                      ? "見破られた"
                      : "逃げ切り"
                    : success
                      ? "成功"
                      : "失敗"}
                </td>
                <td>{number.format(row.payout)}</td>
                <td>
                  {caught && row.payout > 0
                    ? signed(-row.payout) +
                      " ／ " +
                      signed(row.adjustment + row.payout)
                    : signed(row.adjustment)}
                </td>
                <td>
                  {row.transfer < 0 ? "支払い " : "受取 "}
                  {number.format(Math.abs(row.transfer))}
                </td>
                <td className={"bluff-net " + tone(row.net)}>
                  {signed(row.net)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>
        見破り成功：BET額の半分を追加で受け取る ／
        失敗：配当かBET額の大きい方の半分を失う
        <br />
        うそつきは見破られると配当なし。失敗した人の分は受け取れる。
      </p>
    </div>
  );
}
