/**
 * ROULETTE の部屋を作って接続する準備。部屋の作り方と接続の仕方は、ここだけが知る。
 *
 * ホストのいる部屋は、共通の部屋と ROULETTE の卓の2つを作る。卓は、共通の部屋の頼みで作る。
 * `state` と `messages` は2つをまとめた形にする。ホストのいない部屋(BET から始める形)は、卓だけを作る。
 */
import { createRoom } from "../../../server/core/room/room-service.ts";
import { createRoomState, createWaitingRoomState } from "../../../server/core/room/room-state.ts";
import type { CasinoGameBindings } from "../../../server/core/casino-games/registry.ts";
import type { RoundDriver } from "../../../server/core/games/roulette/progress.ts";
import { createRouletteState } from "../../../server/core/games/roulette/room-state.ts";
import { createRouletteRoom, newRouletteRoom } from "../../../server/core/games/roulette/room.ts";
import {
  createPlayerRound,
  EMPTY_CHIP_COUNTS,
} from "../../../shared/games/common/state/player-chip-wallet.ts";
import {
  DEFAULT_GAME_SETTINGS,
  readGameSettings,
} from "../../../shared/games/roulette/settings.ts";
import type { BluffRound } from "../../../server/core/games/roulette/modes/bluff/round.ts";
import type { BetLedger } from "../../../server/core/games/roulette/bets.ts";
import type { NpcRoster } from "../../../shared/games/common/npc.ts";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import type { SettlementPlan } from "../../../shared/games/common/state/roulette-settlement.ts";
import type { WheelPhysicsState } from "../../../shared/games/common/wheel/wheel-physics.ts";
import type {
  DeathmatchState,
  DeathmatchStatistics,
  PublicRoomSettings,
} from "../../../shared/games/roulette/public-room-state.ts";
import type {
  RoomRound,
  RouletteSnapshotFields,
} from "../../../shared/games/roulette/roulette-protocol.ts";
import type {
  CasinoFloorSnapshot,
  RoomCommand,
  RoomMessage,
  RoomRequest,
  RoomSnapshot,
} from "../../../shared/protocol.ts";
import { isTableCommand, mergeState, toTarget, type Common, type Table } from "./roulette-view.ts";

/** 共通の部屋と卓の状態を、1つにまとめて読み書きする形。 */
export type RouletteTestState = {
  floor: CasinoFloorSnapshot;
  room?: PublicRoomSettings;
  bluff?: BluffRound;
  deathmatch?: DeathmatchState;
  practice?: Omit<NonNullable<RouletteSnapshotFields["practice"]>, "playerCount">;
  statistics?: DeathmatchStatistics;
  hostToken?: string;
  npcs?: NpcRoster;
  ledger: BetLedger;
  sessions: Partial<Record<ChipOwner, string>>;
  round: RoomRound;
  wheel: WheelPhysicsState | null;
  settlement: SettlementPlan | null;
};

type View = RoomSnapshot & RouletteSnapshotFields;
export type ViewMessage =
  | Exclude<RoomMessage, { type: "joined" } | { type: "state" }>
  | { type: "joined"; token: string; state: View }
  | { type: "state"; state: View; accepted?: Extract<RoomMessage, { type: "state" }>["accepted"] };

type TableRoom = ReturnType<typeof createRouletteRoom>;
type TableState = Parameters<typeof createRouletteRoom>[0];
type CommonState = ReturnType<typeof createRoomState>;
type Loose = Record<string, unknown>;

/** 状態の置き場。共通の部屋の状態と、今の卓を持つ。 */
type Store = { common: CommonState; table?: TableRoom; tableState?: TableState };
const stores = new WeakMap<object, Store>();

const COMMON_KEYS = ["floor", "hostToken", "sessions", "npcs"] as const;
const TABLE_KEYS = [
  "room",
  "bluff",
  "deathmatch",
  "practice",
  "statistics",
  "ledger",
  "round",
  "wheel",
  "settlement",
] as const;

/** 試合の前の、卓の項目の値。 */
function beforeMatch(common: CommonState, key: (typeof TABLE_KEYS)[number]): unknown {
  switch (key) {
    case "room":
      return {
        phase: "waiting",
        settings: readGameSettings(common.floor.settings) ?? DEFAULT_GAME_SETTINGS,
      };
    case "ledger":
      return createPlayerRound(() => EMPTY_CHIP_COUNTS);
    case "round":
      return { id: common.round.id, phase: "open" };
    case "wheel":
    case "settlement":
      return null;
    default:
      return undefined;
  }
}

function view(store: Store): RouletteTestState {
  const state = {} as Loose;
  for (const key of COMMON_KEYS)
    Object.defineProperty(state, key, {
      enumerable: true,
      get: () => (store.common as unknown as Loose)[key],
      set: (value) => {
        (store.common as unknown as Loose)[key] = value;
      },
    });
  for (const key of TABLE_KEYS)
    Object.defineProperty(state, key, {
      enumerable: true,
      get: () =>
        store.tableState
          ? (store.tableState as unknown as Loose)[key]
          : beforeMatch(store.common, key),
      set(value) {
        if (store.tableState) (store.tableState as unknown as Loose)[key] = value;
        else if (key !== "room" || (value as PublicRoomSettings).phase !== "waiting")
          throw new Error(`試合の前の卓の ${key} は、変えられない`);
      },
    });
  stores.set(state, store);
  return state as unknown as RouletteTestState;
}

/** 招待制の、待機中の部屋の状態。 */
export function waitingRouletteState(hostToken: string): RouletteTestState {
  return view({ common: createWaitingRoomState(hostToken) });
}

/** `structuredClone` などで写した状態を、共通の部屋と卓に分け直す。 */
function adopt(state: RouletteTestState): Store {
  const values = state as unknown as Loose;
  const common = createRoomState();
  for (const key of COMMON_KEYS) (common as unknown as Loose)[key] = values[key];
  common.round = { id: state.round.id };
  const store: Store = { common };
  if (state.floor.started) {
    const table = createRouletteState() as unknown as Loose;
    for (const key of [...TABLE_KEYS, "hostToken", "sessions", "npcs"]) table[key] = values[key];
    store.tableState = table as unknown as TableState;
  }
  return store;
}

type Options = {
  now?: () => number;
  random?: () => number;
  npcRandom?: () => number;
  onDelete?: () => void;
  casinoGames?: CasinoGameBindings;
  /** 部屋が使う状態。渡さなければ、ホストを待たない新しい卓になる。 */
  state?: RouletteTestState | TableState;
  save?: (state: any) => void;
  /** 時間と回転の係。渡さなければつながない。 */
  driver?: RoundDriver;
};

type Client = {
  messages: ViewMessage[];
  common?: { receive(raw: string): void; disconnect(): void };
  table?: { receive(raw: string): void; disconnect(): void };
  commonState?: Common;
  tableSnapshot?: Table;
  token?: string;
  /** 参加の返事を組み立てている間は、卓の知らせを控える。 */
  joining: boolean;
};

export function rouletteRoom({
  state,
  save,
  driver,
  now = Date.now,
  random,
  npcRandom,
  onDelete,
  casinoGames,
}: Options = {}) {
  const hosted = Boolean(state && (state as RouletteTestState).hostToken);
  const store: Store = !hosted
    ? { common: createRoomState(), tableState: (state as TableState) ?? createRouletteState() }
    : (stores.get(state as object) ?? adopt(state as RouletteTestState));
  const facade = hosted
    ? stores.has(state as object)
      ? (state as RouletteTestState)
      : view(store)
    : undefined;
  const clients = new Set<Client>();
  let bound: RoundDriver | undefined;
  let unbind: (() => void) | undefined;

  const scheduler = {
    now,
    after: (delay: number, run: () => void) => bound?.after(delay, run) ?? (() => {}),
    every: () => () => {},
  };

  function publicSave() {
    save?.(facade ?? store.tableState);
  }

  function makeTable(tableState: TableState) {
    const table = createRouletteRoom(tableState, scheduler, publicSave, {
      now,
      random,
      npcRandom,
      wheel: false,
    });
    store.table = table;
    store.tableState = tableState;
    if (bound) unbind = table.bindRoundDriver(bound);
    return table;
  }

  function bind(next: RoundDriver) {
    unbind?.();
    bound = next;
    unbind = store.table?.bindRoundDriver(next);
    return () => {
      if (bound !== next) return;
      unbind?.();
      unbind = undefined;
      bound = undefined;
    };
  }

  function deliver(client: Client, message: Loose) {
    const snapshot = () => {
      const merged = mergeState(
        client.commonState ?? (client.tableSnapshot as Common),
        client.tableSnapshot,
      );
      if (!client.commonState) delete merged.serverTime;
      return merged;
    };
    if (client.joining) return;
    if (message.type === "state")
      client.messages.push({
        type: "state",
        state: snapshot(),
        accepted: message.accepted as never,
      });
    else if (message.type === "joined")
      client.messages.push({ type: "joined", token: client.token!, state: snapshot() });
    else client.messages.push(message as ViewMessage);
  }

  /** 画面が卓につなぐのと同じように、同じ合言葉で卓につなぐ。 */
  function openTable(client: Client, startRound?: (roundId: number) => void) {
    if (client.table || !store.table) return;
    const connection = store.table.connect((reply: unknown) => {
      const message = reply as unknown as Loose;
      if (message.state) client.tableSnapshot = message.state as Table;
      if (message.type === "joined") {
        client.token ??= message.token as string;
        return;
      }
      deliver(client, message);
    }, startRound);
    client.table = connection;
    connection.receive(JSON.stringify({ type: "join", token: client.token }));
  }

  function closeTable(client: Client) {
    client.table = undefined;
    client.tableSnapshot = undefined;
  }

  const transport = {
    start(seed: Parameters<typeof newRouletteRoom>[0]) {
      for (const client of clients) closeTable(client);
      store.table?.dispose();
      const table = makeTable(newRouletteRoom(seed));
      if (!bound || !table.startFromCommon()) {
        table.dispose();
        store.table = store.tableState = undefined;
        throw new Error("卓の開始に失敗しました");
      }
      for (const client of clients) openTable(client);
    },
    next: (seed: never) => store.table?.next(seed) ?? false,
    status: () => ({ phase: store.table?.getPhase() ?? null, request: store.table?.getRequest() }),
    canReturn: () => ["waiting", "finished", "invalid"].includes(store.table?.getPhase() ?? ""),
    reset() {
      for (const client of clients) closeTable(client);
      store.table?.dispose();
      store.table = store.tableState = undefined;
    },
    leave: (owner: ChipOwner, nextHost: ChipOwner | undefined) =>
      store.table?.leave(owner, nextHost) ?? { allowed: true, keepRoom: false },
    abort: () => store.table?.abort() ?? true,
  };

  const common = hosted
    ? createRoom(store.common, publicSave, {
        now,
        npcRandom,
        // 本番と開発サーバーは、部屋を閉じる時に卓を片付ける(`discardDedicatedRooms`)。
        // テストが閉じた後の内容を読めるように、状態は残す。
        onDelete() {
          store.table?.dispose();
          store.table = undefined;
          onDelete?.();
        },
        after: scheduler.after,
        casinoGames: { roulette: transport, ...casinoGames } as CasinoGameBindings,
      })
    : undefined;
  if (store.tableState) makeTable(store.tableState);
  if (driver) bind(driver);

  /** 接続して入室を頼む。合言葉を渡すと、その席に入り直す。 */
  function connect(token?: string, startRound?: (roundId: number) => void) {
    const client: Client = { messages: [], joining: false, token };
    const { messages } = client;

    if (common) {
      client.common = common.connect((reply) => {
        const message = reply as unknown as Loose;
        if (message.state) client.commonState = message.state as Common;
        if (message.type === "joined") {
          client.token = message.token as string;
          clients.add(client);
          // 入室の返事に卓の状態を含めるため、先に卓につなぐ。
          client.joining = true;
          if (
            client.commonState!.floor &&
            (client.commonState!.floor as CasinoFloorSnapshot).started
          )
            openTable(client, startRound);
          client.joining = false;
        }
        if (message.type === "error" && message.code === "replaced") {
          clients.delete(client);
          closeTable(client);
        }
        deliver(client, message);
      });
      client.common.receive(JSON.stringify({ type: "join", token }));
    } else {
      clients.add(client);
      client.joining = true;
      openTable(client, startRound);
      client.joining = false;
      if (client.tableSnapshot) deliver(client, { type: "joined" });
      else {
        clients.delete(client);
        messages.push({ type: "error", code: "full" });
      }
    }

    const request = (value: RoomRequest | Loose) => {
      const sent = value as { type: string; roundId?: number };
      const visible = (client.tableSnapshot ?? client.commonState)?.round.id;
      if (common && isTableCommand(sent)) {
        if (!client.table) return void messages.push({ type: "error", code: "rejected" });
        client.table.receive(
          JSON.stringify(toTarget(sent, visible, client.tableSnapshot?.round.id)),
        );
      } else if (common) {
        client.common!.receive(
          JSON.stringify(toTarget(sent, visible, client.commonState?.round.id)),
        );
      } else client.table?.receive(JSON.stringify(sent));
    };

    return {
      messages,
      request,
      /** 今の回の番号を付けて、命令を送る。 */
      send(command: RoomCommand | Loose) {
        request({ ...command, roundId: (facade ?? store.tableState!).round.id });
      },
      disconnect() {
        client.common?.disconnect();
        client.table?.disconnect();
        clients.delete(client);
        closeTable(client);
      },
    };
  }

  /** 時間と回転の係が呼ぶもの。今の卓へ渡し、卓がなければ何もしない。 */
  const call =
    <Name extends keyof TableRoom>(name: Name, missing?: unknown) =>
    (...args: unknown[]) =>
      store.table ? (store.table[name] as (...values: unknown[]) => unknown)(...args) : missing;
  const room = {
    rouletteVariant: call("rouletteVariant"),
    bindRoundDriver: bind,
    expireBetting: call("expireBetting"),
    expireElimination: call("expireElimination"),
    expirePresentation: call("expirePresentation"),
    advance: call("advance", null),
    beginSettlement: call("beginSettlement", false),
    expireSettlement: call("expireSettlement"),
    publishWheel: call("publishWheel"),
    failSpin: call("failSpin"),
    expireBluff: call("expireBluff"),
    bluffTransitionTime: call("bluffTransitionTime"),
    bluffSpin: call("bluffSpin"),
    acceptBluffSpin: call("acceptBluffSpin"),
    rejectBluffSpin: call("rejectBluffSpin"),
  } as unknown as Pick<
    TableRoom,
    | "rouletteVariant"
    | "bindRoundDriver"
    | "expireBetting"
    | "expireElimination"
    | "expirePresentation"
    | "advance"
    | "beginSettlement"
    | "expireSettlement"
    | "publishWheel"
    | "failSpin"
    | "expireBluff"
    | "bluffTransitionTime"
    | "bluffSpin"
    | "acceptBluffSpin"
    | "rejectBluffSpin"
  >;

  return { room, connect };
}

export type RouletteTestRoom = ReturnType<typeof rouletteRoom>;
