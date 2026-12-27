import type { NpcRoster } from "../../../../shared/games/common/npc.ts";
import type { RouletteVariant } from "../../../../shared/games/common/roulette.ts";
import { layoutBetChips } from "../../../../shared/games/common/board/board-chip-layout.ts";
import { getBoardBet } from "../../../../shared/games/common/board/board-model.ts";
import type { PlacedBetChip } from "../../../../shared/games/common/state/board-bets.ts";
import { CHIP_THICKNESS_M } from "../../../../shared/games/common/state/chip-model.ts";
import type { createChipVisualFactory } from "../../common/scene/chip-scene.ts";
import { ChipSettlementMotion } from "../../common/scene/chip-settlement-motion.ts";
import { TABLE_ANCHORS, TABLE_SIZE } from "../../common/scene/table-model.ts";

const MAX_MOVING_COINS = 15;
const MAX_MOVING_GROUPS = 3;

export class NpcBetMotion {
  readonly motion: ChipSettlementMotion;
  private roundId?: number;
  private bets: readonly PlacedBetChip[] = [];
  private flights = new Set<readonly string[]>();
  private disposed = false;

  constructor(
    factory: ReturnType<typeof createChipVisualFactory>,
    private boardY: () => number,
    private setBoard: (bets: readonly PlacedBetChip[], hidden?: ReadonlySet<string>) => void,
    private variant?: RouletteVariant,
  ) {
    this.motion = new ChipSettlementMotion(factory);
  }

  setBets(bets: readonly PlacedBetChip[], round?: { id: number; roster: NpcRoster }) {
    const previous = this.bets;
    this.bets = bets;
    if (!round || this.roundId !== round.id) {
      this.clear();
      this.roundId = round?.id;
      this.renderBoard();
      return;
    }
    const nextIds = new Set(bets.map(({ id }) => id));
    if ([...this.flights].some((ids) => ids.some((id) => !nextIds.has(id)))) this.clear();
    const previousIds = new Set(previous.map(({ id }) => id));
    const targets = new Set(
      bets
        .filter(({ id, owner }) => round.roster[owner] && !previousIds.has(id))
        .map(({ betId }) => betId),
    );
    let budget = MAX_MOVING_COINS - [...this.flights].reduce((count, ids) => count + ids.length, 0);
    for (const betId of targets) {
      if (!budget || this.flights.size >= MAX_MOVING_GROUPS) break;
      const bet = getBoardBet(betId, this.variant);
      if (!bet) continue;
      const y = this.boardY();
      const { x, z } = TABLE_ANCHORS.board;
      for (const stack of layoutBetChips(
        bet,
        bets.filter((chip) => chip.betId === betId),
      ).stacks) {
        if (!budget || this.flights.size >= MAX_MOVING_GROUPS) break;
        const newCoins = stack.chips
          .filter(({ id, owner }) => round.roster[owner] && !previousIds.has(id))
          .slice(-budget);
        if (!newCoins.length) continue;
        const ids = newCoins.map(({ id }) => id);
        const landing = y + stack.chips.findIndex(({ id }) => id === ids[0]) * CHIP_THICKNESS_M;
        this.flights.add(ids);
        budget -= ids.length;
        void this.motion
          .fly({
            chips: newCoins,
            from: { x: TABLE_SIZE.width / 2 - 0.09, y: y + 0.02, z: 0.16 },
            to: { x: x + stack.x, y: landing, z: z + stack.z },
            duration: 510,
            lift: 0.072,
            clearance: y + 0.04,
          })
          .finally(() => {
            if (!this.disposed && this.flights.delete(ids)) this.renderBoard();
          });
      }
    }
    this.renderBoard();
  }

  clear() {
    this.flights.clear();
    this.motion.cancel();
  }

  dispose() {
    this.disposed = true;
    this.flights.clear();
    this.bets = [];
    this.motion.dispose();
  }

  private renderBoard() {
    const hidden = this.flights.size ? new Set([...this.flights].flat()) : undefined;
    this.setBoard(this.bets, hidden);
  }
}
