// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { test } from "vite-plus/test";
import { DEFAULT_GAME_SETTINGS, type GameSettings } from "../../shared/games/roulette/settings.ts";
import { GameSettingsDialog } from "../../src/games/roulette/presentation/game-settings.tsx";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

/** ROULETTEの設定画面を開き、送られた設定と閉じた回数を記録する。 */
function openDialog({ role = "host" as "host" | "participant", saves = true } = {}) {
  const log = { sent: [] as GameSettings[], dismissed: 0 };
  render(
    <GameSettingsDialog
      open
      role={role}
      room={{ phase: "waiting", settings: DEFAULT_GAME_SETTINGS }}
      onDismiss={() => log.dismissed++}
      onConfirm={async (settings) => {
        log.sent.push(settings);
        return saves;
      }}
    />,
  );
  return log;
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const click = (name: string) => act(async () => void fireEvent.click(button(name)));

test("ルール設定: ホストが矢印で値を変えて確定すると、変えた設定が送られて画面が閉じる", async () => {
  const log = openDialog();
  await click("BET受付時間を次の候補に変更");
  await click("設定を確定する");
  assert.equal(log.sent.length, 1);
  assert.notDeepEqual(log.sent[0], DEFAULT_GAME_SETTINGS);
  assert.equal(log.dismissed, 1);
});

test("ルール設定: 保存に失敗すると、失敗の文が出て画面は開いたままになる", async () => {
  const log = openDialog({ saves: false });
  await click("設定を確定する");
  assert.match(screen.getByRole("alert").textContent!, /保存できませんでした/);
  assert.equal(log.dismissed, 0);
});

test("ルール設定: 参加者には矢印がなく、閉じることだけができる", async () => {
  const log = openDialog({ role: "participant" });
  assert.equal(screen.queryByRole("button", { name: /候補に変更/ }), null);
  assert.equal(screen.queryByRole("button", { name: "設定を確定する" }), null);
  await click("閉じる");
  assert.equal(log.dismissed, 1);
});

test("ルール設定: キャンセルすると、何も送らずに閉じる", async () => {
  const log = openDialog();
  await click("BET受付時間を次の候補に変更");
  await click("キャンセル");
  assert.deepEqual(log.sent, []);
  assert.equal(log.dismissed, 1);
});

test("ルール設定: 単位のない項目は、数値だけを表示する", () => {
  openDialog();
  const assets = within(screen.getByRole("group", { name: "初期資産" })).getByRole("status");
  assert.equal(assets.textContent, "5,000");
});
