import { GAME_MODES, type GameModeDefinition } from "./games/roulette/settings.ts";

export type CasinoFloorGameDefinition = {
  readonly id: string;
  readonly name: string;
  /** 選べるモード。モードのないゲームは空の配列。 */
  readonly modes: readonly GameModeDefinition[];
  readonly enterable: boolean;
  readonly summary: string;
  readonly playerCount: string;
  readonly basicRules: string;
  /** 2Dの地図の上の、卓の中心の位置。左上からの割合(%)。 */
  readonly placement: { readonly left: number; readonly top: number };
};

export const CASINO_FLOOR_GAMES = [
  {
    id: "roulette",
    name: "ROULETTE",
    modes: GAME_MODES,
    enterable: true,
    summary: "本格的なルーレットを楽しめるメインテーブルです。",
    playerCount: "2〜6人",
    basicRules: "好きな数字や色にチップを置き、ボールが止まった結果に賭けます。",
    placement: { left: 36, top: 49 },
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
    placement: { left: 50, top: 64 },
  },
  {
    id: "craps",
    name: "CRAPS",
    modes: [],
    enterable: false,
    summary: "ダイスゲーム専用のテーブルエリアです。",
    playerCount: "未定",
    basicRules: "詳細はゲーム公開時に案内します。",
    placement: { left: 50, top: 34 },
  },
  {
    id: "blackjack",
    name: "BLACKJACK",
    modes: [],
    enterable: false,
    summary: "カードテーブルが並ぶブラックジャックエリアです。",
    playerCount: "未定",
    basicRules: "詳細はゲーム公開時に案内します。",
    placement: { left: 64, top: 49 },
  },
  {
    id: "baccarat",
    name: "BACCARAT",
    modes: [],
    enterable: false,
    summary: "落ち着いた色調のバカラ専用エリアです。",
    playerCount: "未定",
    basicRules: "詳細はゲーム公開時に案内します。",
    placement: { left: 35, top: 79 },
  },
  {
    id: "poker",
    name: "POKER",
    modes: [],
    enterable: false,
    summary: "ポーカーテーブルが並ぶプライベートエリアです。",
    playerCount: "未定",
    basicRules: "詳細はゲーム公開時に案内します。",
    placement: { left: 65, top: 79 },
  },
] as const satisfies readonly CasinoFloorGameDefinition[];

export type CasinoFloorGameId = (typeof CASINO_FLOOR_GAMES)[number]["id"];

/** 入れるゲームのID。画面とサーバーの両方の登録表に、必ず書く。 */
export type EnterableGameId = Extract<
  (typeof CASINO_FLOOR_GAMES)[number],
  { readonly enterable: true }
>["id"];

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
