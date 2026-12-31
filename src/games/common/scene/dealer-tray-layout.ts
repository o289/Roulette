import layout from "./dealer-tray-layout.json" with { type: "json" };
import { CHIP_THICKNESS_M } from "../../../../shared/games/common/state/chip-model.ts";

// ディーラートレイの溝は、色ごとのグループ（横並び）× 額面（グループ内）で並ぶ。
// 各溝は奥行き方向に長く、コインは縦（円盤の面が奥行き方向）に並べて保管する。
// 寸法はすべて dealer-tray-layout.json が唯一の定義元で、3Dモデル生成スクリプトも同じ値を読む。
export const DEALER_TRAY = layout;
export const DEALER_CHANNEL_PITCH_M = layout.channelWidth + layout.dividerWidth;
const groupWidth = (layout.width - 2 * layout.groupInset) / layout.groups;
const leftEdge = layout.centerX - layout.width / 2 + layout.groupInset;

/** 手前（プレイヤー側）の壁。コインはここを基点に奥へ並ぶ。 */
export const DEALER_FRONT_Z = layout.centerZ + layout.depth / 2 - layout.border;
/** 額面ラベル帯の手前側。溝の奥端であり、コインが並べる限界。 */
export const DEALER_BACK_Z = layout.centerZ - layout.depth / 2 + layout.border + layout.labelDepth;
export const DEALER_CHANNEL_LENGTH_M = DEALER_FRONT_Z - DEALER_BACK_Z;

export function dealerChannelX(group: number, channel: number) {
  if (group < 0 || group >= layout.groups || channel < 0 || channel >= layout.channelsPerGroup) {
    throw new RangeError("Dealer tray channel out of range.");
  }
  return (
    leftEdge +
    (group + 0.5) * groupWidth +
    (channel - (layout.channelsPerGroup - 1) / 2) * DEALER_CHANNEL_PITCH_M
  );
}

/** 縦置きにした count 枚の山の奥端。手前を基点に、奥へ向かって積む。 */
export function dealerStackBackZ(count: number) {
  return DEALER_FRONT_Z - count * CHIP_THICKNESS_M;
}

/** 溝の手前から数えて、まだコインを置ける枚数。 */
export function dealerChannelRoom(count: number) {
  return Math.floor((DEALER_CHANNEL_LENGTH_M - 1e-9) / CHIP_THICKNESS_M) - count;
}
