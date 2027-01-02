/** カードの動き1回の長さ(配る、その場でめくる、山から引く)。 */
export const CARD_MOTION_MS = {
  deal: 600,
  reveal: 1_200,
  draw: 1_700,
} as const;
