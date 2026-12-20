import { useCallback, useRef, useState } from "react";
import type { CasinoGameId } from "../../../shared/casino-games.ts";
import type { RoomSnapshot, RoomCommand } from "../../../shared/protocol.ts";
import {
  isNpcPreference,
  npcLabel,
  npcPersonalityLabel,
  NPC_PERSONALITIES,
} from "../../../shared/game-modes/npc.ts";
import { CHIP_OWNERS } from "../../game/state/chip-model.ts";
import { playerLabel } from "../../game/presentation/deathmatch/elimination.tsx";
import { IntegratedTableDemo, type WaitingTableProps } from "../../game/GameView.tsx";
import { GameSettingsDialog } from "../../game/presentation/game-settings.tsx";
import type { EnteredRoom } from "../../network/room-client.ts";
import { CasinoFloorView } from "../../features/lobby/casino-floor-view.tsx";
import { SplenderRoomGame } from "../../game/splender-roulette/splender-live.tsx";
import { readRoomToken } from "../../network/room-client.ts";
import "../../styles/room.css";

export function Room({ entry, onLeave }: { entry: EnteredRoom; onLeave(): void }) {
  const [settingsOpenedAt, setSettingsOpenedAt] = useState<number>();
  const [leaveError, setLeaveError] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<"copied" | "manual">();
  const lastGame = useRef<CasinoGameId | undefined>(undefined);
  const inviteUrl = new URL("/", window.location.origin);
  inviteUrl.searchParams.set("room", entry.roomId);

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteUrl.href);
      setInviteStatus("copied");
    } catch {
      setInviteStatus("manual");
    }
  }

  function waitingView({
    state,
    pending,
    sceneReady,
    sceneFailure,
    start,
    saveSettings,
    send,
  }: WaitingTableProps) {
    if (!state.room || !state.role) return null;
    const host = state.role === "host";
    if (state.floor?.targetGameId) lastGame.current = state.floor.targetGameId;
    if (
      state.floor?.targetGameId === "splender-roulette" &&
      (state.floor.phase === "transitioning" || state.floor.phase === "game")
    )
      return (
        <SplenderRoomExperience
          key={state.floor.transitionId}
          state={state}
          pending={pending}
          send={send}
          roomId={entry.roomId}
          host={host}
          token={readRoomToken(entry.roomId)}
          returnFrom={lastGame.current}
          onInvite={() => void copyInvite()}
          inviteStatus={inviteStatus}
          inviteUrl={inviteUrl.href}
          leaveError={leaveError}
          onLeave={() => {
            if (!entry.connection.leave(state.round.id)) setLeaveError(true);
          }}
        />
      );
    if (state.floor?.phase !== "game")
      return (
        <CasinoFloorView
          state={state}
          pending={pending}
          sceneReady={sceneReady}
          sceneFailure={sceneFailure}
          send={send}
          roomId={entry.roomId}
          host={host}
          onInvite={() => void copyInvite()}
          onLeave={() => setLeaveError(!entry.connection.leave())}
          leaveError={leaveError}
          inviteStatus={inviteStatus}
          inviteUrl={inviteUrl.href}
          returnFrom={lastGame.current}
        />
      );
    const count = state.players?.length ?? 0;
    const settingsOpen = settingsOpenedAt === state.round.id;
    const manageNpc = host && state.room.settings.mode !== "practice";
    const minimumPlayers = state.room.settings.mode === "bluff" ? 3 : 2;
    const canStart = !settingsOpen && !pending && count >= minimumPlayers;

    return (
      <>
        <aside className="room-waiting" aria-label="ゲーム開始待機">
          <p role="status">
            {host
              ? count < minimumPlayers
                ? `ゲーム開始には${minimumPlayers}人以上が必要です`
                : "ゲームを開始できます"
              : "ホストのゲーム開始を待っています"}
          </p>
          <section aria-labelledby="room-participants">
            <h2 id="room-participants">参加者 {count} / 6</h2>
            <ul className="room-participants">
              {state.players?.map((owner) => {
                const npc = state.npcs?.[owner];
                return (
                  <li key={owner}>
                    <span>
                      <i style={{ background: CHIP_OWNERS[owner].color }} />
                      {playerLabel(owner, npc, false)}
                      {owner === state.owner && "（自分）"}
                    </span>
                    {npc &&
                      (manageNpc ? (
                        <>
                          <select
                            aria-label={npcLabel(npc) + " の性格"}
                            value={npc.preference}
                            disabled={pending || settingsOpen}
                            onChange={(event) => {
                              const preference = event.currentTarget.value;
                              if (isNpcPreference(preference))
                                send({ type: "configureNpc", owner, preference });
                            }}
                          >
                            <option value="random">ランダム</option>
                            {Object.entries(NPC_PERSONALITIES).map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            aria-label={npcLabel(npc) + " を削除"}
                            disabled={pending || settingsOpen}
                            onClick={() => send({ type: "removeNpc", owner })}
                          >
                            削除
                          </button>
                        </>
                      ) : (
                        <span>{npcPersonalityLabel(npc)}</span>
                      ))}
                  </li>
                );
              })}
            </ul>
            {manageNpc && (
              <button
                type="button"
                className="room-add-npc"
                disabled={pending || settingsOpen || count >= 6}
                onClick={() => send({ type: "addNpc" })}
              >
                NPCを追加
              </button>
            )}
          </section>
          <div className="room-waiting-actions">
            <button
              type="button"
              onClick={() => setSettingsOpenedAt(state.round.id)}
              disabled={pending}
            >
              {host ? "ゲームルール設定" : "ゲームルール確認"}
            </button>
            {host && (
              <button
                type="button"
                disabled={!canStart}
                onClick={() => {
                  if (canStart) start();
                }}
              >
                ゲーム開始
              </button>
            )}
            <button type="button" onClick={copyInvite}>
              部屋に招待
            </button>
            <button
              type="button"
              disabled={!host || pending || !state.floor}
              onClick={() =>
                state.floor &&
                send({ type: "returnToFloor", transitionId: state.floor.transitionId })
              }
            >
              ゲーム選択へ戻る
            </button>
            <button type="button" onClick={() => setLeaveError(!entry.connection.leave())}>
              退出
            </button>
            {leaveError && <span role="alert">再接続してから退出してください</span>}
          </div>
          <div className="room-invite-status" role="status">
            {inviteStatus === "copied" && "招待URLをコピーしました"}
            {inviteStatus === "manual" && "招待URLを手動でコピーしてください"}
          </div>
          {inviteStatus === "manual" && (
            <input
              aria-label="招待URL"
              value={inviteUrl.href}
              readOnly
              onFocus={(event) => event.currentTarget.select()}
            />
          )}
        </aside>
        <GameSettingsDialog
          open={settingsOpen}
          room={state.room}
          role={state.role}
          onDismiss={() => setSettingsOpenedAt(undefined)}
          onConfirm={saveSettings}
        />
      </>
    );
  }

  return <IntegratedTableDemo online entry={entry} renderWaiting={waitingView} onLeave={onLeave} />;
}

function SplenderRoomExperience({
  state,
  pending,
  send,
  roomId,
  host,
  token,
  returnFrom,
  onInvite,
  onLeave,
  inviteStatus,
  inviteUrl,
  leaveError,
}: {
  state: RoomSnapshot;
  pending: boolean;
  send(command: RoomCommand): boolean;
  roomId: string;
  host: boolean;
  token?: string;
  returnFrom?: CasinoGameId;
  onInvite(): void;
  onLeave(): void;
  inviteStatus?: "copied" | "manual";
  inviteUrl: string;
  leaveError: boolean;
}) {
  const [sceneStatus, setSceneStatus] = useState<"loading" | "ready" | "error">("loading");
  const onSceneStatus = useCallback((status: "ready" | "error") => setSceneStatus(status), []);
  const transitionId = state.floor?.transitionId ?? 0;
  const target = state.floor?.targetGameId;
  const onReturn = () => {
    if (state.floor) send({ type: "returnToFloor", transitionId: state.floor.transitionId });
  };

  return (
    <>
      {state.floor?.phase !== "game" && (
        <CasinoFloorView
          state={state}
          pending={pending}
          sceneReady={sceneStatus === "ready"}
          sceneFailure={sceneStatus === "error"}
          send={send}
          roomId={roomId}
          host={host}
          onInvite={onInvite}
          onLeave={onLeave}
          leaveError={false}
          inviteUrl={new URL(`/?room=${encodeURIComponent(roomId)}`, window.location.origin).href}
          returnFrom={returnFrom}
        />
      )}
      <div
        className={`splender-room-mount${state.floor?.phase === "game" ? " is-visible" : ""}`}
        data-splender-transition={transitionId}
        data-splender-game={target ?? ""}
      >
        <SplenderRoomGame
          key={roomId}
          roomId={roomId}
          owner={state.owner}
          host={host}
          token={token}
          onInvite={onInvite}
          onLeave={onLeave}
          onReturn={onReturn}
          onSceneStatus={onSceneStatus}
          commonRoom={state}
          commonPending={pending}
          sendCommon={send}
          inviteStatus={inviteStatus}
          inviteUrl={inviteUrl}
          leaveError={leaveError}
        />
      </div>
    </>
  );
}
