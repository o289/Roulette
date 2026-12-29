import { defineConfig } from "vite-plus";
import { playwright } from "vite-plus/test/browser-playwright";

// 本物のブラウザで、画面の部品だけを動かすテスト(`npm run test:browser`)。
export default defineConfig({
  test: {
    include: ["tests/browser/**/*.test.tsx"],
    testTimeout: 60_000,
    browser: {
      enabled: true,
      headless: true,
      screenshotFailures: false,
      // 用意済みの Chromium を使う環境では、PW_CHROMIUM_PATH で場所を指定する(E2E と同じ)。
      provider: playwright({
        launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH || undefined },
      }),
      instances: [{ browser: "chromium" }],
    },
  },
});
