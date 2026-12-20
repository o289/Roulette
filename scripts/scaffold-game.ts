import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const id = process.argv[2];
if (!id || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id))
  throw new Error("ゲームIDは小文字ケバブケースで指定してください");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const target = path.join(root, "src/game", id);
await mkdir(target, { recursive: false });
await writeFile(
  path.join(target, "game.ts"),
  `import type { SplenderRoomSeed } from '../../../shared/splender-roulette.ts';\n\n/** 共通ルームの開始hookから確定seedを受け取り、専用試合を開始する。 */\nexport function start${id
    .split("-")
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join("")}(seed: SplenderRoomSeed): SplenderRoomSeed {\n  return seed;\n}\n`,
);
await writeFile(
  path.join(target, "room.tsx"),
  `import type { CasinoGameId } from '../../../shared/casino-games.ts';\nimport type { RoomCommand, RoomSnapshot } from '../../../shared/protocol.ts';\n\n/** 共通roomの同じ席を維持し、開始済みsnapshotの後だけ専用表示を接続する雛形。 */\nexport function ${id.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())}Room({ gameId, state, start }: { gameId: CasinoGameId; state: RoomSnapshot; start(command: RoomCommand): boolean }) {\n  if (state.floor?.targetGameId !== gameId) return null;\n  if (state.floor.phase !== 'game') return <section aria-label="ゲーム開始待機"><button type="button" onClick={() => start({ type: 'startSelectedGame', gameId })}>ゲーム開始</button></section>;\n  return <main data-game={gameId}>試合画面の接続点</main>;\n}\n`,
);
