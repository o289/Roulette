/**
 * 3D画面を作る。作る時にすぐ失敗しても例外を外へ出さず、`onFailure` で伝える。
 * 失敗を受け止めないと、Reactが画面全体を消して真っ白になる。
 */
export function bootScene<Scene extends { readonly ready: Promise<unknown> }>(
  create: () => Scene,
  { onReady, onFailure }: { onReady(scene: Scene): void; onFailure(scene: Scene | null): void },
): Scene | null {
  let scene: Scene;
  try {
    scene = create();
  } catch {
    onFailure(null);
    return null;
  }
  void scene.ready.then(
    () => onReady(scene),
    () => onFailure(scene),
  );
  return scene;
}

/**
 * ゲームへ移る準備を新しく始める時に、その移動の番号を返す。
 * 同じ移動で何度も返すと、失敗の印が消され続けて作り直しを繰り返す。
 */
export function nextFloorAttempt(
  seen: number | undefined,
  floor: { phase: string; transitionId: number } | undefined,
): number | null {
  return floor?.phase === "transitioning" && seen !== floor.transitionId
    ? floor.transitionId
    : null;
}
