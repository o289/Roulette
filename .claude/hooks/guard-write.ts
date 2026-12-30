// 編集の道具を使う前に呼ばれる検査。実装担当でなければ、リポジトリ内の編集を止める。
// 終了コード2だけが編集を止める(1は、そのまま実行される)。
import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

const IMPLEMENTER = "implementer";

function block(reason: string): never {
  process.stderr.write(
    `${reason}\nリポジトリ内のファイルの編集は、${IMPLEMENTER} 担当に任せてください。\n`,
  );
  process.exit(2);
}

try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  if (input.agent_type === IMPLEMENTER) process.exit(0);

  const root = process.env.CLAUDE_PROJECT_DIR;
  const file = input.tool_input.file_path ?? input.tool_input.notebook_path;
  if (!root || typeof file !== "string") block("編集するファイルを確認できません。");

  const path = relative(root, resolve(input.cwd ?? root, file));
  const outside = path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path);
  if (!outside) block(`この担当は、${path} を編集できません。`);
} catch {
  block("検査の入力を読めません。");
}
