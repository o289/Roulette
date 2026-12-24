/** 部屋の状態を保存する。失敗は握りつぶさず、記録に残す。 */
export async function saveCheckpoint<T>(
  storage: { put(key: string, value: T): Promise<unknown> },
  key: string,
  value: T,
  log: (...entry: unknown[]) => void = console.error,
) {
  try {
    await storage.put(key, value);
  } catch (error) {
    log("Room checkpoint could not be saved", error);
  }
}
