import { SIMPLE } from "./game-modes/simple.ts";
import type { BetStake } from "./bet-command.ts";
import { isNpcPreference, type NpcPersonality, type NpcPreference } from "./game-modes/npc.ts";
import type {
  CardFace,
  CardGemKind,
  CardLevel,
} from "../src/game/splender-roulette/card-artwork.ts";
import type { NobleFace } from "../src/game/splender-roulette/noble-artwork.ts";
import type { BetKind, RouletteBet } from "./games/common/board/board-model.ts";
import type { ChipDenomination, ChipOwner } from "./games/common/state/chip-model.ts";
import type { ChipPurse } from "./chip-purse.ts";

export const SPLENDER_GEMS = [
  "ruby",
  "sapphire",
  "emerald",
  "diamond",
  "onyx",
] as const satisfies readonly CardGemKind[];
export const SPLENDER_ASSETS = ["coin", ...SPLENDER_GEMS, "wild"] as const;
export type SplenderAsset = (typeof SPLENDER_ASSETS)[number];
export type SplenderGemAsset = Exclude<SplenderAsset, "coin">;
/** コインは額面別の枚数(ROULETTE と同じ)、宝石は種類ごとの個数。 */
export type SplenderBalance = { coin: ChipPurse } & Record<SplenderGemAsset, number>;
/** BETで置く資産。コインは額面の列、宝石は個数。コインと宝石は混ぜられない(ROULETTE と共通の `BetStake`)。 */
export type SplenderBetPayload = BetStake<SplenderGemAsset>;
export const SPLENDER_PRESETS = {
  initialCoins: [5000, 10000, 20000, 50000, 100000],
  target: [10, 15, 20, 25, 30],
  actions: [30, 60, 90, 120],
  bets: SIMPLE.presets.betDurationSeconds.options,
} as const;
export type SplenderSettings = {
  initialCoins: number;
  target: number;
  actionSeconds: number;
  betSeconds: number;
  npcPreferences: NpcPreference[];
};
export const defaultSplenderSettings = (): SplenderSettings => ({
  initialCoins: 10000,
  target: 15,
  actionSeconds: 90,
  betSeconds: SIMPLE.presets.betDurationSeconds.defaultValue,
  npcPreferences: [],
});
export function isSplenderSettings(value: unknown): value is SplenderSettings {
  if (!value || typeof value !== "object") return false;
  const settings = value as Partial<SplenderSettings>;
  const isPreset = (list: readonly number[], preset: unknown) =>
    typeof preset === "number" && list.includes(preset);
  return (
    isPreset(SPLENDER_PRESETS.initialCoins, settings.initialCoins) &&
    isPreset(SPLENDER_PRESETS.target, settings.target) &&
    isPreset(SPLENDER_PRESETS.actions, settings.actionSeconds) &&
    isPreset(SPLENDER_PRESETS.bets, settings.betSeconds) &&
    Array.isArray(settings.npcPreferences) &&
    settings.npcPreferences.length <= 5 &&
    settings.npcPreferences.every(isNpcPreference)
  );
}

export const PURCHASE_COINS = { 1: 500, 2: 1500, 3: 4500 } as const;
export const RESERVE_COINS = { 1: 750, 2: 2250, 3: 6750 } as const;
export const UPGRADE_COINS = [7500, 15000, 22500, 30000] as const;
export const TAKE_GEMS_COINS = 250;
export const MARKET_COUNTS = [6, 5, 4] as const;
export const NOBLE_SECONDS = 10;
/** フェーズ切り替えの案内を出している時間。サーバーはこの分だけ最初の手番を延ばし、画面は同じ長さで表示する。 */
export const PHASE_ANNOUNCE_MS = 1600;
export const GEM_BET_VALUE = 25;

const OUTSIDE_BET_KINDS: ReadonlySet<BetKind> = new Set(["outside", "column", "dozen"]);
/** 赤黒・偶奇・列・ダースなどの外側の賭け。万能宝石は外側の賭けに使えない。 */
export const isOutsideBet = (bet: RouletteBet) => OUTSIDE_BET_KINDS.has(bet.type);
/** 外側のマスに置けないとき `true`。万能宝石は置けず、宝石は外側に1か所だけ(コインは何か所でも置ける)。画面とサーバーで使う。 */
export const blocksOutsideBet = (
  candidate: RouletteBet,
  asset: SplenderAsset | null,
  placed: readonly RouletteBet[],
) =>
  isOutsideBet(candidate) &&
  (asset === "wild" ||
    (asset !== "coin" && placed.some((bet) => bet.id !== candidate.id && isOutsideBet(bet))));

export type SplenderBet = {
  id: string;
  betId: string;
  asset: SplenderAsset;
  /** コインは合計額、宝石は個数。 */
  amount: number;
  /** コインのBETで置いた額面。 */
  values?: ChipDenomination[];
};
export type SplenderAction =
  | { type: "takingGems"; colors: CardGemKind[] }
  | { type: "buying"; cardId: string; regularGems?: Partial<Record<CardGemKind, number>> }
  | { type: "reserving"; cardId: string }
  | { type: "reserving"; deck: CardLevel }
  | { type: "upgrading" };

export type SplenderSeat = {
  id: ChipOwner;
  name: string;
  npc?: NpcPersonality;
  connected: boolean;
};
export type SplenderRoomSeed = {
  host: ChipOwner;
  members: Array<{ id: ChipOwner; token: string; name: string }>;
  settings: SplenderSettings;
};
export type ReservedCard = { card: CardFace; hidden: boolean };
export type SplenderPublicPlayer = SplenderSeat & {
  balance: SplenderBalance;
  owned: CardFace[];
  reserved: Array<ReservedCard | { level: CardLevel; hidden: true }>;
  discountStage: number;
  points: number;
  totalBet: number;
  ready: boolean;
};
export type SplenderPhase =
  | "waiting"
  | "betting"
  | "locked"
  | "spinning"
  | "result"
  | "payout"
  | "choosing"
  | "takingGems"
  | "buying"
  | "reserving"
  | "upgrading"
  | "choosingNoble"
  | "takingNoble"
  | "betweenRounds"
  | "finished"
  | "invalid";
export type SplenderPublicState = {
  gameId: string;
  revision: number;
  round: number;
  phase: SplenderPhase;
  deadline: number | null;
  serverTime: number;
  pocket: number | null;
  host: ChipOwner | null;
  me: ChipOwner;
  settings: SplenderSettings;
  players: SplenderPublicPlayer[];
  market: CardFace[][];
  nobles: Array<NobleFace | null>;
  active: ChipOwner | null;
  bets: Array<SplenderBet & { owner: ChipOwner }>;
  settlements: Array<{ owner: ChipOwner; asset: SplenderAsset; stake: number; payout: number }>;
  ranks: Array<{ id: ChipOwner; rank: number }> | null;
  /** 試合が終わった時刻(`finished` のときだけ)。結果表示の残り秒数を、全員で同じ起点から数えるために使う。 */
  finishedAt?: number;
  mine: {
    rescueStreak: number;
    rescues: Array<{ round: number; coins: number }>;
    nobleChoices: string[];
  };
};

export type SplenderCommand =
  | { type: "settings"; settings: SplenderSettings }
  | { type: "start" }
  | { type: "rematch" }
  | { type: "place"; betId: string; bet: SplenderBetPayload }
  | { type: "exchange"; from: ChipDenomination; to: ChipDenomination; count: number }
  | { type: "undo" }
  /** この画面の、配当の演出が終わった。 */
  | { type: "settlementDone" }
  | { type: "confirmBet" }
  | { type: "action"; action: SplenderAction }
  | { type: "noble"; nobleId: string }
  | { type: "leave" };

export type SplenderMessage =
  | { type: "join"; name: string; token: string | null }
  | { type: "command"; gameId: string; round: number; revision: number; command: SplenderCommand };
export type SplenderReply =
  | { type: "joined"; token: string }
  | { type: "left" }
  | { type: "state"; state: SplenderPublicState }
  | {
      type: "wheel";
      gameId: string;
      roundId: number;
      frame: import("./games/common/wheel/wheel-physics.ts").WheelPhysicsState;
    }
  | { type: "error"; code: "not_found" | "full" | "rejected" | "disconnected" };
