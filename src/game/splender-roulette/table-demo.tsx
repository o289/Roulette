import { useRef, useState } from "react";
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

const VIEWER = { red: "あなた", blue: "他のプレイヤー" } as const;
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
  const [pocket, setPocket] = useState(17);
  const [, setTick] = useState(0);
  const frame = useRef<Frame | null>(null);
  const incoming = useRef<(frame: Frame) => void>(() => {});
  const refresh = () => setTick((value) => value + 1);
  const state = matchView(current, viewer, viewer, Date.now());

  const send = (command: SplenderCommand) => {
    const accepted = commandMatch(current, viewer, command, Date.now(), Math.random);
    refresh();
    return accepted;
  };
  const advance = () => {
    if (current.deadline !== null) expireMatch(current, current.deadline, Math.random, splenderNpc);
    refresh();
  };
  const spin = () => {
    finishSpin(current, pocket, Date.now());
    refresh();
  };
  const reset = () => {
    setCurrent(newMatch());
  };

  return (
    <div className="splender-lab">
      <SplenderPlayTable
        key={current.gameId}
        room={room}
        state={state}
        frame={frame}
        incoming={incoming}
        send={send}
        connecting={false}
        feedback=""
        phaseLabel={PHASE_LABELS[state.phase]}
        commonRoom={NO_ROOM}
        commonPending={false}
        npcSettingsSynced
        starting={false}
        onStart={() => {}}
        onSettings={() => true}
        sendCommon={() => true}
        inviteUrl=""
        leaveError={false}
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
          <button type="button" onClick={advance} disabled={state.phase === "spinning"}>
            次の段階へ進める
          </button>
          <label>
            出目{" "}
            <input
              type="number"
              min={0}
              max={36}
              value={pocket}
              onChange={(event) =>
                setPocket(Math.min(36, Math.max(0, Number(event.target.value) || 0)))
              }
            />
          </label>
          <button type="button" onClick={spin} disabled={state.phase !== "spinning"}>
            この出目で回転を終える
          </button>
          <button type="button" onClick={reset}>
            最初からやり直す
          </button>
        </aside>
      </LabControls>
    </div>
  );
}
