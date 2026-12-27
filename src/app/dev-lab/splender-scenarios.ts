import { emptyBalance } from "../../../server/core/games/splender-roulette/betting.ts";
import { drawSplenderCard } from "../../../server/core/games/splender-roulette/market.ts";
import { splenderNpc } from "../../../server/core/games/splender-roulette/npc.ts";
import {
  commandMatch,
  createMatch,
  expireMatch,
  invalidateMatch,
  type Match,
  type Player,
} from "../../../server/core/games/splender-roulette/state.ts";
import {
  SPLENDER_GEMS,
  type SplenderSeat,
} from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../../shared/games/splender-roulette/modes/simple.ts";
import type { CardFace } from "../../../shared/games/splender-roulette/card-face.ts";
import { fixedRandom } from "./fixed-random.ts";
import { SPLENDER_SCENARIO_NAMES, type SplenderScenarioName } from "./lab-catalog.ts";

/**
 * 開発パネル用の、SPLENDER ROULETTE の状態づくり。`red` が「あなた」。
 * サーバーコアの公開関数で進め、そこまで進めるのに時間がかかる部分は、状態の項目を直接設定する。
 */

/** 状態を見ている間に、時間切れで進まないようにする長さ。 */
const HOLD_MS = 600_000;
const RESCUE_WAIT_MS = 5000;
const RESERVED_GEMS = 60;

const TWO_SEATS: readonly SplenderSeat[] = [
  { id: "red", name: "あなた", connected: true },
  { id: "blue", name: "他のプレイヤー", connected: true, npc: "balanced" },
];

type Setup = { match: Match; random: () => number; me: Player; other: Player };

function start(seats: readonly SplenderSeat[] = TWO_SEATS): Setup {
  const random = fixedRandom();
  const settings = { ...defaultSplenderSettings(), betSeconds: 600 as never };
  const match = createMatch(
    `lab-scenario-${Date.now()}`,
    settings,
    seats,
    Date.now(),
    random,
    splenderNpc,
  );
  return { match, random, me: match.players[0], other: match.players[1] };
}

/** アクション選択の段階にする。`active` の人が手番。 */
function choosing(match: Match, active: Player) {
  match.phase = "choosing";
  match.active = active.id;
  match.order = match.players.map(({ id }) => id);
  match.deadline = Date.now() + HOLD_MS;
}

/** 指定した色の割引を持つ、獲得済みの札を作る。 */
function ownedCards(random: () => number): CardFace[] {
  return SPLENDER_GEMS.flatMap((discount) =>
    Array.from({ length: 5 }, (_, index) => ({
      ...drawSplenderCard(`lab-owned-${discount}-${index}`, 1, random),
      discount,
    })),
  );
}

function choosingNoble(): Setup {
  const setup = start();
  const { match, me, random } = setup;
  me.owned = ownedCards(random);
  choosing(match, me);
  match.phase = "choosingNoble";
  return setup;
}

function takingNoble(): Setup {
  const setup = choosingNoble();
  const tile = setup.match.nobles.find((noble) => noble !== null)!;
  commandMatch(setup.match, "red", { type: "noble", nobleId: tile.id }, Date.now(), setup.random);
  return setup;
}

const SCENARIOS: Record<SplenderScenarioName, () => Match> = {
  貴族の選択中: () => choosingNoble().match,
  貴族の獲得: () => takingNoble().match,
  他人の手番: () => {
    const { match, other } = start();
    choosing(match, other);
    return match;
  },
  救済の直前: () => {
    const { match, me, other } = start();
    // あなたは何もできないラウンドが2回続いていて、この配当の後のラウンド終了が3回目になる。
    me.balance = emptyBalance(0);
    me.rescueStreak = 2;
    other.acted = true;
    match.order = match.players.map(({ id }) => id);
    match.pocket = 17;
    match.phase = "payout";
    // 配当の後に救済が起きるところを見るので、すぐに進む長さにする。
    match.deadline = Date.now() + RESCUE_WAIT_MS;
    return match;
  },
  予約済み: () => {
    const { match, me, random } = start();
    // 予約カードの購入を試せるように、どの予約札も買える数の宝石を持たせる。
    for (const gem of SPLENDER_GEMS) me.balance[gem] = RESERVED_GEMS;
    me.reserved = Array.from({ length: 3 }, (_, index) => ({
      card: drawSplenderCard(`lab-reserved-${index}`, 1, random),
      hidden: false,
    }));
    choosing(match, me);
    return match;
  },
  "6人": () => {
    const others = (["blue", "green", "black", "purple", "gold"] as const).map((id, index) => ({
      id,
      name: `プレイヤー ${index + 2}`,
      connected: true,
      npc: "balanced" as const,
    }));
    return start([TWO_SEATS[0], ...others]).match;
  },
  切断中: () => start([TWO_SEATS[0], { id: "blue", name: "切断中の人", connected: false }]).match,
  無効試合: () => {
    const { match } = start();
    invalidateMatch(match, Date.now());
    return match;
  },
  試合終了: () => {
    const { match, me } = takingNoble();
    // 規定点に達した状態にして、貴族の獲得の表示を終える(本物の進行処理が、試合を終える)。
    me.points = match.settings.target;
    match.deadline = Date.now();
    expireMatch(match, Date.now(), Math.random, splenderNpc);
    return match;
  },
};

export const SPLENDER_SCENARIOS = SPLENDER_SCENARIO_NAMES.map((name) => ({
  name,
  create: SCENARIOS[name],
}));
