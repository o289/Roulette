import { useState } from "react";
import {
  isNpcPreference,
  npcLabel,
  npcPersonalityLabel,
  NPC_PERSONALITIES,
} from "../../../shared/games/common/npc.ts";
import { GAME_MODES } from "../../../shared/games/roulette/settings.ts";
import type { CasinoGameRoomProps } from "../../game/casino-game-room.ts";
import type { RouletteViewSnapshot } from "../../../shared/games/roulette/roulette-protocol.ts";
import { settingsButtonLabel } from "./settings-button.ts";
import { GameSettingsDialog } from "./presentation/game-settings.tsx";
import { playerLabel } from "../common/player-label.ts";
import { CHIP_OWNERS } from "../../../shared/games/common/state/chip-model.ts";
import type { GameSettings } from "../../../shared/games/roulette/settings.ts";
import { waitingSettings } from "./waiting-settings.ts";

export function RouletteRoom({
  state,
  host,
  pending,
  saveSettings,
  send,
  onInvite,
  onLeave,
  inviteStatus,
  inviteUrl,
  leaveError,
}: CasinoGameRoomProps<RouletteViewSnapshot> & {
  saveSettings(settings: GameSettings): Promise<boolean>;
}) {
  const [settingsOpenedAt, setSettingsOpenedAt] = useState<number>();
  if (!state.room || !state.role) return null;
  const count = state.players?.length ?? 0;
  const settingsOpen = settingsOpenedAt === state.round.id;
  const settings = waitingSettings(state.floor);
  const manageNpc = host && settings.mode !== "practice";
  const minimumPlayers = settings.mode === "bluff" ? 3 : 2;
  const canStart = !settingsOpen && !pending && count >= minimumPlayers;
  const settingsLabel = settingsButtonLabel(GAME_MODES, host);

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
          {settingsLabel && (
            <button
              type="button"
              onClick={() => setSettingsOpenedAt(state.round.id)}
              disabled={pending}
            >
              {settingsLabel}
            </button>
          )}
          {host && (
            <button
              type="button"
              disabled={!canStart}
              onClick={() => {
                if (canStart) send({ type: "startSelectedGame", gameId: "roulette" });
              }}
            >
              ゲーム開始
            </button>
          )}
          <button type="button" onClick={onInvite}>
            部屋に招待
          </button>
          <button
            type="button"
            disabled={!host || pending || !state.floor}
            onClick={() =>
              state.floor && send({ type: "returnToFloor", transitionId: state.floor.transitionId })
            }
          >
            ゲーム選択へ戻る
          </button>
          <button type="button" onClick={() => onLeave()}>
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
            value={inviteUrl}
            readOnly
            onFocus={(event) => event.currentTarget.select()}
          />
        )}
      </aside>
      <GameSettingsDialog
        open={settingsOpen}
        room={{ ...state.room, settings }}
        role={state.role}
        onDismiss={() => setSettingsOpenedAt(undefined)}
        onConfirm={saveSettings}
      />
    </>
  );
}
