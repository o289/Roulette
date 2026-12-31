import { useCallback, useRef, type RefObject } from "react";
import { unlockBetCloseAudio } from "../common/presentation/no-more-bets.tsx";
import { unlockResultAudio } from "../common/presentation/result-reveal.tsx";
import type { IntegratedTableScene } from "./scene/integrated-scene.ts";

/**
 * 卓の音を準備する。ブラウザの決まりで、最初の操作があるまで音は出せないため、操作の時に有効にする。
 *
 * 使う部品:
 * - unlockBetCloseAudio: 受付終了などの音を有効にする
 * - unlockResultAudio: 当選番号の音を有効にする
 */
export function useGameAudio(scene: RefObject<IntegratedTableScene | null>) {
  const betCloseAudio = useRef<AudioContext | null>(null);
  /** 受付終了などの音を有効にする。 */
  const enableBetCloseAudio = useCallback(() => {
    betCloseAudio.current = unlockBetCloseAudio(betCloseAudio.current);
  }, []);
  /** 卓の音(受付終了、回転、当選番号)をすべて有効にする。 */
  const enableGameAudio = () => {
    enableBetCloseAudio();
    scene.current?.prepareSpinAudio();
    unlockResultAudio();
  };
  const closeBetCloseAudio = useCallback(() => {
    void betCloseAudio.current?.close().catch(() => {});
    betCloseAudio.current = null;
  }, []);
  return { betCloseAudio, enableBetCloseAudio, enableGameAudio, closeBetCloseAudio };
}
