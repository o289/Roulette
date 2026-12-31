import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vite-plus/test";

/**
 * Reactの画面テストの共通の準備。テストごとに画面を片付け、
 * `console.error` が1件でも出たら失敗させる(E2Eのコンソール確認の代わり)。
 */
export function useScreenTest(): void {
  const errors: string[] = [];
  beforeEach(() => {
    errors.length = 0;
    vi.spyOn(console, "error").mockImplementation((...values) => errors.push(values.join(" ")));
    // 「動きを減らす設定」は、使わないものとして扱う。
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    // jsdom には要素を動かす機能もないので、何もしない代わりを置く。
    Element.prototype.animate = () => ({ cancel() {} }) as unknown as Animation;
    // jsdom にはダイアログを開く機能がないので、開閉の状態だけをまねる。
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    // jsdom には、大きさの変化を知らせる機能がないので、何もしない代わりを置く。
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (errors.length > 0) throw new Error(`コンソールのエラー:\n${errors.join("\n")}`);
  });
}
