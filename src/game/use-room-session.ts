import { useCallback, useEffect, useRef, useState } from "react";
import type { GameSettings } from "../../shared/game-modes/settings.ts";
import type { RoomCommand, RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";
import { connectRoom, type EnteredRoom } from "../network/room-client.ts";
import { createReturnGate } from "./presentation/match-result-actions-model.ts";
import {
  interpretRoomMessage,
  nextRoomState,
  roomAfterDisconnect,
  type RoomUpdate,
} from "./room-message.ts";

/** ゲームの画面が、知らせや切断に合わせて行う後片付け。 */
export type RoomListener = {
  wheel(frame: Extract<RoomUpdate, { kind: "wheel" }>["frame"]): void;
  state(update: Extract<RoomUpdate, { kind: "state" }>): void;
  disconnect(): void;
};

/** どのゲームでも使う、部屋への接続と、部屋の状態。 */
export function useRoomSession({ entry, onLeave }: { entry?: EnteredRoom; onLeave?: () => void }) {
  const [room, setRoom] = useState<RoomSnapshot>();
  const [roomStatus, setRoomStatus] = useState("接続中");
  const [chipLimited, setChipLimited] = useState(false);
  const [roomPending, setRoomPending] = useState(false);
  const [replaced, setReplaced] = useState(false);
  const [returnGate] = useState(createReturnGate);
  const connection = useRef<ReturnType<typeof connectRoom> | null>(null);
  const lastWheelFrame = useRef<RoomSnapshot["wheel"]>(null);
  const listeners = useRef(new Set<RoomListener>());
  const settingsRequest = useRef<((saved: boolean) => void) | null>(null);
  const resolveSettings = useCallback((saved: boolean) => {
    settingsRequest.current?.(saved);
    settingsRequest.current = null;
  }, []);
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
  const saveSettings = useCallback(
    (settings: GameSettings) => {
      if (!send({ type: "updateSettings", settings })) return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        settingsRequest.current = resolve;
      });
    },
    [send],
  );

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
        lastWheelFrame.current = update.frame;
        for (const listener of listeners.current) listener.wheel(update.frame);
        if (update.frame.finished) {
          setRoom((current) =>
            current?.round.id === update.roundId ? { ...current, wheel: update.frame } : current,
          );
        }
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
  }, [entry, onLeave, returnGate, resolveSettings]);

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
