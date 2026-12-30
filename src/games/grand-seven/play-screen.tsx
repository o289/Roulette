import { useState, type RefObject } from "react";
import type {
  GrandSevenCommand,
  GrandSevenPublicState,
} from "../../../shared/games/grand-seven/protocol.ts";
import { GrandSevenActionPanel } from "./action-panel.tsx";
import { DealerPanel, HandPanel } from "./card-panel.tsx";
import { GrandSevenMatchResult } from "./match-result.tsx";
import { GrandSevenStage, type GrandSevenSeatAnchors } from "./presentation/grand-seven-stage.tsx";
import { SeatLabels } from "./seat-labels.tsx";
import { GrandSevenStandingsDialog } from "./standings-dialog.tsx";
import { GrandSevenStatusHud } from "./status-hud.tsx";
import { useShownState } from "./use-shown-state.ts";
import "../../styles/grand-seven.css";

/** 試合の画面。3Dの置き場と、部品の配置。 */
export function GrandSevenPlayScreen({
  state,
  before,
  audio,
  connected,
  problem,
  send,
  onReturn,
  returnStatus,
  returnPending,
  onSceneReady,
  onSceneFailure,
}: {
  state: GrandSevenPublicState;
  before: GrandSevenPublicState | null;
  /** 部屋が持つ音の出力。 */
  audio?: RefObject<AudioContext | null>;
  connected: boolean;
  problem: string;
  send(command: GrandSevenCommand): void;
  onReturn(): void;
  /** 再戦やロビーへ戻るが断られた時の知らせ。 */
  returnStatus?: string;
  returnPending?: boolean;
  onSceneReady(): void;
  onSceneFailure(): void;
}) {
  const [anchors, setAnchors] = useState<GrandSevenSeatAnchors>({});
  const [standings, setStandings] = useState(false);
  const shown = useShownState(state, before);
  const me = shown.players.find(({ id }) => id === shown.me)!;
  return (
    <div className="gs-screen">
      <GrandSevenStage
        state={state}
        audio={audio}
        onSeatAnchors={setAnchors}
        onReady={onSceneReady}
        onFailure={onSceneFailure}
      />
      {state.phase === "finished" ? (
        <GrandSevenMatchResult
          key={state.gameId}
          state={state}
          audio={audio?.current}
          connected={connected}
          onRematch={() => send({ type: "rematch" })}
          onReturn={onReturn}
          returnStatus={returnStatus}
          returnPending={returnPending}
        />
      ) : (
        <>
          <SeatLabels state={shown} anchors={anchors} />
          <GrandSevenStatusHud
            shown={shown}
            readyAt={state.readyAt}
            deadline={state.deadline}
            onStandings={() => setStandings(true)}
          />
          <DealerPanel dealer={shown.dealer} />
          <HandPanel player={me} />
          <GrandSevenActionPanel
            state={state}
            payout={me.payout}
            connected={connected}
            send={send}
          />
          {standings && (
            <GrandSevenStandingsDialog state={shown} onClose={() => setStandings(false)} />
          )}
        </>
      )}
      {problem ? (
        <p className="gs-notice" role="alert">
          {problem}
        </p>
      ) : (
        !connected && (
          <p className="gs-notice" role="status">
            再接続しています。
          </p>
        )
      )}
    </div>
  );
}
