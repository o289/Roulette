/**
 * 共通の部屋と ROULETTE の卓の、2本の接続の知らせと命令を、1人分にまとめる(#247)。
 * 画面が2本の接続をまとめて見るのと同じ形にして、テストが遊び方を確かめられるようにする。
 */
import { EMPTY_CHIP_COUNTS } from "../../../shared/games/common/state/player-chip-wallet.ts";
import {
  DEFAULT_GAME_SETTINGS,
  readGameSettings,
} from "../../../shared/games/roulette/settings.ts";
import type {
  RouletteCommand,
  RouletteRequest,
  RouletteSnapshotFields,
  RouletteTableMessage,
} from "../../../shared/games/roulette/roulette-protocol.ts";
import type {
  RoomCommand,
  RoomMessage,
  RoomRequest,
  RoomSnapshot,
} from "../../../shared/protocol.ts";

/** 卓の命令。共通の部屋ではなく、卓の接続へ送る。 */
const TABLE_COMMANDS = new Set([
  "place",
  "undo",
  "start",
  "confirmBet",
  "exchange",
  "selectBluffVote",
  "confirmBluffVote",
  "closeBluffVote",
  "settlementDone",
]);

export const isTableCommand = (request: { type: string }) => TABLE_COMMANDS.has(request.type);

type Loose = Record<string, unknown>;
export type Common = Loose & { round: { id: number } };
export type Table = Loose & { round: { id: number } };

/** 卓につなぐ前(試合の前)の、画面が卓の項目の代わりに出す値。 */
function beforeMatch(common: Common) {
  const floor = common.floor as { settings?: unknown } | undefined;
  return {
    // 参加者を募る部屋だけが、役割を持つ。
    ...(common.role !== undefined && {
      room: {
        phase: "waiting",
        settings: readGameSettings(floor?.settings) ?? DEFAULT_GAME_SETTINGS,
      },
    }),
    round: { id: common.round.id, phase: "open" },
    wheel: null,
    settlement: null,
    bets: [],
    held: EMPTY_CHIP_COUNTS,
  };
}

/** 卓につながっていれば、段階と回の番号は卓のものを使う。 */
export function mergeState(common: Common, table?: Table) {
  return {
    ...common,
    ...(table ?? beforeMatch(common)),
    ...pick(common),
  } as unknown as RoomSnapshot & RouletteSnapshotFields;
}

/** 参加者と役割は、共通の部屋が決める。 */
function pick(common: Common) {
  return Object.fromEntries(
    ["floor", "owner", "role", "host", "players", "npcs"]
      .filter((key) => key in common)
      .map((key) => [key, common[key]]),
  );
}

/**
 * 画面の回の番号を付けた命令を、送り先の回の番号に直す。
 * 今の回でない番号は、送り先でも古い番号のままにする。
 */
export function toTarget<Request extends RoomRequest | { type: string; roundId?: number }>(
  request: Request,
  visible: number | undefined,
  target: number | undefined,
): Request {
  if (!("roundId" in request) || request.roundId === undefined) return request;
  return { ...request, roundId: request.roundId === visible ? (target ?? -1) : -1 };
}

/** 共通の部屋と卓をまとめた状態。型を分けた後も、テストはこの形で読む。 */
export type ViewState = RoomSnapshot & RouletteSnapshotFields;

/** テストが1つの接続のように送る命令(共通の部屋の命令と、卓の命令)。 */
export type ViewCommand = RoomCommand | RouletteCommand;

export type ViewRequest =
  | RoomRequest
  | (RouletteCommand & { roundId: number })
  | Extract<RouletteRequest, { type: "settlementDone" }>;

/** テストが1つにまとめて読む知らせ。 */
export type ViewMessage =
  | Exclude<RoomMessage, { type: "joined" } | { type: "state" }>
  | Extract<RouletteTableMessage, { type: "wheel" | "error" }>
  | { type: "joined"; token: string; state: ViewState }
  | {
      type: "state";
      state: ViewState;
      accepted?: Extract<RoomMessage, { type: "state" }>["accepted"] | RouletteCommand["type"];
    };
