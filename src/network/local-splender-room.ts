import type { Scheduler } from "../../server/core/ports/scheduler.ts";
import { splenderNpc } from "../../server/core/games/splender-roulette/npc.ts";
import { createSplenderRoom } from "../../server/core/games/splender-roulette/room.ts";
import {
  createMatch,
  expireMatch,
  finishSpin,
  matchView,
  type Match,
} from "../../server/core/games/splender-roulette/state.ts";
import {
  type SplenderCommand,
  type SplenderPhase,
  type SplenderPublicState,
  type SplenderReply,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import { createPausableScheduler } from "./pausable-scheduler.ts";

export type SplenderLabViewer = "red" | "blue";
export type SplenderWheelReply = Extract<SplenderReply, { type: "wheel" }>;

export const SPLENDER_LAB_PLAYERS = { red: "あなた", blue: "他のプレイヤー" } as const;
/** 受付と行動の時間。見ている間に、時間切れで勝手に進まない長さにする。 */
const HOLD_SECONDS = 600;
/** 「試合を終了させる」は待たずに試合を終えるので、回転中ならこの出目にする。 */
const FINISH_POCKET = 17;

export type LocalSplenderRoom = {
  view(viewer: SplenderLabViewer): SplenderPublicState;
  /** 操作できるのは「あなた」(red)だけ。「他のプレイヤー」はNPCで、見るだけ。 */
  send(viewer: SplenderLabViewer, command: SplenderCommand): boolean;
  subscribe(listener: () => void): () => void;
  subscribeWheel(listener: (reply: SplenderWheelReply) => void): () => void;
  /** 用意した状態の試合で、部屋を作り直す。試合の時刻は `Date.now()` を基準にしたもの。 */
  load(match: Match): void;
  restart(): void;
  finishMatch(): void;
  pause(): void;
  resume(): void;
  dispose(): void;
};

/**
 * ブラウザの中だけで動く SPLENDER ROULETTE の部屋(開発パネル用)。
 * 段階の進行と回転は、本番と同じ `createSplenderRoom` が行う。
 * 本番のビルドには含めない(開発パネルからだけ読み込む)。
 */
export function createLocalSplenderRoom(base: Scheduler): LocalSplenderRoom {
  const clock = createPausableScheduler(base);
  const now = () => clock.scheduler.now();
  const token = crypto.randomUUID();
  const listeners = new Set<() => void>();
  const wheelListeners = new Set<(reply: SplenderWheelReply) => void>();
  let match: Match;
  let room: ReturnType<typeof createSplenderRoom> | undefined;
  let connection: ReturnType<ReturnType<typeof createSplenderRoom>["connect"]> | undefined;
  let rejected = false;

  const notify = () => {
    for (const listener of listeners) listener();
  };

  function receive(reply: SplenderReply) {
    if (reply.type === "error") rejected = true;
    else if (reply.type === "wheel") for (const listener of wheelListeners) listener(reply);
    else if (reply.type === "state") notify();
  }

  function open(next: Match) {
    room?.dispose();
    match = next;
    room = createSplenderRoom(
      {
        host: "red",
        members: [{ id: "red", token, name: SPLENDER_LAB_PLAYERS.red }],
        settings: next.settings,
        match: next,
        revision: 0,
      },
      clock.scheduler,
      () => {},
    );
    connection = room.connect(receive);
    connection.receive(JSON.stringify({ type: "join", name: SPLENDER_LAB_PLAYERS.red, token }));
  }

  function newMatch() {
    const settings = {
      ...defaultSplenderSettings(),
      betSeconds: HOLD_SECONDS as never,
      actionSeconds: HOLD_SECONDS as never,
    };
    return createMatch(
      `lab-${crypto.randomUUID()}`,
      settings,
      [
        { id: "red", name: SPLENDER_LAB_PLAYERS.red, connected: true },
        { id: "blue", name: SPLENDER_LAB_PLAYERS.blue, connected: true, npc: "balanced" },
      ],
      now(),
      Math.random,
      splenderNpc,
    );
  }

  /** 結果画面は、試合終了の時刻を実際の時刻と比べる。部屋の時計から、一度だけ置き換える。 */
  let screenFinished: { room: number; screen: number } | undefined;
  function view(viewer: SplenderLabViewer) {
    const state = matchView(match, viewer, "red", now());
    const { finishedAt } = state;
    if (finishedAt === undefined) return state;
    if (screenFinished?.room !== finishedAt)
      screenFinished = { room: finishedAt, screen: Date.now() - (now() - finishedAt) };
    return { ...state, finishedAt: screenFinished.screen };
  }

  const restart = () => open(newMatch());
  restart();

  return {
    view,
    send(viewer, command) {
      if (viewer !== "red") return false;
      // 再戦は、同じ2人の新しい試合にする(本番と同じく、試合終了か無効試合のときだけ)。
      if (command.type === "rematch") {
        if (match.phase !== "finished" && match.phase !== "invalid") return false;
        restart();
        return true;
      }
      rejected = false;
      connection?.receive(
        JSON.stringify({
          type: "command",
          gameId: match.gameId,
          round: match.round,
          revision: match.revision,
          command,
        }),
      );
      return !rejected;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    subscribeWheel(listener) {
      wheelListeners.add(listener);
      return () => void wheelListeners.delete(listener);
    },
    load(next) {
      // シナリオの時刻を、部屋の時計(止めた時間の分だけ遅れる)に合わせる。
      const shift = now() - Date.now();
      if (next.deadline !== null) next.deadline += shift;
      if (next.finishedAt !== undefined) next.finishedAt += shift;
      open(next);
    },
    restart,
    /** 規定点に達した状態にして、本物の進行処理で試合を終える(結果表示の確認用)。 */
    finishMatch() {
      room?.dispose();
      const current = match;
      const phaseNow = (): SplenderPhase => current.phase;
      for (let i = 0; i < 12 && phaseNow() !== "choosing"; i++) {
        if (current.phase === "spinning") finishSpin(current, FINISH_POCKET, now());
        else if (current.deadline !== null)
          expireMatch(current, current.deadline, Math.random, splenderNpc);
        else break;
      }
      const active = current.players.find(({ id }) => id === current.active);
      if (active && phaseNow() === "choosing") {
        active.points = current.settings.target;
        // 試合が終わった時刻が「今」になるように、期限を今に早めてから進める(時間の経過の再現)。
        for (let i = 0; i < 4 && phaseNow() !== "finished" && current.deadline !== null; i++) {
          current.deadline = now();
          expireMatch(current, now(), Math.random, splenderNpc);
        }
      }
      open(current);
    },
    pause: clock.pause,
    resume: clock.resume,
    dispose() {
      room?.dispose();
      listeners.clear();
      wheelListeners.clear();
    },
  };
}
