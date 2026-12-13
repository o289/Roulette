import { requiredStake } from '../../../../shared/public-room-state.ts';
import { chooseNpcPlan, type NpcDecision } from '../deathmatch/npc-strategy.ts';

export function chooseJewelRacePlan(input: NpcDecision, random: () => number, limit: number, hasTime: () => boolean) {
  const { jewels, standings } = input.match.competition!;
  const player = input.match.players[input.owner]!;
  const { count, target } = jewels!;
  const remaining = target - count;
  const lead = standings[0]?.assets ?? player.assets;
  const gap = Math.max(0, lead - player.assets) / Math.max(lead, 1);
  const urgency = 1 / Math.max(remaining, 1);
  return chooseNpcPlan(input, random, limit, hasTime, {
    minimum: requiredStake(input.match, input.owner),
    survivalThreshold: 1,
    shareAdjustment: (gap - .18) * urgency * (input.personality === 'cautious' ? .32 : .65),
    rankWeight: .55 + urgency * (input.personality === 'strategic' ? 3 : 2),
    jewelPreference: input.personality === 'gambler' ? .38 + .32 * urgency
      : input.personality === 'aggressive' ? .12 + .22 * gap * urgency : 0,
  });
}
