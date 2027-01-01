import { spawnSync } from "node:child_process";
import { expect, test } from "vite-plus/test";
import { EUROPEAN_RED_NUMBERS, pocketOrder } from "../../shared/games/common/roulette.ts";

// 3Dモデルの生成スクリプトが使う読み取りを、そのまま Python で実行する(bpy は不要)。
function readPockets() {
  const script = [
    "import json, sys",
    "sys.path.insert(0, 'scripts/roulette-model')",
    "from pockets import pocket_order, red_numbers",
    "print(json.dumps({'european': pocket_order('european'), 'american': pocket_order('american'),",
    "                  'jewelry': pocket_order('jewelry'), 'red': sorted(red_numbers())}))",
  ].join("\n");
  const result = spawnSync("python3", ["-B", "-c", script], { encoding: "utf8" });
  expect(result.stderr).toBe("");
  return JSON.parse(result.stdout);
}

test("番号の配列(37・38・44個)と赤の番号18個を、複数行でも読み取れる", () => {
  const read = readPockets();
  expect([read.european.length, read.american.length, read.jewelry.length]).toEqual([37, 38, 44]);
  expect(read.european).toEqual([...pocketOrder("european")]);
  expect(read.american).toEqual([...pocketOrder("american")]);
  expect(read.jewelry).toEqual([...pocketOrder("jewelry")]);
  expect(read.red).toHaveLength(18);
  expect(read.red).toEqual([...EUROPEAN_RED_NUMBERS].sort((a, b) => a - b));
});
