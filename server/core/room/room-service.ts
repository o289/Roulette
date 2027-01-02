import { CHIP_OWNERS, type ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import { nextNpcNumber } from "./npc-roster.ts";
import type { RoomConnection, SendRoomMessage } from "../ports/connection.ts";
import type { CancelTimer, Scheduler } from "../ports/scheduler.ts";
import { broadcast } from "../websocket/broadcast.ts";
import { parseRoomRequest } from "../websocket/handle-message.ts";
import { createRoomState, resetToFloor, roomSnapshot, type RoomState } from "./room-state.ts";
import { createRoomMatch, type Seat } from "./room-match.ts";
import { CASINO_GAMES } from "../../../shared/casino-games.ts";
import {
  createCasinoGameRooms,
  DEFAULT_CASINO_GAME_ID,
  defaultRoomSettings,
  type CasinoGameBindings,
} from "../casino-games/registry.ts";
import type { RoomMessage } from "../../../shared/protocol.ts";

const owners = Object.keys(CHIP_OWNERS) as ChipOwner[];

/** ゲームへ移る時に、全員の準備を待つ時間。 */
const FLOOR_TIMEOUT_MS = 20_000;

/**
 * 共通の部屋。入室、地図、NPC、待機中の設定と、試合の開始と終了の連絡を受け持つ。
 * 試合の進行は、ゲームごとの部屋が持つ。
 */
export function createRoom(
  state: RoomState = createRoomState(),
  save?: (state: RoomState) => void,
  {
    now = Date.now,
    npcRandom = Math.random,
    onDelete,
    casinoGames = {},
    after,
  }: {
    now?: () => number;
    npcRandom?: () => number;
    onDelete?: () => void;
    casinoGames?: CasinoGameBindings;
    /** 時間切れの予約。渡さなければ、時間切れにしない。 */
    after?: Scheduler["after"];
  } = {},
) {
  let deleted = false;
  const gameRooms = createCasinoGameRooms(casinoGames);
  const selectedGameRoom = () =>
    state.floor.targetGameId ? gameRooms[state.floor.targetGameId] : undefined;
  /** 今いるゲーム。ゲーム画面にいない時は、既定のゲーム。 */
  const currentGameId = () =>
    (state.floor.phase === "game" ? state.floor.targetGameId : null) ?? DEFAULT_CASINO_GAME_ID;
  const seats = new Map<ChipOwner, Seat>();
  for (const owner of owners) {
    const token = state.sessions[owner];
    if (token) seats.set(owner, { owner, token, send: null });
  }
  if (state.hostToken && ![...seats.values()].some((seat) => seat.token === state.hostToken)) {
    state.sessions[owners[0]] = state.hostToken;
    seats.set(owners[0], {
      owner: owners[0],
      token: state.hostToken,
      send: null,
    });
  }
  let cancelFloorTimeout: CancelTimer | undefined;
  const connectedOwners = () =>
    [...seats.values()].filter((seat) => seat.send).map((seat) => seat.owner);
  const npcOwners = () => owners.filter((owner) => state.npcs?.[owner]);
  const freeOwner = () => owners.find((owner) => !seats.has(owner) && !state.npcs?.[owner]);
  const snapshot = (owner: ChipOwner) =>
    roomSnapshot(state, owner, [...connectedOwners(), ...npcOwners()], now());

  function publishState(
    sender?: Seat,
    accepted?: Extract<RoomMessage, { type: "state" }>["accepted"],
    skip?: Seat,
  ) {
    save?.(state);
    broadcast(
      [...seats.values()].filter((entry) => entry !== skip),
      (entry: Seat): RoomMessage => ({
        type: "state",
        state: snapshot(entry.owner),
        accepted: entry === sender ? accepted : undefined,
      }),
    );
  }

  function failFloorTransition(transitionId: number) {
    if (state.floor.phase !== "transitioning" || state.floor.transitionId !== transitionId) return;
    cancelFloorTimeout?.();
    state.floor = { ...state.floor, phase: "floor", status: "failed" };
    publishState();
  }

  const match = createRoomMatch({
    state,
    seats,
    npcRandom,
    after,
    isDeleted: () => deleted,
    gameRoom: () => gameRooms[currentGameId()],
    npcCount: () => npcOwners().length,
    save: () => save?.(state),
    publishState,
    close(leaving) {
      deleted = true;
      cancelFloorTimeout?.();
      broadcast(seats.values(), (entry): RoomMessage => ({
        type: entry === leaving ? "left" : "roomClosed",
      }));
      seats.clear();
      onDelete?.();
    },
  });

  return {
    connect(send: SendRoomMessage): RoomConnection {
      let seat: Seat | undefined;
      const reject = () => send({ type: "error", code: "rejected" });

      return {
        receive(raw: string) {
          if (deleted) {
            send({ type: "roomClosed" });
            return;
          }
          const command = parseRoomRequest(raw);
          if (!command || (!seat && command.type !== "join")) {
            send({ type: "error", code: "invalid" });
            return;
          }

          if (command.type === "join") {
            if (seat) return;
            const existing = [...seats.values()].find((entry) => entry.token === command.token);
            const admissionClosed =
              !!state.floor.started ||
              match.isStarting() ||
              (state.floor.phase === "transitioning" &&
                selectedGameRoom()?.closeAdmissionDuringTransition);
            const free = !existing && !admissionClosed && freeOwner();
            // 切断の知らせが届かないことがあるので、本人の合言葉なら古い接続から席を引き継ぐ。
            existing?.send?.({ type: "error", code: "replaced" });
            seat =
              existing ?? (free ? { owner: free, token: crypto.randomUUID(), send } : undefined);
            if (!seat) {
              send({ type: "error", code: "full" });
              return;
            }
            seat.send = send;
            seats.set(seat.owner, seat);
            state.sessions[seat.owner] = seat.token;
            send({
              type: "joined",
              token: seat.token,
              state: snapshot(seat.owner),
            });
            publishState(undefined, undefined, seat);
            return;
          }

          if (!seat || seat.send !== send) return;
          if (command.type === "leave") {
            if (
              !state.hostToken ||
              (command.roundId !== undefined && command.roundId !== state.round.id)
            )
              return reject();
            const departing = seat;
            match.leave(departing, reject, () => {
              if (seat === departing) seat = undefined;
            });
            return;
          }
          if (command.type === "abortMatch") return match.abort(seat, reject);
          const isHost = seat.token === state.hostToken;
          if (
            command.type === "startSelectedGame" ||
            command.type === "updateSelectedGameSettings" ||
            command.type === "startGame" ||
            command.type === "rematch"
          ) {
            const floor = state.floor;
            const usesSelection = "gameId" in command;
            const gameId = usesSelection ? command.gameId : currentGameId();
            const gameRoom = gameRooms[gameId];
            if (
              !isHost ||
              command.roundId !== state.round.id ||
              floor.phase === "transitioning" ||
              (usesSelection && floor.started) ||
              // 開始はゲーム画面だけ。設定は、既定のゲームならゲーム画面に入る前も受ける。
              (command.type === "startSelectedGame" &&
                (floor.phase !== "game" || floor.targetGameId !== gameId)) ||
              (command.type === "updateSelectedGameSettings" && gameId !== currentGameId()) ||
              (floor.started && !gameRoom?.next) ||
              match.blocked() ||
              !gameRoom
            )
              return reject();
            if (command.type === "updateSelectedGameSettings") {
              const settings = gameRoom.parseSettings?.(command.settings);
              if (!settings) {
                const code = gameRoom.invalidSettingsCode;
                return code ? send({ type: "error", code }) : reject();
              }
              state.floor = { ...floor, settings };
              if (gameRoom.allowsNpcs?.(settings) === false) state.npcs = undefined;
              publishState(seat, command.type);
              return;
            }
            match.start(seat, gameRoom, command.type, reject);
            return;
          }
          if (command.type === "enterGame") {
            const game = CASINO_GAMES.find((entry) => entry.id === command.gameId);
            if (
              !isHost ||
              !game?.enterable ||
              state.floor.started ||
              state.floor.phase !== "floor" ||
              command.roundId !== state.round.id ||
              command.transitionId !== state.floor.transitionId + 1
            )
              return reject();
            if (!gameRooms[game.id]) return reject();
            const required = connectedOwners();
            // 残していた設定は、移動に失敗しても消えないように、持ったまま移る。
            const { settings } = state.floor;
            state.floor = {
              settings,
              phase: "transitioning",
              transitionId: command.transitionId,
              targetGameId: game.id,
              status: "loading",
              required,
              ready: [],
            };
            cancelFloorTimeout?.();
            cancelFloorTimeout = after?.(FLOOR_TIMEOUT_MS, () =>
              failFloorTransition(command.transitionId),
            );
            publishState(seat, command.type);
            return;
          }
          if (command.type === "gameReady" || command.type === "gameFailed") {
            const floor = state.floor;
            if (
              command.roundId !== state.round.id ||
              command.transitionId !== floor.transitionId ||
              floor.phase !== "transitioning" ||
              !floor.required.includes(seat.owner)
            )
              return reject();
            if (command.type === "gameFailed") {
              cancelFloorTimeout?.();
              state.floor = { ...floor, phase: "floor", status: "failed" };
            } else {
              const ready = floor.ready.includes(seat.owner)
                ? floor.ready
                : [...floor.ready, seat.owner];
              if (ready.length === floor.required.length) cancelFloorTimeout?.();
              const entered = ready.length === floor.required.length;
              const { settings, ...rest } = floor;
              // ゲームに入った時に、そのゲームで読めない設定(別のゲームのもの)を外す。
              const kept = !entered || selectedGameRoom()?.parseSettings?.(settings);
              state.floor = {
                ...rest,
                ...(kept && { settings }),
                phase: entered ? "game" : "transitioning",
                status: entered ? "ready" : "loading",
                ready,
              };
            }
            publishState(seat, command.type);
            return;
          }
          if (command.type === "returnToFloor") {
            if (command.roundId !== state.round.id) return reject();
            const host = seat;
            match.returnToFloor(
              host,
              command.transitionId,
              () => {
                // ルール設定は、既定に戻す。
                resetToFloor(state, defaultRoomSettings());
                state.npcs = undefined;
                cancelFloorTimeout?.();
                publishState(host, command.type);
              },
              reject,
            );
            return;
          }
          if (command.roundId !== state.round.id) return reject();
          if (command.type === "returnToWaiting") return match.returnToWaiting(seat, reject);
          if (command.type === "returnToSettings") return match.returnToSettings(seat, reject);
          if (
            !isHost ||
            state.floor.started ||
            match.blocked() ||
            gameRooms[currentGameId()]?.allowsNpcs?.(state.floor.settings) === false
          )
            return reject();
          const roster = { ...state.npcs };
          if (command.type === "addNpc") {
            const owner = freeOwner();
            const number = nextNpcNumber(roster);
            if (!owner || !number) return reject();
            roster[owner] = { number, preference: "random" };
          } else {
            const npc = roster[command.owner];
            if (!npc) return reject();
            if (command.type === "removeNpc") delete roster[command.owner];
            else
              roster[command.owner] = {
                number: npc.number,
                preference: command.preference,
              };
          }
          state.npcs = Object.keys(roster).length ? roster : undefined;
          publishState(seat, command.type);
        },
        disconnect() {
          // 引き継がれた古い接続が切れても、席は新しい接続のもの。
          if (!seat || deleted || seat.send !== send) return;
          const { owner } = seat;
          seat.send = null;
          if (state.floor.phase === "transitioning" && state.floor.required.includes(owner)) {
            failFloorTransition(state.floor.transitionId);
          }
          // 待機中の席は空ける。開始と退出の返事を待っている間は、残す。
          if (
            !state.floor.started &&
            !match.isStarting() &&
            !match.isLeaving(seat) &&
            seat.token !== state.hostToken
          ) {
            seats.delete(owner);
            delete state.sessions[owner];
          }
          publishState();
          seat = undefined;
        },
      };
    },
  };
}
