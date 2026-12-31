import type { createRoom } from "../core/room/room-service.ts";
import { createWheelRuntime } from "../core/games/roulette/wheel-runtime.ts";
import { nodeScheduler } from "./runtime.ts";

/**
 * 開発サーバーの時計で、ROULETTE のホイールを回す実行を作る。
 *
 * 使う部品:
 * - createWheelRuntime: ラウンドとホイールを進める
 * - nodeScheduler: 開発サーバーの時計
 */
export function createRouletteRuntime(
  room: ReturnType<typeof createRoom>,
  logger: Parameters<typeof createWheelRuntime>[1],
) {
  return createWheelRuntime(room, logger, nodeScheduler);
}
