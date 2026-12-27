import { useState } from "react";
import type { RoomCommand, RoomSnapshot } from "../../../shared/protocol.ts";
import {
  isNpcPreference,
  npcLabel,
  npcPersonalityLabel,
  NPC_PERSONALITIES,
} from "../../../shared/games/common/npc.ts";
import type {
  SplenderPublicState,
  SplenderSettings,
} from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { CHIP_OWNERS } from "../../../shared/games/common/state/chip-model.ts";
import { playerLabel } from "../presentation/deathmatch/elimination.tsx";
import { SplenderSettingsDialog } from "./splender-settings-dialog.tsx";

export function SplenderWaitingPanel({
  room,
  game,
  sceneReady,
  commonPending,
  npcSettingsSynced,
  starting,
  feedback,
  onStart,
  onSettings,
  sendCommon,
  onInvite,
  onLeave,
  onReturn,
  returnAllowed,
  inviteStatus,
  inviteUrl,
  leaveError,
}: {
  room: RoomSnapshot;
  game: Pick<SplenderPublicState, "host" | "me" | "phase" | "settings">;
  sceneReady: boolean;
  commonPending: boolean;
  npcSettingsSynced: boolean;
  starting: boolean;
  feedback: string;
  onStart(): void;
  onSettings(settings: SplenderSettings): boolean;
  sendCommon(command: RoomCommand): boolean;
  onInvite(): void;
  onLeave(): void;
  onReturn(): void;
  returnAllowed: boolean;
  inviteStatus?: "copied" | "manual";
  inviteUrl?: string;
  leaveError?: boolean;
}) {
  const players = room.players ?? [];
  const host = room.role === "host" && game.host === game.me;
  const canManageNpc = host && room.room?.settings.mode !== "practice";
  const canStart =
    host &&
    room.floor?.phase === "game" &&
    sceneReady &&
    !commonPending &&
    !starting &&
    npcSettingsSynced &&
    players.length >= 2;
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <>
      <aside
        className="room-waiting splender-room-waiting"
        aria-label="SPLENDER ROULETTEの開始待機"
      >
        <h2>SPLENDER ROULETTE</h2>
        <p role="status">
          {starting
            ? "ゲームを開始しています…"
            : host
              ? players.length < 2
                ? "開始するには、NPCを追加するか友達を招待してください"
                : "ゲームを開始できます"
              : "ホストのゲーム開始を待っています"}
        </p>
        {room.floor?.phase !== "game" && <p role="status">全員の専用卓準備を待っています。</p>}
        {room.floor?.phase === "game" && !sceneReady && (
          <p role="status">専用卓を準備しています。</p>
        )}
        {!npcSettingsSynced && <p role="status">NPC設定を同期しています。</p>}
        <section aria-labelledby="splender-room-participants">
          <h3 id="splender-room-participants">参加者 {players.length} / 6</h3>
          <ul className="room-participants">
            {players.map((owner) => {
              const npc = room.npcs?.[owner];
              const isHost = owner === game.host;
              return (
                <li key={owner}>
                  <span>
                    <i style={{ background: CHIP_OWNERS[owner].color }} />
                    {playerLabel(owner, npc, owner === room.owner)}
                    {isHost && "（ホスト）"}
                  </span>
                  {npc &&
                    (canManageNpc ? (
                      <>
                        <select
                          aria-label={npcLabel(npc) + " の性格"}
                          value={npc.preference}
                          disabled={commonPending || game.phase !== "waiting"}
                          onChange={(event) => {
                            const preference = event.currentTarget.value;
                            if (isNpcPreference(preference))
                              sendCommon({ type: "configureNpc", owner, preference });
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
                          disabled={commonPending || game.phase !== "waiting"}
                          onClick={() => sendCommon({ type: "removeNpc", owner })}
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
          {canManageNpc && (
            <button
              type="button"
              className="room-add-npc"
              disabled={commonPending || game.phase !== "waiting" || players.length >= 6}
              onClick={() => sendCommon({ type: "addNpc" })}
            >
              NPCを追加
            </button>
          )}
        </section>
        {feedback && <p role="alert">{feedback}</p>}
        <div className="room-waiting-actions">
          <button type="button" disabled={starting} onClick={() => setSettingsOpen(true)}>
            {host ? "ゲームルール設定" : "ゲームルール確認"}
          </button>
          {host && (
            <button type="button" disabled={!canStart} onClick={onStart}>
              ゲーム開始
            </button>
          )}
          <button type="button" onClick={onInvite}>
            部屋に招待
          </button>
          {returnAllowed && (
            <button type="button" onClick={onReturn}>
              ゲーム選択へ戻る
            </button>
          )}
          <button type="button" onClick={onLeave}>
            退出
          </button>
        </div>
        <div className="room-invite-status" role="status">
          {inviteStatus === "copied" && "招待URLをコピーしました"}
          {inviteStatus === "manual" && "招待URLを手動でコピーしてください"}
        </div>
        {inviteStatus === "manual" && inviteUrl && (
          <input
            aria-label="招待URL"
            value={inviteUrl}
            readOnly
            onFocus={(event) => event.currentTarget.select()}
          />
        )}
        {leaveError && <span role="alert">再接続してから退出してください</span>}
      </aside>
      {/* 待機欄の中に置くと、待機欄のボタンと文の見た目が、設定画面にかかる。 */}
      {settingsOpen && (
        <SplenderSettingsDialog
          key={host ? "host" : "participant"}
          settings={game.settings}
          editable={host && game.phase === "waiting"}
          feedback={feedback}
          confirmDisabled={starting || !npcSettingsSynced}
          onDismiss={() => setSettingsOpen(false)}
          onSettings={onSettings}
        />
      )}
    </>
  );
}
