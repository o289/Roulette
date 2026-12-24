const RETRY_DELAYS_MS = [1000, 3000];

export type Wait = (ms: number) => Promise<void>;
const sleep: Wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 失敗したら少し待ってやり直し、それでも失敗した時は最後の失敗を投げる。
 * `cancelled` が真になった後は、やり直さない。
 */
export async function retryAfterDelays<T>(
  run: () => Promise<T>,
  wait: Wait = sleep,
  cancelled: () => boolean = () => false,
  onFailure: () => void = () => {},
): Promise<T> {
  for (let count = 0; ; count++) {
    try {
      return await run();
    } catch (error) {
      onFailure();
      if (count >= RETRY_DELAYS_MS.length) throw error;
      await wait(RETRY_DELAYS_MS[count]);
      if (cancelled()) throw error;
    }
  }
}
