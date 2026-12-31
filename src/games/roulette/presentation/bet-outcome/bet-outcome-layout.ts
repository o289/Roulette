import type { ChipOwner } from "../../../../../shared/games/common/state/chip-model.ts";

/**
 * 順位表のあるモードは、情報パネルが「当たり目」と同じ右側に出る。
 * 当たり目を出している間は、情報パネルを出さない。
 */
export function hidesMatchControls({
  outcomeShown,
  ranked,
  bets,
  owner,
}: {
  /** ルーレット視点で、当たり目の一覧を出せる状態か。 */
  outcomeShown: boolean;
  /** 情報パネルが右側に出るモードか。 */
  ranked: boolean;
  bets: readonly { owner: ChipOwner }[];
  owner: ChipOwner;
}) {
  // 自分のBETがなければ、当たり目は何も出ない。
  return outcomeShown && ranked && bets.some((chip) => chip.owner === owner);
}
