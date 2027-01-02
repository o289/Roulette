// ROULETTE の画面のテスト(#245)の共通の準備。3Dの卓の差し替え(vi.mock)は、各テストファイルで行う。
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, vi } from "vite-plus/test";
import { DEFAULT_GAME_SETTINGS } from "../../../shared/games/roulette/settings.ts";
import type { ViewState as RoomSnapshot } from "../../server/helpers/roulette-view.ts";
import { RouletteGame } from "../../../src/games/roulette/roulette-game.tsx";
import type { RoomListener, RoomSession } from "../../../src/game/use-room-session.ts";
import { tableScene } from "./fake-integrated-scene.ts";
import { rouletteLink } from "./roulette-link.ts";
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

/**
 * 画面を開く。`update` で部屋の状態と、接続の状況を差し替える。
 * 卓の状態は、本番と同じく卓の接続の知らせで届ける。卓の命令と、共通の部屋の命令は、どちらも `send` に集める。
 */
export async function openTable(
  initial: RoomSnapshot | undefined,
  { chipLimited, ...session }: Record<string, unknown> = {},
) {
  const send = vi.fn((_command: unknown) => true);
  const completeSettlement = vi.fn();
  const abortMatch = vi.fn();
  const setRoomStatus = vi.fn();
  const link = rouletteLink(
    (command) => ((session.send ?? send) as typeof send)(command),
    completeSettlement,
  );
  const { tables, connect, split } = link;
  let listener!: RoomListener;
  const fixed = {
    entry: { roomId: "ABC123", connectDedicated: connect },
    roomStatus: "",
    setRoomStatus,
    roomPending: false,
    replaced: false,
    returnGate: { request: (run: () => boolean) => void run(), reset() {}, settle() {} },
    connection: { current: { abortMatch } },
    listen: (next: RoomListener) => {
      listener = next;
      return () => {};
    },
    send,
    ...session,
    ...(Boolean(session.entry) && {
      entry: { ...(session.entry as object), connectDedicated: connect },
    }),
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
  const element = (room: object | undefined, changes: Record<string, unknown>) => (
    <RouletteGame
      session={{ ...fixed, ...changes, room } as unknown as RoomSession}
      lobby={lobby}
      reportScene={() => {}}
      memory={memory}
    />
  );
  let view!: ReturnType<typeof render>;
  const first = split(initial);
  await act(async () => {
    view = render(element(first.common, {}));
  });
  await link.deliver(first.table);
  if (chipLimited) await tables.receive({ type: "error", code: "chip_limit" });
  return {
    send: (session.send ?? send) as typeof send,
    completeSettlement,
    abortMatch,
    setRoomStatus,
    tables,
    /** 卓と共通の部屋の知らせを受けた画面と同じことを起こす。 */
    listener: () => ({
      wheel: (frame: unknown) =>
        tables.link().onMessage({
          type: "wheel",
          roundId: (link.last().round as { id: number }).id,
          frame,
        }),
      state: (update: { betting?: boolean; state: { wheel?: unknown } }) =>
        tables.link().onMessage({
          type: "state",
          state: {
            ...link.last(),
            ...(update.betting && {
              round: { id: (link.last().round as { id: number }).id, phase: "open" },
              settlement: null,
            }),
            ...(update.state.wheel !== undefined && { wheel: update.state.wheel }),
          },
        }),
      disconnect: () => tables.link().onRetry(),
    }),
    commonListener: () => listener,
    async update(room: RoomSnapshot, changes: Record<string, unknown> = {}) {
      const next = split(room);
      await act(async () => view.rerender(element(next.common, changes)));
      // 返事を待っていた命令は、次の状態で返事が届いたことにする。選んだコインは消えない命令にする。
      await link.deliver(next.table, "undo");
    },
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
