import type { NpcRoster } from "../../../shared/games/common/npc.ts";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";

export type CasinoGameMember = { owner: ChipOwner; token: string };

export type CasinoGameStart = {
  host: ChipOwner;
  members: readonly CasinoGameMember[];
  npcs: NpcRoster | undefined;
  settings: unknown;
  replay: boolean;
};

export type CasinoGameRoom = {
  start(context: CasinoGameStart): boolean | Promise<boolean>;
  afterStart?(): void;
  tracksExternalMatch?: boolean;
  parseSettings?(settings: unknown): object | undefined;
  closeAdmissionDuringTransition?: boolean;
  canReturn?(): boolean | Promise<boolean>;
  reset?(): void | Promise<void>;
};
