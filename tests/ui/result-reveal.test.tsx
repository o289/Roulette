// @vitest-environment jsdom
import assert from "node:assert/strict";
import { fireEvent, render, screen } from "@testing-library/react";
import { test } from "vite-plus/test";
import { ResultReveal } from "../../src/game/presentation/result-reveal.tsx";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

// 代表のポケット(数字、ゼロ、宝石)を選んで、再生できる。
for (const { pocket, label, color } of [
  { pocket: "17", label: "17", color: "black" },
  { pocket: "0", label: "0", color: "green" },
  { pocket: "41", label: "Amethyst", color: "amethyst" },
]) {
  test(`当選数字演出で、${label} を選んで再生できる`, () => {
    render(<ResultReveal number={17} demo />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: pocket } });
    fireEvent.click(screen.getByRole("button", { name: "再生・再再生" }));
    const reveal = screen.getByTestId("result-reveal");
    assert.equal(reveal.getAttribute("data-result-number"), label);
    assert.equal(reveal.getAttribute("data-result-color"), color);
    assert.ok(reveal.classList.contains("is-playing"));
  });
}
