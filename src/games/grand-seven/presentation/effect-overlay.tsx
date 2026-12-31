import { useState, type CSSProperties } from "react";
import { bonusValue, numberValue } from "../../../../shared/games/grand-seven/cards.ts";
import { grandSevenEffectMs } from "../../../../shared/games/grand-seven/effect-timing.ts";
import type {
  GrandSevenEvent,
  GrandSevenSeat,
  GrandSevenStep,
} from "../../../../shared/games/grand-seven/events.ts";
import type { GrandSevenPublicState } from "../../../../shared/games/grand-seven/protocol.ts";
import { serverNow } from "../../../network/server-clock.ts";

type Tone = "gold" | "ice" | "bust" | "safe" | "plain";
type Banner = { seat: GrandSevenSeat; title: string; sub?: string; tone: Tone; order: number };

function bannersOf(event: GrandSevenEvent, state: GrandSevenPublicState): Banner[] {
  const one = (seat: GrandSevenSeat, title: string, sub?: string, tone: Tone = "gold") => [
    { seat, title, sub, tone, order: 0 },
  ];
  switch (event.type) {
    case "flipThreeStart":
      return one(event.to, "FLIP THREE", "最大3枚");
    case "flipThreeEnd":
      return one(
        event.to,
        "FLIP THREE",
        event.aborted ? "残りは引かない" : "3枚引き終わり",
        "plain",
      );
    case "cashOut":
      return one(event.owner, "CASH OUT", `×${event.multiplier}`);
    case "dealerReveal":
      if (event.result === "bust") return one("dealer", "BUST", undefined, "bust");
      if (event.result === "secondChance") return one("dealer", "SECOND CHANCE", "セーフ", "safe");
      return [];
    case "settlement":
      return event.results.map(({ owner, result }, order) => ({
        seat: owner,
        title: result.toUpperCase(),
        tone: result === "win" ? "gold" : result === "push" ? "plain" : "bust",
        order,
      }));
    case "draw": {
      const { to, result, source } = event;
      const { face } = event.card;
      if (result === "bust") {
        const value = face ? numberValue(face) : null;
        return one(to, "BUST", value === null ? undefined : `${value} が重なった!`, "bust");
      }
      if (result === "secondChance") return one(to, "SECOND CHANCE", "セーフ", "safe");
      if (result === "grandSeven") return one(to, "GRAND SEVEN", "×2");
      if (face === null) return [];
      const bonus = bonusValue(face);
      if (bonus !== null) return one(to, `+${bonus}`, `加算 +${bonus}`);
      if (face === "times2") return one(to, "×2", "倍率が 2倍");
      if (face !== "freeze") return [];
      // ディーラーの FREEZE は、配布で引いた時だけ席に効く。表示は、凍った席にだけ出す。
      if (to !== "dealer") return one(to, "FREEZE", "追加BET不可", "ice");
      if (source !== "deal") return one(to, "FREEZE", undefined, "ice");
      return state.players
        .filter((player) => player.frozen)
        .map(({ id }) => ({
          seat: id,
          title: "FREEZE",
          sub: "追加BET不可",
          tone: "ice" as const,
          order: 0,
        }));
    }
    default:
      return [];
  }
}

/** 文字を出し始める時刻(長さに対する割合)。札が中央に出てから、置き場へ向かう頃。 */
const appearAt = (event: GrandSevenEvent) => {
  if (event.type === "dealerReveal") return 0.6; // 裏の札がめくれてから
  if (event.type !== "draw") return 0;
  return event.result === "bust" ? 0.45 : 0.3;
};
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function Banners({
  state,
  step,
  anchors,
}: {
  state: GrandSevenPublicState;
  step: GrandSevenStep;
  anchors: Partial<Record<GrandSevenSeat, { x: number; y: number }>>;
}) {
  const duration = grandSevenEffectMs(step.event);
  // 途中から開いた場合は、過ぎた分だけ先の形から始める。
  const [passed] = useState(() => Math.max(0, serverNow() - step.startedAt));
  const banners = bannersOf(step.event, state);
  return (
    <div className="grand-seven-banners" aria-live="polite">
      {banners.map((banner) => {
        const anchor = anchors[banner.seat] ?? { x: 0.5, y: 0.45 };
        const delay =
          duration * appearAt(step.event) + (banner.order * duration) / banners.length - passed;
        return (
          <p
            key={banner.seat}
            className={`grand-seven-banner is-${banner.tone}${banners.length > 1 ? " is-small" : ""}`}
            style={
              {
                // 札に重ねないように、席の札の下に出す。下の端と右上(操作のボタンと残り時間)は空ける。
                left: `${clamp(anchor.x, 0.14, 0.8) * 100}%`,
                top: `${clamp(anchor.y + 0.03, 0.2, 0.74) * 100}%`,
                animationDelay: `${delay}ms`,
              } as CSSProperties
            }
          >
            <strong>{banner.title}</strong>
            {banner.sub && <span>{banner.sub}</span>}
          </p>
        );
      })}
    </div>
  );
}

/** 演出の文字。再生中の出来事だけを渡す。 */
export function EffectOverlay(props: Parameters<typeof Banners>[0]) {
  return <Banners key={`${props.state.gameId}:${props.step.seq}`} {...props} />;
}
