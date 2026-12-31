import type { ReactNode } from "react";
import { purseTotal } from "../../../shared/games/common/chip-purse.ts";
import type { SplenderBalance } from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { GEM_CHIP_KINDS } from "./gem-chip.ts";
import {
  GEM_CHIP_ORDER,
  type GemChipKind,
} from "../../../shared/games/splender-roulette/gem-kinds.ts";

export function SplenderActionPanel({
  name,
  title,
  subtitle,
  onReturn,
  children,
  headingEnd,
  returnLabel = "← 戻る",
}: {
  name: "gems" | "market" | "nobles" | "hand";
  title: string;
  subtitle: string;
  onReturn?: () => void;
  children: ReactNode;
  headingEnd?: ReactNode;
  returnLabel?: string;
}) {
  return (
    <section className={`splender-ui-panel splender-ui-panel-${name}`} aria-label={title}>
      <header className="splender-ui-panel-head">
        {onReturn && (
          <button type="button" className="splender-ui-button" onClick={onReturn}>
            {returnLabel}
          </button>
        )}
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        {headingEnd}
      </header>
      <div className="splender-ui-panel-content">{children}</div>
    </section>
  );
}

/** 行動代の表示。払わない(0)ときは「無料」。 */
export const costLabel = (cost: number) =>
  cost === 0 ? "無料" : `${cost.toLocaleString("ja-JP")} コイン`;

export function SplenderGemMark({ kind }: { kind: GemChipKind }) {
  return <i aria-hidden="true" className="splender-ui-gem-mark" data-gem={kind} />;
}

export function SplenderBalanceLine({ balance }: { balance: SplenderBalance }) {
  return (
    <div className="splender-ui-balance">
      <span>
        所持{" "}
        <b aria-label={`コイン ${purseTotal(balance.coin).toLocaleString("ja-JP")}`}>
          {purseTotal(balance.coin).toLocaleString("ja-JP")}
        </b>
      </span>
      <ul aria-label="保有宝石">
        {GEM_CHIP_ORDER.map((kind) => (
          <li key={kind} aria-label={`${GEM_CHIP_KINDS[kind].label} ${balance[kind]}個`}>
            <SplenderGemMark kind={kind} />
            {balance[kind]}
          </li>
        ))}
      </ul>
    </div>
  );
}
