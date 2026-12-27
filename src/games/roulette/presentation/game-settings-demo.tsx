import { useEffect, useRef, useState } from "react";
import { LabControls } from "../../common/presentation/lab-controls.tsx";
import { confirmRoomSettings } from "../../../../server/core/games/roulette/room-settings.ts";
import {
  DEFAULT_GAME_SETTINGS,
  readGameSettings,
  type GameSettings,
} from "../../../../shared/games/roulette/settings.ts";
import type { PublicRoomSettings } from "../../../../shared/games/roulette/public-room-state.ts";
import { LocalIntegratedTable } from "../../../app/dev-lab/local-table.tsx";
import { GameSettingsDialog } from "./game-settings.tsx";

const initialRoom: PublicRoomSettings = { phase: "waiting", settings: DEFAULT_GAME_SETTINGS };
type DemoMessage = { type: "read" } | { type: "state"; room: PublicRoomSettings };

export default function GameSettingsDemo({ participant }: { participant: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const current = useRef(initialRoom);
  const [room, setRoom] = useState(initialRoom);
  const [open, setOpen] = useState(false);
  const role = participant ? "participant" : "host";

  useEffect(() => {
    const bus = new BroadcastChannel("roulette-game-settings-demo");
    channel.current = bus;
    bus.onmessage = ({ data }: MessageEvent<DemoMessage>) => {
      if (data.type === "read" && !participant) {
        bus.postMessage({ type: "state", room: current.current } satisfies DemoMessage);
      }
      if (data.type === "state" && participant) {
        current.current = data.room;
        setRoom(data.room);
        if (data.room.phase === "playing") setOpen(false);
      }
    };
    if (participant) bus.postMessage({ type: "read" } satisfies DemoMessage);
    return () => {
      bus.close();
      channel.current = null;
    };
  }, [participant]);

  function publish(next: PublicRoomSettings) {
    current.current = next;
    setRoom(next);
    channel.current?.postMessage({ type: "state", room: next } satisfies DemoMessage);
  }

  async function confirm(candidate: GameSettings) {
    const next = confirmRoomSettings(current.current, role, candidate);
    if (!next) return false;
    publish(next);
    return true;
  }

  function start() {
    const settings = readGameSettings(current.current.settings);
    if (role === "host" && !open && current.current.phase === "waiting" && settings) {
      publish({ phase: "playing", settings });
    }
  }

  async function toggleFullscreen() {
    if (document.fullscreenElement === frame.current) await document.exitFullscreen();
    else await frame.current?.requestFullscreen();
  }

  return (
    <div className="game-settings-demo" ref={frame}>
      <LocalIntegratedTable />
      <LabControls>
        <div className="game-settings-demo-tools">
          <button
            data-lab-play
            type="button"
            onClick={() => setOpen(true)}
            disabled={room.phase !== "waiting"}
          >
            ゲームルール設定
          </button>
          <button type="button" onClick={toggleFullscreen}>
            デモを全画面表示
          </button>
          {!participant && (
            <>
              <button
                data-lab-play
                type="button"
                onClick={start}
                disabled={open || room.phase !== "waiting"}
              >
                ゲーム開始を再現
              </button>
              <button type="button" onClick={() => publish(initialRoom)}>
                デモをリセット
              </button>
            </>
          )}
        </div>
      </LabControls>
      <GameSettingsDialog
        open={open}
        room={room}
        role={role}
        onDismiss={() => setOpen(false)}
        onConfirm={confirm}
      />
    </div>
  );
}
