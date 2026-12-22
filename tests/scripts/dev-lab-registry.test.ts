import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ASSET_REGISTRY, type AssetEntry } from "../../src/app/dev-lab/asset-registry.ts";
import { LAB_CATALOG } from "../../src/app/dev-lab/lab-catalog.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));

/** まだ devlab に入口がない項目。親Issue #76 のフェーズB〜Dで追加したら、ここから消す。 */
const PENDING: Record<string, string> = {
  "roulette-exchange-dialog": "フェーズDで、両替の入口を追加する",
  "roulette-waiting-room": "フェーズDで追加する",
  "roulette-spectator-panel": "フェーズDで追加する",
  "roulette-match-controls": "フェーズDで追加する",
  "roulette-npc-bet-motion": "フェーズDで追加する",
  "splender-waiting-panel": "フェーズCで追加する",
  "splender-view-board": "フェーズCで追加する",
  "splender-view-wheel": "フェーズCで追加する",
  "splender-view-result": "フェーズCで追加する",
  "splender-view-table": "フェーズCで追加する",
  "splender-view-gems": "フェーズCで追加する",
  "splender-view-market": "フェーズCで追加する",
  "splender-view-nobles": "フェーズCで追加する",
  "splender-noble-panel": "フェーズBで、状態のシナリオから表示する",
  "splender-state-noble-acquired": "フェーズBで追加する",
  "splender-state-other-turn": "フェーズBで追加する",
  "splender-state-rescue": "フェーズBで追加する",
  "splender-state-reserved": "フェーズBで追加する",
  "splender-state-six-players": "フェーズBで追加する",
  "splender-state-disconnected": "フェーズBで追加する",
  "splender-state-invalid": "フェーズBで追加する",
  "splender-state-finished": "フェーズBで追加する",
};

/** 登録表に載せない本番の部品のファイルと、その理由。 */
const EXCLUDED: Record<string, string> = {
  "src/features/lobby/entrance-scene.ts": "入口は、本番プレビュー(/?demo=prod)で確認する",
  "src/game/presentation/chip-benchmark-scene.ts": "描画の計測用の道具で、ゲームのアセットではない",
};

const ASSET_FILE = /(-scene\.ts|-visual\.ts|-presentation\.tsx|-panel\.tsx|-overlay\.tsx)$/;

function assetFiles(directory: string): string[] {
  return readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const file = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return assetFiles(file);
    return ASSET_FILE.test(entry.name) ? [file] : [];
  });
}

/** demo に書いたボタンと操作が、devlab のカタログにあるか。 */
function hasEntrance({ demo }: AssetEntry): boolean {
  const group = LAB_CATALOG.find(({ id }) => id === demo.group);
  const button = group?.buttons.find(({ label }) => label === demo.button);
  if (!button) return false;
  return demo.control === undefined || button.controls.includes(demo.control);
}

test("登録表の id は、重複しない", () => {
  const ids = ASSET_REGISTRY.map(({ id }) => id);
  assert.deepEqual(
    ids.filter((id, index) => ids.indexOf(id) !== index),
    [],
  );
});

test("登録表の source に書いたファイルは、すべて存在する", () => {
  const missing = ASSET_REGISTRY.flatMap(({ id, source }) =>
    source.filter((file) => !existsSync(path.join(root, file))).map((file) => `${id}: ${file}`),
  );
  assert.deepEqual(missing, []);
  assert.deepEqual(
    ASSET_REGISTRY.filter(({ source }) => source.length === 0).map(({ id }) => id),
    [],
  );
});

test("登録表の入口は、devlab にあるか、未対応の一覧に理由つきで載っている", () => {
  const unlisted = ASSET_REGISTRY.filter((entry) => !hasEntrance(entry) && !PENDING[entry.id]);
  assert.deepEqual(
    unlisted.map(({ id }) => id),
    [],
  );
});

test("未対応の一覧には、入口がまだない登録項目だけが載っている", () => {
  const stale = Object.keys(PENDING).filter((id) => {
    const entry = ASSET_REGISTRY.find((item) => item.id === id);
    return !entry || hasEntrance(entry);
  });
  assert.deepEqual(stale, []);
});

test("本番の部品のファイルは、登録表か、理由つきの除外の一覧にある", () => {
  const registered = new Set(ASSET_REGISTRY.flatMap(({ source }) => source));
  const files = [...assetFiles("src/game"), ...assetFiles("src/features")];
  assert.ok(files.length > 0);
  assert.deepEqual(
    files.filter((file) => !registered.has(file) && !EXCLUDED[file]),
    [],
  );
  assert.deepEqual(
    Object.keys(EXCLUDED).filter((file) => !files.includes(file) || registered.has(file)),
    [],
  );
});
