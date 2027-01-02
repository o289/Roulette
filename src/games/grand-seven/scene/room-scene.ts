import { loadRoomModel } from "../../common/scene/room-model.ts";

/** GRAND SEVEN の卓の周りの部屋(月夜の水盤の庭。`scripts/grand-seven-model/room.py` で作る)。 */
export function loadGrandSevenRoom() {
  return loadRoomModel("/grand-seven/room.glb");
}
