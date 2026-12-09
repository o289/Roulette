import { defineConfig } from 'vite-plus';
import { rouletteRoom } from './server/dev/vite-plugin.ts';

export default defineConfig({
  plugins: [rouletteRoom()],
});
