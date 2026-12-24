import { defineConfig, devices } from "@playwright/test";

const PORT = 5191;
const BASE_URL = `http://127.0.0.1:${PORT}`;

/** E2E(ブラウザ操作のテスト)の設定。画面とWebSocketは `npm run dev` の同じポートで提供される。 */
export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  // WebGL をCPUで描画するため重い。並列にしない。
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "off",
    headless: true,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: {
          // 環境変数があれば、導入済みのChromiumを使う(例: クラウド環境の /opt/pw-browsers/chromium)。
          executablePath: process.env.PW_CHROMIUM_PATH || undefined,
          args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
        },
      },
    },
  ],
  webServer: {
    command: "npm run dev",
    url: BASE_URL,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
