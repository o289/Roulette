import { useCallback, useEffect, useRef, useState } from "react";
import type {
  GrandSevenCommand,
  GrandSevenPublicState,
} from "../../../shared/games/grand-seven/protocol.ts";
import type { ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import { connectGrandSevenSession } from "../../network/grand-seven-client.ts";
import { readRoomToken } from "../../network/room-client.ts";

type Room = {
  state: GrandSevenPublicState | null;
  /** 今の出来事が起きる前の状態。入り直した直後は、ない。 */
  before: GrandSevenPublicState | null;
  connected: boolean;
  /** つなぎ直さない失敗の案内。 */
  problem: string;
  /** 断られた操作の知らせ。次の状態が届いたら消す。 */
  rejected: string;
};

const EMPTY: Room = { state: null, before: null, connected: false, problem: "", rejected: "" };

/** GRAND SEVEN の専用の部屋の状態と送信。`active` の間だけつなぐ。 */
export function useGrandSevenRoom(roomId: string, owner: ChipOwner, active: boolean) {
  const [room, setRoom] = useState(EMPTY);
  const connection = useRef<ReturnType<typeof connectGrandSevenSession> | null>(null);

  useEffect(() => {
    if (!active) return;
    setRoom(EMPTY);
    const token = readRoomToken(roomId);
    if (!token) {
      setRoom({ ...EMPTY, problem: "参加情報を確認できません。部屋に入り直してください。" });
      return;
    }
    let joined = false;
    // つなぎ直した後の最初の状態は、前の状態を引き継がない。
    let fresh = true;
    const live = connectGrandSevenSession(
      roomId,
      `プレイヤー ${owner}`,
      token,
      (reply) => {
        if (reply.type === "joined") joined = true;
        else if (reply.type === "state") {
          const rejoined = fresh;
          fresh = false;
          setRoom((current) => ({
            state: reply.state,
            before: rejoined
              ? null
              : current.state?.step?.seq === reply.state.step?.seq
                ? current.before
                : current.state,
            connected: true,
            problem: "",
            rejected: "",
          }));
        } else if (!joined || reply.code === "not_found") {
          setRoom((current) => ({
            ...current,
            connected: false,
            problem: "ゲームの部屋が見つかりません。共通の部屋に入り直してください。",
          }));
        } else {
          setRoom((current) => ({ ...current, rejected: "操作を反映できませんでした" }));
        }
      },
      () => {
        joined = false;
        fresh = true;
        setRoom((current) => ({ ...current, connected: false }));
      },
    );
    connection.current = live;
    return () => {
      connection.current = null;
      live.close();
    };
  }, [active, roomId, owner]);

  const { state } = room;
  const send = useCallback(
    (command: GrandSevenCommand) => {
      if (state) connection.current?.send(command, state);
    },
    [state],
  );
  return { ...room, send };
}
