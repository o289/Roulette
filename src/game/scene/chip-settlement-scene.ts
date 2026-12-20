import * as THREE from "three";
import type { PlacedBetChip } from "../state/board-bets.ts";
import {
  chipsByPlayer,
  layoutBetChips,
  type StraightPayoutLayout,
} from "../board/board-chip-layout.ts";
import type { RouletteVariant } from "../../../shared/roulette.ts";
import { getBoardBet, type RouletteBet } from "../board/board-model.ts";
import { boardAnchorToLocal } from "../board/board-world.ts";
import {
  CHIP_DIAMETER_M,
  CHIP_THICKNESS_M,
  type ChipDenomination,
  type ChipOwner,
  type ChipRecord,
} from "../state/chip-model.ts";
import type { createChipVisualFactory, StackSpec } from "./chip-scene.ts";
import { ChipSettlementMotion, type CoinPoint } from "./chip-settlement-motion.ts";
import bounds from "./dealer-tray-layout.json" with { type: "json" };
import {
  DealerStock,
  DEALER_OWNERS,
  DEALER_STOCK_LIMITS,
  DEALER_VALUES,
  type DirectPayout,
  type SettlementPlan,
  type LosingBet,
  type SettlementCoin,
  type WinningBet,
} from "../state/roulette-settlement.ts";
import { PLAYER_CHIP_EXIT_Z } from "./selected-chip-layout.ts";
import { TABLE_ANCHORS, TABLE_SIZE } from "./table-model.ts";

import { groupPayouts, locateStraightPayout } from "./settlement-layout.ts";

export type SettlementStage =
  | "place-dolly"
  | "collect"
  | "pay-outside"
  | "pay-inside"
  | "remove-dolly"
  | "return"
  | "tidy";

const TIMING = {
  pickupGap: 75,
  collect: 425,
  sort: 235,
  return: 610,
  ordinary: 325,
  strong: 480,
  grand: 740,
  following: 215,
  maxFollowingWaves: 4,
  stackShift: 265,
};
const BASIC_LIFT = 0.045;
const GRAND_LIFT = 0.13;
const RADIUS = CHIP_DIAMETER_M / 2;
const UPRIGHT = -Math.PI / 2;
const slotWidth = (bounds.width - 2 * bounds.border - bounds.labelWidth) / bounds.columns;
const slotDepth = (bounds.depth - 2 * bounds.border) / bounds.rows;
const firstSlotX = bounds.centerX - bounds.width / 2 + bounds.border + bounds.labelWidth;
const record = (coin: SettlementCoin): ChipRecord => ({
  id: coin.id,
  owner: coin.owner,
  denomination: coin.amount,
  location: coin.betId,
});

function dealerSlot(owner: ChipOwner, amount: ChipDenomination): CoinPoint {
  return {
    x: firstSlotX + (DEALER_OWNERS.indexOf(owner) + 0.5) * slotWidth,
    y: bounds.floorY + RADIUS,
    z:
      bounds.centerZ -
      bounds.depth / 2 +
      bounds.border +
      (DEALER_VALUES.indexOf(amount) + 0.5) * slotDepth,
  };
}

function rowEdge(slot: CoinPoint, index: number) {
  return { ...slot, x: slot.x + (index - DEALER_STOCK_LIMITS.visibleMax / 2) * CHIP_THICKNESS_M };
}

type Factory = ReturnType<typeof createChipVisualFactory>;
type Hosts = {
  boardY: () => number;
  updateBoard: (
    chips: readonly PlacedBetChip[],
    hidden?: ReadonlySet<string>,
    payout?: StraightPayoutLayout,
  ) => void;
  placeDolly: (
    at: CoinPoint,
    clearance: number,
    onCoin: boolean,
    audio: AudioContext | null,
  ) => Promise<void>;
  removeDolly: (clearance: number) => Promise<void>;
  resetDolly: () => void;
  stage: (value: SettlementStage) => void;
};

export class ChipSettlementScene {
  private stock = new DealerStock();
  private stockDirty = false;
  private readonly dealer: THREE.Group;
  private readonly motion: ChipSettlementMotion;
  private live: readonly PlacedBetChip[] = [];
  private straightPayout?: StraightPayoutLayout;
  private dollyTop = 0;
  private parkedIds?: ReadonlySet<string>;
  private readonly incoming = new Map<string, number>();
  private running = false;
  private disposed = false;
  private signal?: AbortSignal;

  private get interrupted() {
    return this.disposed || this.signal?.aborted;
  }

  constructor(
    private factory: Factory,
    private hosts: Hosts,
    scene: THREE.Scene,
    private readonly variant?: RouletteVariant,
  ) {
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

  async run(
    chips: readonly PlacedBetChip[],
    { winning, losing, directPayouts }: SettlementPlan,
    number: number,
    context: AudioContext | null,
    isolatedStock = false,
    signal?: AbortSignal,
  ) {
    if (this.running || this.disposed || signal?.aborted) return false;
    this.signal = signal;
    const cancel = () => {
      this.motion.cancel();
      this.hosts.resetDolly();
    };
    signal?.addEventListener("abort", cancel, { once: true });
    const previousStock = this.stock;
    this.stock = isolatedStock ? new DealerStock() : previousStock.copy();
    if (isolatedStock) this.updateStock();
    let committed = false;
    this.running = true;
    this.live = chips;
    this.incoming.clear();
    this.motion.useAudio(context);
    try {
      const winner = getBoardBet(`straight:${number}`, this.variant);
      if (!winner) throw new Error("Invalid dolly pocket");
      const stack = this.currentStacks(winner)[0];
      const spot = stack ?? boardAnchorToLocal(winner.anchor);
      const at = {
        x: TABLE_ANCHORS.board.x + spot.x,
        y: stack ? this.hosts.boardY() + stack.chips.length * CHIP_THICKNESS_M : TABLE_SIZE.feltY,
        z: TABLE_ANCHORS.board.z + spot.z,
      };
      this.hosts.stage("place-dolly");
      await this.hosts.placeDolly(at, this.stepClearance(), Boolean(stack), context);
      this.dollyTop = at.y + 0.084;
      if (losing.length && !this.interrupted) {
        this.hosts.stage("collect");
        const gap = Math.min(TIMING.pickupGap, 800 / losing.length);
        await Promise.all(losing.map((group, index) => this.collect(group, index * gap)));
      }
      if (this.interrupted) return false;
      if (winning.some(({ bet }) => bet.id === winner.id)) {
        this.straightPayout = locateStraightPayout(winner, winning);
      }
      const { outside, inside } = groupPayouts(winning);
      await this.distribute(outside, "pay-outside");
      await this.distribute(inside, "pay-inside");
      if (this.interrupted) return false;
      this.hosts.stage("remove-dolly");
      await this.hosts.removeDolly(this.stepClearance());
      this.dollyTop = 0;
      if (winning.length && !this.interrupted) {
        this.hosts.stage("return");
        await this.returnToPlayers(winning);
      }
      if (this.interrupted) return false;
      if (directPayouts?.length) {
        this.hosts.stage("return");
        await this.payRecipients(directPayouts);
      }
      if (this.interrupted) return false;
      this.hosts.stage("tidy");
      this.setBoard([]);
      this.stock.tidy();
      this.updateStock();
      committed = true;
      return true;
    } finally {
      this.hosts.resetDolly();
      signal?.removeEventListener("abort", cancel);
      this.signal = undefined;
      this.running = false;
      this.parkedIds = undefined;
      this.straightPayout = undefined;
      this.dollyTop = 0;
      if (isolatedStock || !committed) this.stock = previousStock;
      if (!this.disposed && (isolatedStock || !committed)) this.updateStock();
    }
  }

  dispose() {
    this.disposed = true;
    this.motion.dispose();
    this.factory.releaseLayout(this.dealer);
    this.live = [];
    this.incoming.clear();
  }

  private setBoard(chips: readonly PlacedBetChip[]) {
    this.live = chips;
    this.hosts.updateBoard(chips, this.parkedIds, this.straightPayout);
  }

  private updateStock() {
    const slots: StackSpec[] = [];
    for (const owner of DEALER_OWNERS)
      for (const denomination of DEALER_VALUES) {
        const at = dealerSlot(owner, denomination);
        const count = this.stock.visibleCount(owner, denomination);
        slots.push({
          x: rowEdge(at, count / 2).x,
          z: at.z,
          uprightY: at.y,
          chips: Array.from({ length: count }, (_, i) => ({
            id: `dealer:${owner}:${denomination}:${i}`,
            owner,
            denomination,
            location: "dealer",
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
    return Math.max(this.dollyTop, this.hosts.boardY() + tallest * CHIP_THICKNESS_M);
  }

  private stackPoint(stack: StackSpec, fromIndex = 0): CoinPoint {
    return {
      x: TABLE_ANCHORS.board.x + stack.x,
      y: this.hosts.boardY() + fromIndex * CHIP_THICKNESS_M,
      z: TABLE_ANCHORS.board.z + stack.z,
    };
  }

  private currentStacks(bet: RouletteBet) {
    const stacks = layoutBetChips(
      bet,
      this.live.filter((chip) => chip.betId === bet.id),
      this.straightPayout,
    ).stacks;
    return this.parkedIds
      ? stacks.map((stack) => ({
          ...stack,
          chips: stack.chips.filter((coin) => !this.parkedIds?.has(coin.id)),
        }))
      : stacks;
  }

  private async collect(group: LosingBet, delay: number) {
    if (delay) await this.motion.wait(delay);
    if (this.interrupted) return;
    const stacks = this.currentStacks(group.bet);
    const denominations = new Map(group.coins.map((coin) => [coin.id, coin.amount]));
    this.setBoard(this.live.filter((coin) => coin.betId !== group.bet.id));
    const clearance = this.stepClearance();
    await Promise.all(
      stacks.map(async (stack) => {
        const from = this.stackPoint(stack);
        const records = stack.chips.map((chip) => ({
          ...chip,
          denomination: denominations.get(chip.id),
        }));
        const midpoint = { x: from.x, y: 0.021, z: bounds.centerZ + bounds.depth / 2 + 0.024 };
        await this.motion.fly({
          chips: records,
          from,
          to: midpoint,
          duration: TIMING.collect,
          slide: true,
          lift: 0.012,
          clearance,
        });
        if (this.interrupted) return;
        const batches: { coins: ChipRecord[]; index: number }[] = [];
        for (const [index, coin] of records.entries()) {
          const tail = batches.at(-1);
          if (
            tail?.coins[0].owner === coin.owner &&
            tail.coins[0].denomination === coin.denomination
          )
            tail.coins.push(coin);
          else batches.push({ coins: [coin], index });
        }
        await Promise.all(
          batches.reverse().map(async ({ coins, index }, order) => {
            if (order) await this.motion.wait(order * Math.min(56, 400 / batches.length));
            if (this.interrupted) return;
            const { owner, denomination } = coins[0];
            const value = denomination ?? 1;
            const key = `${owner}:${value}`;
            const reserved = this.incoming.get(key) ?? 0;
            this.incoming.set(key, reserved + coins.length);
            const slot = dealerSlot(owner, value);
            const target = rowEdge(slot, this.stock.visibleCount(owner, value) + reserved);
            const room = (slot.x + slotWidth / 2 - 0.008 - target.x) / CHIP_THICKNESS_M;
            const stowUpright = coins.length <= room;
            await this.motion.fly({
              chips: coins,
              from: { ...midpoint, y: midpoint.y + index * CHIP_THICKNESS_M },
              to: stowUpright ? target : { ...slot, y: slot.y + RADIUS },
              duration: TIMING.sort,
              lift: 0.018,
              clearance: 0.038,
              toAngle: stowUpright ? UPRIGHT : 0,
            });
            if (this.interrupted) return;
            this.incoming.set(key, (this.incoming.get(key) ?? 0) - coins.length);
            this.stock.add(owner, value, coins.length);
            this.stockDirty = true;
          }),
        );
      }),
    );
  }

  private async distribute(groups: readonly WinningBet[], stage: "pay-outside" | "pay-inside") {
    if (!groups.length || this.interrupted) return;
    this.hosts.stage(stage);
    for (const group of groups) {
      if (this.interrupted) return;
      await this.pay(group);
    }
  }

  private async pay(group: WinningBet) {
    for (const { owner, stake, payout } of group.players) {
      if (this.interrupted) return;
      const stack = this.currentStacks(group.bet).find((item) =>
        item.chips.some((coin) => coin.owner === owner),
      );
      if (!stack) throw new Error("Missing winning stack");
      const separate = this.straightPayout?.betId === group.bet.id;
      const upper = separate
        ? []
        : stack.chips.slice(stack.chips.findIndex((coin) => coin.owner === owner) + stake.length);
      const from = this.stackPoint(stack, stack.chips.length - upper.length);
      const park = { ...from, x: from.x + 0.065, y: this.stepClearance() + BASIC_LIFT };
      let parked: THREE.Group | undefined;
      try {
        if (upper.length) {
          // 上段のコインを動かして精算用の場所を空ける間も、ボード配置を保つ。
          this.parkedIds = new Set(upper.map((coin) => coin.id));
          this.setBoard(this.live);
          await this.motion.fly({
            chips: upper,
            from,
            to: park,
            duration: TIMING.stackShift,
            lift: 0.012,
            clearance: park.y,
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
            await this.payWave(
              group.bet,
              owner,
              value,
              batch.slice(0, 1),
              featured === 1000 ? TIMING.grand : TIMING.strong,
              featured,
            );
            remaining = batch.slice(1);
          }
          const waveSize = Math.ceil(remaining.length / TIMING.maxFollowingWaves);
          for (let offset = 0; offset < remaining.length && !this.interrupted; offset += waveSize) {
            await this.payWave(
              group.bet,
              owner,
              value,
              remaining.slice(offset, offset + waveSize),
              featured ? TIMING.following : TIMING.ordinary,
            );
          }
        }
      } finally {
        if (parked) this.factory.releaseLayout(parked);
      }
      if (upper.length && !this.interrupted) {
        await this.motion.fly({
          chips: upper,
          from: park,
          to: { ...from, y: from.y + payout.length * CHIP_THICKNESS_M },
          duration: TIMING.stackShift,
          lift: 0.012,
          clearance: park.y,
        });
        this.parkedIds = undefined;
        if (!this.interrupted) this.setBoard(this.live);
      }
    }
  }

  private async payWave(
    bet: RouletteBet,
    owner: ChipOwner,
    value: ChipDenomination,
    wave: readonly SettlementCoin[],
    duration: number,
    tier?: 100 | 1000,
  ) {
    const stacks = this.currentStacks(bet);
    const separate = this.straightPayout?.betId === bet.id;
    const stack = separate
      ? stacks[1]
      : stacks.find((item) => item.chips.some((coin) => coin.owner === owner));
    const slot = dealerSlot(owner, value);
    this.stock.take(owner, value, wave.length);
    this.updateStock();
    if (!stack) {
      if (!separate) throw new Error("Missing winning stack");
      // 極端に混み合ったボードでは、台帳のコインを保ったまま精算用の山だけ省略できる。
      this.setBoard([...this.live, ...wave]);
      return;
    }
    const exposed = rowEdge(slot, this.stock.visibleCount(owner, value));
    const room = (slot.x + slotWidth / 2 - 0.008 - exposed.x) / CHIP_THICKNESS_M;
    const upright = wave.length <= room;
    await this.motion.fly({
      chips: wave.map(record),
      from: upright ? exposed : { ...slot, y: slot.y + RADIUS },
      to: this.stackPoint(stack, stack.chips.length),
      duration,
      lift: tier === 1000 ? GRAND_LIFT : BASIC_LIFT,
      clearance: this.stepClearance(),
      fromAngle: upright ? UPRIGHT : 0,
      tier,
    });
    if (!this.interrupted) this.setBoard([...this.live, ...wave]);
  }

  private async payRecipients(receipts: readonly DirectPayout[]) {
    for (const { owner, values } of receipts) {
      for (const denomination of DEALER_VALUES) {
        if (this.interrupted) return;
        const count = values.filter((value) => value === denomination).length;
        if (!count) continue;
        const slot = dealerSlot(owner, denomination);
        this.stock.take(owner, denomination, count);
        this.updateStock();
        await this.motion.fly({
          chips: Array.from({ length: count }, (_, index) => ({
            id: `direct:${owner}:${denomination}:${index}`,
            owner,
            denomination,
            location: "dealer",
          })),
          from: { ...slot, y: slot.y + RADIUS },
          to: { x: slot.x, y: TABLE_SIZE.feltY, z: PLAYER_CHIP_EXIT_Z },
          duration: TIMING.return,
          lift: BASIC_LIFT,
          clearance: this.stepClearance(),
        });
      }
    }
  }

  private async returnToPlayers(winning: readonly WinningBet[]) {
    const byPosition = new Map(winning.map(({ bet }) => [bet.id, bet]));
    for (const [owner, coins] of chipsByPlayer(this.live)) {
      if (this.interrupted) return;
      const bets = new Set(coins.map((coin) => coin.betId));
      const moving: StackSpec[] = [];
      for (const betId of bets) {
        const bet = byPosition.get(betId);
        if (!bet) continue;
        for (const stack of this.currentStacks(bet)) {
          const first = stack.chips.findIndex((chip) => chip.owner === owner);
          if (first < 0) continue;
          const at = this.stackPoint(stack, first);
          moving.push({
            x: at.x,
            z: at.z,
            baseY: first * CHIP_THICKNESS_M,
            chips: stack.chips.filter((chip) => chip.owner === owner),
          });
        }
      }
      const clearance = this.stepClearance();
      this.setBoard(this.live.filter((coin) => coin.owner !== owner));
      if (!moving.length) continue;
      const distance = PLAYER_CHIP_EXIT_Z - Math.min(...moving.map((stack) => stack.z));
      await this.motion.returnStacks(
        moving,
        this.hosts.boardY(),
        distance,
        clearance,
        TIMING.return,
      );
    }
  }
}
