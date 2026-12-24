import { useEffect, useState } from "react";
import type { RoomCommand, RoomSnapshot } from "../../../shared/protocol.ts";
import {
  isNpcPreference,
  npcLabel,
  npcPersonalityLabel,
  NPC_PERSONALITIES,
} from "../../../shared/game-modes/npc.ts";
import {
  SPLENDER_PRESETS,
  type SplenderPublicState,
  type SplenderSettings,
} from "../../../shared/splender-roulette.ts";
import { CHIP_OWNERS } from "../state/chip-model.ts";
import { playerLabel } from "../presentation/deathmatch/elimination.tsx";

type SettingKey = "initialCoins" | "target" | "actionSeconds" | "betSeconds";
const SETTINGS: ReadonlyArray<{ key: SettingKey; label: string; values: readonly number[] }> = [
  { key: "initialCoins", label: "開始コイン", values: SPLENDER_PRESETS.initialCoins },
  { key: "target", label: "目標ポイント", values: SPLENDER_PRESETS.target },
  { key: "actionSeconds", label: "行動時間", values: SPLENDER_PRESETS.actions },
  { key: "betSeconds", label: "BET時間", values: SPLENDER_PRESETS.bets },
];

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
  const humanCount = players.filter((owner) => !room.npcs?.[owner]).length;
  const canManageNpc = host && room.room?.settings.mode !== "practice";
  const canStart =
    host &&
    room.floor?.phase === "game" &&
    sceneReady &&
    !commonPending &&
    !starting &&
    npcSettingsSynced &&
    humanCount >= 2;
  const npcPreferences = game.settings.npcPreferences;
  // 自分で選んだ項目だけを覚える。選んでいない項目は、いつも保存されている値を表示する。
  const [edits, setEdits] = useState<Partial<Pick<SplenderSettings, SettingKey>>>({});
  const draft = { ...game.settings, ...edits };
  const [saving, setSaving] = useState(false);
  const dirty = SETTINGS.some(({ key }) => draft[key] !== game.settings[key]);

  useEffect(() => setSaving(false), [game.settings]);

  useEffect(() => {
    if (feedback) setSaving(false);
  }, [feedback]);

  function changeSetting(key: SettingKey, value: number) {
    if (!host || game.phase !== "waiting") return;
    setEdits((current) => ({ ...current, [key]: value }));
  }

  function saveSettings() {
    if (!host || !dirty || saving || !npcSettingsSynced) return;
    const sent = onSettings({ ...draft, npcPreferences: game.settings.npcPreferences });
    setSaving(sent);
  }

  return (
    <aside className="room-waiting splender-room-waiting" aria-label="SPLENDER ROULETTEの開始待機">
      <h2>SPLENDER ROULETTE</h2>
      <p role="status">
        {starting
          ? "ゲームを開始しています…"
          : host
            ? humanCount < 2
              ? "開始にはプレイヤーが2人以上必要です"
              : "ゲームを開始できます"
            : "ホストのゲーム開始を待っています"}
      </p>
      {room.floor?.phase !== "game" && <p role="status">全員の専用卓準備を待っています。</p>}
      {room.floor?.phase === "game" && !sceneReady && <p role="status">専用卓を準備しています。</p>}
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
      <details className="splender-waiting-settings">
        <summary>ゲームルール設定</summary>
        {SETTINGS.map(({ key, label, values }) => (
          <label key={key}>
            {label}
            {host && game.phase === "waiting" ? (
              <select
                value={draft[key]}
                disabled={starting || saving}
                onChange={(event) => changeSetting(key, Number(event.currentTarget.value))}
              >
                {values.map((value) => (
                  <option key={value} value={value}>
                    {value.toLocaleString("ja-JP")}
                  </option>
                ))}
              </select>
            ) : (
              <output>{game.settings[key].toLocaleString("ja-JP")}</output>
            )}
          </label>
        ))}
        {host && game.phase === "waiting" && (
          <button
            type="button"
            disabled={!dirty || saving || !npcSettingsSynced}
            onClick={saveSettings}
          >
            {saving ? "保存中…" : "設定を保存"}
          </button>
        )}
        <p>NPCの人数と性格は参加者欄から設定します。数値を変更した後に保存してください。</p>
        {npcPreferences.length > 0 && <p>NPC人数: {npcPreferences.length}</p>}
        {feedback && <p role="alert">{feedback}</p>}
      </details>
      <div className="room-waiting-actions">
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
  );
}
