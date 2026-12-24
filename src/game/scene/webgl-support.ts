type ProbeContext = {
  getExtension(name: "WEBGL_lose_context"): { loseContext(): void } | null;
};
type ProbeCanvas = { getContext(id: "webgl2"): ProbeContext | null };

/** この端末で、今3D画面を作れるかを実際に試す。試した描画領域は、すぐに解放する。 */
export function canUseWebgl(
  createCanvas: () => ProbeCanvas = () => document.createElement("canvas"),
): boolean {
  try {
    const context = createCanvas().getContext("webgl2");
    context?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(context);
  } catch {
    return false;
  }
}

/** 表示中の3D画面が失われた(`true`)・戻った(`false`)を知らせる。戻り値で監視をやめる。 */
export function watchContextLoss(
  canvas: EventTarget,
  onChange: (interrupted: boolean) => void,
): () => void {
  const lost = (event: Event) => {
    // 既定の動きを止めないと、ブラウザは復旧させない。
    event.preventDefault();
    onChange(true);
  };
  const restored = () => onChange(false);
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  return () => {
    canvas.removeEventListener("webglcontextlost", lost);
    canvas.removeEventListener("webglcontextrestored", restored);
  };
}
