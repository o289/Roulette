import { loadRoomModel } from "../../common/scene/room-model.ts";

/** ROULETTE の卓の周りの部屋(火山の黒曜石の舞台。`scripts/roulette-room-model/build.py` で作る)。 */
export function loadRouletteRoom() {
  return loadRoomModel("/roulette/room.glb");
}
