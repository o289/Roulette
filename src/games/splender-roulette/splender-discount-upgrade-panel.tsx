import { purseTotal } from "../../../shared/games/common/chip-purse.ts";
import {
  UPGRADE_COINS,
  type SplenderPublicPlayer,
} from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { GEM_CHIP_KINDS } from "./gem-chip.ts";
import { SplenderActionPanel, costLabel } from "./splender-action-panel.tsx";
import { SplenderCardFace } from "./splender-card-face.tsx";
import type { DiscountUpgrade } from "./splender-hand-model.ts";
import { SplenderGemImage } from "./splender-hand-parts.tsx";
import "../../styles/splender-hand.css";

const coins = (value: number) => value.toLocaleString("ja-JP");

/** 割引強化の内容を確かめてから実行するパネル。 */
export function SplenderDiscountUpgradePanel({
  upgrade,
  player,
  onUpgrade,
  onReturn,
}: {
  upgrade: DiscountUpgrade;
  player: SplenderPublicPlayer;
  onUpgrade(): void;
  onReturn(): void;
}) {
  const owned = purseTotal(player.balance.coin);
  return (
    <SplenderActionPanel
      name="hand"
      title="割引強化"
      subtitle={`${upgrade.stage} / ${UPGRADE_COINS.length} 段階`}
      returnLabel="← 手元にもどる"
      onReturn={onReturn}
    >
      <ol className="splender-hand-stages">
        {UPGRADE_COINS.map((price, index) => (
          <li
            key={price}
            data-state={index < upgrade.stage ? "done" : index === upgrade.stage ? "next" : "later"}
          >
            <b>{index + 1}段階</b>
            <span>{index === upgrade.stage && upgrade.price === 0 ? "無料" : coins(price)}</span>
            <small>
              {index < upgrade.stage ? "取得済み" : index === upgrade.stage ? "次の強化" : ""}
            </small>
          </li>
        ))}
      </ol>
      <div className="splender-hand-rate">
        <small>獲得カード1枚あたりの割引</small>
        <strong>
          {upgrade.nextDiscount === null
            ? `${upgrade.discount}個`
            : `${upgrade.discount}個 → ${upgrade.nextDiscount}個`}
        </strong>
      </div>
      {upgrade.reserved.length > 0 && (
        <>
          <small className="splender-hand-note">予約カードの支払いは、こう変わります</small>
          {upgrade.reserved.map(({ card, gems }, index) => (
            <div className="splender-hand-change" key={card.id}>
              <SplenderCardFace card={card} alt={`予約カード${index + 1}`} />
              <ul>
                {gems.map(({ kind, before, after }) => (
                  <li key={kind}>
                    <SplenderGemImage kind={kind} label={GEM_CHIP_KINDS[kind].label} />
                    {before} → <b data-changed={after < before}>{after}</b>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}
      {upgrade.price !== null && (
        <>
          <div className="splender-ui-money">
            <span>所持コイン</span>
            <span>
              {coins(owned)} → <b>{owned >= upgrade.price ? coins(owned - upgrade.price) : "—"}</b>
            </span>
          </div>
          <button
            type="button"
            className="splender-ui-button splender-ui-primary"
            disabled={!!upgrade.reason}
            onClick={onUpgrade}
          >
            {costLabel(upgrade.price)}で強化する
          </button>
        </>
      )}
      {upgrade.reason && (
        <p role="status" className="splender-ui-reason">
          {upgrade.reason}
        </p>
      )}
      {upgrade.price !== null && (
        <p className="splender-hand-note">強化すると、この手番は終わります</p>
      )}
    </SplenderActionPanel>
  );
}
