import { useState } from "react";
import { LabControls } from "../../../../games/common/presentation/lab-controls.tsx";
import { GrandSevenPlayScreen } from "../../../../games/grand-seven/play-screen.tsx";
import {
  GrandSevenStage,
  type GrandSevenSeatAnchors,
} from "../../../../games/grand-seven/presentation/grand-seven-stage.tsx";
import { GrandSevenWaitingPanel } from "../../../../games/grand-seven/waiting-panel.tsx";
import type { RoomSnapshot } from "../../../../../shared/protocol.ts";
import { grandSevenScenario, SCENARIOS, type Scenario } from "./screen-states.ts";

const nothing = () => {};

/** 用意した状態で、GRAND SEVEN の本番の画面の部品を確認する(サーバーは使わない)。 */
export default function ScreenDemo() {
  const [chosen, setChosen] = useState<{ name: Scenario; count: number }>({
    name: "自分の番",
    count: 0,
  });
  const { name } = chosen;
  return (
    <>
      <LabControls>
        {SCENARIOS.map((scenario) => (
          <button
            type="button"
            key={scenario}
            data-lab-play
            aria-pressed={scenario === name}
            onClick={() => setChosen({ name: scenario, count: chosen.count + 1 })}
          >
            {scenario}
          </button>
        ))}
      </LabControls>
      {name === "待機" ? (
        <div className="gs-screen">
          <GrandSevenWaitingPanel
            state={
              {
                owner: "red",
                host: "red",
                players: ["red", "blue"],
                npcs: { blue: { number: 1, preference: "random" } },
                round: { id: 1 },
              } as unknown as RoomSnapshot
            }
            host
            pending={false}
            feedback=""
            saveSettings={async () => true}
            send={() => true}
            roomId="DEMO00"
            onInvite={nothing}
            onLeave={nothing}
            onReturn={nothing}
            inviteUrl=""
            leaveError={false}
            reportScene={nothing}
          />
        </div>
      ) : (
        <Play key={chosen.count} name={name} />
      )}
    </>
  );
}

function Play({ name }: { name: Exclude<Scenario, "待機"> }) {
  const [state] = useState(() => grandSevenScenario(name, Date.now()));
  const [anchors, setAnchors] = useState<GrandSevenSeatAnchors>({});
  return (
    <div className="gs-screen">
      <GrandSevenStage
        state={state}
        onSeatAnchors={setAnchors}
        onReady={nothing}
        onFailure={nothing}
      />
      <GrandSevenPlayScreen
        state={state}
        before={null}
        anchors={anchors}
        connected
        problem=""
        send={nothing}
        onReturn={nothing}
      />
    </div>
  );
}
