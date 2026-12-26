import {
  ROOM_ID,
  ROOMS_PATH,
  isRoomId,
  roomSocketPath,
  type CreatedRoom,
  type RoomCommand,
  type RoomMessage,
  type RoomRequest,
} from "../../shared/protocol.ts";
import { resetServerClock, syncServerClock } from "./server-clock.ts";

const ACTIVE_ROOM_KEY = "roulette-active-room";

export function readActiveRoom(): string | null {
  try {
    const roomId = sessionStorage.getItem(ACTIVE_ROOM_KEY);
    return roomId &&
      roomId !== ROOM_ID &&
      isRoomId(roomId) &&
      sessionStorage.getItem(`roulette-room:${roomId}`)
      ? roomId
      : null;
  } catch {
    return null;
  }
}

export function clearActiveRoom() {
  try {
    sessionStorage.removeItem(ACTIVE_ROOM_KEY);
  } catch {
    /* プライベートストレージは利用できない */
  }
}

export function readRoomToken(roomId: string): string | undefined {
  try {
    return sessionStorage.getItem(`roulette-room:${roomId}`) ?? undefined;
  } catch {
    return undefined;
  }
}

export async function createRoom(signal?: AbortSignal): Promise<CreatedRoom> {
  const endpoint = import.meta.env.PROD ? import.meta.env.VITE_ROOM_WS_URL : location.href;
  const url = new URL(ROOMS_PATH, endpoint);
  if (url.protocol === "wss:") url.protocol = "https:";
  if (url.protocol === "ws:") url.protocol = "http:";
  const response = await fetch(url, { method: "POST", signal });
  if (response.status === 429)
    throw new RoomAdmissionError("部屋の作成が続いています。1分ほど待ってから作り直してください。");
  if (!response.ok) throw new Error(`Room creation failed: ${response.status}`);
  const created = (await response.json()) as CreatedRoom;
  try {
    sessionStorage.setItem(`roulette-room:${created.roomId}`, created.token);
  } catch {
    /* プライベートストレージは利用できない */
  }
  return created;
}

export function connectRoom(
  onMessage: (message: RoomMessage) => void,
  onDisconnect: () => void,
  roomId = ROOM_ID,
  initialToken?: string,
) {
  const endpoint = import.meta.env.PROD ? import.meta.env.VITE_ROOM_WS_URL : location.href;
  const url = new URL(roomSocketPath(roomId), endpoint);
  url.protocol = url.protocol === "https:" || url.protocol === "wss:" ? "wss:" : "ws:";
  const key = `roulette-room:${roomId}`;
  let token: string | undefined = initialToken;
  try {
    token ??= sessionStorage.getItem(key) ?? undefined;
  } catch {
    /* プライベートストレージは利用できない */
  }
  let socket: WebSocket;
  let retry: number | undefined;
  let timeout: number | undefined;
  let stopped = false;
  let joined = false;

  function connect() {
    socket = new WebSocket(url);
    timeout = window.setTimeout(() => socket.close(), 8000);
    socket.onopen = () => {
      if (stopped) return;
      const request: RoomRequest = { type: "join", token };
      socket.send(JSON.stringify(request));
    };
    socket.onmessage = ({ data }) => {
      if (stopped) return;
      const message = JSON.parse(data) as RoomMessage;
      // 画面へ渡すのが後になってもずれないように、受け取った瞬間に記録する。
      if (
        (message.type === "joined" || message.type === "state") &&
        message.state.serverTime !== undefined
      )
        syncServerClock(message.state.serverTime);
      if (message.type === "joined") {
        joined = true;
        token = message.token;
        try {
          sessionStorage.setItem(key, token);
        } catch {
          /* プライベートストレージは利用できない */
        }
      }
      if (
        message.type === "joined" ||
        message.type === "error" ||
        (message.type === "state" && message.accepted)
      ) {
        clearTimeout(timeout);
        timeout = undefined;
      }
      if (message.type === "left" || message.type === "roomClosed") {
        clearTimeout(timeout);
        joined = false;
        try {
          sessionStorage.removeItem(key);
        } catch {
          /* プライベートストレージは利用できない */
        }
        stopped = true;
        socket.close();
      }
      // 「replaced」で再接続すると、席を奪い合い続けるので、ここで止める。
      if (
        message.type === "error" &&
        (message.code === "full" || message.code === "not_found" || message.code === "replaced")
      ) {
        stopped = true;
        socket.close();
      }
      onMessage(message);
    };
    socket.onclose = () => {
      if (stopped) return;
      clearTimeout(timeout);
      joined = false;
      onDisconnect();
      if (!stopped) retry = window.setTimeout(connect, 1000);
    };
  }

  connect();
  return {
    send(command: RoomCommand, roundId: number) {
      if (!joined || socket.readyState !== WebSocket.OPEN || timeout !== undefined) return false;
      socket.send(JSON.stringify({ ...command, roundId } satisfies RoomRequest));
      timeout = window.setTimeout(() => socket.close(), 8000);
      return true;
    },
    endPractice() {
      if (!joined || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify({ type: "endPractice" } satisfies RoomRequest));
      return true;
    },
    leave(roundId?: number) {
      if (!joined || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify({ type: "leave", roundId } satisfies RoomRequest));
      return true;
    },
    completeSettlement(roundId: number) {
      if (joined && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "settlementDone", roundId } satisfies RoomRequest));
      }
    },
    close() {
      stopped = true;
      resetServerClock();
      clearTimeout(timeout);
      clearTimeout(retry);
      socket.close();
    },
  };
}

export class RoomAdmissionError extends Error {
  constructor(
    message: string,
    readonly code?: Extract<RoomMessage, { type: "error" }>["code"],
  ) {
    super(message);
  }
}

export async function restoreRoom(roomId: string, signal: AbortSignal): Promise<EnteredRoom> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await enterRoom(roomId, signal);
    } catch (error) {
      // 再読み込み中は前のページのソケットが一時的に席を保持することがある。
      if (
        signal.aborted ||
        attempt >= 2 ||
        !(error instanceof RoomAdmissionError) ||
        (error.code !== "full" && error.code !== undefined)
      )
        throw error;
      await new Promise<void>((resolve) => window.setTimeout(resolve, 1000));
    }
  }
}

type RoomListener = (message: RoomMessage) => void;
type RoomConnection = ReturnType<typeof connectRoom>;

export type EnteredRoom = {
  roomId: string;
  connection: RoomConnection;
  subscribe: (onMessage: RoomListener, onDisconnect: () => void) => () => void;
};

export function enterRoom(
  roomId: string,
  signal: AbortSignal,
  token?: string,
): Promise<EnteredRoom> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    let listener: { onMessage: RoomListener; onDisconnect: () => void } | undefined;
    let snapshot: Extract<RoomMessage, { type: "joined" }> | undefined;
    let admitted = false;
    let terminal: Extract<RoomMessage, { type: "left" | "roomClosed" }> | undefined;

    function fail(error: unknown) {
      connection.close();
      signal.removeEventListener("abort", cancel);
      reject(error);
    }

    const cancel = () => fail(signal.reason);
    const connection = connectRoom(
      (message) => {
        if (message.type === "joined") {
          snapshot = message;
          try {
            sessionStorage.setItem(ACTIVE_ROOM_KEY, roomId);
          } catch {
            /* プライベートストレージは利用できない */
          }
          if (!admitted) {
            admitted = true;
            signal.removeEventListener("abort", cancel);
            resolve({
              roomId,
              connection,
              subscribe(onMessage, onDisconnect) {
                const subscriber = { onMessage, onDisconnect };
                listener = subscriber;
                queueMicrotask(() => {
                  if (listener !== subscriber) return;
                  if (terminal) onMessage(terminal);
                  else if (snapshot) onMessage(snapshot);
                  else onDisconnect();
                });
                return () => {
                  if (listener === subscriber) listener = undefined;
                };
              },
            });
          }
        } else if (message.type === "left" || message.type === "roomClosed") {
          terminal = message;
        } else if (message.type === "wheel" && snapshot?.state.round.id === message.roundId) {
          snapshot = { ...snapshot, state: { ...snapshot.state, wheel: message.frame } };
        } else if (message.type === "state" && snapshot) {
          snapshot = { ...snapshot, state: message.state };
        } else if (!admitted && message.type === "error") {
          const error =
            message.code === "full"
              ? "満席です。"
              : message.code === "not_found"
                ? "部屋が見つかりません。"
                : "部屋に入れませんでした。";
          fail(new RoomAdmissionError(error, message.code));
          return;
        }
        listener?.onMessage(message);
      },
      () => {
        snapshot = undefined;
        if (admitted) listener?.onDisconnect();
        else fail(new RoomAdmissionError("部屋に接続できませんでした。"));
      },
      roomId,
      token,
    );
    signal.addEventListener("abort", cancel, { once: true });
  });
}
