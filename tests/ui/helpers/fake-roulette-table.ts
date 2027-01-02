// ROULETTE の卓の接続の代わり。画面は `entry.connectDedicated` で卓につなぐ(#247)。
import { act } from "@testing-library/react";
import { vi } from "vite-plus/test";
import { DEFAULT_GAME_SETTINGS } from "../../../shared/games/roulette/settings.ts";

type Handlers = { gameId: string; onMessage(reply: unknown): void; onRetry(): void };

export function fakeTableConnector() {
  const links: (Handlers & {
    send: ReturnType<typeof vi.fn<(message: object) => boolean>>;
    post: ReturnType<typeof vi.fn<(message: object) => boolean>>;
    close: ReturnType<typeof vi.fn<() => void>>;
  })[] = [];
  const connect = vi.fn((handlers: Handlers) => {
    const link = {
      ...handlers,
      send: vi.fn((_message: object) => true),
      post: vi.fn((_message: object) => true),
      close: vi.fn(() => {}),
    };
    links.push(link);
    return { send: link.send, post: link.post, close: link.close };
  });
  const link = () => links.at(-1)!;
  const receive = (reply: unknown) => act(async () => link().onMessage(reply));
  return {
    connect,
    links,
    link,
    receive,
    /** 参加の返事と、最初の状態を届ける。 */
    async open(state: object) {
      await receive({ type: "joined", token: "secret" });
      await receive({ type: "state", state });
    },
    drop: () => act(async () => link().onRetry()),
  };
}

export const HELD = { 2.5: 10, 5: 10, 10: 10, 25: 10, 100: 10, 500: 10, 1000: 10 };

/** 練習の BET 受付中の、卓の状態。 */
export const tableState = (changes: Record<string, unknown> = {}) => ({
  owner: "red",
  round: { id: 2, phase: "open" },
  wheel: null,
  settlement: null,
  bets: [],
  held: HELD,
  room: { phase: "playing", settings: DEFAULT_GAME_SETTINGS },
  practice: { confirmed: [], roundNumber: 1, playerCount: 2 },
  ...changes,
});

/** ROULETTE の画面にいる、共通の部屋の状態。 */
export const commonState = (started: boolean, changes: Record<string, unknown> = {}) => ({
  owner: "red",
  role: "host",
  host: "red",
  players: ["red", "blue"],
  round: { id: 1 },
  floor: {
    phase: "game",
    transitionId: 1,
    targetGameId: "roulette",
    status: "ready",
    required: [],
    ready: [],
    settings: DEFAULT_GAME_SETTINGS,
    started,
  },
  ...changes,
});
