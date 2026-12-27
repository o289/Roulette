import { NPC_PERSONALITIES } from "../../../shared/games/common/npc.ts";
import {
  NOBLE_SECONDS,
  type SplenderPhase,
  type SplenderPublicState,
} from "../../../shared/games/splender-roulette/splender-roulette.ts";

const PHASE_NAMES: Record<SplenderPhase, string> = {
  waiting: "参加待ち",
  betting: "BET受付中",
  locked: "BET締切",
  spinning: "ルーレット回転",
  result: "結果発表",
  payout: "配当",
  choosing: "アクション選択",
  takingGems: "宝石獲得",
  buying: "カード購入",
  reserving: "カード予約",
  upgrading: "割引強化",
  choosingNoble: "貴族の選択",
  takingNoble: "貴族獲得",
  betweenRounds: "次のラウンドへ",
  finished: "試合終了",
  invalid: "無効試合",
};

const isTurn = (phase: SplenderPhase) => phase === "choosing" || phase === "choosingNoble";
const ratio = (value: number, maximum: number) =>
  maximum > 0 ? Math.max(0, Math.min(1, value / maximum)) : 0;
const clockText = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export const splenderUiDensity = (height: number) => (height < 900 ? "compact" : "regular");
export type SplenderUiLayout = "column" | "row";

export function splenderHud(state: SplenderPublicState, elapsedMs = 0) {
  const { active, deadline, me, phase, players, settings } = state;
  const player = players.find(({ id }) => id === active);
  const inTurn = isTurn(phase);
  const round = String(state.round).padStart(2, "0");
  const name = PHASE_NAMES[phase];
  const pending = players.filter(({ ready, connected }) => connected && !ready).length;
  const actor = player?.id === me ? "あなた" : player?.name;
  const detail =
    phase === "betting" ? `あと${pending}名が未確定` : inTurn && actor ? `${actor}の手番` : name;
  const total =
    phase === "betting"
      ? settings.betSeconds
      : phase === "choosing"
        ? settings.actionSeconds
        : phase === "choosingNoble"
          ? NOBLE_SECONDS
          : null;
  const remaining =
    deadline === null || phase === "payout" || (inTurn && player?.npc)
      ? null
      : Math.max(
          0,
          // 案内の時間だけ締切が延びる手番でも、持ち時間より大きい数は出さない。
          Math.min(
            total ?? Infinity,
            Math.ceil((deadline - state.serverTime - Math.max(0, elapsedMs)) / 1000),
          ),
        );
  return {
    round,
    name,
    detail,
    compactDetail: phase === "betting" ? `あと${pending}名` : detail,
    timer:
      remaining === null
        ? null
        : {
            remaining: clockText(remaining),
            total: total === null ? null : clockText(total),
            progress: total === null ? null : ratio(remaining, total),
            low: remaining <= 10,
          },
  };
}

export function splenderPlayerCards(state: SplenderPublicState) {
  return [...state.players]
    .sort((a, b) => Number(b.id === state.me) - Number(a.id === state.me))
    .map((player) => {
      const own = player.id === state.me;
      const active = isTurn(state.phase) && player.id === state.active;
      const status = !player.connected
        ? "切断中"
        : state.phase === "betting"
          ? player.ready
            ? "BET済"
            : "BET中…"
          : active
            ? player.npc
              ? "考え中…"
              : own
                ? "操作中"
                : undefined
            : undefined;
      return {
        id: player.id,
        name: own ? "あなた" : player.name,
        personality: player.npc ? NPC_PERSONALITIES[player.npc] : undefined,
        connected: player.connected,
        own,
        active,
        status,
        points: player.points,
        target: state.settings.target,
        progress: ratio(player.points, state.settings.target),
        cards: player.owned.length,
        discount: player.discountStage,
        reserved: player.reserved.length,
        rescues: own ? state.mine.rescues.length : null,
      };
    });
}

/** 参加者の一覧を出すか。カード市場の視点では、カードを大きく見せるために隠す。 */
export const showsPlayerList = (view: string) => view !== "market";
