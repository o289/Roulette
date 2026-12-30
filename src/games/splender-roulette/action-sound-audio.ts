import { playSound } from "../common/sound/play-sound.ts";
import { actionSoundParts, type ActionSound } from "./action-sound.ts";

const MASTER_VOLUME = 0.5;

/** 行動の効果音を予約して鳴らす。返す関数で止める。音が使えない時は、何もしない。 */
export function playActionSound(context: AudioContext | null, kind: ActionSound) {
  return playSound(context, { volume: MASTER_VOLUME, parts: actionSoundParts(kind) });
}
