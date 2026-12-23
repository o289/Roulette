import { gemImageUrl } from "../../splender-roulette/card-artwork.ts";
import { CHIP_OWNERS } from "../../state/chip-model.ts";
import { summaryAmount, summaryChange, type PayoutSummaryRow } from "./payout-summary-model.ts";
import type { PayoutSummaryData, PayoutSummaryViewState } from "./use-payout-summary.ts";
import "../../../styles/payout-summary.css";

function Amount({ asset, value }: { asset: PayoutSummaryRow["asset"]; value: number | null }) {
  if (value === null) return <span>—</span>;
  if (value === 0) return <span>0</span>;
  return (
    <span>
      {asset !== "coin" && <img src={gemImageUrl(asset)} alt={asset} />}
      {summaryAmount(asset, value)}
    </span>
  );
}

/** 配当の後の精算表と、右下の「前回の精算」の札。ROULETTE と SPLENDER ROULETTE で共通。 */
export function PayoutSummaryPresentation({
  data,
  view,
  onToggle,
}: {
  data: PayoutSummaryData | null;
  view: PayoutSummaryViewState;
  onToggle: () => void;
}) {
  if (!data) return null;
  const own = data.rows.find((row) => row.self);
  const change = own && summaryChange(own);
  return (
    <>
      {view !== "closed" && (
        <div
          key={`${data.id}:${view}`}
          className={`payout-summary is-${view}`}
          onClick={view === "opened" ? onToggle : undefined}
        >
          <div className="payout-summary-ring" aria-hidden="true" />
          <section
            className="payout-summary-stage"
            role="status"
            aria-label="精算表"
            onClick={(event) => event.stopPropagation()}
          >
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
                          <Amount asset={row.asset} value={row.bet} />
                        </td>
                        <td>
                          <Amount asset={row.asset} value={row.back} />
                        </td>
                        <td className={`payout-summary-change is-${diff.tone}`}>{diff.text}</td>
                        <td>
                          <Amount asset={row.asset} value={row.holding} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
      {view !== "playing" && change && (
        <button
          type="button"
          className="payout-summary-tag"
          aria-expanded={view === "opened"}
          onClick={onToggle}
        >
          前回の精算 <b className={`is-${change.tone}`}>{change.text}</b>
          <span>{view === "opened" ? "▾ 閉じる" : "▸ 開く"}</span>
        </button>
      )}
    </>
  );
}
