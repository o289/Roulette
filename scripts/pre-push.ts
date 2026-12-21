import { spawnSync } from "node:child_process";

// push 前に `npm run autofix` を実行する。
// autofix で追跡中のファイルが書き換わった場合は、コミットされていない整形が残るため push を止める。
const run = (command: string, args: string[]) =>
  spawnSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const diff = () => run("git", ["diff", "--no-ext-diff"]).stdout;

const before = diff();
const fix = spawnSync("npm", ["run", "autofix"], { stdio: "inherit" });
if (fix.status !== 0) {
  console.error("\n[pre-push] npm run autofix が失敗したため、push を中止しました。");
  process.exit(1);
}
if (diff() !== before) {
  console.error(
    "\n[pre-push] npm run autofix がファイルを整形しました。\n" +
      "変更を確認してコミットしてから、もう一度 push してください。(確認: git diff)",
  );
  process.exit(1);
}
