import {
  SPLENDER_GEMS,
  isSplenderSettings,
  type SplenderAction,
  type SplenderCommand,
  type SplenderMessage,
  type SplenderPublicState,
  type SplenderReply,
  type SplenderSeat,
  type SplenderSettings,
} from "../../../../shared/games/splender-roulette/splender-roulette.ts";
import { defaultSplenderSettings } from "../../../../shared/games/splender-roulette/modes/simple.ts";
import type { SplenderRoomSeed } from "../../../../shared/games/splender-roulette/splender-roulette.ts";
import {
  npcLabel,
  NPC_PERSONALITIES,
  type NpcPersonality,
} from "../../../../shared/games/common/npc.ts";
import {
  CHIP_OWNERS,
  isChipDenomination,
  type ChipOwner,
} from "../../../../shared/games/common/state/chip-model.ts";
import type { Scheduler } from "../../ports/scheduler.ts";
import { createWheelSpinner } from "../../room/wheel-spinner.ts";
import {
  createMatch,
  commandMatch,
  expireMatch,
  finishPayout,
  finishSpin,
  markSettled,
  restartSpin,
  invalidateMatch,
  matchView,
  type Match,
} from "./state.ts";
import { splenderNpc } from "./npc.ts";
import { stakeFromPayload } from "./betting.ts";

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
    case "confirmBet":
    case "settlementDone":
    case "leave":
      return true;
    case "settings":
      return isSplenderSettings(c.settings);
    case "place":
      return typeof c.betId === "string" && stakeFromPayload(c.bet) !== null;
    case "exchange":
      return (
        typeof c.from === "number" &&
        typeof c.to === "number" &&
        isChipDenomination(c.from) &&
        isChipDenomination(c.to) &&
        typeof c.count === "number" &&
        Number.isSafeInteger(c.count)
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

/** 回転が、この時間を超えて続くときに備えた、保存先の起こす時刻(再起動後に、回転をやり直す)。 */
const MAX_SPIN_WAIT_MS = 60_000;

export function createSplenderRoom(
  checkpoint: SplenderRoomCheckpoint,
  scheduler: Scheduler,
  save: (data: SplenderRoomCheckpoint, wake: number | null) => void,
  random = Math.random,
  commonRoomOnly = false,
) {
  const clients = new Map<ChipOwner, Send>();
  let cancel: (() => void) | undefined;
  let activeSpin: Match | undefined;
  /** この部屋が、いま回転を実行している試合。メモリ上だけの印で、保存しない(再起動で消える)。 */
  const spinMatch = (roundId: number) => {
    const match = checkpoint.match;
    return match && match.round === roundId && match.phase === "spinning" ? match : undefined;
  };
  // ホイールは、ROULETTE と同じ物理演算の仕組みで、実時間に回す(出目は物理演算が決める)。
  const spinner = createWheelSpinner(
    {
      variant: () => "jewelry",
      publishWheel(roundId, frame) {
        const match = spinMatch(roundId);
        if (!match) return;
        for (const send of clients.values())
          send({ type: "wheel", gameId: match.gameId, roundId, frame });
      },
      failSpin(roundId) {
        const match = spinMatch(roundId);
        if (!match || !restartSpin(match, now())) return;
        activeSpin = undefined;
        publish();
        progress();
      },
      finishSpin(roundId, pocket) {
        const match = spinMatch(roundId);
        if (match && finishSpin(match, pocket, now())) publish();
        progress();
      },
    },
    console,
    scheduler,
    "splender-roulette",
  );
  let disposed = false;
  const now = () => scheduler.now();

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
          coin: { 1: 0, 10: 0, 100: 0, 1000: 0 },
          ruby: 0,
          sapphire: 0,
          emerald: 0,
          diamond: 0,
          onyx: 0,
          wild: 0,
        },
        owned: [],
        reserved: [],
        discountStage: 0,
        points: 0,
        totalBet: 0,
        ready: false,
      })),
    };
  }

  function publish() {
    const current = checkpoint.match;
    const nextWake =
      current?.phase === "spinning" ? now() + MAX_SPIN_WAIT_MS : (current?.deadline ?? null);
    save(checkpoint, nextWake);
    for (const [id, send] of clients) send({ type: "state", state: view(id) });
  }

  function progress() {
    if (disposed) return;
    cancel?.();
    const match = checkpoint.match;
    if (!match) return;
    if (match.phase === "spinning") {
      if (activeSpin !== match) {
        activeSpin = match;
        void spinner.spin(match.round);
      }
      return;
    }
    if (activeSpin) {
      activeSpin = undefined;
      spinner.cancel();
    }
    if (match.deadline === null) return;
    cancel = scheduler.after(Math.max(0, match.deadline - now()), () => {
      if (checkpoint.match !== match || disposed) return;
      if (expireMatch(match, now(), random, splenderNpc)) publish();
      progress();
    });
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
          // 配当の途中で入り直した人の演出は、待たない。ここでは、次の手番へは進めない。
          if (checkpoint.match) markSettled(checkpoint.match, id);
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
        if (command.type === "settlementDone") {
          // 遅れて届いた知らせや、同じ人の2回目は、エラーにせず無視する。
          if (match?.phase === "payout") {
            markSettled(match, id);
            finishPayout(match, now());
            publish();
            progress();
          }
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
        const advanced = !!checkpoint.match && finishPayout(checkpoint.match, now());
        publish();
        if (advanced) progress();
      },
    };
  }

  if (checkpoint.match)
    for (const player of checkpoint.match.players) if (!player.npc) player.connected = false;
  // 回転中に部屋が復元された(再起動)。実時間の回転は、途中から再開できないので、BETを残してやり直す。
  if (checkpoint.match && restartSpin(checkpoint.match, now())) publish();
  progress();
  function startFromCommon() {
    if (checkpoint.match) return false;
    // 専用卓へは開始の後に接続する。実際に接続するまで、演出の完了を待たない。
    const lineup = seats();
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
      spinner.dispose();
      clients.clear();
    },
  };
}
