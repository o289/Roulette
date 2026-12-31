import type { NpcPersonality } from "../common/npc.ts";
import type { ChipDenomination, ChipOwner } from "../common/state/chip-model.ts";
import type { GrandSevenCard, GrandSevenHiddenCard } from "./cards.ts";
import type { GrandSevenResult, GrandSevenSeat, GrandSevenStep } from "./events.ts";
import type { GrandSevenSettings } from "./settings.ts";

export type GrandSevenPhase =
  | "waiting"
  | "dealing"
  | "turn"
  | "flipThreeBet"
  | "drawing"
  | "dealer"
  | "settlement"
  | "finished";

export type GrandSevenHand = {
  numbers: GrandSevenCard[]; // 取った順
  bonuses: GrandSevenCard[]; // 加算
  double: GrandSevenCard | null; // ×2(画面では BONUS の枠)
  secondChance: GrandSevenCard | null;
  bustCard: GrandSevenCard | null; // バーストの原因の重なった札
};

export type GrandSevenPublicPlayer = GrandSevenHand & {
  id: ChipOwner;
  name: string;
  connected: boolean;
  npc?: { number: number; personality: NpcPersonality };
  balance: number;
  bet: number; // このラウンドの確定BET。追加分は bet - autoBet
  autoBet: number;
  totalBet: number;
  actions: GrandSevenCard[]; // ACTION の枠(freeze、three)
  frozen: boolean;
  pendingFlipThree: number;
  status: "playing" | "cashedOut" | "bust" | "grandSeven";
  multiplier: number;
  payout: number;
  result: GrandSevenResult | null;
  received: number;
  rank: number;
};

export type GrandSevenDealer = GrandSevenHand & {
  hole: GrandSevenHiddenCard | null; // 裏の札。公開の後は null
  total: number; // 見えている札の合計
  status: "waiting" | "drawing" | "stood" | "bust" | "grandSeven";
};

export type GrandSevenPublicState = {
  gameId: string;
  serverTime: number;
  host: ChipOwner;
  me: ChipOwner;
  phase: GrandSevenPhase;
  round: number;
  settings: GrandSevenSettings;
  order: ChipOwner[];
  active: GrandSevenSeat | null;
  decision: number; // 操作の回の番号。命令に付けて返す
  readyAt: number; // この時刻まで操作は受け付けない
  deadline: number | null; // 操作の締切(readyAt から数える)
  deck: { player: number; dealer: number };
  discard: number; // 捨て札の枚数
  players: GrandSevenPublicPlayer[];
  dealer: GrandSevenDealer;
  step: GrandSevenStep | null; // この通知の状態は、step を適用した後の形
  finishedAt?: number; // finished の step の startedAt
  mine: {
    pendingBet: number; // 本人の未確定の追加BET(他人には送らない)
    canBet: boolean;
    maxBet: number; // あと積める額
    canDraw: boolean;
    canCashOut: boolean;
  };
};

export type GrandSevenCommand =
  | { type: "betChip"; value: ChipDenomination }
  | { type: "undoBet" }
  | { type: "clearBet" }
  | { type: "draw" } // flipThreeBet では「ドロー開始」
  | { type: "cashOut" }
  | { type: "rematch" };

export type GrandSevenMessage =
  | { type: "join"; name: string; token: string | null }
  | { type: "command"; gameId: string; decision: number; command: GrandSevenCommand };

export type GrandSevenReply =
  | { type: "joined"; token: string }
  | { type: "state"; state: GrandSevenPublicState }
  | { type: "error"; code: "not_found" | "rejected" };
