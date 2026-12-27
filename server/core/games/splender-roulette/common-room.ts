import {
  isSplenderSettings,
  type SplenderRoomSeed,
} from "../../../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../../../shared/games/splender-roulette/modes/simple.ts";
import { CHIP_OWNERS } from "../../../../shared/games/common/state/chip-model.ts";
import type { CasinoGameRoom } from "../../casino-games/game-room.ts";

export type SplenderRoomTransport = {
  start(seed: SplenderRoomSeed): void | Promise<void>;
  canReturn(): boolean | Promise<boolean>;
  reset(): void | Promise<void>;
};

const owners = Object.keys(CHIP_OWNERS) as (keyof typeof CHIP_OWNERS)[];

export function createSplenderGameRoom(transport: SplenderRoomTransport): CasinoGameRoom {
  return {
    tracksExternalMatch: true,
    closeAdmissionDuringTransition: true,
    canReturn: () => transport.canReturn(),
    reset: () => transport.reset(),
    parseSettings: (settings) => (isSplenderSettings(settings) ? settings : undefined),
    async start({ host, members, npcs, settings: submittedSettings }) {
      const settings = isSplenderSettings(submittedSettings)
        ? { ...submittedSettings }
        : defaultSplenderSettings();
      settings.npcPreferences = owners.flatMap((owner) => {
        const npc = npcs?.[owner];
        return npc ? [npc.preference] : [];
      });
      // 人が1人以上で、NPCを含めて2人以上いれば開始できる。
      if (members.length < 1 || members.length + settings.npcPreferences.length < 2) return false;
      await transport.start({
        host,
        members: owners.flatMap((owner, index) => {
          const member = members.find((entry) => entry.owner === owner);
          return member
            ? [
                {
                  id: owner,
                  token: member.token,
                  name: owner === host ? "ホスト" : `プレイヤー ${index + 1}`,
                },
              ]
            : [];
        }),
        settings,
      });
      return true;
    },
  };
}
