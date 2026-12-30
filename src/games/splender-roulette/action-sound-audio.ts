import { CARD_SOUND } from "../common/sound/card-sound.ts";
import { playSound } from "../common/sound/play-sound.ts";
import { actionSoundParts, type ActionSound } from "./action-sound.ts";

/** SPLENDER の効果音の全体の音量は、カードの音(購入)と同じ。 */
const MASTER_VOLUME = CARD_SOUND.volume;

/** 行動の効果音を予約して鳴らす。返す関数で止める。音が使えない時は、何もしない。 */
export function playActionSound(context: AudioContext | null, kind: ActionSound) {
  return playSound(context, { volume: MASTER_VOLUME, parts: actionSoundParts(kind) });
}
