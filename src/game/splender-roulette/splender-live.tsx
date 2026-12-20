import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChipOwner } from "../state/chip-model.ts";
import {
  defaultSplenderSettings,
  isSplenderSettings,
  type SplenderCommand,
  type SplenderPhase,
  type SplenderPublicState,
  type SplenderReply,
  type SplenderSettings,
} from "../../../shared/splender-roulette.ts";
import type { RoomCommand, RoomSnapshot } from "../../../shared/protocol.ts";
import { connectSplenderSession } from "../../network/splender-client.ts";
import { SplenderPlayTable, type Frame } from "./splender-play-table.tsx";
import { SplenderWaitingPanel } from "./splender-waiting-panel.tsx";
import { SplenderTableDisplay, EMPTY_SPLENDER_TABLE_MARKET } from "./splender-table-display.tsx";
import "../../styles/splender-game.css";

const PHASE_LABELS: Record<SplenderPhase, string> = {
  waiting: "参加待ち",
  betting: "BET受付",
  locked: "BET確定",
  spinning: "ルーレット回転",
  result: "結果発表",
  payout: "配当",
  choosing: "アクション選択",
  takingGems: "宝石獲得",
  buying: "カード購入",
  reserving: "カード予約",
  upgrading: "割引強化",
  choosingNoble: "貴族を選択",
  takingNoble: "貴族獲得",
  betweenRounds: "次のラウンドへ",
  finished: "試合終了",
  invalid: "無効試合",
};

export function SplenderRoomGame({
  roomId,
  owner,
  host,
  token,
  onInvite,
  onLeave,
  onReturn,
  onSceneStatus,
  commonRoom,
  commonPending,
  commonFeedback,
  sendCommon,
  inviteStatus,
  inviteUrl,
  leaveError,
}: {
  roomId: string;
  owner: ChipOwner;
  host: boolean;
  token?: string;
  onInvite(): void;
  onLeave(): void;
  onReturn(): void;
  onSceneStatus?: (status: "ready" | "error") => void;
  commonRoom: RoomSnapshot;
  commonPending: boolean;
  commonFeedback: string;
  sendCommon(command: RoomCommand): boolean;
  inviteStatus?: "copied" | "manual";
  inviteUrl: string;
  leaveError: boolean;
}) {
  const [state, setState] = useState<SplenderPublicState | null>(null);
  const [feedback, setFeedback] = useState("");
  const [connecting, setConnecting] = useState(true);
  const [sceneStatus, setSceneStatus] = useState<"loading" | "ready" | "error">("loading");
  const [starting, setStarting] = useState(false);
  const frame = useRef<Frame | null>(null);
  const incoming = useRef<(frame: Frame) => void>(() => {});
  const connection = useRef<ReturnType<typeof connectSplenderSession> | null>(null);
  const attemptedNpcSync = useRef<string | null>(null);
  const desiredNpcPreferences = useMemo(
    () =>
      (commonRoom.players ?? []).flatMap((player) => {
        const npc = commonRoom.npcs?.[player];
        return npc ? [npc.preference] : [];
      }),
    [commonRoom.players, commonRoom.npcs],
  );
  const selected = commonRoom.floor;
  const matchStarted = selected?.started === true;
  const waitingSettings = useMemo(
    () => ({
      ...(isSplenderSettings(selected?.settings) ? selected.settings : defaultSplenderSettings()),
      npcPreferences: desiredNpcPreferences,
    }),
    [selected?.settings, desiredNpcPreferences],
  );
  const npcSignature = desiredNpcPreferences.join("|");
  const npcSettingsSynced =
    Boolean(state) &&
    state!.settings.npcPreferences.length === desiredNpcPreferences.length &&
    state!.settings.npcPreferences.every(
      (preference, index) => preference === desiredNpcPreferences[index],
    );

  useEffect(() => {
    if (selected?.phase !== "game" || !matchStarted) return;
    setState(null);
    setConnecting(true);
    if (!token) {
      setFeedback("共通ルームの参加情報を確認できません。再接続してください。");
      setConnecting(false);
      return;
    }
    const live = connectSplenderSession(
      roomId,
      `プレイヤー ${owner}`,
      token,
      (reply: SplenderReply) => {
        if (reply.type === "state") {
          setState(reply.state);
          setConnecting(false);
          setFeedback("");
        } else if (reply.type === "wheel") {
          frame.current = { gameId: reply.gameId, round: reply.roundId, state: reply.frame };
          incoming.current(frame.current);
        } else if (reply.type === "error") {
          setFeedback(
            reply.code === "not_found"
              ? "ゲーム状態を準備できませんでした。共通ルームへ戻って再試行してください。"
              : reply.code === "disconnected"
                ? "再接続しています。"
                : "共通ルームの参加者を確認できません。",
          );
          setConnecting(reply.code === "disconnected");
        }
      },
      () => {
        attemptedNpcSync.current = null;
        setConnecting(true);
        setFeedback("再接続しています。");
      },
    );
    connection.current = live;
    return () => {
      connection.current = null;
      live.close();
    };
  }, [roomId, owner, token, selected?.phase, matchStarted]);

  const send = useCallback(
    (command: SplenderCommand) => {
      if (!state || !connection.current?.send(command, state)) {
        setFeedback("ゲームサーバーへ接続しています。");
        return false;
      }
      setFeedback("");
      return true;
    },
    [state],
  );

  useEffect(() => {
    if (
      !state ||
      !host ||
      state.phase !== "waiting" ||
      npcSettingsSynced ||
      attemptedNpcSync.current === npcSignature
    )
      return;
    if (
      send({
        type: "settings",
        settings: { ...state.settings, npcPreferences: desiredNpcPreferences },
      })
    )
      attemptedNpcSync.current = npcSignature;
  }, [state, host, npcSettingsSynced, npcSignature, desiredNpcPreferences, send]);

  useEffect(() => {
    if (state?.phase !== "waiting" || feedback) setStarting(false);
  }, [state?.phase, feedback]);

  const updateSettings = useCallback(
    (settings: SplenderSettings) => {
      if (!state || state.phase !== "waiting" || !host || state.host !== state.me) return false;
      return send({
        type: "settings",
        settings: { ...settings, npcPreferences: desiredNpcPreferences },
      });
    },
    [state, host, send, desiredNpcPreferences],
  );

  const start = useCallback(() => {
    if (
      !state ||
      state.phase !== "waiting" ||
      !host ||
      state.host !== state.me ||
      connecting ||
      commonPending ||
      sceneStatus !== "ready" ||
      starting ||
      !npcSettingsSynced ||
      (commonRoom.players?.length ?? 0) < 2
    )
      return;
    if (send({ type: "start" })) setStarting(true);
  }, [
    state,
    host,
    connecting,
    commonPending,
    sceneStatus,
    starting,
    npcSettingsSynced,
    commonRoom.players,
    send,
  ]);

  const reportSceneStatus = useCallback(
    (status: "ready" | "error") => {
      setSceneStatus(status);
      onSceneStatus?.(status);
    },
    [onSceneStatus],
  );

  if (!state)
    return (
      <main className="splender-live splender-connecting" role="status">
        <SplenderTableDisplay initial={EMPTY_SPLENDER_TABLE_MARKET} onStatus={reportSceneStatus} />
        {selected?.phase === "game" && !matchStarted ? (
          <SplenderWaitingPanel
            room={commonRoom}
            game={{
              host: commonRoom.host ?? null,
              me: owner,
              phase: "waiting",
              settings: waitingSettings,
            }}
            sceneReady={sceneStatus === "ready"}
            commonPending={commonPending}
            npcSettingsSynced
            starting={false}
            feedback={commonFeedback}
            onStart={() => sendCommon({ type: "startSelectedGame", gameId: "splender-roulette" })}
            onSettings={(settings) =>
              sendCommon({
                type: "updateSelectedGameSettings",
                gameId: "splender-roulette",
                settings,
              })
            }
            sendCommon={sendCommon}
            onInvite={onInvite}
            onLeave={onLeave}
            onReturn={onReturn}
            returnAllowed={host && !commonPending}
            inviteStatus={inviteStatus}
            inviteUrl={inviteUrl}
            leaveError={leaveError}
          />
        ) : (
          <>
            <p>
              {commonRoom.floor?.phase === "game"
                ? connecting
                  ? "SPLENDER ROULETTEを準備しています。"
                  : feedback
                : "共通ルームで開始を待っています。"}
            </p>
            <nav className="splender-room-actions" aria-label="共通ルーム操作">
              <button type="button" onClick={onInvite}>
                部屋に招待
              </button>
              <button type="button" onClick={onLeave}>
                退出
              </button>
              {host && (
                <button type="button" onClick={onReturn}>
                  ゲーム選択へ戻る
                </button>
              )}
            </nav>
          </>
        )}
      </main>
    );

  return (
    <SplenderPlayTable
      key={state.gameId}
      state={state}
      frame={frame}
      incoming={incoming}
      send={(command) => send(command)}
      connecting={connecting}
      feedback={feedback}
      phaseLabel={PHASE_LABELS[state.phase]}
      onInvite={onInvite}
      onLeave={onLeave}
      onReturn={onReturn}
      onSceneStatus={reportSceneStatus}
      commonRoom={commonRoom}
      commonPending={commonPending}
      npcSettingsSynced={npcSettingsSynced}
      starting={starting}
      onStart={start}
      onSettings={updateSettings}
      sendCommon={sendCommon}
      inviteStatus={inviteStatus}
      inviteUrl={inviteUrl}
      leaveError={leaveError}
      returnAllowed={
        host &&
        (state.phase === "waiting" || state.phase === "finished" || state.phase === "invalid")
      }
    />
  );
}
