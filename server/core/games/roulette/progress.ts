import { createBetting } from "./betting.ts";
import { createBluffFlow } from "./bluff-flow.ts";
import type { RoomContext } from "./context.ts";
import { createMatchFlow } from "./match-flow.ts";

export type { Accepted, RoomContext, RoundDriver, Seat } from "./context.ts";

/** ROULETTEの進行の入口。 */
export function createRouletteProgress(context: RoomContext) {
  const betting = createBetting(context);
  const bluff = createBluffFlow(context, {
    advance: (action) => flow.advance(action),
    awaitingPlaybackCount: () => flow.awaitingPlayback.size,
    scheduleDeadline: betting.scheduleDeadline,
  });
  const flow = createMatchFlow(context, {
    scheduleDeadline: betting.scheduleDeadline,
    prepareBluffRound: bluff.prepareBluffRound,
    startDiscussion: bluff.startDiscussion,
    bluffFunds: bluff.bluffFunds,
  });
  return { ...betting, ...bluff, ...flow };
}
