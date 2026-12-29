import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomCommand, RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";
import { connectRoom, type EnteredRoom } from "../network/room-client.ts";
import { createReturnGate } from "../games/common/presentation/match-result-actions-model.ts";
import {
  interpretRoomMessage,
  nextRoomState,
  roomAfterDisconnect,
  type RoomUpdate,
} from "./room-message.ts";
// ROULETTE は共通の画面で動くため、ここから ROULETTE だけの状態を読む(読み込みのテストの例外)。
import {
  receiveWheel,
  useRouletteRoom,
  type RouletteRoomListener,
} from "../games/roulette/use-roulette-room.ts";

/** ゲームの画面が、知らせや切断に合わせて行う後片付け。 */
export type RoomListener = RouletteRoomListener & {
  state(update: Extract<RoomUpdate, { kind: "state" }>): void;
  disconnect(): void;
};

/** どのゲームでも使う、部屋への接続と、部屋の状態。 */
export function useRoomSession({ entry, onLeave }: { entry?: EnteredRoom; onLeave?: () => void }) {
  const [room, setRoom] = useState<RoomSnapshot>();
  const [roomStatus, setRoomStatus] = useState("接続中");
  const [roomPending, setRoomPending] = useState(false);
  const [replaced, setReplaced] = useState(false);
  const [returnGate] = useState(createReturnGate);
  const connection = useRef<ReturnType<typeof connectRoom> | null>(null);
  const listeners = useRef(new Set<RoomListener>());
  const listen = useCallback((listener: RoomListener) => {
    listeners.current.add(listener);
    return () => void listeners.current.delete(listener);
  }, []);
  const roomRoundId = room?.round.id;
  const send = useCallback(
    (command: RoomCommand) => {
      if (roomRoundId === undefined || !connection.current?.send(command, roomRoundId))
        return false;
      setRoomStatus("");
      setRoomPending(true);
      return true;
    },
    [roomRoundId],
  );
  const { chipLimited, setChipLimited, lastWheelFrame, resolveSettings, saveSettings } =
    useRouletteRoom(send);

  useEffect(() => {
    if (import.meta.env.PROD && !import.meta.env.VITE_ROOM_WS_URL) {
      setRoomStatus("共有卓の接続先が設定されていません");
      return;
    }
    const receive = (message: RoomMessage) => {
      const update = interpretRoomMessage(message, Boolean(entry));
      if (update.kind === "leave") {
        onLeave?.();
        return;
      }
      if (update.kind === "wheel") {
        receiveWheel(update, { lastWheelFrame, listeners: listeners.current, setRoom });
        return;
      }
      if (update.kind !== "state") {
        returnGate.reset();
        resolveSettings(false);
        setRoomPending(false);
        if (update.kind === "replaced") setReplaced(true);
        else if (update.kind === "chipLimit") setChipLimited(true);
        else setRoomStatus(update.status);
        return;
      }
      lastWheelFrame.current = update.state.wheel;
      setRoom((current) => nextRoomState(current, update.state));
      for (const listener of listeners.current) listener.state(update);
      if (update.settingsSaved) resolveSettings(true);
      if (message.type === "state") returnGate.settle(update.accepted);
      if (update.answered) {
        setRoomPending(false);
        setRoomStatus("");
        setChipLimited(false);
      }
    };
    const disconnect = () => {
      returnGate.reset();
      resolveSettings(false);
      for (const listener of listeners.current) listener.disconnect();
      setRoom(roomAfterDisconnect);
      setRoomPending(false);
      setRoomStatus("再接続中");
    };
    if (entry) {
      connection.current = entry.connection;
      const unsubscribe = entry.subscribe(receive, disconnect);
      return () => {
        connection.current = null;
        resolveSettings(false);
        unsubscribe();
      };
    }
    const opened = connectRoom(receive, disconnect);
    connection.current = opened;
    return () => {
      connection.current = null;
      opened.close();
    };
  }, [entry, onLeave, returnGate, resolveSettings, lastWheelFrame, setChipLimited]);

  return {
    entry,
    room,
    roomStatus,
    setRoomStatus,
    roomPending,
    chipLimited,
    replaced,
    returnGate,
    connection,
    lastWheelFrame,
    listen,
    send,
    saveSettings,
  };
}

export type RoomSession = ReturnType<typeof useRoomSession>;
