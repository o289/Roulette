import { useCallback, useRef, useState } from "react";
import type { GameSettings } from "../../../shared/games/roulette/settings.ts";
import type { RoomCommand, RoomSnapshot } from "../../../shared/protocol.ts";
import type { RoomUpdate } from "../../game/room-message.ts";

type WheelUpdate = Extract<RoomUpdate, { kind: "wheel" }>;

/** ROULETTE の画面が受け取る、ホイールの知らせ。 */
export type RouletteRoomListener = { wheel(frame: WheelUpdate["frame"]): void };

/**
 * 部屋の接続のうち、ROULETTE だけの状態(ホイールのコマ、コインの枚数の上限、ルール設定の保存)。
 *
 * @param send 部屋へ命令を送る。送れなかったら false
 */
export function useRouletteRoom(send: (command: RoomCommand) => boolean) {
  const [chipLimited, setChipLimited] = useState(false);
  const lastWheelFrame = useRef<RoomSnapshot["wheel"]>(null);
  const settingsRequest = useRef<((saved: boolean) => void) | null>(null);
  const resolveSettings = useCallback((saved: boolean) => {
    settingsRequest.current?.(saved);
    settingsRequest.current = null;
  }, []);
  const saveSettings = useCallback(
    (settings: GameSettings) => {
      if (!send({ type: "updateSelectedGameSettings", gameId: "roulette", settings }))
        return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        settingsRequest.current = resolve;
      });
    },
    [send],
  );
  return { chipLimited, setChipLimited, lastWheelFrame, resolveSettings, saveSettings };
}

/**
 * ホイールのコマを画面へ配り、着地したコマだけを、同じ回の部屋の状態に入れる。
 */
export function receiveWheel(
  update: WheelUpdate,
  {
    lastWheelFrame,
    listeners,
    setRoom,
  }: {
    lastWheelFrame: { current: RoomSnapshot["wheel"] };
    listeners: Iterable<RouletteRoomListener>;
    setRoom(next: (current: RoomSnapshot | undefined) => RoomSnapshot | undefined): void;
  },
) {
  lastWheelFrame.current = update.frame;
  for (const listener of listeners) listener.wheel(update.frame);
  if (update.frame.finished) {
    setRoom((current) =>
      current?.round.id === update.roundId ? { ...current, wheel: update.frame } : current,
    );
  }
}
