import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "vite-plus/test";

const root = resolve(import.meta.dirname, "../..");
const hook = join(root, ".claude/hooks/guard-write.ts");
const inside = join(root, "src/main.tsx");
const EDIT_TOOLS = ["Edit", "Write", "NotebookEdit"];

function hookInput(tool: string, file: string, agent?: string): string {
  const key = tool === "NotebookEdit" ? "notebook_path" : "file_path";
  return JSON.stringify({
    hook_event_name: "PreToolUse",
    tool_name: tool,
    tool_input: { [key]: file },
    cwd: root,
    ...(agent ? { agent_id: "a1", agent_type: agent } : {}),
  });
}

function run(input: string, env: Record<string, string> = { CLAUDE_PROJECT_DIR: root }) {
  return spawnSync(process.execPath, ["--experimental-strip-types", hook], {
    input,
    encoding: "utf8",
    env: { PATH: process.env.PATH ?? "", ...env },
  });
}

/** 担当の定義の先頭(--- で囲まれた部分)を、項目名と値にする */
function agentDefinition(name: string): Map<string, string> {
  const text = readFileSync(join(root, `.claude/agents/${name}.md`), "utf8");
  const header = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(header, `${name}.md に先頭の定義がない`);
  const definition = new Map(
    header[1].split("\n").map((line): [string, string] => {
      const at = line.indexOf(":");
      return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
    }),
  );
  // description がない定義は、Claude Code に読み飛ばされる
  assert.ok(definition.get("description"), `${name}.md に description がない`);
  return definition;
}

const toolList = (value: string | undefined) => (value ?? "").split(",").map((tool) => tool.trim());

function assertBlocked(input: string, env?: Record<string, string>) {
  const result = run(input, env);
  assert.equal(result.status, 2, `止まっていない: ${input}\n${result.stderr}`);
  assert.match(result.stderr, /implementer/, "止めた理由に、実装担当に任せることが書かれていない");
}

function assertAllowed(input: string) {
  const result = run(input);
  assert.equal(result.status, 0, `止まった: ${input}\n${result.stderr}`);
}

test("まとめ役は、リポジトリ内のファイルを編集できない", () => {
  for (const tool of EDIT_TOOLS) assertBlocked(hookInput(tool, inside));
  assertBlocked(hookInput("Write", "src/new-file.ts"));
  for (const file of ["CLAUDE.md", "rules/テスト.md", ".claude/settings.json"]) {
    assertBlocked(hookInput("Edit", join(root, file)));
  }
});

test("実装担当は、リポジトリ内のファイルを編集できる", () => {
  const definition = agentDefinition("implementer");
  assert.equal(definition.get("name"), "implementer");
  assert.equal(definition.get("model"), "sonnet");
  assert.deepEqual(toolList(definition.get("tools")), [
    "Read",
    "Grep",
    "Glob",
    ...EDIT_TOOLS,
    "Bash",
  ]);
  for (const tool of EDIT_TOOLS) assertAllowed(hookInput(tool, inside, "implementer"));
});

test("実装担当以外の担当は、リポジトリ内のファイルを編集できない", () => {
  for (const agent of ["planner", "plan-reviewer", "code-reviewer", "general-purpose", "claude"]) {
    for (const tool of EDIT_TOOLS) assertBlocked(hookInput(tool, inside, agent));
  }
});

test("リポジトリの外の一時ファイルは、まとめ役でも書ける", () => {
  assertAllowed(hookInput("Write", join(tmpdir(), "review.diff")));
  assertAllowed(hookInput("Write", `${root}-other/note.md`));
  assertAllowed(hookInput("Edit", `${root}/../note.md`));
});

test("検査の入力が読めない時は、編集を止める", () => {
  assertBlocked("これはJSONではない");
  assertBlocked("");
  assertBlocked("null");
  assertBlocked(JSON.stringify({ tool_name: "Edit", tool_input: {} }));
  assertBlocked(hookInput("Edit", inside), {});
});

test("編集の道具を使う前に、検査が呼ばれる設定になっている", () => {
  const settings = JSON.parse(readFileSync(join(root, ".claude/settings.json"), "utf8"));
  const entry = settings.hooks.PreToolUse[0];
  for (const tool of EDIT_TOOLS) assert.match(tool, new RegExp(`^(?:${entry.matcher})$`));
  const call = entry.hooks[0];
  assert.equal(call.type, "command");
  // 非同期の検査は、編集を止められない
  assert.equal(call.async, undefined);
  assert.equal(call.asyncRewake, undefined);
  const runSetting = (agent?: string) =>
    spawnSync("sh", ["-c", call.command], {
      input: hookInput("Edit", inside, agent),
      encoding: "utf8",
      cwd: tmpdir(),
      env: { PATH: process.env.PATH ?? "", CLAUDE_PROJECT_DIR: root },
    });
  const main = runSetting();
  assert.equal(main.status, 2, main.stderr);
  // sh の書き間違いでも終了コード2になるため、検査が返す理由まで確かめる
  assert.match(main.stderr, /implementer/);
  const implementer = runSetting("implementer");
  assert.equal(implementer.status, 0, implementer.stderr);
});

test("計画書担当は、読む道具だけを持ち、モデルはOpus", () => {
  const definition = agentDefinition("plan-reviewer");
  assert.equal(definition.get("name"), "plan-reviewer");
  assert.equal(definition.get("model"), "opus");
  assert.deepEqual(toolList(definition.get("tools")), ["Read", "Grep", "Glob"]);
  // memory を付けると、読み書きの道具が自動で足される
  assert.equal(definition.get("memory"), undefined);
});

test("コード担当は、読む道具だけを持ち、モデルはSonnet", () => {
  const definition = agentDefinition("code-reviewer");
  assert.equal(definition.get("name"), "code-reviewer");
  assert.equal(definition.get("model"), "sonnet");
  assert.deepEqual(toolList(definition.get("tools")), ["Read", "Grep", "Glob"]);
  // memory を付けると、読み書きの道具が自動で足される
  assert.equal(definition.get("memory"), undefined);
});

test("計画担当は、編集の道具を使えない", () => {
  const definition = agentDefinition("planner");
  assert.equal(definition.get("name"), "planner");
  assert.equal(definition.get("model"), "sonnet");
  for (const tool of [...EDIT_TOOLS, "Agent"]) {
    assert.ok(toolList(definition.get("disallowedTools")).includes(tool), `${tool} が使える`);
  }
  assert.equal(definition.get("tools"), undefined, "コマンドなどの道具は、呼ぶ側から引き継ぐ");
});
