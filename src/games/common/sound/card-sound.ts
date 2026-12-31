import { noise, type Sound } from "./sound-part.ts";

/** カードの音: カードを切る「スカッ」と、当たる音。SPLENDER の購入と、GRAND SEVEN の札で使う。 */
export const CARD_SOUND: Sound = {
  volume: 0.5,
  parts: [noise(0, 0.22, 900, 6000, 1.6, 0.5, 0.6), noise(0.2, 0.05, 5000, 3000, 1, 0.4, 0.05)],
};
