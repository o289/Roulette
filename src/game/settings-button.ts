/** 共通の設定ボタンの文言。モードのないゲームでは、ボタンを出さない。 */
export function settingsButtonLabel(modes: readonly unknown[], host: boolean) {
  if (!modes.length) return null;
  return host ? "ゲームルール設定" : "ゲームルール確認";
}
