import { retryAfterDelays, type Wait } from "../../game/retry.ts";

/**
 * カード市場の表示の更新。失敗はエラー表示で知らせて読み直し、成功したら表示を消す。
 * `initial` は、卓を作った時に表示している市場の目印。
 */
export function createMarketRefresh(
  initial: string,
  onError: (failed: boolean) => void,
  wait?: Wait,
) {
  /** 表示済みか、読み込み中の市場。`null` は、次に求められたら読み込む。 */
  let current: string | null = initial;
  let version = 0;
  let loading = false;
  return {
    show(key: string, update: () => Promise<unknown>) {
      if (key === current) return;
      current = key;
      const mine = ++version;
      const outdated = () => mine !== version;
      loading = true;
      void retryAfterDelays(update, wait, outdated, () => {
        if (!outdated()) onError(true);
      }).then(
        () => {
          if (outdated()) return;
          loading = false;
          onError(false);
        },
        () => {
          if (outdated()) return;
          loading = false;
          current = null;
        },
      );
    },
    /** 画面を閉じる時に呼ぶ。途中の読み込みは、結果を反映しない。 */
    stop() {
      version++;
      if (loading) current = null;
      loading = false;
    },
  };
}
