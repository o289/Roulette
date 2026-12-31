import { useState, type RefObject } from "react";
import type {
  GrandSevenCommand,
  GrandSevenPublicState,
} from "../../../shared/games/grand-seven/protocol.ts";
import { GrandSevenActionPanel } from "./action-panel.tsx";
import { DealerPanel, HandPanel } from "./card-panel.tsx";
import { GrandSevenMatchResult } from "./match-result.tsx";
import type { GrandSevenSeatAnchors } from "./presentation/grand-seven-stage.tsx";
import { SeatLabels } from "./seat-labels.tsx";
import { GrandSevenStandingsDialog } from "./standings-dialog.tsx";
import { GrandSevenStatusHud } from "./status-hud.tsx";
import { useShownState } from "./use-shown-state.ts";
import "../../styles/grand-seven.css";

/** 試合の画面。3D画面の上に重ねる部品の配置(3D画面は、呼び出し側が持つ)。 */
export function GrandSevenPlayScreen({
  state,
  before,
  anchors,
  audio,
  connected,
  problem,
  send,
  onReturn,
  returnStatus,
  returnPending,
}: {
  state: GrandSevenPublicState;
  before: GrandSevenPublicState | null;
  /** 3D画面が知らせた、席の位置。 */
  anchors: GrandSevenSeatAnchors;
  /** 部屋が持つ音の出力。 */
  audio?: RefObject<AudioContext | null>;
  connected: boolean;
  problem: string;
  send(command: GrandSevenCommand): void;
  onReturn(): void;
  /** 再戦やロビーへ戻るが断られた時の知らせ。 */
  returnStatus?: string;
  returnPending?: boolean;
}) {
  const [standings, setStandings] = useState(false);
  const shown = useShownState(state, before);
  const me = shown.players.find(({ id }) => id === shown.me)!;
  return (
    <>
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
    </>
  );
}
