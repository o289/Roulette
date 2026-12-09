import { defineConfig } from 'vite-plus';
import { rouletteRoom } from './server/dev/vite-plugin.mjs';

export default defineConfig({
  plugins: [rouletteRoom()],
});
