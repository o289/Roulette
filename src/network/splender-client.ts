import {
  type SplenderCommand,
  type SplenderMessage,
  type SplenderPublicState,
  type SplenderReply,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import { syncServerClock } from "./server-clock.ts";

function socketAddress(roomId: string) {
  const endpoint = import.meta.env.PROD ? import.meta.env.VITE_ROOM_WS_URL : location.href;
  const url = new URL(`/api/rooms/${encodeURIComponent(roomId)}/splender/ws`, endpoint);
  url.protocol = url.protocol === "https:" || url.protocol === "wss:" ? "wss:" : "ws:";
  return url;
}

export function connectSplenderSession(
  roomId: string,
  name: string,
  token: string,
  onMessage: (value: SplenderReply) => void,
  onRetry: () => void,
) {
  let stopped = false;
  let joined = false;
  let retry: number | undefined;
  let timeout: number | undefined;
  let socket: WebSocket;

  function begin() {
    socket = new WebSocket(socketAddress(roomId));
    timeout = window.setTimeout(() => socket.close(), 8000);
    socket.onopen = () =>
      socket.send(JSON.stringify({ type: "join", name, token } satisfies SplenderMessage));
    socket.onmessage = (event) => {
      if (stopped || typeof event.data !== "string") return;
      let reply: SplenderReply;
      try {
        reply = JSON.parse(event.data) as SplenderReply;
      } catch {
        return;
      }
      if (reply.type === "state") syncServerClock(reply.state.serverTime);
      if (reply.type === "joined") {
        joined = true;
        window.clearTimeout(timeout);
      }
      if (
        reply.type === "left" ||
        (reply.type === "error" && (!joined || reply.code === "not_found" || reply.code === "full"))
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
        type: "command",
        gameId: state.gameId,
        round: state.round,
        revision: state.revision,
        command,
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
