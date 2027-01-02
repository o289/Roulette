import { vi } from "vite-plus/test";

/** テストが、にせ物の3D卓の動きを決めて、呼ばれた内容を確かめるための場所。 */
export const tableScene = {
  /** 作った卓。 */
  instances: [] as IntegratedTableScene[],
  /** true にすると、卓の準備が失敗する。 */
  failing: false,
  /** true にすると、次に作る卓の準備を終わらせず、`failHeld` を呼んだ時に失敗にする。 */
  holdReady: false,
  failHeld: () => {},
  /** 精算の演出が終わるまでの約束。終わらない演出にする時に差し替える。 */
  settlement: (): Promise<void> => Promise.resolve(),
  /** true にすると、視点の切り替えの終わりを、`finishCamera` まで知らせない。 */
  holdCamera: false,
  cameraMoves: [] as (() => void)[],
  finishCamera() {
    for (const done of this.cameraMoves.splice(0)) done();
  },
  reset() {
    this.holdCamera = false;
    this.cameraMoves.length = 0;
    this.instances.length = 0;
    this.failing = false;
    this.holdReady = false;
    this.failHeld = () => {};
    this.settlement = () => Promise.resolve();
  },
};

/**
 * ROULETTE の3D卓の代わり。jsdom では3Dを描けないので、画面の部品だけを確かめる時に使う。
 * 視点の切り替えは、止めていなければ、すぐに終わりを知らせる。
 */
export class IntegratedTableScene {
  readonly ready: Promise<void>;
  readonly renderer = { domElement: document.createElement("canvas") };
  readonly wheelFlow = { receive: vi.fn(), show: vi.fn(), pause: vi.fn() };
  readonly playSettlement = vi.fn((..._args: unknown[]) => tableScene.settlement());
  readonly setCameraFocus = vi.fn((_focus: string, onComplete?: () => void) => {
    if (!onComplete) return;
    if (tableScene.holdCamera) tableScene.cameraMoves.push(onComplete);
    else onComplete();
  });
  readonly beginSelectedChipDrag = vi.fn(() => true);
  readonly pickBoardBet = vi.fn(() => null);
  readonly dropBoardAt = vi.fn(() => ({ id: "straight:17" }));
  readonly dispose = vi.fn();
  readonly reset = vi.fn();
  readonly setBets = vi.fn();
  readonly showSelectedChips = vi.fn();
  readonly cancelBoardDrag = vi.fn();

  constructor() {
    const failure = new Error("3Dの準備に失敗");
    if (tableScene.holdReady) {
      tableScene.holdReady = false;
      this.ready = new Promise((_, reject) => (tableScene.failHeld = () => reject(failure)));
    } else this.ready = tableScene.failing ? Promise.reject(failure) : Promise.resolve();
    this.ready.catch(() => {});
    tableScene.instances.push(this);
    return new Proxy(this, {
      // ほかの呼び出しは、何もしない。
      get: (target, key) => (key in target ? Reflect.get(target, key) : () => undefined),
    });
  }
}
