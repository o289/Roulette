/**
 * GRAND SEVEN の専用の部屋を、仮想の時計と固定した乱数の上で動かす道具。
 *
 * テストが部屋の中身に触るのは次だけ。実装が合わせる前提になる。
 * - `newGrandSevenRoom(seed)` が返した checkpoint を、部屋がそのまま使って書き換える。
 * - `checkpoint.match.decks.player` と `.dealer` は、次に引く札が先頭の配列(要素は face か `{ face }`)。
 *   ラウンド開始の出来事(roundStart)の時点で作り終え、まだ1枚も配っていない。
 * - `checkpoint.match.round` と、`match.players[]` の `id`・`balance`・`totalBet` は、書き換えると効く
 *   (順位と NPC のテストだけ)。
 *
 * NPC のテストは、ほかに `npc.ts` の次の export を前提にする。
 * - `decideGrandSeven(公開状態, 公開済みの札の配列, ...)`。部屋は `npc.ts` から読み込んで呼ぶ。
 * - `duplicateChance({ playerCount, held, seen })` と `remainingCards({ playerCount, seen })`。
 */
import assert from "node:assert/strict";
import {
  createGrandSevenRoom,
  newGrandSevenRoom,
} from "../../../server/core/games/grand-seven/room.ts";
import type { NpcPersonality } from "../../../shared/games/common/npc.ts";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import type { GrandSevenFace } from "../../../shared/games/grand-seven/cards.ts";
import type { GrandSevenEvent } from "../../../shared/games/grand-seven/events.ts";
import type {
  GrandSevenCommand,
  GrandSevenPublicPlayer,
  GrandSevenPublicState,
  GrandSevenReply,
} from "../../../shared/games/grand-seven/protocol.ts";
import {
  DEFAULT_GRAND_SEVEN_SETTINGS,
  type GrandSevenSettings,
} from "../../../shared/games/grand-seven/settings.ts";

export const OWNERS = ["red", "blue", "green", "black", "gold", "purple"] as const;

/** ディーラーが2枚の後に2枚引いて、34で止まる並び。 */
export const DEALER_34: GrandSevenFace[] = ["n10", "n09", "n08", "n07"];

/** 要件5〜7の山札の内訳。 */
export function expectedDeck(players: number) {
  const counts: Record<string, number> = { n00: 1, n01: 1 };
  for (let value = 2; value <= 12; value++) counts[`n${String(value).padStart(2, "0")}`] = value;
  if (players >= 4) counts.n13 = 13;
  for (const bonus of ["plus02", "plus04", "plus06", "plus08", "plus10", "times2"])
    counts[bonus] = 1;
  counts.second = players;
  counts.freeze = Math.ceil(players / 2);
  counts.three = 3;
  return counts;
}

export const faceOf = (card: any): GrandSevenFace =>
  typeof card === "string" ? (card as GrandSevenFace) : card.face;

export function countFaces(deck: readonly any[]) {
  const counts: Record<string, number> = {};
  for (const card of deck) counts[faceOf(card)] = (counts[faceOf(card)] ?? 0) + 1;
  return counts;
}

/** 指定した札を、この順で山の上に移す。内訳は変えない。 */
function stackDeck(deck: any[], faces: readonly GrandSevenFace[]) {
  const rest = [...deck];
  const top = faces.map((face) => {
    const index = rest.findIndex((card) => faceOf(card) === face);
    assert.ok(index >= 0, `山札に ${face} が足りない`);
    return rest.splice(index, 1)[0];
  });
  deck.splice(0, deck.length, ...top, ...rest);
}

export function seededRandom(seed = 1) {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(value ^ (value >>> 15), 1 | value);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function fakeClock() {
  const timers = new Map<number, { at: number; run: () => void }>();
  let time = 1_000_000;
  let sequence = 0;
  const earliest = () => [...timers].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
  function next() {
    const entry = earliest();
    if (!entry) return false;
    timers.delete(entry[0]);
    time = Math.max(time, entry[1].at);
    entry[1].run();
    return true;
  }
  return {
    now: () => time,
    after(delay: number, run: () => void) {
      const id = ++sequence;
      timers.set(id, { at: time + delay, run });
      return () => void timers.delete(id);
    },
    every: () => () => {},
    next,
    nextAt: () => earliest()?.[1].at ?? null,
    advanceTo(target: number) {
      while ((earliest()?.[1].at ?? Infinity) <= target) next();
      time = Math.max(time, target);
    },
  };
}

export type Step = {
  seq: number;
  startedAt: number;
  event: any;
  /** この出来事を反映した後の状態。 */
  state: GrandSevenPublicState;
};

export type Seat = {
  replies: GrandSevenReply[];
  receive(value: unknown): void;
  disconnect(): void;
  state(): GrandSevenPublicState;
};

export type Plan = {
  deal: GrandSevenFace;
  draws?: GrandSevenFace[];
  /** cash は確定する。none は自分の番の引き札だけで終わる(バースト、GRAND SEVEN)。 */
  end?: "cash" | "none";
};

type Options = {
  humans?: number;
  npcs?: readonly NpcPersonality[];
  settings?: Partial<GrandSevenSettings>;
  random?: () => number;
};

export function grandSevenSeed({ humans = 2, npcs = [], settings = {} }: Options = {}) {
  return {
    host: "red" as ChipOwner,
    members: OWNERS.slice(0, humans).map((owner) => ({ owner, token: `${owner}-token` })),
    npcs: Object.fromEntries(
      npcs.map((personality, index) => [
        OWNERS[humans + index],
        { number: index + 1, preference: personality, personality },
      ]),
    ),
    settings: { ...DEFAULT_GRAND_SEVEN_SETTINGS, ...settings },
  };
}

/** 共通の部屋から開始した直後の専用卓。人は全員、接続している。 */
export function startTable(options: Options = {}) {
  const clock = fakeClock();
  const random = options.random ?? seededRandom(7);
  const steps: Step[] = [];
  let cursor = 0;
  let saved: { data: any; wake: number | null } | undefined;
  const save = (data: unknown, wake: number | null) => {
    saved = { data: structuredClone(data), wake };
  };
  const checkpoint: any = newGrandSevenRoom(grandSevenSeed(options) as never);
  let room: any = (createGrandSevenRoom as any)(checkpoint, clock, save, random);
  let current: any = checkpoint;
  assert.equal(room.startFromCommon(), true, "試合が始まらない");

  const seats = new Map<ChipOwner, Seat>();

  function record(state: GrandSevenPublicState) {
    const step = state.step;
    if (step && !steps.some((entry) => entry.seq === step.seq))
      steps.push({ ...structuredClone(step), state: structuredClone(state) });
  }

  function open(join: unknown): Seat {
    const replies: GrandSevenReply[] = [];
    const connection = room.connect((reply: GrandSevenReply) => {
      replies.push(structuredClone(reply));
      if (reply.type === "state") record(reply.state);
    });
    const seat: Seat = {
      replies,
      receive: (value) => connection.receive(JSON.stringify(value)),
      disconnect: () => connection.disconnect(),
      state() {
        const message = [...replies].reverse().find((reply) => reply.type === "state");
        assert.ok(message && message.type === "state", "状態が届いていない");
        return message.state;
      },
    };
    seat.receive(join);
    return seat;
  }

  function connect(owner: ChipOwner) {
    const seat = open({ type: "join", name: "参加者", token: `${owner}-token` });
    seats.set(owner, seat);
    return seat;
  }

  const humans = OWNERS.slice(0, options.humans ?? 2);
  for (const owner of humans) connect(owner);

  const host = () => seats.get("red")!;
  const state = () => host().state();
  const player = (owner: ChipOwner, from = state()): GrandSevenPublicPlayer => {
    const found = from.players.find((entry) => entry.id === owner);
    assert.ok(found, `${owner} がいない`);
    return found;
  };

  function run() {
    assert.ok(clock.next(), `次の予約がない(phase=${state().phase})`);
  }

  function until(done: (value: GrandSevenPublicState) => boolean, limit = 3_000) {
    for (let count = 0; !done(state()); count++) {
      assert.ok(count < limit, `条件に届かない(phase=${state().phase})`);
      run();
    }
    return state();
  }

  /** まだ見ていない出来事の中の、次の指定の出来事まで進める。 */
  function nextEvent<Type extends GrandSevenEvent["type"]>(type: Type) {
    for (let count = 0; ; count++) {
      while (cursor < steps.length) {
        const step = steps[cursor++]!;
        if (step.event.type === type) return step;
      }
      assert.ok(count < 3_000, `${type} が起きない`);
      run();
    }
  }

  /** 操作を受け付ける時刻まで進めてから、命令を送る。受け付けられたら true。 */
  function command(owner: ChipOwner, value: GrandSevenCommand) {
    clock.advanceTo(seats.get(owner)!.state().readyAt);
    return sendNow(owner, value);
  }

  /** 時刻を進めずに命令を送る。 */
  function sendNow(owner: ChipOwner, value: GrandSevenCommand) {
    const seat = seats.get(owner)!;
    const { gameId, decision } = seat.state();
    const before = seat.replies.length;
    seat.receive({ type: "command", gameId, decision, command: value });
    return !seat.replies.slice(before).some((reply) => reply.type === "error");
  }

  function ok(owner: ChipOwner, value: GrandSevenCommand) {
    assert.equal(command(owner, value), true, `${owner} の ${value.type} が断られた`);
  }

  /** この人の番になるまで進める。先の番の人は、pass の時だけ確定させる。 */
  function turn(owner: ChipOwner, pass = false) {
    for (let count = 0; ; count++) {
      const value = state();
      if (value.phase === "turn" && value.active === owner) break;
      const active = value.active;
      if (
        value.phase === "turn" &&
        active !== null &&
        active !== "dealer" &&
        seats.has(active) &&
        player(active, value).status === "playing"
      ) {
        assert.ok(pass, `${owner} の前に ${active} の番になった`);
        ok(active, { type: "cashOut" });
        continue;
      }
      assert.ok(count < 3_000, `${owner} の番にならない(phase=${value.phase})`);
      run();
    }
    clock.advanceTo(state().readyAt);
    return seats.get(owner)!.state();
  }

  function draw(owner: ChipOwner, times = 1) {
    for (let count = 0; count < times; count++) {
      turn(owner);
      ok(owner, { type: "draw" });
    }
  }

  /** 5・10・25・100・500・1000の札で、指定の額の未確定BETを積む。 */
  function bet(owner: ChipOwner, amount: number) {
    assert.equal(amount % 5, 0, "5の倍数でない額は積めない");
    for (const value of [1000, 500, 100, 25, 10, 5] as const)
      while (amount >= value) {
        ok(owner, { type: "betChip", value });
        amount -= value;
      }
  }

  const match = () => current.match;

  function stack(player: readonly GrandSevenFace[], dealer: readonly GrandSevenFace[] = DEALER_34) {
    stackDeck(match().decks.player, player);
    stackDeck(match().decks.dealer, dealer);
  }

  /** 行動順に配る1枚ずつと、その後の引き札を並べる。 */
  function deal(
    cards: Partial<Record<ChipOwner, GrandSevenFace>>,
    after: readonly GrandSevenFace[] = [],
    dealer: readonly GrandSevenFace[] = DEALER_34,
  ) {
    const order = state().order;
    stack([...order.map((owner) => cards[owner]!), ...after], dealer);
    return order;
  }

  /** 全員が人の1ラウンドを、決めた札で最後の番まで遊ぶ。清算の出来事を返す。 */
  function playRound(plans: Partial<Record<ChipOwner, Plan>>, dealer = DEALER_34) {
    const order = state().order;
    stack(
      [
        ...order.map((owner) => plans[owner]!.deal),
        ...order.flatMap((owner) => plans[owner]!.draws ?? []),
      ],
      dealer,
    );
    for (const owner of order) {
      const plan = plans[owner]!;
      turn(owner);
      draw(owner, plan.draws?.length ?? 0);
      if (plan.end !== "none") {
        turn(owner);
        ok(owner, { type: "cashOut" });
      }
    }
    return nextEvent("settlement");
  }

  function restart() {
    assert.ok(saved, "保存していない");
    const { data, wake } = saved;
    room.dispose();
    current = structuredClone(data);
    room = (createGrandSevenRoom as any)(current, clock, save, random);
    room.resume();
    seats.clear();
    return { data, wake };
  }

  return {
    clock,
    steps,
    seats,
    humans,
    open,
    connect,
    state,
    player,
    run,
    until,
    nextEvent,
    command,
    sendNow,
    ok,
    turn,
    draw,
    bet,
    match,
    stack,
    deal,
    playRound,
    restart,
    saved: () => saved,
    room: () => room,
    /** 操作せず、時間切れとNPCだけで最後まで進める。 */
    finish: () => until((value) => value.phase === "finished", 20_000),
  };
}

export type Table = ReturnType<typeof startTable>;

export const drawsOf = (steps: readonly Step[], filter: (event: any) => boolean = () => true) =>
  steps.filter(({ event }) => event.type === "draw" && filter(event)).map(({ event }) => event);
