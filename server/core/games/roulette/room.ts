/**
 * ROULETTE の卓(専用の部屋)。参加、命令、退出、中止、次の試合を受け持つ。
 * 参加者と開始の内容は、共通の部屋が決める。
 */
import {
  DEFAULT_ROULETTE_VARIANT,
  type RouletteVariant,
} from "../../../../shared/games/common/roulette.ts";
import type { NpcRoster } from "../../../../shared/games/common/npc.ts";
import { CHIP_OWNERS, type ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import {
  createPlayerRound,
  EMPTY_CHIP_COUNTS,
} from "../../../../shared/games/common/state/player-chip-wallet.ts";
import type { GameSettings } from "../../../../shared/games/roulette/settings.ts";
import type {
  RouletteRequest,
  RouletteTableMessage,
} from "../../../../shared/games/roulette/roulette-protocol.ts";
import type { CasinoGameMember, LeaveReply } from "../../casino-games/game-room.ts";
import type { RoomConnection } from "../../ports/connection.ts";
import type { Scheduler } from "../../ports/scheduler.ts";
import { createDedicatedRoom } from "../../room/dedicated-room.ts";
import { parseRoomRequest } from "../../websocket/handle-message.ts";
import { parseRouletteRequest } from "../../websocket/parse-roulette-request.ts";
import { canReleaseSeat } from "./bets.ts";
import {
  createRouletteProgress,
  type Accepted,
  type RoundDriver,
  type Seat,
  type SendTableMessage,
} from "./progress.ts";
import {
  createRouletteState,
  resetRouletteState,
  rouletteSnapshot,
  type RouletteState,
} from "./room-state.ts";
import { prepareStart } from "./start.ts";
import { createWheelRuntime } from "./wheel-runtime.ts";

/** 共通の部屋から届く、開始の内容。 */
export type RouletteSeed = {
  host: ChipOwner;
  members: readonly CasinoGameMember[];
  npcs?: NpcRoster;
  settings: unknown;
  replay: boolean;
  /** 次の試合を頼む番号。最初の開始にはない。 */
  request?: number;
};

type Request = RouletteRequest | { type: "join"; token?: string } | { type: "leave" };

type Options = {
  /** 締め切りや演出の時刻に使う、実際の時刻。 */
  now?: () => number;
  random?: () => number;
  npcRandom?: () => number;
  /** false なら、ホイールの実行を持たない(外から `bindRoundDriver` でつなぐ)。 */
  wheel?: boolean;
};

const owners = Object.keys(CHIP_OWNERS) as ChipOwner[];

const sessionsOf = (members: readonly CasinoGameMember[]) =>
  Object.fromEntries(members.map(({ owner, token }) => [owner, token]));

const tokenOf = (members: readonly CasinoGameMember[], host: ChipOwner) =>
  members.find(({ owner }) => owner === host)?.token;

/** 開始の内容から、開始前の卓の状態を作る。 */
export function newRouletteRoom(seed: RouletteSeed): RouletteState {
  return {
    ...createRouletteState(),
    ledger: createPlayerRound(() => EMPTY_CHIP_COUNTS),
    // 読めない設定は、開始の時に断る。
    room: { phase: "waiting", settings: seed.settings as GameSettings },
    hostToken: tokenOf(seed.members, seed.host),
    sessions: sessionsOf(seed.members),
    npcs: seed.npcs,
    request: seed.request,
    replay: seed.replay,
  };
}

/** 受け取った文字列を、卓への命令として読み取る。共通の部屋の命令は、参加と退出だけを読む。 */
function readRequest(raw: string): Request | null {
  const common = parseRoomRequest(raw);
  if (common) return common.type === "join" || common.type === "leave" ? common : null;
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!message || typeof message !== "object" || !("type" in message)) return null;
  const roundId =
    "roundId" in message && Number.isSafeInteger(message.roundId)
      ? (message.roundId as number)
      : null;
  return parseRouletteRequest(message, roundId);
}

export function createRouletteRoom(
  state: RouletteState,
  scheduler: Scheduler,
  save: (state: RouletteState) => void = () => {},
  { now = Date.now, random = Math.random, npcRandom = Math.random, wheel = true }: Options = {},
) {
  const seats = new Map<ChipOwner, Seat>();
  for (const owner of owners) {
    const token = state.sessions[owner];
    if (token) seats.set(owner, { owner, token, send: null });
  }
  let driver: RoundDriver | undefined;
  /** 今読んでいる命令の接続。 */
  let current: { send: SendTableMessage; startRound?: (roundId: number) => void } | undefined;
  /** 返事の印を付ける相手。配る間だけ持つ。 */
  let replying: { owner: ChipOwner; accepted: Accepted } | undefined;
  /** 入り直した人の精算の演出の待ちを、参加の返事の後で終える。 */
  let rejoined = false;

  const connectedOwners = () =>
    [...seats.values()].filter((seat) => seat.send).map((seat) => seat.owner);
  const npcOwners = () => owners.filter((owner) => state.npcs?.[owner]);
  /** 試合の途中の席を残すモード(順位戦と練習)。 */
  const holdsSeats = () => Boolean(state.deathmatch || state.practice);

  const room = createDedicatedRoom<ChipOwner, Request, RouletteTableMessage>(scheduler, {
    read: readRequest,
    unreadable: { type: "error", code: "invalid" },
    join(request) {
      if (request.type !== "join") return { error: { type: "error", code: "invalid" } };
      const existing = [...seats.values()].find((seat) => seat.token === request.token);
      // 参加者が決まっている卓には、新しい人は座れない。
      const free =
        !existing && !state.hostToken && !holdsSeats()
          ? owners.find((owner) => !seats.has(owner))
          : undefined;
      const seat = existing ?? (free && { owner: free, token: crypto.randomUUID(), send: null });
      if (!seat) return { error: { type: "error", code: "full" } };
      rejoined = !!existing && progress.dropPlayback(existing);
      seats.set(seat.owner, seat);
      state.sessions[seat.owner] = seat.token;
      return { id: seat.owner, token: seat.token };
    },
    joined: (token) => ({ type: "joined", token }),
    entered(owner) {
      seats.get(owner)!.send = current!.send;
    },
    command(owner, request, send) {
      const seat = seats.get(owner);
      if (!seat || request.type === "join") return;
      const reject = () => send({ type: "error", code: "rejected" });
      // 退出は、共通の部屋が受けて、`leave` で頼む。
      if (request.type === "leave") return reject();
      if (request.type === "settlementDone") {
        if (state.round.id === request.roundId)
          progress.finishPlayback(progress.dropPlayback(seat));
        return;
      }
      if (request.roundId !== state.round.id || !handleMatchCommand(seat, request)) reject();
    },
    disconnected(owner) {
      const seat = seats.get(owner);
      if (!seat) return;
      seat.send = null;
      progress.playerDisconnected(seat);
      // 参加者を決めていない卓は、BETも手持ちの変化もない席を空ける。
      if (!state.hostToken && !holdsSeats() && canReleaseSeat(state.ledger, owner)) {
        seats.delete(owner);
        delete state.sessions[owner];
      }
      return undefined;
    },
    view: (owner) => ({
      type: "state",
      state: {
        // 締め切りや演出の時刻があるのは、参加者を募る卓だけ。
        ...(state.room && { serverTime: now() }),
        owner,
        ...rouletteSnapshot(state, owner, [...connectedOwners(), ...npcOwners()]),
      },
      accepted: replying?.owner === owner ? replying.accepted : undefined,
    }),
    save: () => save(state),
  });

  function publishState(sender?: Seat, accepted?: Accepted) {
    // 片付けた卓は、保存し直さない。
    if (room.isDisposed()) return;
    replying = sender && accepted ? { owner: sender.owner, accepted } : undefined;
    room.publish();
    replying = undefined;
    progress.afterPublish();
  }

  const progress = createRouletteProgress({
    state,
    seats,
    now,
    random,
    npcRandom,
    isDeleted: room.isDisposed,
    driver: () => driver,
    publishState,
  });

  /** 試合中の命令(BLUFFの投票、回転、BET)。受け付けられない場合は false。 */
  function handleMatchCommand(seat: Seat, command: Extract<RouletteRequest, { type: Accepted }>) {
    if (state.room?.phase === "waiting" || state.room?.phase === "finished") return false;
    const isHost = seat.token === state.hostToken;
    if (
      command.type === "selectBluffVote" ||
      command.type === "confirmBluffVote" ||
      command.type === "closeBluffVote"
    )
      return progress.handleBluffCommand(seat, command, isHost);
    if (command.type === "start") return progress.handleStart(seat, isHost, current?.startRound);
    return progress.handleBet(seat, command);
  }

  /** 開始の規則を満たせば、開始して配る。`arrange` は、開始する前に参加者を入れ替える。 */
  function begin(
    match: { settings: unknown; replay: boolean; humans: ChipOwner[]; npcs?: NpcRoster },
    arrange?: () => void,
  ) {
    const apply = prepareStart(state, { ...match, npcs: match.npcs }, driver, now());
    if (!apply) return false;
    arrange?.();
    apply();
    progress.prepareRound(match.replay);
    publishState();
    progress.scheduleDeadline();
    return true;
  }

  function startFromCommon() {
    if (state.room?.phase !== "waiting") return false;
    const started = begin({
      settings: state.room.settings,
      replay: Boolean(state.replay),
      humans: [...seats.keys()],
      npcs: state.npcs,
    });
    if (started) delete state.replay;
    return started;
  }

  /** 終わった試合の状態を捨てずに、参加者を入れ替えて始める。つながっている人の接続は切らない。 */
  function next(seed: RouletteSeed) {
    if (state.room?.phase !== "finished") return false;
    const humans = seed.members.map(({ owner }) => owner);
    if (!humans.includes(seed.host)) return false;
    return begin({ settings: seed.settings, replay: seed.replay, humans, npcs: seed.npcs }, () => {
      for (const [owner, seat] of seats) {
        if (humans.includes(owner)) continue;
        progress.dropPlayback(seat);
        seat.send = null;
        room.drop(owner);
        seats.delete(owner);
        delete state.sessions[owner];
      }
      for (const { owner, token } of seed.members) {
        const seat = seats.get(owner);
        if (seat) seat.token = token;
        else seats.set(owner, { owner, token, send: null });
        state.sessions[owner] = token;
      }
      state.hostToken = tokenOf(seed.members, seed.host);
      state.request = seed.request;
    });
  }

  /** 退出を認めるか確かめて、反映する。部屋を閉じることになる退出では、試合を進めない。 */
  function leave(owner: ChipOwner, nextHost: ChipOwner | undefined): LeaveReply {
    const seat = seats.get(owner);
    // 反映した後に返事が届かず、もう一度頼まれた場合。
    if (!seat) return { allowed: true, keepRoom: false };
    if (progress.forbidsLeave(seat)) return { allowed: false, keepRoom: false };
    const keepRoom = progress.keepsRoomOnLeave(seat);
    const isHost = seat.token === state.hostToken;
    const reply = { allowed: true, keepRoom };
    if ((isHost && !keepRoom) || (seats.size === 1 && (keepRoom || npcOwners().length)))
      return reply;

    seats.delete(owner);
    delete state.sessions[owner];
    room.drop(owner);
    seat.send = null;
    const wasAwaiting = progress.dropPlayback(seat);
    if (keepRoom) {
      if (isHost)
        state.hostToken = ((nextHost && seats.get(nextHost)) || seats.values().next().value)?.token;
      if (progress.finishPlayback(wasAwaiting)) return reply;
    } else if (progress.playerLeft(owner, wasAwaiting)) return reply;
    publishState();
    return reply;
  }

  /** 練習を中止して、待機の状態にする。練習でなければ false。 */
  function abort() {
    const { room: match } = state;
    // 中止した後に返事が届かず、もう一度頼まれた場合。
    if (match?.phase === "waiting") return true;
    if (!match || !state.practice) return false;
    progress.stopNpcs();
    progress.stop();
    resetRouletteState(state, match.settings);
    save(state);
    return true;
  }

  function connect(send: SendTableMessage, startRound?: (roundId: number) => void): RoomConnection {
    const connection = room.connect(send);
    return {
      receive(raw: string) {
        if (room.isDisposed()) return send({ type: "error", code: "not_found" });
        current = { send, startRound: startRound ?? ownStartRound };
        connection.receive(raw);
        current = undefined;
        const finished = rejoined;
        rejoined = false;
        progress.finishPlayback(finished);
      },
      disconnect: connection.disconnect,
    };
  }

  const table = {
    connect,
    startFromCommon,
    next,
    leave,
    abort,
    getPhase: () => state.room?.phase ?? "waiting",
    getRequest: () => state.request,
    dispose() {
      progress.stopNpcs();
      progress.stop();
      runtime?.dispose();
      room.dispose();
    },
    rouletteVariant: (): RouletteVariant =>
      state.room?.settings.variant ?? DEFAULT_ROULETTE_VARIANT,
    bindRoundDriver(next: RoundDriver) {
      driver = next;
      progress.resume();
      return () => {
        if (driver === next) {
          progress.suspend();
          driver = undefined;
        }
      };
    },
    expireBetting: progress.expireBetting,
    expireElimination: progress.expireElimination,
    expirePresentation: progress.expirePresentation,
    advance: progress.advance,
    beginSettlement: progress.beginSettlement,
    expireSettlement: progress.expireSettlement,
    publishWheel: progress.publishWheel,
    failSpin: progress.failSpin,
    expireBluff: progress.expireBluff,
    bluffTransitionTime: progress.bluffTransitionTime,
    bluffSpin: progress.bluffSpin,
    acceptBluffSpin: progress.acceptBluffSpin,
    rejectBluffSpin: progress.rejectBluffSpin,
  };
  const runtime = wheel ? createWheelRuntime(table, console, scheduler) : undefined;
  /** ホイールの実行を持つ卓は、参加者を決めない形の回転もここで始める。 */
  const ownStartRound = runtime?.playRound;
  return table;
}
