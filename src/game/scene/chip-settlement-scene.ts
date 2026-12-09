import * as THREE from 'three';
import type { PlacedBetChip } from '../state/board-bets.ts';
import { layoutBetChips } from '../board/board-chip-layout.ts';
import type { RouletteBet } from '../board/board-model.ts';
import { CHIP_DENOMINATIONS, CHIP_DIAMETER_M, CHIP_THICKNESS_M, type ChipDenomination, type ChipOwner, type ChipRecord } from '../state/chip-model.ts';
import type { createChipVisualFactory, StackSpec } from './chip-scene.ts';
import { ChipSettlementMotion, type CoinPoint } from './chip-settlement-motion.ts';
import bounds from './dealer-tray-layout.json' with { type: 'json' };
import {
  DealerStock, DEALER_OWNERS, DEALER_STOCK_LIMITS, DEALER_VALUES, type SettlementPlan,
  type LosingBet, type SettlementCoin, type WinningBet,
} from '../state/roulette-settlement.ts';
import { TABLE_ANCHORS, TABLE_SIZE, TRAY_SURFACE_Y } from './table-model.ts';

export type SettlementStage = 'collect' | 'pay' | 'return';

const TIMING = {
  highlight: 180, pickupGap: 75, collect: 425, sort: 235, returnGap: 95, return: 610,
  ordinary: 325, strong: 480, grand: 740, following: 215, maxFollowingWaves: 4, stackShift: 265,
};
const BASIC_LIFT = .045;
const GRAND_LIFT = .13;
const RADIUS = CHIP_DIAMETER_M / 2;
const UPRIGHT = -Math.PI / 2;
const slotWidth = (bounds.width - 2 * bounds.border - bounds.labelWidth) / bounds.columns;
const slotDepth = (bounds.depth - 2 * bounds.border) / bounds.rows;
const firstSlotX = bounds.centerX - bounds.width / 2 + bounds.border + bounds.labelWidth;
const record = (coin: SettlementCoin): ChipRecord => ({
  id: coin.id, owner: coin.owner, denomination: coin.amount, location: coin.betId,
});

function dealerSlot(owner: ChipOwner, amount: ChipDenomination): CoinPoint {
  return {
    x: firstSlotX + (DEALER_OWNERS.indexOf(owner) + .5) * slotWidth,
    y: bounds.floorY + RADIUS,
    z: bounds.centerZ - bounds.depth / 2 + bounds.border + (DEALER_VALUES.indexOf(amount) + .5) * slotDepth,
  };
}

function rowEdge(slot: CoinPoint, index: number) {
  return { ...slot, x: slot.x + (index - DEALER_STOCK_LIMITS.visibleMax / 2) * CHIP_THICKNESS_M };
}

type Factory = ReturnType<typeof createChipVisualFactory>;
type Arrival = { point: CoinPoint; count: number; arrive: () => void };
type Hosts = {
  boardY: () => number;
  updateBoard: (chips: readonly PlacedBetChip[], hidden?: ReadonlySet<string>) => void;
  highlight: (bets: readonly RouletteBet[]) => void;
  visibleReceiver: (owner: ChipOwner) => boolean;
  reserveReturn: (owner: ChipOwner, value: ChipDenomination, remaining: number) => Arrival | null;
  stage: (value: SettlementStage) => void;
};

export class ChipSettlementScene {
  private stock = new DealerStock();
  private stockDirty = false;
  private readonly dealer: THREE.Group;
  private readonly motion: ChipSettlementMotion;
  private live: readonly PlacedBetChip[] = [];
  private parkedIds?: ReadonlySet<string>;
  private readonly incoming = new Map<string, number>();
  private readonly returnLanes = new Map<ChipDenomination, Promise<void>>();
  private running = false;
  private disposed = false;
  private signal?: AbortSignal;

  private get interrupted() { return this.disposed || this.signal?.aborted; }

  constructor(private factory: Factory, private hosts: Hosts, scene: THREE.Scene) {
    this.dealer = factory.createLayout([]);
    this.motion = new ChipSettlementMotion(factory);
    scene.add(this.dealer, this.motion.root);
    this.updateStock();
  }

  update(now: number) {
    this.motion.update(now);
    if (this.stockDirty) {
      this.stockDirty = false;
      this.updateStock();
    }
  }

  async run(chips: readonly PlacedBetChip[], { winning, losing }: SettlementPlan, context: AudioContext | null, demonstration = false, signal?: AbortSignal) {
    if (this.running || this.disposed || signal?.aborted) return false;
    this.signal = signal;
    const cancel = () => this.motion.cancel();
    signal?.addEventListener('abort', cancel, { once: true });
    const previousStock = this.stock;
    this.stock = demonstration ? new DealerStock() : previousStock.copy();
    if (demonstration) this.updateStock();
    let committed = false;
    this.running = true;
    this.live = chips;
    this.incoming.clear();
    this.returnLanes.clear();
    this.motion.useAudio(context);
    this.hosts.highlight(winning.map((group) => group.bet));
    try {
      if (chips.length) await this.motion.wait(TIMING.highlight);
      if (losing.length && !this.interrupted) {
        this.hosts.stage('collect');
        const gap = Math.min(TIMING.pickupGap, 800 / losing.length);
        await Promise.all(losing.map((group, index) => this.collect(group, index * gap)));
      }
      if (winning.length && !this.interrupted) {
        this.hosts.stage('pay');
        for (const group of winning) {
          if (this.interrupted) return false;
          await this.pay(group);
        }
        if (this.interrupted) return false;
        this.hosts.stage('return');
        const gap = Math.min(TIMING.returnGap, 800 / winning.length);
        const entries = winning.flatMap((group, betIndex) => [...group.players].reverse().map(
          (player, playerIndex) => ({ bet: group.bet, player, delay: betIndex * gap + playerIndex * 135 }),
        ));
        await Promise.all(entries.map(({ bet, player, delay }) => this.sendToPlayer(bet, player.owner, [...player.stake,...player.payout], delay)));
      }
      if (this.interrupted) return false;
      this.setBoard([]);
      this.stock.tidy();
      this.updateStock();
      committed = true;
      return true;
    } finally {
      signal?.removeEventListener('abort', cancel);
      this.signal = undefined;
      this.running = false;
      this.parkedIds = undefined;
      this.returnLanes.clear();
      if (demonstration || !committed) this.stock = previousStock;
      if (!this.interrupted) {
        this.hosts.highlight([]);
        if (demonstration || !committed) this.updateStock();
      }
    }
  }

  dispose() {
    this.disposed = true;
    this.motion.dispose();
    this.factory.releaseLayout(this.dealer);
    this.live = [];
    this.incoming.clear();
    this.returnLanes.clear();
  }

  private setBoard(chips: readonly PlacedBetChip[]) {
    this.live = chips;
    this.hosts.updateBoard(chips, this.parkedIds);
  }

  private updateStock() {
    const slots: StackSpec[] = [];
    for (const owner of DEALER_OWNERS) for (const denomination of DEALER_VALUES) {
      const at = dealerSlot(owner, denomination);
      const count = this.stock.visibleCount(owner, denomination);
      slots.push({
        x: rowEdge(at, count / 2).x, z: at.z, uprightY: at.y,
        chips: Array.from({ length: count }, (_, i) => ({
          id: `dealer:${owner}:${denomination}:${i}`, owner, denomination, location: 'dealer',
        })),
      });
    }
    this.factory.replaceLayout(this.dealer, slots);
  }

  private stepClearance() {
    const counts = new Map<string, number>();
    let tallest = 0;
    for (const chip of this.live) {
      const count = (counts.get(chip.betId) ?? 0) + 1;
      tallest = Math.max(tallest, count);
      counts.set(chip.betId, count);
    }
    return this.hosts.boardY() + tallest * CHIP_THICKNESS_M;
  }

  private stackPoint(stack: StackSpec, fromIndex = 0): CoinPoint {
    return {
      x: TABLE_ANCHORS.board.x + stack.x,
      y: this.hosts.boardY() + fromIndex * CHIP_THICKNESS_M,
      z: TABLE_ANCHORS.board.z + stack.z,
    };
  }

  private currentStacks(bet: RouletteBet) {
    const stacks = layoutBetChips(bet, this.live.filter((chip) => chip.betId === bet.id)).stacks;
    return this.parkedIds
      ? stacks.map((stack) => ({ ...stack, chips: stack.chips.filter((coin) => !this.parkedIds?.has(coin.id)) }))
      : stacks;
  }

  private async collect(group: LosingBet, delay: number) {
    if (delay) await this.motion.wait(delay);
    if (this.interrupted) return;
    const stacks = this.currentStacks(group.bet);
    const denominations = new Map(group.coins.map((coin) => [coin.id,coin.amount]));
    this.setBoard(this.live.filter((coin) => coin.betId !== group.bet.id));
    const clearance = this.stepClearance();
    await Promise.all(stacks.map(async (stack) => {
      const from = this.stackPoint(stack);
      const records = stack.chips.map((chip) => ({ ...chip, denomination: denominations.get(chip.id) }));
      const midpoint = { x: from.x, y: .021, z: bounds.centerZ + bounds.depth / 2 + .024 };
      await this.motion.fly({
        chips: records, from, to: midpoint, duration: TIMING.collect,
        slide: true, lift: .012, clearance,
      });
      if (this.interrupted) return;
      const batches: { coins: ChipRecord[]; index: number }[] = [];
      for (const [index, coin] of records.entries()) {
        const tail = batches.at(-1);
        if (tail?.coins[0].owner === coin.owner && tail.coins[0].denomination === coin.denomination) tail.coins.push(coin);
        else batches.push({ coins: [coin], index });
      }
      await Promise.all(batches.reverse().map(async ({ coins, index }, order) => {
        if (order) await this.motion.wait(order * Math.min(56, 400 / batches.length));
        if (this.interrupted) return;
        const { owner, denomination } = coins[0];
        const value = denomination ?? 1;
        const key = `${owner}:${value}`;
        const reserved = this.incoming.get(key) ?? 0;
        this.incoming.set(key, reserved + coins.length);
        const slot = dealerSlot(owner, value);
        const target = rowEdge(slot, this.stock.visibleCount(owner, value) + reserved);
        const room = (slot.x + slotWidth / 2 - .008 - target.x) / CHIP_THICKNESS_M;
        const stowUpright = coins.length <= room;
        await this.motion.fly({
          chips: coins, from: { ...midpoint, y: midpoint.y + index * CHIP_THICKNESS_M },
          to: stowUpright ? target : { ...slot, y: slot.y + RADIUS },
          duration: TIMING.sort, lift: .018, clearance: .038, toAngle: stowUpright ? UPRIGHT : 0,
        });
        if (this.interrupted) return;
        this.incoming.set(key, (this.incoming.get(key) ?? 0) - coins.length);
        this.stock.add(owner, value, coins.length);
        this.stockDirty = true;
      }));
    }));
  }

  private async pay(group: WinningBet) {
    for (const { owner, stake, payout } of group.players) {
      if (this.interrupted) return;
      const stack = this.currentStacks(group.bet).find((item) => item.chips.some((coin) => coin.owner === owner));
      if (!stack) throw new Error('Missing winning stack');
      const upper = stack.chips.slice(stack.chips.findIndex((coin) => coin.owner === owner) + stake.length);
      const from = this.stackPoint(stack, stack.chips.length - upper.length);
      const park = { ...from, x: from.x + .065, y: this.stepClearance() + BASIC_LIFT };
      let parked: THREE.Group | undefined;
      try {
        if (upper.length) {
          // Keep the board layout intact while the upper coins make room for this payout.
          this.parkedIds = new Set(upper.map((coin) => coin.id));
          this.setBoard(this.live);
          await this.motion.fly({
            chips: upper, from, to: park, duration: TIMING.stackShift, lift: .012, clearance: park.y,
          });
          if (this.interrupted) return;
          parked = this.factory.createStack(upper, park.x, park.z);
          parked.position.y = park.y;
          this.motion.root.add(parked);
        }
        for (const value of DEALER_VALUES) {
          if (this.interrupted) return;
          const batch = payout.filter((coin) => coin.amount === value);
          if (!batch.length) continue;
          const featured = value === 100 || value === 1000 ? value : undefined;
          let remaining = batch;
          if (featured) {
            await this.payWave(group.bet, owner, value, batch.slice(0,1), featured === 1000 ? TIMING.grand : TIMING.strong, featured);
            remaining = batch.slice(1);
          }
          const waveSize = Math.ceil(remaining.length / TIMING.maxFollowingWaves);
          for (let offset = 0; offset < remaining.length && !this.interrupted; offset += waveSize) {
            await this.payWave(group.bet, owner, value, remaining.slice(offset, offset + waveSize), featured ? TIMING.following : TIMING.ordinary);
          }
        }
      } finally {
        if (parked) this.factory.releaseLayout(parked);
      }
      if (upper.length && !this.interrupted) {
        await this.motion.fly({
          chips: upper, from: park, to: { ...from, y: from.y + payout.length * CHIP_THICKNESS_M },
          duration: TIMING.stackShift, lift: .012, clearance: park.y,
        });
        this.parkedIds = undefined;
        if (!this.interrupted) this.setBoard(this.live);
      }
    }
  }

  private async payWave(bet: RouletteBet, owner: ChipOwner, value: ChipDenomination, wave: readonly SettlementCoin[], duration: number, tier?: 100 | 1000) {
    const stack = this.currentStacks(bet).find((item) => item.chips.some((coin) => coin.owner === owner));
    if (!stack) throw new Error('Missing winning stack');
    const slot = dealerSlot(owner, value);
    this.stock.take(owner, value, wave.length);
    this.updateStock();
    const exposed = rowEdge(slot, this.stock.visibleCount(owner, value));
    const room = (slot.x + slotWidth / 2 - .008 - exposed.x) / CHIP_THICKNESS_M;
    const upright = wave.length <= room;
    await this.motion.fly({
      chips: wave.map(record), from: upright ? exposed : { ...slot, y: slot.y + RADIUS },
      to: this.stackPoint(stack, stack.chips.length), duration,
      lift: tier === 1000 ? GRAND_LIFT : BASIC_LIFT, clearance: this.stepClearance(), fromAngle: upright ? UPRIGHT : 0, tier,
    });
    if (!this.interrupted) this.setBoard([...this.live, ...wave]);
  }

  private async sendToPlayer(bet: RouletteBet, owner: ChipOwner, coins: readonly SettlementCoin[], delay: number) {
    if (delay) await this.motion.wait(delay);
    if (this.interrupted) return;
    const stack = this.currentStacks(bet).find((item) => item.chips.some((coin) => coin.owner === owner));
    if (!stack) throw new Error('Missing returned stack');
    const ids = new Set(coins.map((coin) => coin.id));
    const from = this.stackPoint(stack, stack.chips.findIndex((chip) => chip.owner === owner));
    this.setBoard(this.live.filter((coin) => !ids.has(coin.id)));
    const clearance = this.stepClearance();
    const move = (items: readonly SettlementCoin[], to: CoinPoint, offset = 0) => this.motion.fly({
      chips: items.map(record), from: { ...from, y: from.y + offset * CHIP_THICKNESS_M },
      to, duration: TIMING.return, lift: BASIC_LIFT, clearance,
    });
    if (!this.hosts.visibleReceiver(owner)) {
      // Other owners' coins leave the visible table without entering the current player's tray.
      await move(coins, { x: from.x, y: TRAY_SURFACE_Y, z: TABLE_SIZE.depth / 2 + .18 });
      return;
    }
    const batches: Promise<void>[] = [];
    let offset = 0;
    for (const value of CHIP_DENOMINATIONS) {
      const denomination = coins.filter((coin) => coin.amount === value);
      if (!denomination.length) continue;
      const height = offset;
      const previous = this.returnLanes.get(value) ?? Promise.resolve();
      const batch = previous.then(async () => {
        for (let start = 0; start < denomination.length && !this.interrupted;) {
          const landing = this.hosts.reserveReturn(owner, value, denomination.length - start);
          if (!landing) throw new Error('The player tray changed during settlement');
          const end = start + landing.count;
          await move(denomination.slice(start, end), landing.point, height + start);
          if (!this.interrupted) landing.arrive();
          start = end;
        }
      });
      this.returnLanes.set(value, batch);
      batches.push(batch);
      offset += denomination.length;
    }
    await Promise.all(batches);
  }
}
