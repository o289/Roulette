// 開始待機の欄だけを表示し、テストから部屋の状態を差し替えられるようにする(3Dは使わない)。
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { RoomSnapshot } from "../../../shared/protocol.ts";
import { defaultSplenderSettings } from "../../../shared/splender-roulette.ts";
import { SplenderWaitingPanel } from "../../../src/game/splender-roulette/splender-waiting-panel.tsx";

export type PanelUpdate = { initialCoins?: number; target?: number; host?: boolean };

const root = createRoot(document.body.appendChild(document.createElement("div")));
let saved = defaultSplenderSettings();
let host = true;

/** 部屋の更新を1回ぶん反映する。中身が同じでも、本番と同じく設定は新しいオブジェクトになる。 */
function update({ host: nextHost = host, ...settings }: PanelUpdate = {}) {
  host = nextHost;
  saved = { ...saved, ...settings };
  const room = {
    role: host ? "host" : "participant",
    owner: "blue",
    players: ["red", "blue"],
    floor: { phase: "game" },
  } as unknown as RoomSnapshot;
  flushSync(() =>
    root.render(
      <SplenderWaitingPanel
        room={room}
        game={{ host: host ? "blue" : "red", me: "blue", phase: "waiting", settings: { ...saved } }}
        sceneReady
        commonPending={false}
        npcSettingsSynced
        starting={false}
        feedback=""
        onStart={() => {}}
        onSettings={() => true}
        sendCommon={() => true}
        onInvite={() => {}}
        onLeave={() => {}}
        onReturn={() => {}}
        returnAllowed={false}
      />,
    ),
  );
}

Object.assign(window, { updatePanel: update });
update();
