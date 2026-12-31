export type CasinoFloorGameDefinition = {
  readonly id: string;
  readonly name: string;
  readonly enterable: boolean;
  readonly summary: string;
  readonly playerCount: string;
  readonly basicRules: string;
  /** 2Dの地図の上の、卓の中心の位置。左上からの割合(%)。 */
  readonly placement: { readonly left: number; readonly top: number };
  /** 専用の部屋の接続先の区分。指定がなければゲームID。 */
  readonly roomPath?: string;
};

export const CASINO_FLOOR_GAMES = [
  {
    id: "roulette",
    name: "ROULETTE",
    enterable: true,
    summary: "本格的なルーレットを楽しめるメインテーブルです。",
    playerCount: "2〜6人",
    basicRules: "好きな数字や色にチップを置き、ボールが止まった結果に賭けます。",
    placement: { left: 36.154, top: 40.121 },
  },
  {
    id: "splender-roulette",
    roomPath: "splender",
    name: "SPLENDER ROULETTE",
    enterable: true,
    summary: "宝石を集めてカードと貴族を獲得する専用テーブルです。",
    playerCount: "2〜6人",
    basicRules:
      "共通ルームの参加者で対戦します。ルーレットBETの後に宝石とカードを集め、目標点を目指します。",
    placement: { left: 36.154, top: 65.333 },
  },
  {
    id: "craps",
    name: "CRAPS",
    enterable: false,
    summary: "ダイスゲーム専用のテーブルエリアです。",
    playerCount: "未定",
    basicRules: "詳細はゲーム公開時に案内します。",
    placement: { left: 50, top: 27.515 },
  },
  {
    id: "blackjack",
    name: "BLACKJACK",
    enterable: false,
    summary: "カードテーブルが並ぶブラックジャックエリアです。",
    playerCount: "未定",
    basicRules: "詳細はゲーム公開時に案内します。",
    placement: { left: 63.846, top: 40.121 },
  },
  {
    id: "baccarat",
    name: "BACCARAT",
    enterable: false,
    summary: "落ち着いた色調のバカラ専用エリアです。",
    playerCount: "未定",
    basicRules: "詳細はゲーム公開時に案内します。",
    placement: { left: 63.846, top: 65.333 },
  },
  {
    id: "poker",
    name: "POKER",
    enterable: false,
    summary: "ポーカーテーブルが並ぶプライベートエリアです。",
    playerCount: "未定",
    basicRules: "詳細はゲーム公開時に案内します。",
    placement: { left: 77.692, top: 52.727 },
  },
  {
    id: "grand-seven",
    name: "GRAND SEVEN",
    enterable: true,
    summary: "同じ数字を引かないようにカードをめくる、GRAND SEVEN の卓です。",
    playerCount: "2〜6人",
    basicRules:
      "数字カードをめくって倍率を上げ、ディーラーと勝負します。同じ数字を引くとBETを失い、最後にチップが最も多い人の勝ちです。",
    placement: { left: 22.308, top: 52.727 },
  },
] as const satisfies readonly CasinoFloorGameDefinition[];

export type CasinoFloorGameId = (typeof CASINO_FLOOR_GAMES)[number]["id"];

/** 入れるゲームのID。画面とサーバーの登録表は、このIDをすべて持つ。 */
export type EnterableGameId = Extract<
  (typeof CASINO_FLOOR_GAMES)[number],
  { enterable: true }
>["id"];

export function casinoFloorGame(id: CasinoFloorGameId): CasinoFloorGameDefinition {
  return CASINO_FLOOR_GAMES.find((game) => game.id === id)!;
}

/** 専用の部屋の接続先のURLに入る区分。 */
export function casinoRoomPath(gameId: string): string {
  const game: CasinoFloorGameDefinition | undefined = CASINO_FLOOR_GAMES.find(
    ({ id }) => id === gameId,
  );
  return game?.roomPath ?? gameId;
}

type CasinoGameDraft = {
  readonly id: string;
  readonly name: string;
  readonly enterable: false;
  readonly status: "COMING SOON";
};

export const CASINO_GAME_DRAFTS = [
  // scaffold:game-drafts
] as const satisfies readonly CasinoGameDraft[];

export const CASINO_GAMES = [...CASINO_FLOOR_GAMES, ...CASINO_GAME_DRAFTS] as const;
export type CasinoGameDefinition = (typeof CASINO_GAMES)[number];
export type CasinoGameId = CasinoGameDefinition["id"];
