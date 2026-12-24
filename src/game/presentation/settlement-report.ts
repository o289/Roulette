/**
 * 精算が始まった画面がすること。サーバーは、接続中の全員の「見終わった」を待つので、
 * 演出できない画面はすぐに知らせる。
 */
export function settlementStep(screen: {
  hasScene: boolean;
  /** 3Dの卓を作れなかった。 */
  sceneFailed: boolean;
  hidden: boolean;
  /** この回の演出を、すでに再生した。 */
  presented: boolean;
}): "play" | "report" | "wait" {
  if (screen.sceneFailed) return "report";
  if (!screen.hasScene) return "wait";
  return screen.hidden || screen.presented ? "report" : "play";
}
