import { useCallback, useEffect, useRef, useState } from "react";
import type { CasinoGameId } from "../../shared/casino-games.ts";
import type { RoomCommand, RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";
import type { connectRoom, EnteredRoom } from "../network/room-client.ts";
import { createReturnGate } from "../games/common/presentation/match-result-actions-model.ts";
import { interpretRoomMessage, nextRoomState, type RoomUpdate } from "./room-message.ts";

/** ゲームの画面が、知らせや切断に合わせて行う後片付け。 */
export type RoomListener = {
  state(update: Extract<RoomUpdate, { kind: "state" }>): void;
  disconnect(): void;
};

/** どのゲームでも使う、部屋への接続と、部屋の状態。 */
export function useRoomSession({ entry, onLeave }: { entry: EnteredRoom; onLeave?: () => void }) {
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
  const settingsRequest = useRef<((saved: boolean) => void) | null>(null);
  const resolveSettings = useCallback((saved: boolean) => {
    settingsRequest.current?.(saved);
    settingsRequest.current = null;
  }, []);
  /** ゲームのルール設定を保存する。反映の返事が来たら true。 */
  const saveSettings = useCallback(
    (gameId: CasinoGameId, settings: unknown) => {
      if (!send({ type: "updateSelectedGameSettings", gameId, settings }))
        return Promise.resolve(false);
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
      const update = interpretRoomMessage(message, true);
      if (update.kind === "leave") {
        onLeave?.();
        return;
      }
      if (update.kind !== "state") {
        returnGate.reset();
        resolveSettings(false);
        setRoomPending(false);
        if (update.kind === "replaced") setReplaced(true);
        else setRoomStatus(update.status);
        return;
      }
      setRoom((current) => nextRoomState(current, update.state));
      for (const listener of listeners.current) listener.state(update);
      if (update.accepted === "updateSelectedGameSettings") resolveSettings(true);
      if (message.type === "state") returnGate.settle(update.accepted);
      if (update.answered) {
        setRoomPending(false);
        setRoomStatus("");
      }
    };
    const disconnect = () => {
      returnGate.reset();
      resolveSettings(false);
      for (const listener of listeners.current) listener.disconnect();
      setRoom(undefined);
      setRoomPending(false);
      setRoomStatus("再接続中");
    };
    connection.current = entry.connection;
    const unsubscribe = entry.subscribe(receive, disconnect);
    return () => {
      connection.current = null;
      resolveSettings(false);
      unsubscribe();
    };
  }, [entry, onLeave, returnGate, resolveSettings]);

  return {
    entry,
    room,
    roomStatus,
    setRoomStatus,
    roomPending,
    replaced,
    returnGate,
    connection,
    listen,
    send,
    saveSettings,
  };
}

export type RoomSession = ReturnType<typeof useRoomSession>;
