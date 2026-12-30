// @vitest-environment jsdom
import assert from "node:assert/strict";
import { test, vi } from "vite-plus/test";
import { playActionSound } from "../../src/games/splender-roulette/action-sound-audio.ts";
import {
  expected,
  FakeAudioContext,
  heard,
  resetSounds,
  SOUNDS,
  SuspendedAudioContext,
} from "./helpers/fake-sound.ts";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

const audio = (context: FakeAudioContext = new FakeAudioContext()) =>
  context as unknown as AudioContext;

/** 時計を止めて鳴らし、鳴らした音を返す。 */
function playing(run: () => void) {
  vi.useFakeTimers();
  try {
    resetSounds();
    const origin = Date.now();
    run();
    return heard(origin);
  } finally {
    vi.useRealTimers();
  }
}

test("SPLENDER の購入の音は、全体の音量 0.5 で、こすれる音2つを鳴らす", () => {
  const parts = playing(() => void playActionSound(audio(), "buy"));
  assert.equal(SOUNDS.card.length, 2);
  assert.deepEqual(parts, expected(["card", 0]));
});

test("画面が隠れている時と、音が使えない時は、SPLENDER の効果音を鳴らさない", () => {
  const kinds = ["gem", "buy", "reserve", "upgrade"] as const;
  const playAll = (context: AudioContext | null) =>
    playing(() => kinds.forEach((kind) => playActionSound(context, kind)()));

  assert.deepEqual(playAll(null), [], "音の用意がない");
  assert.deepEqual(playAll(audio(new SuspendedAudioContext())), [], "ブラウザが音を許さない");
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  assert.deepEqual(
    playing(() => kinds.forEach((kind) => playActionSound(audio(), kind))),
    [],
    "画面が隠れている",
  );
});
