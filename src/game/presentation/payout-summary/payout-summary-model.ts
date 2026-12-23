import type { RoomSnapshot } from "../../../../shared/protocol.ts";
import type {
  SplenderGemAsset,
  SplenderPublicPlayer,
  SplenderPublicState,
} from "../../../../shared/splender-roulette.ts";
import type { ChipOwner } from "../../state/chip-model.ts";
import type { SettlementPlan } from "../../state/roulette-settlement.ts";

/** 精算表の1行。賭けていない人は、bet・back・change が null。 */
export type PayoutSummaryRow = {
  owner: ChipOwner;
  name: string;
  self: boolean;
  asset: "coin" | SplenderGemAsset;
  bet: number | null;
  back: number | null;
  change: number | null;
  holding: number;
};

export function roulettePayoutRows(_input: {
  plan: SettlementPlan;
  players: readonly ChipOwner[];
  self: ChipOwner;
  holdings: Partial<Record<ChipOwner, number>>;
  name: (owner: ChipOwner) => string;
}): PayoutSummaryRow[] {
  return [];
}

export function splenderPayoutRows(_input: {
  settlements: SplenderPublicState["settlements"];
  players: readonly SplenderPublicPlayer[];
  self: ChipOwner;
}): PayoutSummaryRow[] {
  return [];
}

/** ROULETTE で、精算表を出すかどうか。BLUFF は専用の結果発表があり、プラクティスはコインが動かない。 */
export function showsPayoutSummary(_input: {
  mode: NonNullable<RoomSnapshot["room"]>["settings"]["mode"] | undefined;
  practicing: boolean;
}): boolean {
  return true;
}
