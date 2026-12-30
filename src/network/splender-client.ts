import {
  type SplenderCommand,
  type SplenderMessage,
  type SplenderPublicState,
  type SplenderReply,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import { connectDedicatedRoom } from "./dedicated-room-client.ts";

export function connectSplenderSession(
  roomId: string,
  name: string,
  token: string,
  onMessage: (value: SplenderReply) => void,
  onRetry: () => void,
) {
  const connection = connectDedicatedRoom<SplenderReply>({
    gameId: "splender-roulette",
    roomId,
    name,
    token,
    onMessage,
    onRetry,
  });
  return {
    send(command: SplenderCommand, state: SplenderPublicState) {
      const request: SplenderMessage = {
        type: "command",
        gameId: state.gameId,
        round: state.round,
        revision: state.revision,
        command,
      };
      return connection.send(request);
    },
    close: connection.close,
  };
}
