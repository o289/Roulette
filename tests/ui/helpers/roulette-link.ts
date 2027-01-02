// ROULETTE の画面のテストで、部屋の状態を共通の部屋と卓に分けて届ける準備(#247)。
import type { RoomSnapshot } from "../../../shared/protocol.ts";
import { fakeTableConnector } from "./fake-roulette-table.ts";

const COMMON_KEYS = ["owner", "role", "host", "players", "npcs", "floor"];

/** 試合中と結果の画面の、フロアの状態。 */
const IN_GAME = { phase: "game", targetGameId: "roulette", transitionId: 0 };

/** テストの部屋の状態を、共通の部屋と卓の状態に分ける。待機中は、卓がない。 */
export function split(room: RoomSnapshot | undefined) {
  if (!room) return { common: undefined, table: undefined };
  const values = room as unknown as Record<string, any>;
  const playing = values.room?.phase !== "waiting";
  const common = {
    ...Object.fromEntries(Object.entries(values).filter(([key]) => COMMON_KEYS.includes(key))),
    round: { id: values.round.id },
    // フロアを指定していない待機中の部屋は、今までのテストと同じくフロアなしにする。
    ...((values.floor || playing) && { floor: { ...(values.floor ?? IN_GAME), started: playing } }),
  };
  const table: Record<string, unknown> | undefined = playing
    ? Object.fromEntries(
        Object.entries(values).filter(([key]) => key === "owner" || !COMMON_KEYS.includes(key)),
      )
    : undefined;
  return { common: common as unknown as RoomSnapshot, table };
}

/**
 * 卓の接続の代わりと、卓の状態を届ける手順。
 * 卓の命令は、回の番号を外して `send` に渡す。精算の完了は `completeSettlement` に渡す。
 */
export function rouletteLink(
  send: (command: unknown) => boolean,
  completeSettlement: (roundId: number) => void,
) {
  const tables = fakeTableConnector();
  const connect = (handlers: Parameters<typeof tables.connect>[0]) => {
    const connection = tables.connect(handlers);
    tables.link().send.mockImplementation((message) => {
      const { roundId: _, ...command } = message as Record<string, unknown>;
      return send(command);
    });
    tables.link().post.mockImplementation((message) => {
      completeSettlement((message as { roundId: number }).roundId);
      return true;
    });
    return connection;
  };
  let last: Record<string, unknown> | undefined;
  const opened = new Set<object>();
  /** 卓の状態を届ける。接続した直後は、参加の返事から届ける。 */
  async function deliver(table: Record<string, unknown> | undefined, accepted?: string) {
    last = table ?? last;
    if (!table || !tables.links.length) return;
    const link = tables.link();
    if (!opened.has(link)) {
      opened.add(link);
      await tables.receive({ type: "joined", token: "secret" });
    }
    await tables.receive({ type: "state", state: table, accepted });
  }
  return { tables, connect, split, deliver, last: () => last! };
}
