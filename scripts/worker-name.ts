// 配備の手順が使う。Wrangler の設定ファイル(JSONC)から、Worker の名前を出力する。
// `jq` は、JSONC で書ける末尾カンマとコメントを読めない。
import { readFileSync } from "node:fs";

/** 文字列の中身は変えずに、`pattern` に当たる部分を消す。 */
const removeOutsideStrings = (text: string, pattern: RegExp) =>
  text.replace(pattern, (match, string: string | undefined) => string ?? "");

const source = readFileSync(process.argv[2], "utf8");
const uncommented = removeOutsideStrings(source, /("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g);
const { name } = JSON.parse(
  removeOutsideStrings(uncommented, /("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g),
) as { name?: unknown };
if (typeof name !== "string" || !name)
  throw new Error(`Worker name is missing: ${process.argv[2]}`);
process.stdout.write(name);
