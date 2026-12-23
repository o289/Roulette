import { useEffect, useRef, useState } from "react";
import {
  commandMatch,
  createMatch,
  expireMatch,
  finishSpin,
  matchView,
  type Match,
} from "../../../server/core/splender-roulette/state.ts";
import { splenderNpc } from "../../../server/core/splender-roulette/npc.ts";
import type { RoomSnapshot } from "../../../shared/protocol.ts";
import {
  defaultSplenderSettings,
  type SplenderCommand,
  type SplenderPhase,
} from "../../../shared/splender-roulette.ts";
import { LabControls } from "../presentation/lab-controls.tsx";
import { SplenderPlayTable, type Frame } from "./splender-play-table.tsx";
import { SPLENDER_SCENARIOS } from "../../app/dev-lab/splender-scenarios.ts";
import { SPLENDER_LAB_VIEWS } from "../../app/dev-lab/lab-catalog.ts";
import { DEFAULT_GAME_SETTINGS } from "../../../shared/game-modes/settings.ts";
import { canSwitchTableView } from "./table-camera.ts";
import { LIVE_CAMERA_PHASES } from "./live-camera-phases.ts";
import { createSplenderLabSpin } from "../../app/dev-lab/splender-lab-spin.ts";
import { browserScheduler } from "../../network/local-room.ts";

const VIEWER = { red: "あなた", blue: "他のプレイヤー" } as const;
/** 「試合を終了させる」は待たずに試合を終えるので、回転中ならこの出目にする。 */
const FINISH_POCKET = 17;
type Viewer = keyof typeof VIEWER;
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
  settlement: null,
  bets: [],
  owner: "red",
  held: { 1: 0, 10: 0, 100: 0, 1000: 0 },
};

/** 待機画面の確認用。本番の開始待機の画面に、ホストと NPC 1人の部屋を渡す(表示の確認だけ)。 */
const WAITING_ROOM: RoomSnapshot = {
  ...NO_ROOM,
  role: "host",
  room: { phase: "waiting", settings: DEFAULT_GAME_SETTINGS },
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

function newMatch(): Match {
  // 受付時間を長くして、時間切れで勝手に進まないようにする。
  const settings = { ...defaultSplenderSettings(), betSeconds: 600 as never };
  return createMatch(
    `lab-${Date.now()}`,
    settings,
    [
      { id: "red", name: VIEWER.red, connected: true },
      { id: "blue", name: VIEWER.blue, connected: true, npc: "balanced" },
    ],
    Date.now(),
    Math.random,
    splenderNpc,
  );
}

/**
 * 開発パネル用のSPLENDER ROULETTE専用卓/専用室。
 * 本番と同じ `SplenderPlayTable` を、ブラウザ内のサーバーコアに接続して動かす。
 * 段階を進める操作は、ここだけにある開発用のもの。
 */
export default function SplenderTableDemo({ room = false }: { room?: boolean }) {
  const [current, setCurrent] = useState(newMatch);
  const [viewer, setViewer] = useState<Viewer>("red");
  const [, setTick] = useState(0);
  const frame = useRef<Frame | null>(null);
  const incoming = useRef<(frame: Frame) => void>(() => {});
  const refresh = () => setTick((value) => value + 1);
  const wheel = useRef<ReturnType<typeof createSplenderLabSpin>>(null);
  useEffect(() => {
    const created = createSplenderLabSpin(browserScheduler, {
      frame(next) {
        frame.current = next;
        incoming.current(next);
      },
      settled: () => setTick((value) => value + 1),
    });
    wheel.current = created;
    return () => {
      wheel.current = null;
      created.dispose();
    };
  }, []);
  // 試合は書き換えて使うので、描き直しのたびに段階を確かめる。
  useEffect(() => wheel.current?.sync(current));
  const [waiting, setWaiting] = useState(false);
  const [labView, setLabView] = useState<{ view: (typeof SPLENDER_LAB_VIEWS)[number][0] }>();
  const [returned, setReturned] = useState(false);
  // ホストは常に「あなた」(red)。「他のプレイヤー」の視点は、ゲストとして見える。
  const state = matchView(current, viewer, "red", Date.now());

  const send = (command: SplenderCommand) => {
    if (command.type === "rematch") {
      // 本番のサーバーと同じ条件(ホストが、試合終了または無効試合のとき)だけ、新しい試合にする。
      if (viewer !== "red" || (current.phase !== "finished" && current.phase !== "invalid"))
        return false;
      setCurrent(newMatch());
      return true;
    }
    const accepted = commandMatch(current, viewer, command, Date.now(), Math.random);
    refresh();
    return accepted;
  };
  const advance = () => {
    if (current.deadline !== null) expireMatch(current, current.deadline, Math.random, splenderNpc);
    refresh();
  };
  /** 規定点に達した状態にして、本物の進行処理で試合を終える(結果表示の確認用)。 */
  const finishMatch = () => {
    const phaseNow = (): SplenderPhase => current.phase;
    for (let i = 0; i < 12 && phaseNow() !== "choosing"; i++) {
      if (current.phase === "spinning") finishSpin(current, FINISH_POCKET, Date.now());
      else if (current.deadline !== null)
        expireMatch(current, current.deadline, Math.random, splenderNpc);
      else break;
    }
    const active = current.players.find(({ id }) => id === current.active);
    if (active && phaseNow() === "choosing") {
      active.points = current.settings.target;
      // 試合が終わった時刻が「今」になるように、期限を今に早めてから進める(時間の経過の再現)。
      for (let i = 0; i < 4 && phaseNow() !== "finished" && current.deadline !== null; i++) {
        current.deadline = Date.now();
        expireMatch(current, Date.now(), Math.random, splenderNpc);
      }
    }
    refresh();
  };
  const showScenario = (name: string) => {
    const scenario = SPLENDER_SCENARIOS.find((entry) => entry.name === name);
    if (!scenario) return;
    setReturned(false);
    setViewer("red");
    setWaiting(false);
    setCurrent(scenario.create());
  };
  const reset = () => {
    setReturned(false);
    setCurrent(newMatch());
  };

  return (
    <div className="splender-lab">
      <SplenderPlayTable
        key={current.gameId}
        room={room}
        state={waiting ? { ...state, phase: "waiting" } : state}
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
        onSettings={() => true}
        sendCommon={() => true}
        inviteUrl=""
        leaveError={false}
        onReturn={() => {
          // 本番では共通ルームのロビーへ戻る。ここでは、戻る操作が呼ばれたことの確認だけ行う。
          setReturned(true);
          setCurrent(newMatch());
        }}
      />
      <LabControls>
        <aside className="splender-lab-controls" aria-label="開発用の進行操作">
          <strong>開発用 · {PHASE_LABELS[state.phase]}</strong>
          <label>
            視点{" "}
            <select value={viewer} onChange={(event) => setViewer(event.target.value as Viewer)}>
              <option value="red">{VIEWER.red}</option>
              <option value="blue">{VIEWER.blue}</option>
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
          <button
            data-lab-play
            type="button"
            onClick={advance}
            disabled={state.phase === "spinning"}
          >
            次の段階へ進める
          </button>
          <button
            data-lab-play
            type="button"
            onClick={finishMatch}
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
