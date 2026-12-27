import { CHIP_OWNERS } from "../../../../../shared/games/common/state/chip-model.ts";
import type { SplenderGemAsset } from "../../../../../shared/games/splender-roulette/splender-roulette.ts";
import { summaryAmount, summaryChange, type PayoutSummaryRow } from "./payout-summary-model.ts";
import type { PayoutSummaryData } from "./use-payout-summary.ts";
import "../../../../styles/payout-summary.css";

/** 宝石の画像の場所。宝石を使わないゲームでは `undefined`。 */
type GemImage = ((asset: SplenderGemAsset) => string) | undefined;

function Amount({
  asset,
  value,
  gemImage,
}: {
  asset: PayoutSummaryRow["asset"];
  value: number | null;
  gemImage: GemImage;
}) {
  if (value === null) return <span>—</span>;
  if (value === 0) return <span>0</span>;
  return (
    <span>
      {asset !== "coin" && gemImage && <img src={gemImage(asset)} alt={asset} />}
      {summaryAmount(asset, value)}
    </span>
  );
}

/** 配当の後の精算表。ROULETTE と SPLENDER ROULETTE で共通。 */
export function PayoutSummaryPresentation({
  data,
  gemImage,
}: {
  data: PayoutSummaryData | null;
  gemImage: GemImage;
}) {
  if (!data) return null;
  return (
    <div key={data.id} className="payout-summary">
      <div className="payout-summary-ring" aria-hidden="true" />
      <section className="payout-summary-stage" role="status" aria-label="精算表">
        <div className="payout-summary-pocket" aria-label={`当選番号 ${data.pocket}`}>
          {data.pocket}
        </div>
        <div className="payout-summary-plate">
          <h2>精 算</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">プレイヤー</th>
                <th scope="col">BET</th>
                <th scope="col">戻り</th>
                <th scope="col">今回の増減</th>
                <th scope="col">手持ち</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row, index) => {
                const diff = summaryChange(row);
                return (
                  <tr
                    key={row.owner}
                    className={row.self ? "is-self" : undefined}
                    style={{ animationDelay: `${0.55 + index * 0.22}s` }}
                  >
                    <th scope="row">
                      <i style={{ background: CHIP_OWNERS[row.owner].color }} />
                      {row.self ? "あなた" : row.name}
                    </th>
                    <td>
                      <Amount asset={row.asset} value={row.bet} gemImage={gemImage} />
                    </td>
                    <td>
                      <Amount asset={row.asset} value={row.back} gemImage={gemImage} />
                    </td>
                    <td className={`payout-summary-change is-${diff.tone}`}>{diff.text}</td>
                    <td>
                      <Amount asset={row.asset} value={row.holding} gemImage={gemImage} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
