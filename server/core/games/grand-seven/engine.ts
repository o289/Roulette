import {
  DEFAULT_GRAND_SEVEN_SETTINGS,
  isGrandSevenSettings,
} from "../../../../shared/games/grand-seven/settings.ts";
import type { CasinoGameRoom, DedicatedRoomTransport } from "../../casino-games/game-room.ts";
import { drawNpcPersonalities } from "../../room/npc-roster.ts";
import type { GrandSevenSeed } from "./room.ts";

const readSettings = (input: unknown) => {
  if (!isGrandSevenSettings(input)) return undefined;
  const { initialChips, rounds, turnSeconds } = input;
  return { initialChips, rounds, turnSeconds };
};

export function createGrandSevenGameRoom(
  transport: DedicatedRoomTransport<GrandSevenSeed>,
): CasinoGameRoom {
  return {
    tracksExternalMatch: true,
    closeAdmissionDuringTransition: true,
    parseSettings: readSettings,
    async start({ host, members, npcs, settings }) {
      const total = members.length + Object.keys(npcs ?? {}).length;
      // 人が1人以上で、NPCを含めて2〜6人いれば開始できる。
      if (members.length < 1 || total < 2 || total > 6) return false;
      await transport.start({
        host,
        members: [...members],
        npcs: drawNpcPersonalities(npcs ?? {}, Math.random),
        settings: readSettings(settings) ?? { ...DEFAULT_GRAND_SEVEN_SETTINGS },
      });
      return true;
    },
    canReturn: () => transport.canReturn(),
    reset: () => transport.reset(),
  };
}
