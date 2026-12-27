import {
  isOutsideBet,
  layoutBetChips,
  type StraightPayoutLayout,
} from "../../../../shared/games/common/board/board-chip-layout.ts";
import {
  BOARD_METERS,
  type RouletteBet,
} from "../../../../shared/games/common/board/board-model.ts";
import { boardAnchorToLocal } from "../../../../shared/games/common/board/board-world.ts";
import { CHIP_DIAMETER_M } from "../../../../shared/games/common/state/chip-model.ts";
import type { WinningBet } from "../../../../shared/games/common/state/roulette-settlement.ts";

export function groupPayouts(winning: readonly WinningBet[]) {
  const outside: WinningBet[] = [];
  const inside: WinningBet[] = [];
  for (const group of winning) (isOutsideBet(group.bet) ? outside : inside).push(group);
  const byPayout = (a: WinningBet, b: WinningBet) =>
    a.total - b.total || a.bet.id.localeCompare(b.bet.id);
  return { outside: outside.sort(byPayout), inside: inside.sort(byPayout) };
}

export function locateStraightPayout(
  bet: RouletteBet,
  winning: readonly WinningBet[],
): StraightPayoutLayout {
  const center = boardAnchorToLocal(bet.anchor);
  const occupied = winning.flatMap(
    (group) =>
      layoutBetChips(
        group.bet,
        group.players.flatMap((player) => player.stake),
      ).stacks,
  );
  const pitch = CHIP_DIAMETER_M + 0.005;
  const radius = pitch / 2;
  const fits = (x: number, z: number) =>
    Math.abs(x) <= BOARD_METERS.width / 2 - radius &&
    Math.abs(z) <= BOARD_METERS.height / 2 - radius &&
    occupied.every((stack) => Math.hypot(stack.x - x, stack.z - z) >= pitch - 1e-9);
  for (let ring = 1; ring <= 4; ring++) {
    for (let step = 0; step < 16; step++) {
      const angle = (step * Math.PI) / 8;
      const x = center.x + ring * pitch * Math.cos(angle);
      const z = center.z + ring * pitch * Math.sin(angle);
      if (fits(x, z)) return { betId: bet.id, at: { x, z } };
    }
  }
  // 混雑時は最も近い空き場所を選び、マーカーと全BETを読みやすく保つ。
  let nearest: { x: number; z: number } | null = null;
  let distance = Infinity;
  for (
    let x = -BOARD_METERS.width / 2 + radius;
    x <= BOARD_METERS.width / 2 - radius;
    x += pitch / 2
  ) {
    for (
      let z = -BOARD_METERS.height / 2 + radius;
      z <= BOARD_METERS.height / 2 - radius;
      z += pitch / 2
    ) {
      const candidate = Math.hypot(x - center.x, z - center.z);
      if (candidate >= distance || !fits(x, z)) continue;
      nearest = { x, z };
      distance = candidate;
    }
  }
  return { betId: bet.id, at: nearest };
}
