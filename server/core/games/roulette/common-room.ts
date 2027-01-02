/** 共通の部屋から見た ROULETTE。設定を読み、卓へ開始、退出、中止、次の試合を頼む。 */
import { readGameSettings } from "../../../../shared/games/roulette/settings.ts";
import type {
  CasinoGameRoom,
  CasinoGameStart,
  DedicatedRoomTransport,
} from "../../casino-games/game-room.ts";
import { endPracticeSettings } from "./modes/registry.ts";
import type { RouletteSeed } from "./room.ts";

const seedOf = ({ host, members, npcs, settings, replay }: CasinoGameStart): RouletteSeed => ({
  host,
  members: [...members],
  npcs,
  settings,
  replay,
});

export function createRouletteGameRoom(
  transport: DedicatedRoomTransport<RouletteSeed>,
): CasinoGameRoom {
  const { leave, abort, next, status } = transport;
  return {
    parseSettings: (value) => readGameSettings(value) ?? undefined,
    invalidSettingsCode: "invalid",
    // 練習は、NPCなしで遊ぶ。
    allowsNpcs: (value) => readGameSettings(value)?.mode !== "practice",
    drawsNpcPersonalities: true,
    start(context) {
      const started = transport.start(seedOf(context));
      return started ? started.then(() => true) : true;
    },
    canReturn: () => transport.canReturn(),
    reset: () => transport.reset(),
    ...(leave && { leave }),
    ...(abort && {
      abort(settings) {
        // 練習を終えた後は、盤の区分だけを残す。
        const after = (aborted: boolean) =>
          aborted && { settings: endPracticeSettings(readGameSettings(settings) ?? undefined) };
        const aborted = abort();
        return typeof aborted === "boolean" ? after(aborted) : aborted.then(after);
      },
    }),
    ...(next && {
      next: (context) => next({ ...seedOf(context), request: context.request }),
    }),
    ...(status && { status }),
  };
}
