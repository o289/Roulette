import { useEffect, useMemo, useRef, useState } from "react";
import { EMPTY_PURSE } from "../../../shared/games/common/chip-purse.ts";
import type { RoomSnapshot } from "../../../shared/protocol.ts";
import {
  type SplenderSettings,
  type SplenderCommand,
  type SplenderPhase,
} from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { LabControls } from "../common/presentation/lab-controls.tsx";
import { SplenderPlayTable, type Frame } from "./splender-play-table.tsx";
import { SPLENDER_SCENARIOS } from "../../app/dev-lab/splender-scenarios.ts";
import { SPLENDER_LAB_VIEWS } from "../../app/dev-lab/lab-catalog.ts";
import { canSwitchTableView } from "./table-camera.ts";
import type { SplenderArea } from "./splender-area.ts";
import { LIVE_CAMERA_PHASES } from "./live-camera-phases.ts";
import {
  createLocalSplenderRoom,
  SPLENDER_LAB_PLAYERS,
  type LocalSplenderRoom,
  type SplenderLabViewer,
} from "../../network/local-splender-room.ts";
import { browserScheduler } from "../../network/local-room.ts";

/** 一時停止中に残り時間の表示を描き直す間隔。表示の更新(250ms)より短くする。 */
const PAUSED_REDRAW_MS = 100;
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
  takingNoble: "貴族を獲得",
  betweenRounds: "次のラウンドへ",
  finished: "試合終了",
  invalid: "無効試合",
};
/** 開発用の卓では共通ルームを使わない。待機画面は開かないので、中身は空でよい。 */
const NO_ROOM: RoomSnapshot = {
  round: { id: 0, phase: "open" },
  wheel: null,
  serverTime: 0,
  settlement: null,
  bets: [],
  owner: "red",
  held: EMPTY_PURSE,
};

/** 待機画面の確認用。本番の開始待機の画面に、ホストと NPC 1人の部屋を渡す(表示の確認だけ)。 */
const WAITING_ROOM: RoomSnapshot = {
  ...NO_ROOM,
  role: "host",
  // SPLENDER の画面が部屋の設定(ROULETTE のもの)で見るのは、練習かどうかだけなので、空にする。
  room: { phase: "waiting", settings: {} } as RoomSnapshot["room"],
  floor: {
    phase: "game",
    transitionId: 1,
    targetGameId: "splender-roulette",
    status: "ready",
    required: ["red"],
    ready: ["red"],
  },
  players: ["red", "blue"],
  npcs: { blue: { number: 1, preference: "random" } },
};

/**
 * 開発パネル用のSPLENDER ROULETTE専用卓/専用室。
 * 本番と同じ `SplenderPlayTable` を、ブラウザ内で動かす本番の部屋の処理に接続する。
 * 一時停止と状態のシナリオは、ここだけにある開発用のもの。
 */
export default function SplenderTableDemo({
  room = false,
  area,
}: {
  room?: boolean;
  area?: SplenderArea;
}) {
  const [local, setLocal] = useState<LocalSplenderRoom | null>(null);
  useEffect(() => {
    const created = createLocalSplenderRoom(browserScheduler);
    setLocal(created);
    return () => created.dispose();
  }, []);
  return local && <SplenderLabTable local={local} room={room} area={area} />;
}

function SplenderLabTable({
  local,
  room,
  area,
}: {
  local: LocalSplenderRoom;
  room: boolean;
  area?: SplenderArea;
}) {
  const [viewer, setViewer] = useState<SplenderLabViewer>("red");
  const [version, setVersion] = useState(0);
  const [paused, setPaused] = useState(false);
  const [redraw, setRedraw] = useState(0);
  const frame = useRef<Frame | null>(null);
  const incoming = useRef<(frame: Frame) => void>(() => {});
  const refresh = () => setVersion((value) => value + 1);
  useEffect(() => {
    const offState = local.subscribe(() => setVersion((value) => value + 1));
    const offWheel = local.subscribeWheel(({ gameId, roundId, frame: state }) => {
      const next = { gameId, round: roundId, state };
      frame.current = next;
      incoming.current(next);
    });
    setVersion((value) => value + 1);
    return () => {
      offState();
      offWheel();
    };
  }, [local]);
  // 画面の残り時間は画面側の時計で減るので、一時停止中は描き直して、数え直させる。
  useEffect(() => {
    if (!paused) return;
    const timer = setInterval(() => setRedraw((value) => value + 1), PAUSED_REDRAW_MS);
    return () => clearInterval(timer);
  }, [paused]);
  const [waiting, setWaiting] = useState(false);
  // 待機画面の確認で確定した設定。仮の部屋には送らず、この画面の中だけで持つ。
  const [waitingSettings, setWaitingSettings] = useState<SplenderSettings>();
  const [labView, setLabView] = useState<{ view: (typeof SPLENDER_LAB_VIEWS)[number][0] }>();
  const [returned, setReturned] = useState(false);
  // ホストは常に「あなた」(red)。「他のプレイヤー」の視点は、ゲストとして見える。
  const view = useMemo(() => local.view(viewer), [local, viewer, version]);
  const state = paused ? { ...view, serverTime: view.serverTime + (redraw % 2) / 1000 } : view;

  const send = (command: SplenderCommand) => local.send(viewer, command);
  const togglePause = () => {
    if (paused) local.resume();
    else local.pause();
    setPaused(!paused);
    // 止めた(再開した)時点の時刻で、状態を取り直す。
    refresh();
  };
  const showScenario = (name: string) => {
    const scenario = SPLENDER_SCENARIOS.find((entry) => entry.name === name);
    if (!scenario) return;
    setReturned(false);
    setViewer("red");
    setWaiting(false);
    local.load(scenario.create());
  };
  const reset = () => {
    setReturned(false);
    local.restart();
  };

  return (
    <div className="splender-lab">
      <SplenderPlayTable
        // 景色を選び直した時は、3D画面を最初から作り直す。
        key={`${state.gameId}:${area}`}
        room={room}
        area={area}
        state={
          waiting
            ? { ...state, phase: "waiting", settings: waitingSettings ?? state.settings }
            : state
        }
        labView={labView}
        frame={frame}
        incoming={incoming}
        send={send}
        connecting={false}
        feedback=""
        commonRoom={waiting ? WAITING_ROOM : NO_ROOM}
        commonPending={false}
        npcSettingsSynced
        starting={false}
        onStart={() => {}}
        onSettings={(settings) => {
          setWaitingSettings(settings);
          return true;
        }}
        sendCommon={() => true}
        inviteUrl=""
        leaveError={false}
        onReturn={() => {
          // 本番では共通ルームのロビーへ戻る。ここでは、戻る操作が呼ばれたことの確認だけ行う。
          setReturned(true);
          local.restart();
        }}
      />
      <LabControls>
        <aside className="splender-lab-controls" aria-label="開発用の進行操作">
          <strong>開発用 · {PHASE_LABELS[state.phase]}</strong>
          <label>
            視点{" "}
            <select
              value={viewer}
              onChange={(event) => setViewer(event.target.value as SplenderLabViewer)}
            >
              <option value="red">{SPLENDER_LAB_PLAYERS.red}</option>
              <option value="blue">{SPLENDER_LAB_PLAYERS.blue}</option>
            </select>
          </label>
          <button type="button" aria-pressed={waiting} onClick={() => setWaiting((on) => !on)}>
            待機画面
          </button>
          <div role="group" aria-label="カメラ視点">
            {SPLENDER_LAB_VIEWS.map(([view, label]) => (
              <button
                key={view}
                type="button"
                aria-label={`視点: ${label}`}
                disabled={waiting || !canSwitchTableView(LIVE_CAMERA_PHASES[state.phase])}
                onClick={() => setLabView({ view })}
              >
                {label}
              </button>
            ))}
          </div>
          <label>
            状態のシナリオ{" "}
            <select value="" onChange={(event) => showScenario(event.target.value)}>
              <option value="" disabled>
                選ぶ
              </option>
              {SPLENDER_SCENARIOS.map(({ name }) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" aria-pressed={paused} onClick={togglePause}>
            {paused ? "再開" : "一時停止"}
          </button>
          <button
            data-lab-play
            type="button"
            onClick={() => local.finishMatch()}
            disabled={state.phase === "finished"}
          >
            試合を終了させる
          </button>
          {returned && <span role="status">ロビーへの遷移を確認しました</span>}
          <button type="button" onClick={reset}>
            最初からやり直す
          </button>
        </aside>
      </LabControls>
    </div>
  );
}
