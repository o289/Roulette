import { GAME_MODES, type GameModeDefinition } from "./game-modes/settings.ts";

export type CasinoFloorGameDefinition = {
  readonly id: string;
  readonly name: string;
  /** 選べるモード。モードのないゲームは空の配列。 */
  readonly modes: readonly GameModeDefinition[];
  readonly enterable: boolean;
  readonly summary: string;
  readonly playerCount: string;
  readonly basicRules: string;
  readonly placement: {
    readonly side: "left" | "right";
    readonly order: 0 | 1 | 2;
    readonly center: readonly [number, number, number];
    readonly sign: {
      readonly center: readonly [number, number, number];
      readonly normal: readonly [number, number, number];
      readonly width: number;
      readonly height: number;
    };
  };
};

export const CASINO_FLOOR_WAYPOINTS = [
  { index: 0, name: "地点1", position: [0, 1.62, 7.5], lookAt: [0, 0.48, 1.5] },
  { index: 1, name: "地点2", position: [0, 1.62, 1.5], lookAt: [0, 0.48, -4.5] },
  { index: 2, name: "地点3", position: [0, 1.62, -4.5], lookAt: [0, 0.48, -10.5] },
] as const;

export const CASINO_FLOOR_GAMES = [
  {
    id: "roulette",
    name: "ROULETTE",
    modes: GAME_MODES,
    enterable: true,
    summary: "本格的なルーレットを楽しめるメインテーブルです。",
    playerCount: "2〜6人",
    basicRules: "好きな数字や色にチップを置き、ボールが止まった結果に賭けます。",
    placement: {
      side: "left",
      order: 0,
      center: [-6.35, 0, 6],
      sign: { center: [-4.03, 1.62, 5.45], normal: [1, 0, 0], width: 1.04, height: 1.52 },
    },
  },
  {
    id: "splender-roulette",
    name: "SPLENDER ROULETTE",
    modes: [],
    enterable: true,
    summary: "宝石を集めてカードと貴族を獲得する専用テーブルです。",
    playerCount: "2〜6人",
    basicRules:
      "共通ルームの参加者で対戦します。ルーレットBETの後に宝石とカードを集め、目標点を目指します。",
    placement: {
      side: "left",
      order: 1,
      center: [-6.35, 0, 0],
      sign: { center: [-4.03, 1.62, -0.55], normal: [1, 0, 0], width: 1.04, height: 1.52 },
    },
  },
  {
    id: "craps",
    name: "CRAPS",
    modes: [],
    enterable: false,
    summary: "ダイスゲーム専用のテーブルエリアです。",
    playerCount: "未定",
    basicRules: "詳細はゲーム公開時に案内します。",
    placement: {
      side: "left",
      order: 2,
      center: [-6.35, 0, -6],
      sign: { center: [-4.03, 1.62, -6.55], normal: [1, 0, 0], width: 1.04, height: 1.52 },
    },
  },
  {
    id: "blackjack",
    name: "BLACKJACK",
    modes: [],
    enterable: false,
    summary: "カードテーブルが並ぶブラックジャックエリアです。",
    playerCount: "未定",
    basicRules: "詳細はゲーム公開時に案内します。",
    placement: {
      side: "right",
      order: 0,
      center: [6.35, 0, 6],
      sign: { center: [4.03, 1.62, 6.95], normal: [-1, 0, 0], width: 1.04, height: 1.52 },
    },
  },
  {
    id: "baccarat",
    name: "BACCARAT",
    modes: [],
    enterable: false,
    summary: "落ち着いた色調のバカラ専用エリアです。",
    playerCount: "未定",
    basicRules: "詳細はゲーム公開時に案内します。",
    placement: {
      side: "right",
      order: 1,
      center: [6.35, 0, 0],
      sign: { center: [4.03, 1.62, 0.95], normal: [-1, 0, 0], width: 1.04, height: 1.52 },
    },
  },
  {
    id: "poker",
    name: "POKER",
    modes: [],
    enterable: false,
    summary: "ポーカーテーブルが並ぶプライベートエリアです。",
    playerCount: "未定",
    basicRules: "詳細はゲーム公開時に案内します。",
    placement: {
      side: "right",
      order: 2,
      center: [6.35, 0, -6],
      sign: { center: [4.03, 1.62, -5.05], normal: [-1, 0, 0], width: 1.04, height: 1.52 },
    },
  },
] as const satisfies readonly CasinoFloorGameDefinition[];

export type CasinoFloorGameId = (typeof CASINO_FLOOR_GAMES)[number]["id"];

export function casinoFloorGame(id: CasinoFloorGameId): CasinoFloorGameDefinition {
  return CASINO_FLOOR_GAMES.find((game) => game.id === id)!;
}

type CasinoGameDraft = {
  readonly id: string;
  readonly name: string;
  readonly modes: readonly GameModeDefinition[];
  readonly enterable: false;
  readonly status: "COMING SOON";
};

export const CASINO_GAME_DRAFTS = [
  // scaffold:game-drafts
] as const satisfies readonly CasinoGameDraft[];

export const CASINO_GAMES = [...CASINO_FLOOR_GAMES, ...CASINO_GAME_DRAFTS] as const;
export type CasinoGameDefinition = (typeof CASINO_GAMES)[number];
export type CasinoGameId = CasinoGameDefinition["id"];
