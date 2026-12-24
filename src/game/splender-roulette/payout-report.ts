export type PayoutScreen = {
  /** 3Dの卓の状態。表示できない時は、演出を再生しない。 */
  status: "ready" | "error";
  hidden: () => boolean;
  watchHidden: (listener: () => void) => () => void;
  play: () => Promise<unknown>;
  cancel: () => void;
  report: () => void;
};

/**
 * 配当を迎えた画面の状態。`null` は、まだ読み込み中。
 * 3Dの卓を作れなかった画面は、卓がなくても "error" として先へ進める。
 */
export function payoutStatus(
  hasScene: boolean,
  ready: "loading" | "ready" | "error",
): PayoutScreen["status"] | null {
  if (ready === "error") return "error";
  return hasScene && ready === "ready" ? "ready" : null;
}

/**
 * 配当の演出を再生して、見終わったことを1回だけサーバーへ知らせる。
 * 裏のタブと、3Dを表示できない画面は、ほかの人を待たせないように、すぐに知らせる(ROULETTE と同じ)。
 * 戻り値は、段階が変わった時の後始末。止めた後は、知らせない。
 */
export function presentPayout(screen: PayoutScreen): () => void {
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    screen.report();
  };
  if (screen.status === "error" || screen.hidden()) {
    finish();
    return () => {};
  }
  const unwatch = screen.watchHidden(() => {
    if (!screen.hidden()) return;
    finish();
    screen.cancel();
  });
  void screen.play().then(finish, finish);
  return () => {
    settled = true;
    unwatch();
    screen.cancel();
  };
}
