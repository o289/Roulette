import { CHIP_OWNERS, type ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import { nextNpcNumber } from "./npc-roster.ts";
import type { RoomConnection, SendRoomMessage } from "../ports/connection.ts";
import type { CancelTimer } from "../ports/scheduler.ts";
import { broadcast } from "../websocket/broadcast.ts";
import type { Accepted, RoundDriver, Seat } from "../games/roulette/progress.ts";
import { createRouletteSharedRoom } from "../games/roulette/shared-room.ts";
import { parseRoomRequest } from "../websocket/handle-message.ts";
import { createRoomState, roomSnapshot, type RoomState } from "./room-state.ts";
import { CASINO_GAMES } from "../../../shared/casino-games.ts";
import {
  createCasinoGameRooms,
  DEFAULT_CASINO_GAME_ID,
  type CasinoGameBindings,
} from "../casino-games/registry.ts";
import type { CasinoGameMember } from "../casino-games/game-room.ts";

const owners = Object.keys(CHIP_OWNERS) as ChipOwner[];

export function createRoom(
  state: RoomState = createRoomState(),
  save?: (state: RoomState) => void,
  {
    now = Date.now,
    random = Math.random,
    npcRandom = Math.random,
    onDelete,
    casinoGames = {},
  }: {
    now?: () => number;
    random?: () => number;
    npcRandom?: () => number;
    onDelete?: () => void;
    casinoGames?: CasinoGameBindings;
  } = {},
) {
  let deleted = false;
  let gameStartPending = false;
  const gameRooms = createCasinoGameRooms(
    {
      state,
      now,
      npcRandom,
      readDriver: () => driver,
      prepareRound: (replay) => roulette.prepareRound(replay),
      scheduleDeadline: () => roulette.scheduleDeadline(),
    },
    casinoGames,
  );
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
  let driver: RoundDriver | undefined;
  let cancelFloorTimeout: CancelTimer | undefined;
  let floorReturnPending = false;
  const connectedOwners = () =>
    [...seats.values()].filter((seat) => seat.send).map((seat) => seat.owner);
  const npcOwners = () => owners.filter((owner) => state.npcs?.[owner]);
  const freeOwner = () => owners.find((owner) => !seats.has(owner) && !state.npcs?.[owner]);
  const snapshot = (owner: ChipOwner) =>
    roomSnapshot(state, owner, [...connectedOwners(), ...npcOwners()], now());
  const roulette = createRouletteSharedRoom({
    state,
    seats,
    now,
    random,
    npcRandom,
    isDeleted: () => deleted,
    driver: () => driver,
    publishState,
  });

  function publishState(sender?: Seat, accepted?: Accepted, skip?: Seat) {
    save?.(state);
    broadcast(
      [...seats.values()].filter((entry) => entry !== skip),
      (entry) => ({
        type: "state",
        state: snapshot(entry.owner),
        accepted: entry === sender ? accepted : undefined,
      }),
    );
    roulette.afterPublish();
  }

  function failFloorTransition(transitionId: number) {
    if (state.floor.phase !== "transitioning" || state.floor.transitionId !== transitionId) return;
    cancelFloorTimeout?.();
    state.floor = { ...state.floor, phase: "floor", status: "failed" };
    publishState();
  }

  function connectedMembers(): CasinoGameMember[] {
    return [...seats.values()].flatMap(({ owner, send, token }) =>
      send ? [{ owner, token }] : [],
    );
  }

  function releaseAbsentSeats(members: readonly CasinoGameMember[]) {
    for (const [owner, entry] of seats) {
      if (entry.send || members.some((member) => member.owner === owner)) continue;
      seats.delete(owner);
      delete state.sessions[owner];
    }
  }

  /** フロアに戻らず、遊んでいたゲームの待機画面(ルール設定)を開く。ホストだけが使える。 */
  function returnToSettings(seat: Seat) {
    const { floor } = state;
    if (seat.token !== state.hostToken || floor.phase !== "game" || floorReturnPending)
      return false;
    if (!roulette.resetFinishedMatch()) return false;
    state.floor = { ...floor, started: false };
    publishState(seat, "returnToSettings");
    return true;
  }

  function leave(seat: Seat) {
    const keepsRoom = roulette.keepsRoomOnLeave(seat);
    if (
      ((npcOwners().length || keepsRoom) && seats.size === 1) ||
      (seat.token === state.hostToken && !keepsRoom)
    ) {
      deleted = true;
      roulette.close();
      broadcast(seats.values(), (entry) => ({
        type: entry === seat ? "left" : "roomClosed",
      }));
      seats.clear();
      onDelete?.();
      return;
    }

    const { owner } = seat;
    seats.delete(owner);
    delete state.sessions[owner];
    seat.send?.({ type: "left" });
    seat.send = null;
    const wasAwaiting = roulette.dropPlayback(seat);
    if (keepsRoom) {
      if (seat.token === state.hostToken) state.hostToken = seats.values().next().value?.token;
      if (roulette.finishPlayback(wasAwaiting)) return;
    } else if (roulette.playerLeft(owner, wasAwaiting)) return;
    publishState();
  }

  return {
    rouletteVariant: roulette.rouletteVariant,
    bindRoundDriver(next: RoundDriver) {
      driver = next;
      roulette.resume();
      return () => {
        if (driver === next) {
          roulette.suspend();
          driver = undefined;
        }
      };
    },
    ...roulette.driverCalls,
    connect(send: SendRoomMessage, startRound?: (roundId: number) => void): RoomConnection {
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
              gameStartPending ||
              (state.floor.phase === "transitioning" &&
                selectedGameRoom()?.closeAdmissionDuringTransition);
            const free = !roulette.holdsSeats() && !existing && !admissionClosed && freeOwner();
            // 切断の知らせが届かないことがあるので、本人の合言葉なら古い接続から席を引き継ぐ。
            existing?.send?.({ type: "error", code: "replaced" });
            const unfinished = !!existing && roulette.dropPlayback(existing);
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
            if (state.room && state.room.phase !== "playing")
              publishState(undefined, undefined, seat);
            else save?.(state);
            roulette.finishPlayback(unfinished);
            return;
          }

          if (!seat || seat.send !== send) return;
          if (command.type === "leave") {
            if (
              !state.room ||
              (command.roundId !== undefined && command.roundId !== state.round.id) ||
              roulette.forbidsLeave(seat)
            )
              return reject();
            const departing = seat;
            seat = undefined;
            leave(departing);
            return;
          }
          if (command.type === "settlementDone") {
            roulette.settlementDone(seat, command.roundId);
            return;
          }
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
              !state.room ||
              state.room.phase === "playing" ||
              floor.phase === "transitioning" ||
              (usesSelection && state.room.phase !== "waiting") ||
              // 開始はゲーム画面だけ。設定は、既定のゲームならゲーム画面に入る前も受ける。
              (command.type === "startSelectedGame" &&
                (floor.phase !== "game" || floor.targetGameId !== gameId)) ||
              (command.type === "updateSelectedGameSettings" && gameId !== currentGameId()) ||
              (floor.started && !gameRoom?.canStartAgain?.()) ||
              gameStartPending ||
              floorReturnPending ||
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
            const host = seat;
            const members = connectedMembers();
            const accepted = command.type;
            const engine = gameRoom;
            function finish(started: boolean) {
              gameStartPending = false;
              if (!started) return reject();
              if (deleted || state.floor !== floor) return engine.reset?.();
              releaseAbsentSeats(members);
              state.floor = { ...floor, started: true };
              publishState(host, accepted);
              engine.afterStart?.();
            }
            function fail() {
              gameStartPending = false;
              reject();
            }
            gameStartPending = true;
            try {
              const started = gameRoom.start({
                host: host.owner,
                members,
                npcs: state.npcs,
                settings: floor.settings,
                replay: command.type === "rematch",
              });
              if (typeof started === "boolean") finish(started);
              else void started.then(finish).catch(fail);
            } catch {
              fail();
            }
            return;
          }
          if (command.type === "enterGame") {
            const game = CASINO_GAMES.find((entry) => entry.id === command.gameId);
            if (
              !isHost ||
              !game?.enterable ||
              !state.room ||
              state.room.phase !== "waiting" ||
              state.floor.phase !== "floor" ||
              !roulette.canEnterGame() ||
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
            cancelFloorTimeout = driver?.after(20_000, () =>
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
            if (
              !isHost ||
              command.roundId !== state.round.id ||
              command.transitionId !== state.floor.transitionId ||
              state.floor.phase !== "game" ||
              !roulette.canReturnToFloor() ||
              floorReturnPending ||
              gameStartPending
            )
              return reject();
            const completeReturn = () => {
              if (state.floor.phase !== "game" || state.floor.transitionId !== command.transitionId)
                return;
              floorReturnPending = false;
              roulette.resetForFloor();
              state.npcs = undefined;
              cancelFloorTimeout?.();
              publishState(seat, command.type);
            };
            const gameRoom = selectedGameRoom();
            const canReturn = gameRoom?.canReturn;
            if (state.floor.started && canReturn) {
              floorReturnPending = true;
              void Promise.resolve()
                .then(canReturn)
                .then(async (allowed) => {
                  if (!allowed) return reject();
                  await gameRoom?.reset?.();
                  completeReturn();
                })
                .catch(reject)
                .finally(() => {
                  floorReturnPending = false;
                });
            } else completeReturn();
            return;
          }
          if (command.type === "endPractice") {
            if (!roulette.handleEndPractice(seat, isHost)) return reject();
            return;
          }
          if (command.type === "returnToWaiting") {
            if (command.roundId !== state.round.id || !roulette.returnToWaiting(seat))
              return reject();
            return;
          }
          if (command.type === "returnToSettings") {
            if (command.roundId !== state.round.id || !returnToSettings(seat)) return reject();
            return;
          }
          if (command.roundId !== state.round.id) return reject();
          if (
            command.type === "addNpc" ||
            command.type === "configureNpc" ||
            command.type === "removeNpc"
          ) {
            if (
              !isHost ||
              state.room?.phase !== "waiting" ||
              state.floor.started ||
              gameStartPending ||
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
            return;
          }
          if (!roulette.handleMatchCommand(seat, command, isHost, startRound)) return reject();
        },
        disconnect() {
          // 引き継がれた古い接続が切れても、席は新しい接続のもの。
          if (!seat || deleted || seat.send !== send) return;
          const { owner } = seat;
          seat.send = null;
          if (state.floor.phase === "transitioning" && state.floor.required.includes(owner)) {
            failFloorTransition(state.floor.transitionId);
          }
          roulette.playerDisconnected(seat);
          if (
            !roulette.holdsSeats() &&
            !state.floor.started &&
            !gameStartPending &&
            seat.token !== state.hostToken &&
            roulette.canReleaseSeat(owner)
          ) {
            seats.delete(owner);
            delete state.sessions[owner];
            if (!state.room) save?.(state);
          }
          if (state.room && state.room.phase !== "playing") publishState();
          seat = undefined;
        },
      };
    },
  };
}
