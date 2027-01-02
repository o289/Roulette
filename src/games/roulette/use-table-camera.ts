import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { RouletteVariant } from "../../../shared/games/common/roulette.ts";
import type { RouletteViewSnapshot } from "../../../shared/games/roulette/roulette-protocol.ts";
import type { GameViewProps } from "../../game/game-client.ts";
import type { IntegratedTableScene, TableFocus } from "./scene/integrated-scene.ts";

/** 視点を切り替える。ホイール視点の間は、BETの操作欄を隠す。 */
export function useTableCamera({
  scene,
  memory,
  clearChipHover,
  closeGuide,
  cancelBetPointer,
}: {
  scene: RefObject<IntegratedTableScene | null>;
  memory: GameViewProps["memory"];
  clearChipHover(): void;
  closeGuide(): void;
  cancelBetPointer(): void;
}) {
  const [focus, setFocus] = useState<TableFocus>("table");
  const selectedFocus = useRef<TableFocus>((memory.focus as TableFocus | undefined) ?? "board");
  const betControlsBlockedByCamera = useRef(false);
  const [hideBetControls, setHideBetControls] = useState(false);
  const chooseFocus = useCallback(
    (next: TableFocus, onComplete?: () => void) => {
      clearChipHover();
      setFocus(next);
      const current = scene.current;
      if (next === "wheel") {
        betControlsBlockedByCamera.current = true;
        setHideBetControls(true);
        closeGuide();
        cancelBetPointer();
      }
      const finish =
        next !== "wheel" && betControlsBlockedByCamera.current
          ? () => {
              betControlsBlockedByCamera.current = false;
              setHideBetControls(false);
              onComplete?.();
            }
          : onComplete;
      if (current) current.setCameraFocus(next, finish);
      else finish?.();
    },
    [cancelBetPointer, closeGuide, clearChipHover],
  );
  const selectFocus = (next: TableFocus) => {
    selectedFocus.current = next;
    memory.focus = next;
    chooseFocus(next);
  };
  return {
    focus,
    hideBetControls,
    selectedFocus,
    betControlsBlockedByCamera,
    chooseFocus,
    selectFocus,
  };
}

/** ラウンドの段階に合わせて、視点を選ぶ。 */
export function useCameraByPhase({
  camera,
  roomPhase,
  roomRoundId,
  waiting,
  sceneReady,
  variant,
}: {
  camera: Pick<ReturnType<typeof useTableCamera>, "chooseFocus" | "selectedFocus">;
  roomPhase: RouletteViewSnapshot["round"]["phase"] | undefined;
  roomRoundId: number | undefined;
  waiting: boolean;
  sceneReady: boolean;
  variant: RouletteVariant;
}) {
  const { chooseFocus, selectedFocus } = camera;
  useEffect(() => {
    if (roomPhase === "spinning") chooseFocus("wheel");
    else if (roomPhase === "result") chooseFocus("result");
    else if (roomPhase === "retry") chooseFocus("table");
    else if (roomPhase === "open" && roomRoundId !== undefined) {
      // BET受付中は、BET盤に寄った視点にする(待機中は卓全体)。
      chooseFocus(waiting ? "table" : selectedFocus.current);
    }
  }, [roomPhase, roomRoundId, waiting, sceneReady, chooseFocus, variant]);
}
