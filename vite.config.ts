import { defineConfig } from "vite-plus";
import { rouletteRoom } from "./server/dev/vite-plugin.ts";

export default defineConfig({
  plugins: [rouletteRoom()],
  test: {
    include: ["tests/{server,scripts}/**/*.test.ts", "tests/ui/**/*.test.tsx"],
    // 物理演算の事前計算など、vitestの初期値(5秒)では終わらないテストがある。
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
