export type CasinoGameId =
  | 'roulette'
  | 'splender-roulette'
  | 'craps'
  | 'blackjack'
  | 'baccarat'
  | 'poker';

export type CasinoGameDefinition = {
  readonly id: CasinoGameId;
  readonly name: string;
  readonly enterable: boolean;
  readonly summary: string;
  readonly playerCount: string;
  readonly basicRules: string;
  readonly placement: {
    readonly side: 'left' | 'right';
    readonly order: 0 | 1 | 2;
    readonly center: readonly [number, number, number];
    readonly sign: readonly [number, number, number];
    readonly entryView: {
      readonly position: readonly [number, number, number];
      readonly lookAt: readonly [number, number, number];
    };
  };
};

export const CASINO_FLOOR_WAYPOINTS = [
  { index: 0, name: '地点1', position: [0, 1.62, 7.5], lookAt: [0, 0.48, 1.5] },
  { index: 1, name: '地点2', position: [0, 1.62, 1.5], lookAt: [0, 0.48, -4.5] },
  { index: 2, name: '地点3', position: [0, 1.62, -4.5], lookAt: [0, 0.48, -10.5] },
] as const;

export const CASINO_GAMES = [
  { id: 'roulette', name: 'ROULETTE', enterable: true, summary: '本格的なルーレットを楽しめるメインテーブルです。', playerCount: '2〜6人', basicRules: '好きな数字や色にチップを置き、ボールが止まった結果に賭けます。', placement: { side: 'left', order: 0, center: [-6.35, 0, 6], sign: [-3.9, 1.62, 5.45], entryView: { position: [-2.25, 1.62, 7.5], lookAt: [-3.9, 1.45, 5.45] } } },
  { id: 'splender-roulette', name: 'SPLENDER ROULETTE', enterable: false, summary: '宝石をテーマにした新しいルーレットエリアです。', playerCount: '未定', basicRules: '詳細はゲーム公開時に案内します。', placement: { side: 'left', order: 1, center: [-6.35, 0, 0], sign: [-3.9, 1.62, -.55], entryView: { position: [-2.25, 1.62, 1.5], lookAt: [-3.9, 1.45, -.55] } } },
  { id: 'craps', name: 'CRAPS', enterable: false, summary: 'ダイスゲーム専用のテーブルエリアです。', playerCount: '未定', basicRules: '詳細はゲーム公開時に案内します。', placement: { side: 'left', order: 2, center: [-6.35, 0, -6], sign: [-3.9, 1.62, -6.55], entryView: { position: [-2.25, 1.62, -4.5], lookAt: [-3.9, 1.45, -6.55] } } },
  { id: 'blackjack', name: 'BLACKJACK', enterable: false, summary: 'カードテーブルが並ぶブラックジャックエリアです。', playerCount: '未定', basicRules: '詳細はゲーム公開時に案内します。', placement: { side: 'right', order: 0, center: [6.35, 0, 6], sign: [3.9, 1.62, 6.95], entryView: { position: [2.25, 1.62, 7.5], lookAt: [3.9, 1.45, 6.95] } } },
  { id: 'baccarat', name: 'BACCARAT', enterable: false, summary: '落ち着いた色調のバカラ専用エリアです。', playerCount: '未定', basicRules: '詳細はゲーム公開時に案内します。', placement: { side: 'right', order: 1, center: [6.35, 0, 0], sign: [3.9, 1.62, .95], entryView: { position: [2.25, 1.62, 1.5], lookAt: [3.9, 1.45, .95] } } },
  { id: 'poker', name: 'POKER', enterable: false, summary: 'ポーカーテーブルが並ぶプライベートエリアです。', playerCount: '未定', basicRules: '詳細はゲーム公開時に案内します。', placement: { side: 'right', order: 2, center: [6.35, 0, -6], sign: [3.9, 1.62, -5.05], entryView: { position: [2.25, 1.62, -4.5], lookAt: [3.9, 1.45, -5.05] } } },
] as const satisfies readonly CasinoGameDefinition[];

export function casinoGame(id: CasinoGameId): CasinoGameDefinition {
  return CASINO_GAMES.find((game) => game.id === id)!;
}
