import { createBluffFlow } from "./bluff-flow.ts";
import type { RoomContext } from "./context.ts";
import { createMatchFlow } from "./match-flow.ts";

export type { Accepted, RoomContext, RoundDriver, Seat } from "./context.ts";

/** ROULETTEの進行の入口。 */
export function createRouletteProgress(
  context: RoomContext,
  pending: { scheduleDeadline(): void },
) {
  const bluff = createBluffFlow(context, {
    advance: (action) => flow.advance(action),
    awaitingPlaybackCount: () => flow.awaitingPlayback.size,
    scheduleDeadline: pending.scheduleDeadline,
  });
  const flow = createMatchFlow(context, {
    scheduleDeadline: pending.scheduleDeadline,
    prepareBluffRound: bluff.prepareBluffRound,
    startDiscussion: bluff.startDiscussion,
    bluffFunds: bluff.bluffFunds,
  });
  return { ...bluff, ...flow };
}
