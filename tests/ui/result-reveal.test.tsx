// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, test, vi } from "vite-plus/test";
import { ResultRevealDemo } from "../../src/games/common/presentation/result-reveal-demo.tsx";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();
afterEach(() => void vi.useRealTimers());

// 代表のポケット(数字、ゼロ、宝石)を選んで、再生できる。
for (const { pocket, label, color } of [
  { pocket: "17", label: "17", color: "black" },
  { pocket: "0", label: "0", color: "green" },
  { pocket: "41", label: "Amethyst", color: "amethyst" },
]) {
  test(`当選数字演出で、${label} を選んで再生できる`, () => {
    render(<ResultRevealDemo number={17} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: pocket } });
    fireEvent.click(screen.getByRole("button", { name: "再生・再再生" }));
    const reveal = screen.getByTestId("result-reveal");
    assert.equal(reveal.getAttribute("data-result-number"), label);
    assert.equal(reveal.getAttribute("data-result-color"), color);
    assert.ok(reveal.classList.contains("is-playing"));
  });
}

test("確認用の画面は、停止、再生し直し、時間の指定ができる", () => {
  vi.useFakeTimers();
  render(<ResultRevealDemo number={17} />);
  const reveal = () => screen.getByTestId("result-reveal");
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  press("停止");
  assert.ok(reveal().classList.contains("is-finished"));
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "0" } });
  assert.ok(reveal().classList.contains("is-finished"));
  fireEvent.change(screen.getByLabelText("演出時間"), { target: { value: "2" } });
  press("再生・再再生");
  assert.ok(reveal().classList.contains("is-playing"));
  assert.equal(reveal().style.getPropertyValue("--result-duration"), "2s");
  act(() => void vi.advanceTimersByTime(2000));
  assert.ok(reveal().classList.contains("is-finished"));
  press("再生・再再生");
  assert.ok(reveal().classList.contains("is-playing"));
});

test("確認用の画面は、つまみが表示に反映され、時間は再生し直すまで変わらない", () => {
  render(<ResultRevealDemo number={17} />);
  const reveal = () => screen.getByTestId("result-reveal");
  const set = (name: string, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  const before = reveal().style.getPropertyValue("--result-duration");
  set("演出時間", "3");
  set("数字の拡大率", "1.2");
  set("フレームのサイズ", "0.8");
  set("粒子の量", "3");
  set("光沢の強さ", "0.1");
  assert.equal(reveal().style.getPropertyValue("--number-scale"), "1.2");
  assert.equal(reveal().style.getPropertyValue("--frame-scale"), "0.8");
  assert.equal(reveal().style.getPropertyValue("--sheen-opacity"), "0.1");
  assert.equal(reveal().querySelectorAll(".gold-particle").length, 3);
  assert.equal(reveal().style.getPropertyValue("--result-duration"), before);
  // 操作欄の中のキーと Tab は、止めない。ほかのキーは止める。
  assert.equal(fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" }), true);
  assert.equal(fireEvent.keyDown(reveal(), { key: "Tab" }), true);
  assert.equal(fireEvent.keyDown(reveal(), { key: "Enter" }), false);
});
