import type { DurableObjectState, Request } from "@cloudflare/workers-types";
import {
  createGrandSevenRoom,
  GRAND_SEVEN_CHIP_VERSION,
  newGrandSevenRoom,
  type GrandSevenRoomCheckpoint,
  type GrandSevenSeed,
} from "../core/games/grand-seven/room.ts";
import { NPC_PERSONALITIES, type NpcSeat } from "../../shared/games/common/npc.ts";
import { CHIP_OWNERS } from "../../shared/games/common/state/chip-model.ts";
import type { GrandSevenReply } from "../../shared/games/grand-seven/protocol.ts";
import { isGrandSevenSettings } from "../../shared/games/grand-seven/settings.ts";
import { createDedicatedRoomObject } from "./dedicated-room-object.ts";
import { workerScheduler } from "./runtime.ts";

const isOwner = (value: unknown) => typeof value === "string" && Object.hasOwn(CHIP_OWNERS, value);

const isNpc = (npc: NpcSeat | undefined) =>
  typeof npc?.number === "number" && Object.hasOwn(NPC_PERSONALITIES, npc.personality ?? "");

function readSeed(input: unknown): GrandSevenSeed | null {
  const seed = input as GrandSevenSeed | null;
  if (!seed || !Array.isArray(seed.members) || !isGrandSevenSettings(seed.settings)) return null;
  const npcs = Object.entries(seed.npcs ?? {});
  const seats = [...seed.members.map((member) => member?.owner), ...npcs.map(([owner]) => owner)];
  if (
    !seed.members.every((member) => isOwner(member?.owner) && typeof member.token === "string") ||
    !seed.members.some((member) => member.owner === seed.host) ||
    !npcs.every(([owner, npc]) => isOwner(owner) && isNpc(npc)) ||
    new Set(seats).size !== seats.length ||
    seats.length < 2
  )
    return null;
  return seed;
}

/** GRAND SEVEN の本番の部屋。 */
export class GrandSevenRoom {
  private readonly host: ReturnType<typeof createDedicatedRoomObject>;

  constructor(context: DurableObjectState) {
    this.host = createDedicatedRoomObject<
      GrandSevenRoomCheckpoint,
      GrandSevenSeed,
      GrandSevenReply
    >(context, {
      key: "grand-seven-room",
      create: (checkpoint, save) => createGrandSevenRoom(checkpoint, workerScheduler, save),
      readSeed,
      fromSeed: newGrandSevenRoom,
      outdated: ({ chipVersion }) => chipVersion !== GRAND_SEVEN_CHIP_VERSION,
      notFound: { type: "error", code: "not_found" },
    });
  }

  fetch(request: Request) {
    return this.host.fetch(request);
  }

  alarm() {
    this.host.alarm();
  }
}
