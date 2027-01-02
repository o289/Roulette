import type { RoomSession } from "../../game/use-room-session.ts";

/**
 * ROULETTE の画面が読む状態と、送る命令の入口。画面の部品は、部屋の接続をここから使う。
 * 待機画面は、共通の部屋の命令を送るので、ここを通さない。
 */
export function rouletteSession(session: RoomSession) {
  const { entry, room, roomStatus, setRoomStatus, roomPending, chipLimited } = session;
  const { returnGate, connection, lastWheelFrame, listen, send } = session;
  return {
    entry,
    room,
    roomStatus,
    setRoomStatus,
    roomPending,
    chipLimited,
    returnGate,
    lastWheelFrame,
    listen,
    send,
    endPractice() {
      connection.current?.endPractice();
    },
    /** 今の接続へ精算の完了を知らせる関数を返す。後で接続が替わっても、送り先は変わらない。 */
    settlementReporter() {
      const current = connection.current;
      return (roundId: number) => current?.completeSettlement(roundId);
    },
  };
}

export type RouletteSession = ReturnType<typeof rouletteSession>;
