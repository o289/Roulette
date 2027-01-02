/** ROULETTE の開始の規則。始められる内容なら、状態を書き換える処理を返す。 */
import { CHIP_OWNERS, type ChipOwner } from "../../../../shared/games/common/state/chip-model.ts";
import type { NpcRoster } from "../../../../shared/games/common/npc.ts";
import { readGameSettings } from "../../../../shared/games/roulette/settings.ts";
import { startStatistics } from "./modes/deathmatch/statistics.ts";
import { startGameMode } from "./modes/registry.ts";
import type { RouletteState } from "./room-state.ts";
import type { RoundDriver } from "./context.ts";

const owners = Object.keys(CHIP_OWNERS) as ChipOwner[];

export function prepareStart(
  state: RouletteState,
  {
    settings: chosen,
    replay,
    humans,
    npcs,
  }: {
    settings: unknown;
    replay: boolean;
    humans: readonly ChipOwner[];
    npcs: NpcRoster | undefined;
  },
  driver: RoundDriver | undefined,
  now: number,
) {
  if (!driver || !state.room || state.room.phase === "playing") return null;
  const rankedFinished = state.room.phase === "finished" && Boolean(state.deathmatch?.competition);
  if (replay !== rankedFinished) return null;
  const settings = readGameSettings(chosen);
  if (!settings) return null;
  const players =
    settings.mode === "practice" ? humans : [...humans, ...owners.filter((owner) => npcs?.[owner])];
  if (
    players.length < (settings.mode === "bluff" ? 3 : 2) ||
    (settings.mode === "bluff" && !driver.prepareBluff)
  )
    return null;

  return () => {
    const started = startGameMode(settings, players, now);
    state.npcs = npcs;
    state.room = { phase: "playing", settings };
    state.ledger = started.ledger;
    if (started.kind === "practice") {
      state.practice = started.practice;
      state.deathmatch = undefined;
      state.statistics = undefined;
    } else {
      state.practice = undefined;
      state.deathmatch = npcs ? { ...started.match, npcs } : started.match;
      state.statistics = startStatistics(started.match, started.initialFunds);
    }
    state.round = { id: state.round.id + 1, phase: "open" };
    state.wheel = null;
    state.bluff = undefined;
    if (replay) state.settlement = null;
  };
}
