import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import type { RouletteViewSnapshot } from "../../../shared/games/roulette/roulette-protocol.ts";
import type { RoomSnapshot } from "../../../shared/protocol.ts";
import type { RouletteVariant } from "../../../shared/games/common/roulette.ts";
import type { RouletteBet } from "../../../shared/games/common/board/board-model.ts";
import { bootScene, nextFloorAttempt } from "../common/scene/scene-boot.ts";
import { watchContextLoss } from "../../game/scene/webgl-support.ts";
import { IntegratedTableScene } from "./scene/integrated-scene.ts";

/**
 * 3D卓の入れ物と状況(準備完了、失敗、中断、指しているマス)を用意する。
 * フロアから入り直した時は、失敗を解除する。
 *
 * 使う部品:
 * - nextFloorAttempt: 新しい入り直しかを、移動の番号で見分ける
 */
export function useTableSceneState(floor: RoomSnapshot["floor"]) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<IntegratedTableScene | null>(null);
  const [hover, setHover] = useState<RouletteBet | null>(null);
  const [floorAttempt, setFloorAttempt] = useState<number>();
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneFailure, setSceneFailure] = useState(false);
  const [sceneRetry, setSceneRetry] = useState(0);
  const [sceneInterrupted, setSceneInterrupted] = useState(false);
  /** 作り直した回数。どの入り直しで数えたかも一緒に覚える。 */
  const sceneRetries = useRef<{ attempt: number | undefined; count: number }>({
    attempt: undefined,
    count: 0,
  });
  // フロアから入り直した時は、失敗を解除する(描く時に直すので、古い失敗の表示は出ない)。
  const attempt = nextFloorAttempt(floorAttempt, floor);
  if (attempt !== null) {
    setFloorAttempt(attempt);
    if (sceneFailure) setSceneRetry((retry) => retry + 1);
    setSceneFailure(false);
  }
  return {
    host,
    scene,
    hover,
    setHover,
    sceneReady,
    setSceneReady,
    sceneFailure,
    setSceneFailure,
    sceneRetry,
    setSceneRetry,
    floorAttempt,
    sceneRetries,
    sceneInterrupted,
    setSceneInterrupted,
  };
}

/**
 * 3D卓を作り、片付ける。作るのに失敗したら、1回だけ作り直す。
 *
 * 使う部品:
 * - bootScene: 3D卓を作り、準備の完了と失敗を知らせる
 * - watchContextLoss: 3D画面が中断した時と、戻った時を知らせる
 * - IntegratedTableScene: ROULETTE の3D卓
 */
export function useTableScene({
  table,
  awaitingRoom,
  floorIdle,
  variant,
  lastWheelFrame,
  onSceneReady,
  onSceneFailure,
  closeAudio,
}: {
  table: Pick<
    ReturnType<typeof useTableSceneState>,
    | "host"
    | "scene"
    | "setHover"
    | "setSceneReady"
    | "setSceneFailure"
    | "sceneRetry"
    | "setSceneRetry"
    | "floorAttempt"
    | "sceneRetries"
    | "setSceneInterrupted"
  >;
  awaitingRoom: boolean;
  floorIdle: boolean;
  variant: RouletteVariant;
  lastWheelFrame: RefObject<RouletteViewSnapshot["wheel"]>;
  onSceneReady?: () => void;
  onSceneFailure?: () => void;
  closeAudio(): void;
}) {
  const {
    host,
    scene,
    setHover,
    setSceneReady,
    setSceneFailure,
    sceneRetry,
    setSceneRetry,
    floorAttempt,
    sceneRetries,
    setSceneInterrupted,
  } = table;
  /** 今の入り直しで、まだ作り直していなければ、1回分を使って true を返す。 */
  const takeRetry = useEffectEvent(() => {
    if (sceneRetries.current.attempt !== floorAttempt)
      sceneRetries.current = { attempt: floorAttempt, count: 0 };
    if (sceneRetries.current.count >= 1) return false;
    sceneRetries.current.count++;
    return true;
  });
  useEffect(() => {
    if (!host.current || awaitingRoom || floorIdle) return;
    let stale = false;
    setSceneReady(false);
    setSceneFailure(false);
    // ホイールは、サーバーが送るフレームを再生する(`remoteWheel`)。画面側では、出目を決めない。
    const element = host.current;
    const instance = bootScene(
      () => new IntegratedTableScene(element, () => {}, setHover, true, variant),
      {
        onReady: (booted) => {
          if (stale || scene.current !== booted) return;
          setSceneReady(true);
          onSceneReady?.();
        },
        onFailure: (booted) => {
          if (stale || (booted && scene.current !== booted)) return;
          if (booted && takeRetry()) {
            setSceneRetry((retry) => retry + 1);
            return;
          }
          booted?.dispose();
          scene.current = null;
          setSceneFailure(true);
          onSceneFailure?.();
        },
      },
    );
    scene.current = instance;
    const stopWatching =
      instance && watchContextLoss(instance.renderer.domElement, setSceneInterrupted);
    if (lastWheelFrame.current) instance?.wheelFlow.show(lastWheelFrame.current);
    return () => {
      stale = true;
      stopWatching?.();
      setSceneInterrupted(false);
      if (instance && scene.current === instance) {
        instance.dispose();
        scene.current = null;
      }
      closeAudio();
    };
  }, [awaitingRoom, floorIdle, variant, sceneRetry, onSceneReady, onSceneFailure]);
}
