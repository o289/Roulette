import { useState } from "react";
import {
  isNpcPreference,
  npcLabel,
  npcPersonalityLabel,
  NPC_PERSONALITIES,
} from "../../../shared/games/common/npc.ts";
import { CHIP_OWNERS } from "../../../shared/games/common/state/chip-model.ts";
import {
  DEFAULT_GRAND_SEVEN_SETTINGS,
  isGrandSevenSettings,
} from "../../../shared/games/grand-seven/settings.ts";
import type { CasinoGameRoomProps } from "../../game/casino-game-room.ts";
import { playerLabel } from "../common/player-label.ts";
import { GrandSevenSettingsDialog } from "./settings-dialog.tsx";
import "../../styles/room.css";

/** 開始待機。参加者、NPC、ルール設定、開始、招待。 */
export function GrandSevenWaitingPanel({
  state,
  host,
  pending,
  feedback,
  send,
  onInvite,
  onLeave,
  onReturn,
  inviteStatus,
  inviteUrl,
  leaveError,
}: CasinoGameRoomProps & { onReturn(): void }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const players = state.players ?? [];
  const settings = isGrandSevenSettings(state.floor?.settings)
    ? state.floor.settings
    : DEFAULT_GRAND_SEVEN_SETTINGS;
  return (
    <>
      <aside className="room-waiting gs-waiting" aria-label="GRAND SEVENの開始待機">
        <h2>GRAND SEVEN</h2>
        <p role="status">
          {!host
            ? "ホストのゲーム開始を待っています"
            : players.length < 2
              ? "開始するには、NPCを追加するか友達を招待してください"
              : "ゲームを開始できます"}
        </p>
        <h3>参加者 {players.length} / 6</h3>
        <ul className="room-participants">
          {players.map((owner) => {
            const npc = state.npcs?.[owner];
            return (
              <li key={owner}>
                <span>
                  <i style={{ background: CHIP_OWNERS[owner].color }} />
                  {playerLabel(owner, npc, false)}
                  {owner === state.host && "（ホスト）"}
                </span>
                {npc &&
                  (host ? (
                    <>
                      <select
                        aria-label={`${npcLabel(npc)} の性格`}
                        value={npc.preference}
                        disabled={pending}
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
                        aria-label={`${npcLabel(npc)} を削除`}
                        disabled={pending}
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
        {host && (
          <button
            type="button"
            className="room-add-npc"
            disabled={pending || players.length >= 6}
            onClick={() => send({ type: "addNpc" })}
          >
            NPCを追加
          </button>
        )}
        {feedback && <p role="alert">{feedback}</p>}
        <div className="room-waiting-actions">
          <button type="button" onClick={() => setSettingsOpen(true)}>
            {host ? "ゲームルール設定" : "ゲームルール確認"}
          </button>
          {host && (
            <button
              type="button"
              disabled={pending || players.length < 2}
              onClick={() => send({ type: "startSelectedGame", gameId: "grand-seven" })}
            >
              ゲーム開始
            </button>
          )}
          <button type="button" onClick={onInvite}>
            部屋に招待
          </button>
          {host && (
            <button type="button" disabled={pending} onClick={onReturn}>
              ゲーム選択へ戻る
            </button>
          )}
          <button type="button" onClick={() => onLeave(state.round.id)}>
            退出
          </button>
        </div>
        <div className="room-invite-status" role="status">
          {inviteStatus === "copied" && "招待URLをコピーしました"}
          {inviteStatus === "manual" && "招待URLを手動でコピーしてください"}
        </div>
        {inviteStatus === "manual" && (
          <input
            aria-label="招待URL"
            value={inviteUrl}
            readOnly
            onFocus={(event) => event.currentTarget.select()}
          />
        )}
        {leaveError && <span role="alert">再接続してから退出してください</span>}
      </aside>
      {/* 待機欄の中に置くと、待機欄の見た目が設定画面にかかる。 */}
      {settingsOpen && (
        <GrandSevenSettingsDialog
          key={host ? "host" : "participant"}
          settings={settings}
          editable={host}
          feedback={feedback}
          onDismiss={() => setSettingsOpen(false)}
          onSettings={(next) =>
            send({ type: "updateSelectedGameSettings", gameId: "grand-seven", settings: next })
          }
        />
      )}
    </>
  );
}
