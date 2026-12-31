import { act, render } from "@testing-library/react";
import { vi } from "vite-plus/test";
import type { CasinoFloorSnapshot, RoomCommand, RoomSnapshot } from "../../../shared/protocol.ts";
import { CasinoFloorView } from "../../../src/features/lobby/casino-floor-view.tsx";

type FloorOptions = {
  floor?: Partial<CasinoFloorSnapshot>;
  host?: boolean;
  pending?: boolean;
  sceneReady?: boolean;
};

/** カジノフロアを表示し、送った依頼と、押した操作を確かめられるようにする。 */
export async function openFloor({
  floor,
  host = true,
  pending = false,
  sceneReady = false,
}: FloorOptions = {}) {
  const send = vi.fn((_command: RoomCommand) => true);
  const onInvite = vi.fn();
  const onLeave = vi.fn();
  const state = {
    owner: "red",
    role: host ? "host" : "guest",
    players: ["red", "blue"],
    floor: {
      phase: "floor",
      transitionId: 0,
      targetGameId: null,
      status: "idle",
      required: [],
      ready: [],
      ...floor,
    },
  } as unknown as RoomSnapshot;
  await act(async () => {
    render(
      <CasinoFloorView
        state={state}
        pending={pending}
        sceneReady={sceneReady}
        sceneFailure={false}
        send={send}
        roomId="ROOM42"
        host={host}
        onInvite={onInvite}
        onLeave={onLeave}
        leaveError={false}
        inviteUrl="https://example.invalid/?room=ROOM42"
      />,
    );
  });
  return { send, onInvite, onLeave };
}
