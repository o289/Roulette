/**
 * サーバーの時計と端末の時計の差。締め切りや演出の時刻はサーバーが決めるので、
 * 画面は `Date.now()` ではなく `serverNow()` と比べる。通信の遅れの分の差は残る。
 */
let offset = 0;

/** 通信を受け取った瞬間に呼ぶ。 */
export function syncServerClock(serverTime: number, deviceTime = Date.now()) {
  offset = serverTime - deviceTime;
}

export function resetServerClock() {
  offset = 0;
}

export function serverNow() {
  return Date.now() + offset;
}
