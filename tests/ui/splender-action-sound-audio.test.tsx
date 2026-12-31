// @vitest-environment jsdom
import assert from "node:assert/strict";
import { test, vi } from "vite-plus/test";
import { playActionSound } from "../../src/games/splender-roulette/action-sound-audio.ts";
import {
  FakeAudioContext,
  heard,
  resetSounds,
  sounding,
  SuspendedAudioContext,
} from "./helpers/fake-sound.ts";
import { useScreenTest } from "./helpers/screen.ts";
import { expected, SOUNDS } from "./helpers/sound-table.ts";

useScreenTest();

/** 画面を押した後の音の用意(許されないブラウザでは、止まったまま)。 */
const audio = (context: FakeAudioContext = new FakeAudioContext()) => {
  void context.resume();
  return context as unknown as AudioContext;
};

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

test("SPLENDER の宝石・予約・割引強化の音は、全体の音量 0.5 で圧縮せず、それぞれの部品を決まった時刻に鳴らす", () => {
  for (const kind of ["gem", "reserve", "upgrade"] as const)
    assert.deepEqual(
      playing(() => void playActionSound(audio(), kind)),
      expected([kind, 0]),
      kind,
    );
});

test("SPLENDER の効果音は、返り値の関数で、鳴っている音とこれから鳴る音が止まる", () => {
  vi.useFakeTimers();
  try {
    for (const kind of ["gem", "buy", "reserve", "upgrade"] as const) {
      // 0 は鳴らした直後、0.1秒は一部の音が鳴る前。
      for (const ms of [0, 100]) {
        resetSounds();
        const origin = Date.now();
        const stop = playActionSound(audio(), kind);
        vi.advanceTimersByTime(ms);
        assert.ok(sounding() > 0, `${kind} は、止める前は鳴っている`);
        stop();
        assert.equal(sounding(), 0, `${kind} を${ms}ミリ秒で止めた直後`);
        vi.advanceTimersByTime(3_000);
        assert.equal(sounding(), 0, `${kind} を${ms}ミリ秒で止めた後`);
        assert.deepEqual(
          heard(origin).filter(({ at }) => at > ms),
          [],
          `${kind} の${ms}ミリ秒より後の音は鳴らない`,
        );
      }
    }
  } finally {
    vi.useRealTimers();
  }
});
