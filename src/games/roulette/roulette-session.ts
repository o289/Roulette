import { useCallback, useEffect, useMemo, useState } from "react";
import type { RouletteCommand } from "../../../shared/games/roulette/roulette-protocol.ts";
import type { RouletteViewSnapshot } from "../../../shared/games/roulette/roulette-protocol.ts";
import type { RoomCommand } from "../../../shared/protocol.ts";
import type { RoomSession } from "../../game/use-room-session.ts";
import { tableView, waitingView } from "./roulette-view-state.ts";
import { rouletteStateAfterDisconnect } from "./roulette-room-message.ts";
import { useRouletteTable } from "./use-roulette-table.ts";

const TABLE_COMMANDS: Record<RouletteCommand["type"], true> = {
  place: true,
  undo: true,
  start: true,
  confirmBet: true,
  exchange: true,
  selectBluffVote: true,
  confirmBluffVote: true,
  closeBluffVote: true,
};

const isTableCommand = (command: RoomCommand | RouletteCommand): command is RouletteCommand =>
  Object.hasOwn(TABLE_COMMANDS, command.type);

/**
 * ROULETTE の画面が読む状態と、送る命令の入口。画面の部品は、部屋の接続をここから使う。
 * 共通の部屋と卓の2つの接続を、1つにまとめる。
 * 待機画面は、共通の部屋の命令を送るので、ここを通さない。画面の下の状況(RoomFeedback)は
 * 共通の枠の部品なので、接続を自分で読まず、ここでまとめた状態を受け取る。
 *
 * 使う部品:
 * - useRouletteTable: 卓への接続
 * - tableView / waitingView: 2つの状態をまとめる
 */
export function useRouletteSession(session: RoomSession) {
  const { entry, room: common, replaced, returnGate, connection } = session;
  const { listen: listenCommon, send: sendCommon } = session;
  const floor = common?.floor;
  const started = Boolean(floor?.started && (floor.targetGameId ?? "roulette") === "roulette");
  const table = useRouletteTable(entry, started && !replaced);
  const { discard, listeners, send: sendTable } = table;

  // 開始前の画面を見ていた時は、卓の状態が届くまで待機の画面を保ち、3Dの卓を作り直さない。
  const [waited, setWaited] = useState(false);
  const waiting = Boolean(common) && !started;
  const nowWaited = waiting || (Boolean(common) && !table.table && waited);
  if (nowWaited !== waited) setWaited(nowWaited);

  const live = useMemo(() => {
    if (!common) return undefined;
    if (!started) return waitingView(common);
    if (table.table) return tableView(common, table.table);
    return waited ? waitingView(common) : undefined;
  }, [common, started, table.table, waited]);
  // 切断した時も、終了した試合の結果は、見られるように残す。
  const [kept, setKept] = useState<RouletteViewSnapshot>();
  const keep = live ? rouletteStateAfterDisconnect(live) : kept;
  if (keep !== kept) setKept(keep);
  const room = live ?? kept;

  useEffect(
    () =>
      listenCommon({
        state: () => {},
        disconnect: () => {
          for (const listener of listeners.current) listener.disconnect();
        },
      }),
    [listenCommon, listeners],
  );
  // 待機に戻ったら、前の試合の状態と、選んでいたコインを捨てる。
  const owner = common?.owner;
  useEffect(() => {
    if (!waiting || !owner) return;
    discard();
    for (const listener of listeners.current)
      listener.state({ betting: false, clearSelection: true, state: { owner } });
  }, [waiting, owner, discard, listeners]);

  const send = useCallback(
    (command: RoomCommand | RouletteCommand) => {
      if (isTableCommand(command)) return sendTable(command);
      if (!sendCommon(command)) return false;
      table.setStatus("");
      return true;
    },
    [sendTable, sendCommon],
  );

  return {
    entry,
    room,
    roomStatus: table.status || session.roomStatus,
    setRoomStatus(status: string) {
      session.setRoomStatus(status);
      table.setStatus("");
    },
    // 開始の返事の後、卓の状態が届くまでも、操作させない。
    roomPending: session.roomPending || table.pending || (started && !table.table && waited),
    chipLimited: table.chipLimited,
    returnGate,
    lastWheelFrame: table.lastWheelFrame,
    listen: table.listen,
    send,
    abortMatch() {
      connection.current?.abortMatch();
    },
    settlementReporter: table.settlementReporter,
  };
}

export type RouletteSession = ReturnType<typeof useRouletteSession>;
