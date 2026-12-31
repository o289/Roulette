import { serverNow } from "../../../network/server-clock.ts";
/** 結果画面の下の帯で使う判断。戻す操作ができるのはホストだけ(サーバーも同じ確認をする)。 */

/** ホストだけ、期限が来たら `exit` を呼ぶ。返す関数で取り消す。 */
export function scheduleAutoReturn(isHost: boolean, deadline: number, exit: () => void) {
  if (!isHost) return () => {};
  const timer = setTimeout(exit, Math.max(0, deadline - serverNow()));
  return () => clearTimeout(timer);
}

/** 「ロビーへ戻る」の返事を待つ間、同じ操作を二重に送らないための印。 */
export function createReturnGate() {
  let pending = false;
  return {
    request(send: () => boolean) {
      if (pending) return;
      pending = true;
      if (!send()) pending = false;
    },
    /** サーバーが受け付けた命令の名前を渡す。戻る操作なら、印を消す。 */
    settle(accepted: string | undefined) {
      if (accepted === "returnToFloor") pending = false;
    },
    /** エラーや切断で返事が来ない場合に、印を消す。 */
    reset() {
      pending = false;
    },
  };
}
