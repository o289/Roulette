import {
  defaultSplenderSettings,
  SPLENDER_ASSETS,
  SPLENDER_GEMS,
  SPLENDER_PRESETS,
  type SplenderAction,
  type SplenderCommand,
  type SplenderMessage,
  type SplenderPublicState,
  type SplenderReply,
  type SplenderSeat,
  type SplenderSettings,
} from "../../../shared/splender-roulette.ts";
import type { SplenderRoomSeed } from "../../../shared/splender-roulette.ts";
import {
  isNpcPreference,
  npcLabel,
  NPC_PERSONALITIES,
  type NpcPersonality,
} from "../../../shared/game-modes/npc.ts";
import { CHIP_OWNERS, type ChipOwner } from "../../../src/game/state/chip-model.ts";
import type { Scheduler } from "../ports/scheduler.ts";
import { BLUFF_FRAME_MS, prepareBluffSpin } from "../game-modes/bluff/spin.ts";
import {
  createMatch,
  commandMatch,
  expireMatch,
  finishSpin,
  invalidateMatch,
  matchView,
  type Match,
} from "./state.ts";
import { splenderNpc } from "./npc.ts";

const owners = Object.keys(CHIP_OWNERS) as ChipOwner[];
const personalities = Object.keys(NPC_PERSONALITIES) as NpcPersonality[];
type Member = { id: ChipOwner; token: string; name: string };
export type SplenderRoomCheckpoint = {
  host: ChipOwner | null;
  members: Member[];
  settings: SplenderSettings;
  match: Match | null;
  revision: number;
};
type Send = (value: SplenderReply) => void;

export function newSplenderRoom(hostToken: string): SplenderRoomCheckpoint {
  return {
    host: "red",
    members: [{ id: "red", token: hostToken, name: "ホスト" }],
    settings: defaultSplenderSettings(),
    match: null,
    revision: 0,
  };
}

export function newSplenderRoomFromSeed(seed: SplenderRoomSeed): SplenderRoomCheckpoint {
  return {
    host: seed.host,
    members: structuredClone(seed.members),
    settings: structuredClone(seed.settings),
    match: null,
    revision: 0,
  };
}

function asRecord(input: unknown): Record<string, unknown> | null {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : null;
}
function validSettings(value: unknown): value is SplenderSettings {
  const s = asRecord(value);
  const isPreset = (list: readonly number[], target: unknown) =>
    typeof target === "number" && list.includes(target);
  return (
    !!s &&
    isPreset(SPLENDER_PRESETS.initialCoins, s.initialCoins) &&
    isPreset(SPLENDER_PRESETS.target, s.target) &&
    isPreset(SPLENDER_PRESETS.actions, s.actionSeconds) &&
    isPreset(SPLENDER_PRESETS.bets, s.betSeconds) &&
    Array.isArray(s.npcPreferences) &&
    s.npcPreferences.length <= 5 &&
    s.npcPreferences.every(isNpcPreference)
  );
}

function readAction(value: unknown): value is SplenderAction {
  const a = asRecord(value);
  if (!a) return false;
  switch (a.type) {
    case "takingGems":
      return Array.isArray(a.colors) && a.colors.every((color) => SPLENDER_GEMS.includes(color));
    case "upgrading":
      return true;
    case "reserving":
      return typeof a.cardId === "string"
        ? a.deck === undefined
        : a.deck === 1 || a.deck === 2 || a.deck === 3;
    case "buying": {
      const regular = asRecord(a.regularGems);
      return (
        typeof a.cardId === "string" &&
        (a.regularGems === undefined ||
          (regular !== null &&
            Object.entries(regular).every(
              ([kind, amount]) =>
                SPLENDER_GEMS.some((color) => kind === color) &&
                typeof amount === "number" &&
                Number.isSafeInteger(amount) &&
                amount >= 0,
            )))
      );
    }
    default:
      return false;
  }
}

function validCommand(value: unknown): value is SplenderCommand {
  const c = asRecord(value);
  if (!c) return false;
  switch (c.type) {
    case "start":
    case "rematch":
    case "undo":
    case "confirm":
    case "leave":
      return true;
    case "settings":
      return validSettings(c.settings);
    case "place":
      return (
        typeof c.betId === "string" &&
        typeof c.amount === "string" &&
        SPLENDER_ASSETS.some((asset) => asset === c.asset)
      );
    case "action":
      return readAction(c.action);
    case "noble":
      return typeof c.nobleId === "string";
    default:
      return false;
  }
}

function readMessage(raw: string): SplenderMessage | null {
  if (raw.length > 4096) return null;
  let value: Record<string, unknown> | null;
  try {
    value = asRecord(JSON.parse(raw));
  } catch {
    return null;
  }
  if (!value) return null;
  if (
    value.type === "join" &&
    typeof value.name === "string" &&
    (value.token === null || typeof value.token === "string")
  ) {
    return { type: "join", name: value.name, token: value.token };
  }
  if (
    value.type === "command" &&
    typeof value.gameId === "string" &&
    typeof value.round === "number" &&
    typeof value.revision === "number" &&
    validCommand(value.command)
  ) {
    return {
      type: "command",
      gameId: value.gameId,
      round: value.round,
      revision: value.revision,
      command: value.command,
    };
  }
  return null;
}

export function createSplenderRoom(
  checkpoint: SplenderRoomCheckpoint,
  scheduler: Scheduler,
  save: (data: SplenderRoomCheckpoint, wake: number | null) => void,
  random = Math.random,
  prepare = () => prepareBluffSpin("jewelry"),
  restore = (saved: { seed: number; pocket: number }) => prepareBluffSpin("jewelry", saved),
  commonRoomOnly = false,
) {
  const clients = new Map<ChipOwner, Send>();
  let cancel: (() => void) | undefined;
  let cancelFrames: (() => void) | undefined;
  let activeSpin: Match | undefined;
  let disposed = false;
  const now = Date.now;

  function connectedMember(id: ChipOwner) {
    return clients.has(id);
  }

  function seats(): SplenderSeat[] {
    const humans = checkpoint.members.map(({ id, name }) => ({
      id,
      name,
      connected: connectedMember(id),
    }));
    const available = owners.filter((owner) => !humans.some(({ id }) => id === owner));
    return [
      ...humans,
      ...checkpoint.settings.npcPreferences.slice(0, available.length).map((preference, index) => ({
        id: available[index],
        name: npcLabel({ number: index + 1, preference }),
        connected: true,
        npc:
          preference === "random"
            ? personalities[Math.floor(random() * personalities.length)]
            : preference,
      })),
    ];
  }

  function view(id: ChipOwner): SplenderPublicState {
    if (checkpoint.match) return matchView(checkpoint.match, id, checkpoint.host, now());
    return {
      gameId: "",
      revision: checkpoint.revision,
      round: 0,
      phase: "waiting",
      deadline: null,
      serverTime: now(),
      pocket: null,
      host: checkpoint.host,
      me: id,
      active: null,
      settings: checkpoint.settings,
      market: [],
      nobles: [],
      ranks: null,
      bets: [],
      settlements: [],
      mine: { rescueStreak: 0, rescues: [], nobleChoices: [] },
      players: checkpoint.members.map(({ id, name }) => ({
        id,
        name,
        connected: connectedMember(id),
        balance: {
          coin: "0",
          ruby: "0",
          sapphire: "0",
          emerald: "0",
          diamond: "0",
          onyx: "0",
          wild: "0",
        },
        owned: [],
        reserved: [],
        discountStage: 0,
        points: 0,
        totalBet: "0",
        ready: false,
      })),
    };
  }

  function publish() {
    const current = checkpoint.match;
    const nextWake =
      current?.phase === "spinning"
        ? (current.spinStartedAt ?? now()) + 60_000
        : (current?.deadline ?? null);
    save(checkpoint, nextWake);
    for (const [id, send] of clients) send({ type: "state", state: view(id) });
  }

  function progress() {
    if (disposed) return;
    cancel?.();
    const match = checkpoint.match;
    if (!match) return;
    if (match.phase === "spinning") {
      void playSpin(match);
      return;
    }
    if (match.deadline === null) return;
    cancel = scheduler.after(Math.max(0, match.deadline - now()), () => {
      if (checkpoint.match !== match || disposed) return;
      if (expireMatch(match, now(), random, splenderNpc)) publish();
      progress();
    });
  }

  async function playSpin(match: Match) {
    if (activeSpin === match) return;
    activeSpin = match;
    try {
      const replay = match.spinCheckpoint ? await restore(match.spinCheckpoint) : await prepare();
      if (disposed || checkpoint.match !== match || match.phase !== "spinning") return;
      match.spinCheckpoint = { seed: replay.seed, pocket: replay.pocket };
      match.spinStartedAt ??= now();
      publish();
      const start = match.spinStartedAt;
      function frame() {
        if (disposed || checkpoint.match !== match || match.phase !== "spinning") {
          cancelFrames?.();
          return;
        }
        const index = Math.min(
          replay.frames.length - 1,
          Math.floor(Math.max(0, now() - start) / BLUFF_FRAME_MS),
        );
        const next = replay.frames[index];
        for (const send of clients.values())
          send({ type: "wheel", gameId: match.gameId, roundId: match.round, frame: next });
        if (next.finished) {
          cancelFrames?.();
          if (finishSpin(match, replay.pocket, now())) publish();
          progress();
        }
      }
      cancelFrames = scheduler.every(BLUFF_FRAME_MS, frame);
      frame();
    } catch (error) {
      if (disposed || checkpoint.match !== match || match.phase !== "spinning") return;
      console.error("[splender-roulette] wheel preparation failed", error);
      activeSpin = undefined;
      match.spinCheckpoint = null;
      match.spinStartedAt = null;
      match.phase = "locked";
      match.deadline = now() + 2_000;
      match.revision++;
      publish();
      progress();
    }
  }

  function leave(id: ChipOwner) {
    clients.delete(id);
    checkpoint.members = checkpoint.members.filter((member) => member.id !== id);
    if (checkpoint.host === id) checkpoint.host = checkpoint.members[0]?.id ?? null;
    const match = checkpoint.match;
    if (match) {
      const player = match.players.find((member) => member.id === id);
      if (player) player.connected = false;
      invalidateMatch(match, now());
    }
    publish();
    progress();
  }

  function connect(send: Send) {
    let id: ChipOwner | undefined;
    return {
      receive(raw: string) {
        const request = readMessage(raw);
        if (!request) {
          send({ type: "error", code: "rejected" });
          return;
        }
        if (request.type === "join" && !id) {
          let member = checkpoint.members.find(
            (seat) => request.token !== null && seat.token === request.token,
          );
          if (commonRoomOnly && !member) {
            send({ type: "error", code: "rejected" });
            return;
          }
          if (
            !member &&
            (checkpoint.match ||
              checkpoint.members.length + checkpoint.settings.npcPreferences.length >=
                owners.length)
          ) {
            send({ type: "error", code: checkpoint.match ? "full" : "rejected" });
            return;
          }
          if (!member) {
            const next = owners.find(
              (owner) => !checkpoint.members.some((seat) => seat.id === owner),
            )!;
            member = {
              id: next,
              token: crypto.randomUUID(),
              name: `プレイヤー ${owners.indexOf(next) + 1}`,
            };
            checkpoint.members.push(member);
          }
          if (!checkpoint.match && !commonRoomOnly)
            member.name = request.name.trim().slice(0, 32) || member.name;
          checkpoint.host ??= member.id;
          id = member.id;
          clients.set(id, send);
          const player = checkpoint.match?.players.find((seat) => seat.id === id);
          if (player) player.connected = true;
          send({ type: "joined", token: member.token });
          publish();
          return;
        }
        if (request.type !== "command" || !id || clients.get(id) !== send) return;
        const { command } = request;
        const match = checkpoint.match;
        if (request.gameId !== (match?.gameId ?? "") || request.round !== (match?.round ?? 0)) {
          send({ type: "error", code: "rejected" });
          send({ type: "state", state: view(id) });
          return;
        }
        if (command.type === "leave") {
          leave(id);
          send({ type: "left" });
          return;
        }
        if (!match && command.type === "settings" && checkpoint.host === id) {
          if (command.settings.npcPreferences.length <= owners.length - checkpoint.members.length) {
            checkpoint.settings = structuredClone(command.settings);
            checkpoint.revision++;
            publish();
            return;
          }
        } else if (
          checkpoint.host === id &&
          ((!match && command.type === "start") ||
            (match &&
              command.type === "rematch" &&
              (match.phase === "finished" || match.phase === "invalid")))
        ) {
          const lineup = seats();
          if (lineup.length >= 2 && lineup.some((seat) => !seat.npc && seat.connected)) {
            // A random personality assigned in the first match is retained in a rematch.
            if (match)
              for (const seat of lineup)
                if (seat.npc)
                  seat.npc =
                    match.players.find((previous) => previous.npc && previous.name === seat.name)
                      ?.npc ?? seat.npc;
            checkpoint.match = createMatch(
              crypto.randomUUID(),
              checkpoint.settings,
              lineup,
              now(),
              random,
              splenderNpc,
            );
            publish();
            progress();
            return;
          }
        } else if (
          match &&
          (match.phase === "betting" || request.revision === match.revision) &&
          commandMatch(match, id, command, now(), random)
        ) {
          publish();
          progress();
          return;
        }
        send({ type: "error", code: "rejected" });
        send({ type: "state", state: view(id) });
      },
      disconnect() {
        if (!id || clients.get(id) !== send) return;
        clients.delete(id);
        const player = checkpoint.match?.players.find((seat) => seat.id === id);
        if (player) player.connected = false;
        publish();
      },
    };
  }

  if (checkpoint.match)
    for (const player of checkpoint.match.players) if (!player.npc) player.connected = false;
  progress();
  function startFromCommon() {
    if (checkpoint.match) return false;
    const lineup = seats().map((seat) => ({ ...seat, connected: seat.npc ? true : true }));
    if (lineup.length < 2) return false;
    checkpoint.match = createMatch(
      crypto.randomUUID(),
      checkpoint.settings,
      lineup,
      now(),
      random,
      splenderNpc,
    );
    publish();
    progress();
    return true;
  }

  return {
    connect,
    startFromCommon,
    resume: progress,
    getPhase: () => checkpoint.match?.phase ?? "waiting",
    dispose() {
      disposed = true;
      cancel?.();
      cancelFrames?.();
      clients.clear();
    },
  };
}
