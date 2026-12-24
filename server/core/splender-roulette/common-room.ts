import {
  defaultSplenderSettings,
  isSplenderSettings,
  type SplenderRoomSeed,
} from "../../../shared/splender-roulette.ts";
import { CHIP_OWNERS } from "../../../src/game/state/chip-model.ts";
import type { CasinoGameRoom } from "../casino-games/game-room.ts";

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
      if (members.length < 2) return false;
      const settings = isSplenderSettings(submittedSettings)
        ? { ...submittedSettings }
        : defaultSplenderSettings();
      settings.npcPreferences = owners.flatMap((owner) => {
        const npc = npcs?.[owner];
        return npc ? [npc.preference] : [];
      });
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
