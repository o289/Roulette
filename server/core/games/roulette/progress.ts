import type { RoomContext } from "./context.ts";
import { createBluffFlow } from "./bluff-flow.ts";

export type { Accepted, RoomContext, RoundDriver, Seat } from "./context.ts";

type Pending = Parameters<typeof createBluffFlow>[1];

/** ROULETTEの進行の入口。 */
export function createRouletteProgress(context: RoomContext, pending: Pending) {
  return createBluffFlow(context, pending);
}
