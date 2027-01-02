// 実装計画の図を撮影して PNG にする。
//
// 使い方: npm run figures:plan -- <入力.json> <出力先>
//   Noto Sans JP は Google Fonts から読み込む(通信が必要)。
//   PW_CHROMIUM_PATH があれば、その Chromium を使う。
//
// 入力の例(入れた図だけを作る。mark は "削除" か "追加"):
// {
//   "beforeAfter": {
//     "before": [{ "text": "赤いボタン", "mark": "削除" }],
//     "after": [{ "text": "金のボタン", "mark": "追加" }]
//   },
//   "decide": [{ "question": "ボタンの色は?", "options": [
//     { "name": "金", "description": "卓の色に合う", "recommended": true },
//     { "name": "赤", "description": "目立つ" }
//   ] }],
//   "check": [{ "place": "待機画面", "what": "卓が隠れないか" }]
// }

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type Browser } from "@playwright/test";
import { buildFigures, type Figure } from "./figures.ts";

const launchChromium = (): Promise<Browser> =>
  chromium.launch({ executablePath: process.env["PW_CHROMIUM_PATH"] || undefined });

/** 1つの図を撮る。Noto Sans JP が読み込めない時は、別の書体で撮らずに失敗する。 */
async function shoot(browser: Browser, { file, html }: Figure): Promise<Buffer> {
  const page = await browser.newPage({
    viewport: { width: 1600, height: 100 },
    deviceScaleFactor: 2,
  });
  await page.setContent(html, { waitUntil: "load" });
  const loaded = await page.evaluate(async () => {
    const text = document.body.textContent ?? "";
    for (const weight of [400, 700]) {
      const faces = await document.fonts.load(`${weight} 32px "Noto Sans JP"`, text);
      if (faces.length === 0) return false;
    }
    await document.fonts.ready;
    return true;
  });
  if (!loaded) throw new Error(`${file}: Noto Sans JP を読み込めません`);
  const image = await page.screenshot({ fullPage: true });
  await page.close();
  return image;
}

/** コマンドの本体。終了コードを返す。全部の図が撮れるまで、PNG は書き出さない。 */
export async function run(
  args: readonly string[],
  launch: () => Promise<Browser> = launchChromium,
  log: (message: string) => void = console.error,
): Promise<number> {
  const [inputPath, outDir] = args;
  if (!inputPath || !outDir) {
    log("使い方: npm run figures:plan -- <入力.json> <出力先>");
    return 1;
  }
  try {
    // 入力をすべて確認してから、ブラウザを起動する。
    const figures = buildFigures(JSON.parse(await readFile(inputPath, "utf8")));
    const browser = await launch();
    const images: [string, Buffer][] = [];
    try {
      for (const figure of figures) images.push([figure.file, await shoot(browser, figure)]);
    } finally {
      await browser.close();
    }
    await mkdir(outDir, { recursive: true });
    for (const [file, image] of images) {
      await writeFile(path.join(outDir, file), image);
      console.log(path.join(outDir, file));
    }
    return 0;
  } catch (error) {
    log(`図を作れませんでした: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await run(process.argv.slice(2));
}
