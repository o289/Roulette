import type { NpcPersonality, NpcRoster } from "../../../../../../shared/games/common/npc.ts";
import type { DeathmatchState } from "../../../../../../shared/games/roulette/public-room-state.ts";
import type { RouletteVariant } from "../../../../../../shared/games/common/roulette.ts";
import type { PlacedBetChip } from "../../../../../../shared/games/common/state/board-bets.ts";
import type { ChipOwner } from "../../../../../../shared/games/common/state/chip-model.ts";
import type { CancelTimer, Scheduler } from "../../../../ports/scheduler.ts";
import { aggregateNpcBets, chooseNpcPlan, type NpcWager } from "./npc-strategy.ts";

const timing = {
  cautious: { first: 1050, gap: 540, wait: 2900, revisions: 1, margin: 0.54 },
  balanced: { first: 2100, gap: 760, wait: 5300, revisions: 2, margin: 0.36 },
  aggressive: { first: 2900, gap: 820, wait: 6200, revisions: 2, margin: 0.28 },
  gambler: { first: 3400, gap: 540, wait: 1900, revisions: 0, margin: 0.66 },
  strategic: { first: 4800, gap: 680, wait: 6900, revisions: 3, margin: 0.24 },
} as const;

type Round = {
  id: number;
  match: DeathmatchState;
  roster: NpcRoster;
  bets: readonly PlacedBetChip[];
  variant: RouletteVariant;
};
type Task = {
  owner: ChipOwner;
  personality: NpcPersonality;
  due: number;
  nextReview: number;
  signature?: string;
  committed: boolean;
  final: boolean;
  remaining: readonly NpcWager[];
  revisions: number;
  done: boolean;
};

export function createNpcDirector(options: {
  now: () => number;
  random: () => number;
  after: Scheduler["after"];
  read: () => Round | undefined;
  plan?: typeof chooseNpcPlan;
  place: (owner: ChipOwner, wagers: readonly NpcWager[], replace: boolean) => boolean;
  confirm: (owner: ChipOwner) => boolean;
}) {
  const { now, random, after, read, place, confirm, plan = chooseNpcPlan } = options;
  let id: number | undefined;
  let tasks: Task[] = [];
  let pending: { task: Task; due: number; cancel: CancelTimer } | undefined;
  let fast = false;
  let busy = false;
  let thinkMs = 0;

  function stop() {
    pending?.cancel();
    pending = undefined;
    id = undefined;
    tasks = [];
    fast = false;
  }

  function sync() {
    if (busy) return;
    const round = read();
    if (!round || round.match.endsAt === null || round.match.endsAt <= now()) {
      stop();
      return;
    }
    const { match, roster } = round;
    const accelerated = Object.entries(match.players).every(
      ([owner, player]) => roster[owner as ChipOwner] || player.eliminated || player.confirmed,
    );
    const time = now();
    if (id !== round.id) {
      stop();
      id = round.id;
      tasks = (Object.entries(roster) as [ChipOwner, NonNullable<NpcRoster[ChipOwner]>][]).flatMap(
        ([owner, npc]) =>
          npc.personality
            ? [
                {
                  owner,
                  personality: npc.personality,
                  due: time + timing[npc.personality].first + random() * 900,
                  nextReview: time,
                  remaining: [],
                  revisions: 0,
                  committed: false,
                  final: false,
                  done: false,
                },
              ]
            : [],
      );
    }
    if (accelerated && !fast) {
      fast = true;
      tasks.forEach((task, index) => {
        task.due = Math.min(task.due, time + 120 + index * 140);
      });
    }
    const task = tasks
      .filter(({ owner, done }) => {
        const player = match.players[owner];
        return !done && player && !player.eliminated && !player.confirmed;
      })
      .sort((a, b) => a.due - b.due)[0];
    if (!task || task.due >= round.match.endsAt) {
      pending?.cancel();
      pending = undefined;
      return;
    }
    if (pending?.task === task && pending.due === task.due) return;
    pending?.cancel();
    const scheduledId = id;
    const cancel = after(Math.max(0, task.due - time), () => {
      pending = undefined;
      const latest = read();
      if (
        !latest ||
        latest.id !== scheduledId ||
        latest.match.endsAt === null ||
        latest.match.endsAt <= now()
      ) {
        sync();
        return;
      }
      const player = latest.match.players[task.owner];
      if (player && !player.eliminated && !player.confirmed) {
        busy = true;
        try {
          act(task, latest);
        } catch {
          task.done = true;
        } finally {
          busy = false;
        }
      }
      sync();
    });
    pending = { task, due: task.due, cancel };
  }

  function act(task: Task, round: Round) {
    const { owner, personality } = task;
    const policy = timing[personality];
    const time = now();
    const left = round.match.endsAt! - time;
    const quick = fast || left < 1750;
    const signature = JSON.stringify(
      Object.entries(round.match.players)
        .filter(([seat]) => seat !== owner)
        .map(([seat, player]) => [seat, player.confirmed, player.eliminated, player.stake]),
    );
    const placements = JSON.stringify(
      [...aggregateNpcBets(round.bets)].filter(([seat]) => seat !== owner),
    );
    const signal = signature + placements + (left < 5000 ? "late" : "");
    const review =
      !task.committed ||
      (fast && !task.final && left > 650) ||
      (!quick &&
        !task.remaining.length &&
        task.revisions < policy.revisions &&
        time >= task.nextReview &&
        (signal !== task.signature || time >= task.nextReview + 1700));
    if (review) {
      const start = performance.now();
      const result = plan(
        { ...round, owner, personality, now: time },
        random,
        thinkMs > 12 ? 18 : 42,
        () => performance.now() - start < 30,
      );
      thinkMs = performance.now() - start;
      if (!result) {
        task.done = true;
        return;
      }
      const change = !result.current || result.best.score > result.current.score + policy.margin;
      if (task.committed) task.revisions++;
      if (fast) task.final = true;
      task.signature = signal;
      task.nextReview = now() + Math.max(1250, policy.wait / 2, thinkMs * 120);
      if (change) {
        const [first, ...rest] = result.best.wagers;
        const immediate = quick || personality === "gambler";
        if (!place(owner, immediate ? result.best.wagers : [first], true)) {
          task.done = true;
          return;
        }
        task.remaining = immediate ? [] : rest;
        if (!task.committed) task.due = time + policy.wait + random() * 650;
      }
      task.committed = true;
    } else if (task.remaining.length) {
      const [first, ...rest] = task.remaining;
      if (!place(owner, quick ? task.remaining : [first], false)) {
        task.done = true;
        return;
      }
      task.remaining = quick ? [] : rest;
    }
    if (task.remaining.length) {
      task.due = time + (quick ? 100 : policy.gap + random() * 190);
      return;
    }
    if (
      quick ||
      task.revisions >= policy.revisions ||
      (!review && time >= task.nextReview + 1700)
    ) {
      task.done = true;
      if (quick && review && left > 450) {
        task.done = false;
        task.due = time + 380;
        return;
      }
      confirm(owner);
      return;
    }
    task.due = Math.min(
      round.match.endsAt! - 120,
      Math.max(time + 1100, task.due, task.nextReview),
    );
  }

  return { sync, stop };
}
