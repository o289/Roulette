import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { formatChips } from "../../src/games/grand-seven/chip-format.ts";

test("1億未満は、桁区切りでそのまま出す", () => {
  assert.equal(formatChips(0), "0");
  assert.equal(formatChips(250), "250");
  assert.equal(formatChips(5_000), "5,000");
  assert.equal(formatChips(12_345_678), "12,345,678");
  assert.equal(formatChips(99_999_999), "99,999,999");
});

test("1億以上は億・兆にし、上4桁より下は切り捨てる(999兆まで)", () => {
  // 端数が0の時に小数の0を出すかは決まっていないので、どちらも認める。
  assert.match(formatChips(100_000_000), /^1(\.0+)?億$/);
  assert.equal(formatChips(123_456_789), "1.234億");
  assert.equal(formatChips(1_999_999_999), "19.99億");
  assert.equal(formatChips(12_345_678_901), "123.4億");
  assert.equal(formatChips(999_999_999_999), "9999億");
  assert.equal(formatChips(1_234_567_890_123), "1.234兆");
  assert.equal(formatChips(998_765_432_109_876), "998.7兆");
  assert.match(formatChips(999_000_000_000_000), /^999(\.0)?兆$/);
});
