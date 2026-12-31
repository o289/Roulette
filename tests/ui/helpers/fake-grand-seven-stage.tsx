import { useEffect } from "react";
import type { GrandSevenStage as Stage } from "../../../src/games/grand-seven/presentation/grand-seven-stage.tsx";

type Props = Parameters<typeof Stage>[0];

/**
 * テストが、3Dの部品へ渡った値を読み、準備の失敗を起こすための場所。
 * `holdReady` を true にすると、準備の完了を知らせない(テストが `props.onReady` を呼ぶ)。
 */
export const stage = { props: null as Props | null, holdReady: false };

/** GRAND SEVEN の3Dの代わり。表示されると、席の位置と準備の完了を知らせる。 */
export function GrandSevenStage(props: Props) {
  stage.props = props;
  useEffect(() => {
    const seats = ["red", "blue", "green", "black", "gold", "purple", "dealer"] as const;
    stage.props!.onSeatAnchors(
      Object.fromEntries(seats.map((seat, index) => [seat, { x: index / 8, y: 0.5 }])),
    );
    if (!stage.holdReady) stage.props!.onReady();
  }, []);
  return null;
}
