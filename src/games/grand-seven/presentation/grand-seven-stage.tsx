import { useEffect, useEffectEvent, type ReactNode } from "react";
import type { GrandSevenSeat } from "../../../../shared/games/grand-seven/events.ts";
import type { GrandSevenPublicState } from "../../../../shared/games/grand-seven/protocol.ts";

/** 表示領域に対する割合 0〜1。 */
export type GrandSevenSeatAnchors = Partial<Record<GrandSevenSeat, { x: number; y: number }>>;

/** GRAND SEVEN の画面と3Dの境目。今は何も描かず、準備ができたことだけを知らせる。 */
export function GrandSevenStage(props: {
  state: GrandSevenPublicState;
  onSeatAnchors(anchors: GrandSevenSeatAnchors): void;
  onReady(): void;
  onFailure(): void;
}): ReactNode {
  const ready = useEffectEvent(() => props.onReady());
  useEffect(() => ready(), []);
  return null;
}
