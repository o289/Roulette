import { useEffect, useRef, useState, type RefObject } from "react";
import type { RoomSnapshot } from "../../../shared/protocol.ts";
import type { RouletteVariant } from "../../../shared/roulette.ts";
import type { RouletteBet } from "../board/board-model.ts";
import { bootScene, nextFloorAttempt } from "../scene/scene-boot.ts";
import { watchContextLoss } from "../scene/webgl-support.ts";
import { IntegratedTableScene } from "../scene/integrated-scene.ts";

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
  const readyFloorTransition = useRef<number | undefined>(undefined);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneFailure, setSceneFailure] = useState(false);
  const [sceneRetry, setSceneRetry] = useState(0);
  const [sceneInterrupted, setSceneInterrupted] = useState(false);
  const sceneRetryCount = useRef(0);
  useEffect(() => {
    const attempt = nextFloorAttempt(readyFloorTransition.current, floor);
    if (attempt !== null) {
      readyFloorTransition.current = attempt;
      sceneRetryCount.current = 0;
      if (sceneFailure) setSceneRetry((retry) => retry + 1);
      setSceneFailure(false);
    }
  }, [floor, sceneFailure]);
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
    sceneRetryCount,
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
    | "sceneRetryCount"
    | "setSceneInterrupted"
  >;
  awaitingRoom: boolean;
  floorIdle: boolean;
  variant: RouletteVariant;
  lastWheelFrame: RefObject<RoomSnapshot["wheel"]>;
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
    sceneRetryCount,
    setSceneInterrupted,
  } = table;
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
          if (booted && sceneRetryCount.current < 1) {
            sceneRetryCount.current++;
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
