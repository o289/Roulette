import { isRoomId, type CreatedRoom } from '../../shared/protocol.ts';
import { SPLENDER_ROOMS_PATH, type SplenderCommand, type SplenderMessage, type SplenderPublicState, type SplenderReply } from '../../shared/splender-roulette.ts';

function address(path: string, socket: boolean) {
  const endpoint = import.meta.env.PROD ? import.meta.env.VITE_ROOM_WS_URL : location.href;
  const url = new URL(path, endpoint);
  const secure = url.protocol === 'https:' || url.protocol === 'wss:';
  url.protocol = socket ? secure ? 'wss:' : 'ws:' : secure ? 'https:' : 'http:';
  return url;
}

export async function createSplenderSession(signal: AbortSignal): Promise<CreatedRoom> {
  const response = await fetch(address(SPLENDER_ROOMS_PATH, false), { method: 'POST', signal });
  if (!response.ok) throw new Error('部屋を作成できませんでした');
  const created = await response.json() as CreatedRoom;
  if (!isRoomId(created.roomId) || typeof created.token !== 'string') throw new Error('部屋IDを確認できませんでした');
  return created;
}

export function connectSplenderSession(roomId: string, name: string, token: string | null,
  onMessage: (value: SplenderReply) => void, onRetry: () => void) {
  const key = `splender-roulette-room:${roomId}`;
  try { token ??= sessionStorage.getItem(key); } catch { /* ストレージが無効な場合も参加できる。 */ }
  let stopped = false;
  let joined = false;
  let retry: number | undefined;
  let timeout: number | undefined;
  let socket: WebSocket;

  function begin() {
    socket = new WebSocket(address(`${SPLENDER_ROOMS_PATH}/${roomId}/ws`, true));
    timeout = window.setTimeout(() => socket.close(), 8000);
    socket.onopen = () => socket.send(JSON.stringify({ type: 'join', name, token } satisfies SplenderMessage));
    socket.onmessage = (event) => {
      if (stopped || typeof event.data !== 'string') return;
      let reply: SplenderReply;
      try { reply = JSON.parse(event.data) as SplenderReply; } catch { return; }
      if (reply.type === 'joined') {
        joined = true;
        token = reply.token;
        window.clearTimeout(timeout);
        try { sessionStorage.setItem(key, token); } catch { /* ストレージが無効な場合も対戦を継続する。 */ }
      }
      if (reply.type === 'left' || reply.type === 'error' && (!joined || reply.code === 'not_found' || reply.code === 'full')) {
        stopped = true;
        window.clearTimeout(timeout);
        socket.close();
      }
      if (reply.type === 'left') {
        try { sessionStorage.removeItem(key); } catch { /* 設定された保存先がない。 */ }
      }
      onMessage(reply);
    };
    socket.onclose = () => {
      joined = false;
      window.clearTimeout(timeout);
      if (stopped) return;
      onRetry();
      retry = window.setTimeout(begin, 1000);
    };
  }

  begin();
  return {
    send(command: SplenderCommand, state: SplenderPublicState) {
      if (!joined || socket.readyState !== WebSocket.OPEN) return false;
      const request: SplenderMessage = {
        type: 'command', gameId: state.gameId, round: state.round, revision: state.revision, command,
      };
      socket.send(JSON.stringify(request));
      return true;
    },
    close() {
      stopped = true;
      window.clearTimeout(retry);
      window.clearTimeout(timeout);
      socket.close();
    },
  };
}
