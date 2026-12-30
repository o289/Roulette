import type {
  GrandSevenCommand,
  GrandSevenMessage,
  GrandSevenPublicState,
  GrandSevenReply,
} from "../../shared/games/grand-seven/protocol.ts";
import { connectDedicatedRoom } from "./dedicated-room-client.ts";

export function connectGrandSevenSession(
  roomId: string,
  name: string,
  token: string,
  onMessage: (value: GrandSevenReply) => void,
  onRetry: () => void,
) {
  const connection = connectDedicatedRoom<GrandSevenReply>({
    gameId: "grand-seven",
    roomId,
    name,
    token,
    onMessage,
    onRetry,
  });
  return {
    send(command: GrandSevenCommand, state: GrandSevenPublicState) {
      const request: GrandSevenMessage = {
        type: "command",
        gameId: state.gameId,
        decision: state.decision,
        command,
      };
      return connection.send(request);
    },
    close: connection.close,
  };
}
