import assert from 'node:assert/strict';
import test from 'node:test';
import { AMERICAN_ORDER, JEWELRY_ORDER, JEWEL_POCKETS, pocketOrder, type RouletteVariant } from '../../shared/roulette.ts';
import { DEATHMATCH } from '../../shared/game-modes/deathmatch.ts';
import { PRACTICE } from '../../shared/game-modes/practice.ts';
import { compatibleAutoBetTargets, JEWELRY_VARIANT_RULES } from '../../shared/game-modes/roulette-rules.ts';
import { getBoardBet, hitTestBoard, jewelCellRect, numberCellRect, boardBets } from '../../src/game/board/board-model.ts';
import { addBetBatch, undoBetChip } from '../../src/game/state/board-bets.ts';
import { planSettlement } from '../../src/game/state/roulette-settlement.ts';
import { DEFAULT_GAME_SETTINGS, readGameSettings } from '../../shared/game-modes/settings.ts';

const variant: RouletteVariant = 'jewelry';

test('Jewelry wheel is a unique 44-pocket American variant with six named gems', () => {
  const order = pocketOrder(variant);
  assert.equal(order.length, 44);
  assert.equal(new Set(order).size, 44);
  assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: 44 }, (_, i) => i));
  assert.deepEqual(order.filter((number) => number < 38), AMERICAN_ORDER);
  assert.equal(order.indexOf(37), 22);
  assert.deepEqual(JEWEL_POCKETS.map(({ wheelIndex }) => wheelIndex), [4, 11, 18, 26, 33, 40]);
  const jewelGaps = JEWEL_POCKETS.map(({ wheelIndex }, index, jewels) => {
    const next = jewels[(index + 1) % jewels.length]!.wheelIndex;
    return (next - wheelIndex + order.length) % order.length;
  });
  assert.deepEqual(jewelGaps, [7, 7, 8, 7, 7, 8]);
  assert.deepEqual(JEWEL_POCKETS.map(({ name }) => name), ['Ruby', 'Sapphire', 'Emerald', 'Amethyst', 'Topaz', 'Onyx']);
  assert.equal(JEWELRY_VARIANT_RULES.straightMultiplier, 53);
});

test('six independent jewel straight bets occupy the matching number columns', () => {
  const order = JEWELRY_ORDER;
  const bets = boardBets(variant).filter(({ numbers }) => numbers.some((number) => number >= 38));
  assert.equal(bets.length, 6);
  for (const [index, jewel] of JEWEL_POCKETS.entries()) {
    const bet = getBoardBet(`straight:${jewel.id}`, variant);
    assert.ok(bet);
    const gemRect = jewelCellRect(jewel.after)!;
    const numberRect = numberCellRect(jewel.after)!;
    assert.equal(bet.multiplier, 53);
    assert.equal(gemRect.x, numberRect.x);
    assert.equal(gemRect.width, numberRect.width);
    assert.equal(bet.label, jewel.name);
    assert.equal(hitTestBoard({ x: gemRect.x + gemRect.width / 2, y: gemRect.y + gemRect.height / 2 }, variant)?.id, bet.id);
    assert.equal(index, ['Ruby', 'Sapphire', 'Emerald', 'Amethyst', 'Topaz', 'Onyx'].indexOf(jewel.name));
    assert.equal(order[jewel.wheelIndex], jewel.id);
  }
});

test('each player can use only one Jewelry bet category until all their bets are undone', () => {
  const ordinary = addBetBatch([], { playerId: 'red', betId: 'straight:12', batchId: 'regular', denominations: [1] }, true, variant);
  assert.equal(ordinary.length, 1);
  assert.equal(addBetBatch(ordinary, { playerId: 'red', betId: 'straight:38', batchId: 'mixed', denominations: [1] }, true, variant), ordinary);
  const otherPlayer = addBetBatch(ordinary, { playerId: 'black', betId: 'straight:38', batchId: 'other', denominations: [1] }, true, variant);
  assert.equal(otherPlayer.length, 2);
  const undone = undoBetChip(ordinary, 'red');
  assert.equal(undone.length, 0);
  assert.equal(addBetBatch(undone, { playerId: 'red', betId: 'straight:38', batchId: 'jewel', denominations: [1] }, true, variant).length, 1);
  const restricted = compatibleAutoBetTargets(boardBets(variant), ordinary, variant);
  assert.ok(restricted.length > 1);
  assert.ok(restricted.every(({ id }) => !id.startsWith('straight:38') && !id.startsWith('straight:39')
    && !id.startsWith('straight:40') && !id.startsWith('straight:41') && !id.startsWith('straight:42') && !id.startsWith('straight:43')));
});

test('only the matching jewel pays 53x plus the separately returned stake', () => {
  for (const jewel of JEWEL_POCKETS) {
    const stake = [{ id: `chip-${jewel.id}`, owner: 'red' as const, betId: `straight:${jewel.id}`, amount: 1 as const }];
    const hit = planSettlement(stake, jewel.id, variant);
    assert.equal(hit.winning[0]?.total, 53);
    assert.equal(hit.winning[0]?.players[0]?.payout.reduce((sum, coin) => sum + coin.amount, 0), 53);
    for (const other of JEWEL_POCKETS.filter((candidate) => candidate.id !== jewel.id)) {
      const miss = planSettlement(stake, other.id, variant);
      assert.equal(miss.winning.length, 0);
      assert.equal(miss.losing.length, 1);
    }
  }
});

test('practice and deathmatch allow Jewelry without changing their legacy default settings', () => {
  assert.ok(PRACTICE.rouletteVariants.includes(variant));
  assert.ok(DEATHMATCH.rouletteVariants.includes(variant));
  assert.equal(DEFAULT_GAME_SETTINGS.variant, undefined);
  const parsed = readGameSettings({ ...DEFAULT_GAME_SETTINGS, variant });
  assert.equal(parsed?.variant, variant);
});
