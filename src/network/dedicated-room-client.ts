import type { CasinoGameId } from "../../shared/casino-games.ts";
import { dedicatedSocketPath } from "../../shared/protocol.ts";
import { syncServerClock } from "./server-clock.ts";

/** 接続の処理が、届いた知らせの中で見る項目。 */
type ConnectionNotice = {
  type: string;
  code?: string;
  accepted?: string;
  state?: { serverTime?: number };
};

function socketAddress(gameId: CasinoGameId, roomId: string) {
  const endpoint = import.meta.env.PROD ? import.meta.env.VITE_ROOM_WS_URL : location.href;
  const url = new URL(dedicatedSocketPath(roomId, gameId), endpoint);
  url.protocol = url.protocol === "https:" || url.protocol === "wss:" ? "wss:" : "ws:";
  return url;
}

/** ゲーム専用の部屋との接続。参加し、切れた時はつなぎ直す。 */
export function connectDedicatedRoom<Reply extends { type: string }>({
  gameId,
  roomId,
  name,
  token,
  onMessage,
  onRetry,
  replyTimeoutMs,
}: {
  gameId: CasinoGameId;
  roomId: string;
  name: string;
  token: string;
  onMessage: (value: Reply) => void;
  onRetry: () => void;
  /** 渡すと、命令の返事を待つ。待っている間は次の命令を送らず、この時間返事がなければつなぎ直す。 */
  replyTimeoutMs?: number;
}) {
  let stopped = false;
  let joined = false;
  let retry: number | undefined;
  let timeout: number | undefined;
  let replyTimeout: number | undefined;
  let socket: WebSocket;

  function endReplyWait() {
    window.clearTimeout(replyTimeout);
    replyTimeout = undefined;
  }

  const open = () => joined && socket.readyState === WebSocket.OPEN;

  function begin() {
    socket = new WebSocket(socketAddress(gameId, roomId));
    timeout = window.setTimeout(() => socket.close(), 8000);
    socket.onopen = () => socket.send(JSON.stringify({ type: "join", name, token }));
    socket.onmessage = (event) => {
      if (stopped || typeof event.data !== "string") return;
      let reply: Reply;
      try {
        reply = JSON.parse(event.data) as Reply;
      } catch {
        return;
      }
      const { type, code, accepted, state } = reply as ConnectionNotice;
      if (type === "state" && state?.serverTime !== undefined) syncServerClock(state.serverTime);
      if (type === "error" || type === "joined" || (type === "state" && accepted)) endReplyWait();
      if (type === "joined") {
        joined = true;
        window.clearTimeout(timeout);
      }
      if (
        type === "left" ||
        (type === "error" && (!joined || code === "not_found" || code === "full"))
      ) {
        stopped = true;
        window.clearTimeout(timeout);
        socket.close();
      }
      onMessage(reply);
    };
    socket.onclose = () => {
      joined = false;
      window.clearTimeout(timeout);
      endReplyWait();
      if (stopped) return;
      onRetry();
      retry = window.setTimeout(begin, 1000);
    };
  }

  begin();
  return {
    /** 参加が済んでいない間と、返事を待っている間は送らず、false を返す。 */
    send(message: object) {
      if (!open() || replyTimeout !== undefined) return false;
      socket.send(JSON.stringify(message));
      if (replyTimeoutMs !== undefined)
        replyTimeout = window.setTimeout(() => socket.close(), replyTimeoutMs);
      return true;
    },
    /** 返事を待たずに送る。参加が済んでいない間は送らず、false を返す。 */
    post(message: object) {
      if (!open()) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
    close() {
      stopped = true;
      window.clearTimeout(retry);
      window.clearTimeout(timeout);
      endReplyWait();
      socket.close();
    },
  };
}
