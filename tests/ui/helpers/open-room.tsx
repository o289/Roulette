// 本番の部屋と同じ形で枠を開き、共通の部屋の知らせを届ける(#247)。
import { act, render } from "@testing-library/react";
import { vi } from "vite-plus/test";
import type { RoomMessage } from "../../../shared/protocol.ts";
import type { Lobby } from "../../../src/game/game-client.ts";
import { IntegratedTableDemo } from "../../../src/game/GameView.tsx";
import type { EnteredRoom } from "../../../src/network/room-client.ts";

export async function openRoom(extra: Record<string, unknown> = {}) {
  let receive!: (message: RoomMessage) => void;
  let drop!: () => void;
  let joined = false;
  const send = vi.fn((_command: unknown, _roundId: number) => true);
  const connection = {
    send,
    leave: vi.fn(() => true),
    abortMatch: vi.fn(() => true),
    close() {},
  };
  const entry = {
    roomId: "ABC123",
    connection,
    subscribe(onMessage: (message: RoomMessage) => void, onDisconnect: () => void) {
      receive = onMessage;
      drop = onDisconnect;
      return () => {};
    },
    ...extra,
  } as unknown as EnteredRoom;
  const lobby = {
    roomId: "ABC123",
    inviteUrl: "",
    leaveError: false,
    onInvite() {},
    onLeave() {},
    renderFloor: () => null,
  } as unknown as Lobby;
  await act(async () => void render(<IntegratedTableDemo entry={entry} lobby={lobby} />));
  return {
    connection,
    send,
    receive: (message: unknown) => act(async () => receive(message as RoomMessage)),
    /** 最初の1回は、参加の返事にする。 */
    state(state: object, accepted?: string) {
      const type = joined ? "state" : "joined";
      joined = true;
      return act(async () => receive({ type, state, accepted } as unknown as RoomMessage));
    },
    drop: () => act(async () => drop()),
  };
}

export const feedback = () => document.querySelector(".integrated-feedback")?.textContent ?? "";
