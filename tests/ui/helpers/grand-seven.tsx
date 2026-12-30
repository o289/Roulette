import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vite-plus/test";
import type { GrandSevenCard, GrandSevenFace } from "../../../shared/games/grand-seven/cards.ts";
import type {
  GrandSevenPublicPlayer,
  GrandSevenPublicState,
} from "../../../shared/games/grand-seven/protocol.ts";
import { DEFAULT_GRAND_SEVEN_SETTINGS } from "../../../shared/games/grand-seven/settings.ts";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import type { RoomCommand, RoomSnapshot } from "../../../shared/protocol.ts";
import type { GameViewProps, SceneReport } from "../../../src/game/game-client.ts";
import { GrandSevenGame } from "../../../src/games/grand-seven/room.tsx";
import { resetServerClock } from "../../../src/network/server-clock.ts";
import { stage } from "./fake-grand-seven-stage.tsx";
import { useScreenTest } from "./screen.ts";

export class FakeSocket {
  static readonly OPEN = 1;
  static made: FakeSocket[] = [];
  readyState = FakeSocket.OPEN;
  sent: unknown[] = [];
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  constructor(readonly url: URL | string) {
    FakeSocket.made.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  receive(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

/** GRAND SEVEN の画面テストの共通の準備(時計、接続の代わり、合言葉)。 */
export function useGrandSevenTest(): void {
  useScreenTest();
  beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.made = [];
    stage.props = null;
    vi.stubGlobal("WebSocket", FakeSocket);
    sessionStorage.setItem("roulette-room:ROOM42", "secret");
  });
  afterEach(() => {
    vi.useRealTimers();
    sessionStorage.clear();
    resetServerClock();
  });
}

type RoomOptions = {
  host?: boolean;
  players?: ChipOwner[];
  npcs?: RoomSnapshot["npcs"];
  phase?: "transitioning" | "game";
  started?: boolean;
  settings?: unknown;
  /** 共通の部屋の知らせ。 */
  feedback?: string;
};

/** 画面を開く。`started` が true なら、試合が始まった共通の部屋になる。 */
export async function openGrandSeven({
  host = true,
  players = ["red", "blue"],
  npcs,
  phase = "game",
  started = false,
  settings,
  feedback = "",
}: RoomOptions = {}) {
  const send = vi.fn((_command: RoomCommand) => true);
  const reportScene = vi.fn((_report: SceneReport) => {});
  const onInvite = vi.fn();
  const onLeave = vi.fn();
  const room = {
    owner: "red",
    role: host ? "host" : "participant",
    host: host ? "red" : "blue",
    players,
    npcs,
    round: { id: 1, phase: "open" },
    room: { phase: "waiting", settings: { mode: "simple" } },
    floor: {
      phase,
      transitionId: 1,
      targetGameId: "grand-seven",
      status: "ready",
      required: [],
      ready: [],
      started,
      settings,
    },
  } as unknown as RoomSnapshot;
  const props = {
    session: { room, roomPending: false, roomStatus: feedback, send, saveSettings: vi.fn() },
    lobby: {
      roomId: "ROOM42",
      inviteUrl: "https://example.invalid/?room=ROOM42",
      leaveError: false,
      onInvite,
      onLeave,
      renderFloor: () => null,
    },
    reportScene,
    memory: {},
  } as unknown as GameViewProps;
  await act(async () => void render(<GrandSevenGame {...props} />));
  return { send, reportScene, onInvite, onLeave };
}

/** 開いた接続に、参加の返事を返す。 */
export async function join(socket = FakeSocket.made.at(-1)) {
  assert.ok(socket, "専用の部屋へ接続する");
  await act(async () => {
    socket.onopen!();
    socket.receive({ type: "joined", token: "secret" });
  });
}

export const receive = (state: GrandSevenPublicState) =>
  act(async () => FakeSocket.made.at(-1)!.receive({ type: "state", state }));

/** 試合中の画面を開き、最初の状態を届ける。 */
export async function openMatch(state: GrandSevenPublicState, options: RoomOptions = {}) {
  const opened = await openGrandSeven({ started: true, ...options });
  await join();
  await receive(state);
  return opened;
}

/** 参加の後に送った命令。 */
export const commands = () =>
  FakeSocket.made
    .flatMap((socket) => socket.sent as { type: string; command?: unknown }[])
    .filter(({ type }) => type === "command")
    .map(({ command }) => command);

export const advance = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
export const click = (element: Element) => act(async () => void fireEvent.click(element));
export const button = (name: string | RegExp) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
/** ボタンがあって、押せるか。 */
export const pressable = (name: string | RegExp) => {
  const found = screen.queryByRole<HTMLButtonElement>("button", { name });
  return Boolean(found && !found.disabled);
};
export const text = () => document.body.textContent!;

/**
 * 範囲の中のどれか1つの欄(要素)に書かれているか。
 * 範囲全体の文は、隣の欄の数字とつながるので、数字の照合に使わない。
 */
export const shows = (root: Element, pattern: RegExp) =>
  [root, ...root.querySelectorAll("*")].some((element) =>
    pattern.test(element.textContent!.trim()),
  );
/** 一覧や表の1行の、欄ごとの文。 */
export const fields = (row: Element) => [...row.children].map((child) => child.textContent!.trim());
/** その数だけが書かれているか(前後に別の数字が続くものは、認めない)。 */
export const amount = (value: string) => new RegExp(`(?<![\\d,])${value}(?![\\d,])`);

/** 範囲の中の札などの名前(読み上げ名、画像の代わりの文、要素ごとの文)。 */
export const labels = (root: Element) =>
  [root, ...root.querySelectorAll("*")].flatMap((element) =>
    [
      element.getAttribute("aria-label"),
      element.getAttribute("alt"),
      element.children.length === 0 ? element.textContent : null,
    ].flatMap((value) => (value ? [value.trim()] : [])),
  );

let cardNumber = 0;
export const card = (face: GrandSevenFace): GrandSevenCard => ({ id: `c${++cardNumber}`, face });

const emptyHand = () => ({
  numbers: [],
  bonuses: [],
  double: null,
  secondChance: null,
  bustCard: null,
});

export function player(
  id: ChipOwner,
  name: string,
  over: Partial<GrandSevenPublicPlayer> = {},
): GrandSevenPublicPlayer {
  return {
    ...emptyHand(),
    id,
    name,
    connected: true,
    balance: 4_750,
    bet: 250,
    autoBet: 250,
    totalBet: 250,
    actions: [],
    frozen: false,
    pendingFlipThree: 0,
    status: "playing",
    multiplier: 0,
    payout: 0,
    result: null,
    received: 0,
    rank: 1,
    ...over,
  };
}

/** 自分の番の状態。時刻は、呼んだ時点を基準にする。 */
export function makeState(over: Partial<GrandSevenPublicState> = {}): GrandSevenPublicState {
  const now = Date.now();
  const players = over.players ?? [player("red", "AOI"), player("blue", "MIDORI")];
  return {
    gameId: "match-1",
    serverTime: now,
    host: "red",
    me: "red",
    phase: "turn",
    round: 3,
    settings: DEFAULT_GRAND_SEVEN_SETTINGS,
    order: players.map(({ id }) => id),
    active: "red",
    decision: 7,
    readyAt: now,
    deadline: now + 30_000,
    deck: { player: 61, dealer: 87 },
    discard: 0,
    players,
    dealer: {
      ...emptyHand(),
      numbers: [card("n12")],
      hole: { id: "hole", face: null },
      total: 12,
      status: "waiting",
    },
    step: null,
    mine: { pendingBet: 0, canBet: false, maxBet: 0, canDraw: true, canCashOut: false },
    ...over,
  };
}
