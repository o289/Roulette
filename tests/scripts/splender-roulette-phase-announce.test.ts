import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "vite-plus/test";
import { PHASE_ANNOUNCE_MS } from "../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import { ASSET_REGISTRY } from "../../src/app/dev-lab/asset-registry.ts";
import {
  announceBells,
  phaseAnnouncement,
} from "../../src/games/splender-roulette/phase-announce.ts";
import { splenderHud } from "../../src/games/splender-roulette/splender-ui-model.ts";

test("「phase-announce」は、splender-roulette のアセットとして登録表に載り、ファイルがある", () => {
  const entry = ASSET_REGISTRY.find(({ id }) => id === "phase-announce");
  assert.ok(entry);
  assert.equal(entry.game, "splender-roulette");
  for (const file of entry.source)
    assert.ok(existsSync(new URL(`../../${file}`, import.meta.url)), file);
});

test("フェーズ案内: BET受付に変わった時は、BETの案内を返す", () => {
  assert.equal(phaseAnnouncement("betweenRounds", "betting"), "bet");
  assert.equal(phaseAnnouncement("betting", "betting"), null);
});

test("フェーズ案内: 配当の後の最初の手番では、SPLENDERの案内を返す", () => {
  assert.equal(phaseAnnouncement("payout", "choosing"), "splender");
});

test("フェーズ案内: 全員がBETせず、BET受付から手番になった時も、SPLENDERの案内を返す", () => {
  assert.equal(phaseAnnouncement("betting", "choosing"), "splender");
});

test("フェーズ案内: 2人目以降の手番では、案内を返さない", () => {
  assert.equal(phaseAnnouncement("takingGems", "choosing"), null);
  assert.equal(phaseAnnouncement("takingNoble", "choosing"), null);
  assert.equal(phaseAnnouncement("choosing", "choosing"), null);
});

test("フェーズ案内: 画面を開いた直後は、案内を返さない", () => {
  assert.equal(phaseAnnouncement(null, "betting"), null);
  assert.equal(phaseAnnouncement(null, "choosing"), null);
});

test("フェーズ案内: ベルの音は、BETは下がる2音、SPLENDERは上がる3音を鳴らす", () => {
  const pitches = (kind: "bet" | "splender") => announceBells(kind).map(({ freq }) => freq);
  assert.deepEqual(pitches("bet"), [784, 659]);
  assert.deepEqual(pitches("splender"), [988, 1319, 1976]);
  for (const kind of ["bet", "splender"] as const)
    for (const { at, volume } of announceBells(kind)) {
      assert.ok(at >= 0 && at * 1000 < PHASE_ANNOUNCE_MS);
      assert.ok(volume > 0 && volume <= 1);
    }
});

test("SPLENDER: 残り時間の表示は、手番の持ち時間を超えない", () => {
  const settings = defaultSplenderSettings();
  const limit = settings.actionSeconds * 1000;
  const hud = splenderHud({
    phase: "choosing",
    round: 1,
    me: "red",
    active: "red",
    settings,
    players: [{ id: "red", name: "赤", connected: true, ready: true }],
    serverTime: 1000,
    deadline: 1000 + limit + PHASE_ANNOUNCE_MS,
  } as unknown as Parameters<typeof splenderHud>[0]);
  assert.equal(hud.timer?.remaining, "1:30");
});
