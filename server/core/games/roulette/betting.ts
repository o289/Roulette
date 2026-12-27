import { PRACTICE_CHIP_LIMIT } from "../../../../shared/games/roulette/modes/practice.ts";
import { MATCH_CHIP_LIMIT } from "../../../../shared/games/roulette/chip-limits.ts";
import { requiredStake } from "../../../../shared/games/roulette/public-room-state.ts";
import type { RoomCommand } from "../../../../shared/protocol.ts";
import type { ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import { chooseLiarPlan } from "../../game-modes/bluff/npc-strategy.ts";
import { createNpcDirector } from "../../game-modes/deathmatch/npc-director.ts";
import { chooseNpcPlan, type NpcWager } from "../../game-modes/deathmatch/npc-strategy.ts";
import {
  closeBetting,
  exchangeChips,
  fundStake,
  participants,
  updateStake,
} from "../../game-modes/deathmatch/rules.ts";
import { canClosePracticeBets, confirmPracticeBet } from "../../game-modes/practice/rules.ts";
import { getServerGameModeRules } from "../../game-modes/registry.ts";
import type { CancelTimer } from "../../ports/scheduler.ts";
import { applyBetCommand } from "../../room/bets.ts";
import type { RoomContext, Seat } from "./context.ts";

/** BETの受付と締め切り、NPCの賭け。 */
export function createBetting(context: RoomContext) {
  const { state, seats, now, random, npcRandom, publishState, rouletteVariant } = context;
  let cancelDeadline: CancelTimer | undefined;
  const connectedOwners = () =>
    [...seats.values()].filter((seat) => seat.send).map((seat) => seat.owner);

  const director = createNpcDirector({
    now,
    random: npcRandom,
    after: (delay, run) => context.driver()?.after(delay, run) ?? (() => {}),
    read: () => {
      if (
        context.isDeleted() ||
        !context.driver() ||
        state.round.phase !== "open" ||
        !state.deathmatch ||
        !state.npcs
      )
        return;
      return {
        id: state.round.id,
        match: state.deathmatch,
        roster: state.npcs,
        bets: state.ledger.bets,
        variant: rouletteVariant(),
      };
    },
    plan: (input, seed, budget = 42, hasTime = () => true) => {
      const mode = state.room?.settings.mode;
      const bluff = state.bluff;
      if (mode === "bluff" && bluff?.liar === input.owner && bluff.spin) {
        if (!hasTime()) return;
        return chooseLiarPlan(input, bluff.spin.pocket, bluff.history, seed);
      }
      const choose = mode ? getServerGameModeRules(mode).chooseNpcPlan : chooseNpcPlan;
      return choose(input, seed, budget, hasTime);
    },
    place: placeNpcBets,
    confirm: (owner) => confirmMatchBet(owner),
  });

  function canMatchBet(owner: ChipOwner) {
    const match = state.deathmatch;
    const player = match?.players[owner];
    return !context.isDeleted() &&
      state.round.phase === "open" &&
      match &&
      match.endsAt !== null &&
      now() < match.endsAt &&
      player &&
      !player.confirmed &&
      !player.eliminated
      ? match
      : undefined;
  }

  function placeNpcBets(owner: ChipOwner, wagers: readonly NpcWager[], replace: boolean) {
    const match = canMatchBet(owner);
    if (!state.npcs?.[owner] || !match) return false;
    let ledger = state.ledger;
    // 消すBETがある時だけ「置き直し」になる。最初のBETは数えない。
    const revising = replace && ledger.bets.some((chip) => chip.owner === owner);
    if (replace) {
      while (ledger.bets.some((chip) => chip.owner === owner)) {
        const undone = applyBetCommand(ledger, owner, { type: "undo" });
        if (undone === ledger) return false;
        ledger = undone;
      }
    }
    const variant = rouletteVariant();
    for (const { betId, amount } of wagers) {
      const funded = fundStake(ledger, owner, amount);
      if (!funded) return false;
      const placed = applyBetCommand(
        funded.ledger,
        owner,
        { type: "place", betId, values: funded.values },
        false,
        variant,
      );
      if (placed === funded.ledger) return false;
      ledger = placed;
    }
    if (!canMatchBet(owner)) return false;
    state.ledger = ledger;
    if (revising && state.bluff) state.bluff.edits[owner] = (state.bluff.edits[owner] ?? 0) + 1;
    state.deathmatch = updateStake(match, ledger, owner);
    publishState();
    return true;
  }

  function confirmMatchBet(owner: ChipOwner, sender?: Seat) {
    const match = canMatchBet(owner);
    if (!match || match.players[owner]!.stake < requiredStake(match, owner)) return false;
    state.deathmatch = updateStake(match, state.ledger, owner, true);
    if (
      !participants(state.deathmatch).every(
        ([, player]) => player.eliminated || player.confirmed,
      ) ||
      !closeMatchBetting(sender)
    )
      publishState(sender, sender && "confirmBet");
    return true;
  }

  function closePracticeBetting(sender?: Seat) {
    const { practice } = state;
    if (
      !practice ||
      !context.driver() ||
      !canClosePracticeBets(practice, connectedOwners(), state.round.phase, seats.size)
    )
      return false;
    state.round = { id: state.round.id, phase: "closed" };
    publishState(sender, sender && "confirmBet");
    context.driver()?.playRound(state.round.id);
    return true;
  }

  function scheduleDeadline() {
    cancelDeadline?.();
    const deadline = state.deathmatch?.endsAt;
    if (context.isDeleted() || deadline == null || state.round.phase !== "open") return;
    const { id } = state.round;
    cancelDeadline = context
      .driver()
      ?.after(Math.max(0, deadline - now()), () => expireBetting(id));
  }

  function closeMatchBetting(sender?: Seat) {
    if (
      context.isDeleted() ||
      !state.deathmatch ||
      state.round.phase !== "open" ||
      !context.driver()
    )
      return false;
    const closed = closeBetting(state.deathmatch, state.ledger, random, rouletteVariant());
    if (!closed) return false;
    state.ledger = closed.ledger;
    state.deathmatch = closed.match;
    state.round = { id: state.round.id, phase: "closed" };
    cancelDeadline?.();
    publishState(sender, sender && "confirmBet");
    context.driver()?.playRound(state.round.id);
    return true;
  }

  function expireBetting(roundId: number) {
    if (
      context.isDeleted() ||
      state.round.id !== roundId ||
      state.round.phase !== "open" ||
      state.deathmatch?.endsAt == null
    )
      return;
    if (now() >= state.deathmatch.endsAt) closeMatchBetting();
    else scheduleDeadline();
  }

  /** BETの操作を受け付ける。拒否する場合は false。 */
  function handleBet(seat: Seat, command: RoomCommand) {
    if (state.round.phase !== "open") return false;
    if (state.deathmatch) {
      if (state.deathmatch.endsAt !== null && now() >= state.deathmatch.endsAt) {
        expireBetting(state.round.id);
        return false;
      }
      if (!canMatchBet(seat.owner)) return false;
      if (command.type === "confirmBet") {
        return confirmMatchBet(seat.owner, seat);
      }
    }
    if (state.practice) {
      if (state.practice.confirmed.includes(seat.owner)) return false;
      if (command.type === "confirmBet") {
        const practice = confirmPracticeBet(state.practice, seat.owner);
        if (!practice) return false;
        state.practice = practice;
        if (!closePracticeBetting(seat)) publishState(seat, command.type);
        return true;
      }
    }
    const chipLimit = state.practice ? PRACTICE_CHIP_LIMIT : MATCH_CHIP_LIMIT;
    if (
      command.type === "place" &&
      state.ledger.bets.filter((chip) => chip.owner === seat.owner).length + command.values.length >
        chipLimit
    ) {
      seat.send?.({ type: "error", code: "chip_limit" });
      return true;
    }
    let next = state.ledger;
    if (command.type === "exchange" && state.deathmatch) {
      next = exchangeChips(next, seat.owner, command.from, command.to, command.count);
    } else if (command.type === "place" || command.type === "undo") {
      next = applyBetCommand(
        next,
        seat.owner,
        command.type === "place" ? command : { type: "undo" },
        Boolean(state.practice),
        rouletteVariant(),
      );
    }
    if (next === state.ledger) return false;

    state.ledger = next;
    if (state.bluff && command.type === "undo")
      state.bluff.edits[seat.owner] = (state.bluff.edits[seat.owner] ?? 0) + 1;
    if (state.deathmatch) state.deathmatch = updateStake(state.deathmatch, next, seat.owner);
    publishState(seat, command.type);
    return true;
  }

  return {
    placeNpcBets,
    confirmMatchBet,
    closePracticeBetting,
    scheduleDeadline,
    closeMatchBetting,
    expireBetting,
    handleBet,
    syncNpcs: () => director.sync(),
    stopNpcs: () => director.stop(),
    /** 予約した締め切りを取り消す。 */
    stopDeadline: () => cancelDeadline?.(),
  };
}
