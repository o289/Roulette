import { readGameSettings } from "../../../../shared/games/roulette/settings.ts";
import { CHIP_OWNERS, type ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import type { CasinoGameRoom } from "../../casino-games/game-room.ts";
import { startStatistics } from "./modes/deathmatch/statistics.ts";
import { startGameMode } from "./modes/registry.ts";
import { drawNpcPersonalities } from "../../room/npc-roster.ts";
import type { RoomState } from "../../room/room-state.ts";

export type RouletteRoomBindings = {
  state: RoomState;
  now(): number;
  npcRandom(): number;
  readDriver(): { prepareBluff?(roundId: number): void } | undefined;
  prepareRound(replay: boolean): void;
  scheduleDeadline(): void;
};

const owners = Object.keys(CHIP_OWNERS) as ChipOwner[];

export function createRouletteGameRoom({
  state,
  now,
  npcRandom,
  readDriver,
  prepareRound,
  scheduleDeadline,
}: RouletteRoomBindings): CasinoGameRoom {
  return {
    parseSettings: (value) => readGameSettings(value) ?? undefined,
    invalidSettingsCode: "invalid",
    // 練習は、NPCなしで遊ぶ。
    allowsNpcs: (value) => readGameSettings(value)?.mode !== "practice",
    canStartAgain: () => state.room?.phase === "finished",
    start({ host, members, npcs, replay, settings: chosen }) {
      const driver = readDriver();
      if (!driver || !state.room || state.room.phase === "playing") return false;
      const rankedFinished =
        state.room.phase === "finished" && Boolean(state.deathmatch?.competition);
      if (replay !== rankedFinished) return false;
      const settings = readGameSettings(chosen);
      const humans = members.map(({ owner }) => owner);
      if (!settings || !humans.includes(host)) return false;
      const players =
        settings.mode === "practice"
          ? humans
          : [...humans, ...owners.filter((owner) => npcs?.[owner])];
      if (
        players.length < (settings.mode === "bluff" ? 3 : 2) ||
        (settings.mode === "bluff" && !driver.prepareBluff)
      )
        return false;

      const started = startGameMode(settings, players, now());
      state.room = { phase: "playing", settings };
      state.ledger = started.ledger;
      if (started.kind === "practice") {
        state.practice = started.practice;
        state.deathmatch = undefined;
        state.statistics = undefined;
      } else {
        state.practice = undefined;
        if (npcs && !replay) state.npcs = drawNpcPersonalities(npcs, npcRandom);
        state.deathmatch = state.npcs ? { ...started.match, npcs: state.npcs } : started.match;
        state.statistics = startStatistics(started.match, started.initialFunds);
      }
      state.round = { id: state.round.id + 1, phase: "open" };
      state.wheel = null;
      state.bluff = undefined;
      if (replay) state.settlement = null;
      prepareRound(replay);
      return true;
    },
    afterStart: scheduleDeadline,
  };
}
