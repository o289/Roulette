import { purseFromTotal } from "../../../../../shared/games/common/chip-purse.ts";
import type {
  SplenderPublicPlayer,
  SplenderPublicState,
} from "../../../../../shared/games/splender-roulette/splender-roulette.ts";
import type { CardFace } from "../../../../../shared/games/splender-roulette/card-face.ts";

const sample = (id: string, discount: CardFace["discount"], gemCost: CardFace["gemCost"]) => ({
  id,
  level: 1 as const,
  points: 0,
  discount,
  gemCost,
  coinCost: 500,
});

const CARDS: CardFace[] = [
  sample("demo-1", "ruby", { onyx: 34, ruby: 16 }),
  sample("demo-2", "diamond", { diamond: 50 }),
  sample("demo-3", "onyx", { emerald: 35, onyx: 15 }),
];

/** 確認画面で使う、手番中のプレイヤー。数値は例。 */
export function sampleHandState(reserved: number): SplenderPublicState {
  const me: SplenderPublicPlayer = {
    id: "red",
    name: "あなた",
    connected: true,
    balance: {
      coin: purseFromTotal(16000),
      ruby: 20,
      sapphire: 0,
      emerald: 36,
      diamond: 40,
      onyx: 30,
      wild: 6,
    },
    owned: [
      sample("owned-1", "ruby", {}),
      sample("owned-2", "ruby", {}),
      sample("owned-3", "onyx", {}),
    ],
    reserved: CARDS.slice(0, reserved).map((card) => ({ card, hidden: false })),
    discountStage: 1,
    points: 4,
    totalBet: 0,
    ready: false,
  };
  return { phase: "choosing", me: "red", active: "red", players: [me] } as SplenderPublicState;
}
