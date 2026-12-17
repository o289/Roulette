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
  readonly placement: {
    readonly side: 'left' | 'right';
    readonly order: 0 | 1 | 2;
  };
};

export const CASINO_GAMES = [
  { id: 'roulette', name: 'ROULETTE', enterable: true, placement: { side: 'left', order: 0 } },
  { id: 'splender-roulette', name: 'SPLENDER ROULETTE', enterable: false, placement: { side: 'left', order: 1 } },
  { id: 'craps', name: 'CRAPS', enterable: false, placement: { side: 'left', order: 2 } },
  { id: 'blackjack', name: 'BLACKJACK', enterable: false, placement: { side: 'right', order: 0 } },
  { id: 'baccarat', name: 'BACCARAT', enterable: false, placement: { side: 'right', order: 1 } },
  { id: 'poker', name: 'POKER', enterable: false, placement: { side: 'right', order: 2 } },
] as const satisfies readonly CasinoGameDefinition[];

export function casinoGame(id: CasinoGameId): CasinoGameDefinition {
  return CASINO_GAMES.find((game) => game.id === id)!;
}
