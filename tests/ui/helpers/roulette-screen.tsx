// ROULETTE の画面のテスト(#245)の共通の準備。3Dの卓の差し替え(vi.mock)は、各テストファイルで行う。
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, vi } from "vite-plus/test";
import { DEFAULT_GAME_SETTINGS } from "../../../shared/games/roulette/settings.ts";
import type { RoomSnapshot } from "../../../shared/protocol.ts";
import { RouletteGame } from "../../../src/games/roulette/roulette-game.tsx";
import type { RoomListener, RoomSession } from "../../../src/game/use-room-session.ts";
import { tableScene } from "./fake-integrated-scene.ts";
import { useScreenTest } from "./screen.ts";

/** 各テストの前の準備。 */
export function useRouletteScreenTest() {
  useScreenTest();
  beforeEach(() => {
    tableScene.reset();
    Element.prototype.setPointerCapture = () => {};
    Element.prototype.releasePointerCapture = () => {};
    Element.prototype.hasPointerCapture = () => false;
    document.elementFromPoint = () => null;
    setHidden(false);
  });
}

export function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
}

export const PLAYER = {
  confirmed: false,
  eliminated: false,
  assets: 1000,
  totalBet: 0,
  stake: 0,
  autoBet: 0,
};

export function match(changes: Record<string, unknown> = {}, player: Record<string, unknown> = {}) {
  return {
    roundNumber: 1,
    minimumBet: 100,
    nextMinimumBet: 200,
    endsAt: null,
    players: { red: { ...PLAYER, ...player }, blue: PLAYER },
    result: null,
    ...changes,
  };
}

export const ranked = (changes: Record<string, unknown> = {}) => ({
  roundLimit: 10,
  initialFunds: 1000,
  settledRounds: 0,
  standings: [
    { owner: "red", rank: 1, assets: 1000, totalBet: 0, eliminated: false },
    { owner: "blue", rank: 2, assets: 900, totalBet: 0, eliminated: false },
  ],
  ...changes,
});

export function roomState(changes: Record<string, unknown> = {}): RoomSnapshot {
  return {
    round: { id: 1, phase: "open" },
    wheel: null,
    settlement: null,
    bets: [],
    owner: "red",
    held: { 2.5: 10, 5: 10, 10: 10, 25: 10, 100: 10, 500: 10, 1000: 10 },
    role: "host",
    players: ["red", "blue"],
    room: { phase: "playing", settings: DEFAULT_GAME_SETTINGS },
    ...changes,
  } as unknown as RoomSnapshot;
}

export const bet = (owner = "red") => ({
  id: `c-${owner}`,
  batchId: `b-${owner}`,
  owner,
  betId: "straight:17",
  amount: 100,
});

export const practice = (confirmed: string[] = []) => ({
  confirmed,
  roundNumber: 1,
  playerCount: 2,
});

export const inGame = { phase: "game", targetGameId: "roulette", transitionId: 1 };

/** 画面を開く。`update` で部屋の状態と、接続の状況を差し替える。 */
export async function openTable(
  initial: RoomSnapshot | undefined,
  session: Record<string, unknown> = {},
) {
  const send = vi.fn((_command: unknown) => true);
  const completeSettlement = vi.fn();
  const endPractice = vi.fn();
  const setRoomStatus = vi.fn();
  let listener!: RoomListener;
  const fixed = {
    entry: undefined,
    roomStatus: "",
    setRoomStatus,
    roomPending: false,
    chipLimited: false,
    replaced: false,
    returnGate: { request: (run: () => boolean) => void run(), reset() {}, settle() {} },
    connection: { current: { completeSettlement, endPractice } },
    lastWheelFrame: { current: null },
    listen: (next: RoomListener) => {
      listener = next;
      return () => {};
    },
    send,
    saveSettings: vi.fn(),
    ...session,
  };
  const memory = {};
  const lobby = {
    roomId: "ABC123",
    renderFloor: () => null,
    onInvite() {},
    onLeave() {},
    inviteUrl: "",
    leaveError: false,
  };
  const element = (room: RoomSnapshot | undefined, changes: Record<string, unknown>) => (
    <RouletteGame
      session={{ ...fixed, ...changes, room } as unknown as RoomSession}
      lobby={lobby}
      reportScene={() => {}}
      memory={memory}
    />
  );
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(element(initial, {}));
  });
  return {
    send,
    completeSettlement,
    endPractice,
    setRoomStatus,
    listener: () => listener,
    update: (room: RoomSnapshot, changes: Record<string, unknown> = {}) =>
      act(async () => view.rerender(element(room, changes))),
    scene: () => tableScene.instances.at(-1)!,
  };
}

/** 締め切りの演出は、動きの終わりを待つ。jsdom には動きがないので、終わらない動きを置く。 */
export function holdAnimations() {
  Element.prototype.animate = () =>
    ({ finished: new Promise(() => {}), cancel() {} }) as unknown as Animation;
}

export const button = (name: string | RegExp) =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
export const noButton = (name: string) => !screen.queryByRole("button", { name });
export const addCoin = () => button("100のコインを追加");
export const board = () => screen.getByLabelText("ルーレットテーブル統合3Dシーン");
export const click = (name: string) => act(async () => void fireEvent.click(button(name)));

export async function dropOnBoard() {
  await act(async () => {
    fireEvent.pointerDown(board(), { pointerId: 1, isPrimary: true, button: 0 });
  });
  await act(async () => {
    fireEvent.pointerUp(window, { pointerId: 1 });
  });
}
