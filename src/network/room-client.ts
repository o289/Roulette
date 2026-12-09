import { ROOM_ID, ROOMS_PATH, roomSocketPath, type CreatedRoom, type RoomCommand, type RoomMessage, type RoomRequest } from '../../shared/protocol.ts';

export async function createRoom(): Promise<CreatedRoom> {
  const endpoint = import.meta.env.PROD ? import.meta.env.VITE_ROOM_WS_URL : location.href;
  const url = new URL(ROOMS_PATH, endpoint);
  if (url.protocol === 'wss:') url.protocol = 'https:';
  if (url.protocol === 'ws:') url.protocol = 'http:';
  const response = await fetch(url, { method: 'POST' });
  if (!response.ok) throw new Error(`Room creation failed: ${response.status}`);
  const created = await response.json() as CreatedRoom;
  try { sessionStorage.setItem(`roulette-room:${created.roomId}`, created.token); } catch { /* private storage unavailable */ }
  return created;
}

export function connectRoom(onMessage: (message: RoomMessage) => void, onDisconnect: () => void, roomId = ROOM_ID, initialToken?: string) {
  const endpoint = import.meta.env.PROD ? import.meta.env.VITE_ROOM_WS_URL : location.href;
  const url = new URL(roomSocketPath(roomId), endpoint);
  url.protocol = url.protocol === 'https:' || url.protocol === 'wss:' ? 'wss:' : 'ws:';
  const key = `roulette-room:${roomId}`;
  let token: string | undefined = initialToken;
  try { token ??= sessionStorage.getItem(key) ?? undefined; } catch { /* private storage unavailable */ }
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
      const request: RoomRequest = { type: 'join', token };
      socket.send(JSON.stringify(request));
    };
    socket.onmessage = ({ data }) => {
      if (stopped) return;
      const message = JSON.parse(data) as RoomMessage;
      if (message.type === 'joined') {
        joined = true;
        token = message.token;
        try { sessionStorage.setItem(key, token); } catch { /* private storage unavailable */ }
      }
      if (message.type === 'joined' || message.type === 'error' || (message.type === 'state' && message.accepted)) {
        clearTimeout(timeout);
        timeout = undefined;
      }
      if (message.type === 'error' && (message.code === 'full' || message.code === 'not_found')) {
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
      retry = window.setTimeout(connect, 1000);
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
    completeSettlement(roundId: number) {
      if (joined && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'settlementDone', roundId } satisfies RoomRequest));
      }
    },
    close() {
      stopped = true;
      clearTimeout(timeout);
      clearTimeout(retry);
      socket.close();
    },
  };
}
