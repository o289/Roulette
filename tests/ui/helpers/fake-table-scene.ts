/**
 * SPLENDER の3D卓の代わり。jsdom では3Dを描けないので、画面の部品だけを確かめる時に使う。
 * 準備はすぐに終わり、視点の切り替えは受け付け、ほかの呼び出しは何もしない。
 */
export class SplenderTableScene {
  readonly ready = Promise.resolve();
  readonly renderer = { domElement: document.createElement("canvas") };

  constructor() {
    return new Proxy(this, {
      get: (target, key) =>
        key in target
          ? Reflect.get(target, key)
          : () => (key === "setManualView" ? true : undefined),
    });
  }
}
