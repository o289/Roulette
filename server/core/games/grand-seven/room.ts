import { npcLabel, type NpcRoster } from "../../../../shared/games/common/npc.ts";
import {
  CHIP_OWNERS,
  isChipDenomination,
  type ChipOwner,
} from "../../../../shared/games/common/state/chip-model.ts";
import type {
  GrandSevenCommand,
  GrandSevenMessage,
  GrandSevenReply,
} from "../../../../shared/games/grand-seven/protocol.ts";
import type { GrandSevenSettings } from "../../../../shared/games/grand-seven/settings.ts";
import type { CasinoGameMember, DedicatedRoom } from "../../casino-games/game-room.ts";
import type { Scheduler } from "../../ports/scheduler.ts";
import { createDedicatedRoom } from "../../room/dedicated-room.ts";
import { commandMatch } from "./commands.ts";
import { advance, nextWake, openRound } from "./flow.ts";
import { createMatch, type Match, type MatchSeat } from "./match.ts";
import { matchView } from "./view.ts";

/** 共通の部屋から届く、開始の内容。NPC の性格は決まっている。 */
export type GrandSevenSeed = {
  host: ChipOwner;
  members: readonly CasinoGameMember[];
  npcs?: NpcRoster;
  settings: GrandSevenSettings;
};

/** 保存する部屋の内容。 */
export type GrandSevenRoomCheckpoint = GrandSevenSeed & {
  match: Match | null;
  /** 保存した時の、チップの額面の版。ないものは、額面1があった古い保存。 */
  chipVersion?: number;
};
export const GRAND_SEVEN_CHIP_VERSION = 2;

export function newGrandSevenRoom(seed: GrandSevenSeed): GrandSevenRoomCheckpoint {
  return { ...structuredClone(seed), match: null, chipVersion: GRAND_SEVEN_CHIP_VERSION };
}

const owners = Object.keys(CHIP_OWNERS) as ChipOwner[];
const rejected: GrandSevenReply = { type: "error", code: "rejected" };

function asRecord(input: unknown): Record<string, unknown> | null {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : null;
}

function validCommand(input: unknown): input is GrandSevenCommand {
  const command = asRecord(input);
  switch (command?.type) {
    case "betChip":
      return typeof command.value === "number" && isChipDenomination(command.value);
    case "undoBet":
    case "clearBet":
    case "draw":
    case "cashOut":
    case "rematch":
      return true;
    default:
      return false;
  }
}

function read(raw: string): GrandSevenMessage | null {
  if (raw.length > 4096) return null;
  let value: Record<string, unknown> | null;
  try {
    value = asRecord(JSON.parse(raw));
  } catch {
    return null;
  }
  if (
    value?.type === "join" &&
    typeof value.name === "string" &&
    (value.token === null || typeof value.token === "string")
  )
    return { type: "join", name: value.name, token: value.token };
  if (
    value?.type === "command" &&
    typeof value.gameId === "string" &&
    typeof value.decision === "number" &&
    validCommand(value.command)
  )
    return {
      type: "command",
      gameId: value.gameId,
      decision: value.decision,
      command: value.command,
    };
  return null;
}

/** GRAND SEVEN の専用の部屋。 */
export function createGrandSevenRoom(
  checkpoint: GrandSevenRoomCheckpoint,
  scheduler: Scheduler,
  save: (data: GrandSevenRoomCheckpoint, wake: number | null) => void = () => {},
  random: () => number = Math.random,
): DedicatedRoom<GrandSevenReply> & { resume(): void } {
  const now = () => scheduler.now();
  const room = createDedicatedRoom<ChipOwner, GrandSevenMessage, GrandSevenReply>(scheduler, {
    read,
    unreadable: rejected,
    join(request) {
      if (request.type !== "join") return null;
      // 参加者は、共通の部屋で決まった人だけ。
      const member = checkpoint.members.find((entry) => entry.token === request.token);
      // 再戦に加わらなかった人は、その試合の席がないので断る。
      const seated =
        !!member && (checkpoint.match?.players.some(({ id }) => id === member.owner) ?? true);
      return seated ? { id: member.owner, token: member.token } : { error: rejected };
    },
    joined: (token) => ({ type: "joined", token }),
    entered() {},
    command(id, request, send) {
      if (request.type !== "command") return;
      const match = checkpoint.match;
      const current =
        !!match && request.gameId === match.gameId && request.decision === match.decision;
      if (current && request.command.type === "rematch") {
        if (rematch(id)) return;
      } else if (current && commandMatch(match, id, request.command, now())) {
        room.publish();
        progress();
        return;
      }
      // 画面の知らせが状態で消されないように、断りを最後に送る。
      if (match) send(view(id, match));
      send(rejected);
    },
    disconnected: () => undefined,
    view: (id) => (checkpoint.match ? view(id, checkpoint.match) : rejected),
    save() {
      save(checkpoint, checkpoint.match && nextWake(checkpoint.match));
    },
  });

  function view(id: ChipOwner, match: Match): GrandSevenReply {
    return {
      type: "state",
      state: matchView(match, id, checkpoint.host, now(), room.isConnected),
    };
  }

  function lineup(includes: (owner: ChipOwner) => boolean): MatchSeat[] {
    return owners.flatMap((owner, index): MatchSeat[] => {
      const npc = checkpoint.npcs?.[owner];
      if (npc) {
        const personality = npc.personality!;
        return [{ id: owner, name: npcLabel(npc), npc: { number: npc.number, personality } }];
      }
      if (!includes(owner) || !checkpoint.members.some((member) => member.owner === owner))
        return [];
      const name = owner === checkpoint.host ? "ホスト" : `プレイヤー ${index + 1}`;
      return [{ id: owner, name }];
    });
  }

  function start(seats: MatchSeat[]) {
    const match = createMatch(crypto.randomUUID(), checkpoint.settings, seats);
    // 出来事の番号は、再戦しても戻さない(画面は同じ番号を再生しない)。
    match.step = checkpoint.match?.step ?? null;
    openRound(match, now(), random);
    checkpoint.match = match;
    room.publish();
    progress();
  }

  /** ホストが、終わった試合を、接続中の人と NPC で始め直す。 */
  function rematch(id: ChipOwner) {
    const match = checkpoint.match!;
    if (id !== checkpoint.host || match.phase !== "finished" || now() < match.readyAt) return false;
    const seats = lineup(room.isConnected);
    if (seats.length < 2) return false;
    start(seats);
    return true;
  }

  function progress() {
    const match = checkpoint.match;
    if (!match) return;
    room.scheduleTimeout(nextWake(match), () => {
      if (checkpoint.match !== match) return;
      advance(match, now(), random);
      room.publish();
      progress();
    });
  }

  progress();

  return {
    connect: room.connect,
    startFromCommon() {
      if (checkpoint.match) return false;
      const seats = lineup(() => true);
      if (seats.length < 2) return false;
      start(seats);
      return true;
    },
    resume: progress,
    getPhase: () => checkpoint.match?.phase ?? "waiting",
    dispose: room.dispose,
  };
}
