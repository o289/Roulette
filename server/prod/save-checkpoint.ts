import { packCheckpoint } from "./checkpoint-pack.ts";

/** 部屋の状態を保存する。失敗は握りつぶさず、記録に残す。 */
export async function saveCheckpoint<T>(
  storage: { put(key: string, value: unknown): Promise<unknown> },
  key: string,
  value: T,
  log: (...entry: unknown[]) => void = console.error,
) {
  try {
    await storage.put(key, packCheckpoint(value));
  } catch (error) {
    log("Room checkpoint could not be saved", error);
  }
}
