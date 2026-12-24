import type { EnteredRoom } from "../network/room-client.ts";
import { RouletteGame, type RouletteGameProps, type WaitingTableProps } from "./roulette-game.tsx";
import { useRoomSession } from "./use-room-session.ts";

export type { WaitingTableProps };

/** 全ゲーム共通の枠。部屋へつなぎ、ゲームの画面を描く。 */
export function IntegratedTableDemo({
  entry,
  onLeave,
  ...props
}: RouletteGameProps & { entry?: EnteredRoom; onLeave?: () => void } = {}) {
  const session = useRoomSession({ entry, onLeave });
  return <RouletteGame {...props} session={session} />;
}
