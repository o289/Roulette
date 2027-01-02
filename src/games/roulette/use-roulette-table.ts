import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WheelPhysicsState } from "../../../shared/games/common/wheel/wheel-physics.ts";
import type {
  RouletteCommand,
  RouletteTableMessage,
  RouletteTableSnapshot,
} from "../../../shared/games/roulette/roulette-protocol.ts";
import { rouletteTableConnector } from "../../network/roulette-room-client.ts";
import type { DedicatedConnection, EnteredRoom } from "../../network/room-client.ts";
import {
  rouletteMessageUpdate,
  rouletteStateAfterDisconnect,
  rouletteStateChanges,
  type RouletteStateChanges,
} from "./roulette-room-message.ts";

/** 画面の部品が、卓の知らせや切断に合わせて行うこと。 */
export type RouletteListener = {
  wheel(frame: WheelPhysicsState): void;
  state(
    update: RouletteStateChanges & {
      state: { owner: RouletteTableSnapshot["owner"]; wheel?: WheelPhysicsState | null };
    },
  ): void;
  disconnect(): void;
};

/**
 * ROULETTE の卓(専用の部屋)への接続と、卓の状態。
 * 試合が始まっている間だけつなぐ。
 *
 * 使う部品:
 * - rouletteTableConnector: 部屋番号の卓へ、WebSocket でつなぐ
 * - rouletteStateAfterDisconnect: 切断した時に、終了した試合の状態だけを残す
 */
export function useRouletteTable(entry: EnteredRoom, connected: boolean) {
  const [table, setTable] = useState<RouletteTableSnapshot>();
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  const [chipLimited, setChipLimited] = useState(false);
  const lastWheelFrame = useRef<WheelPhysicsState | null>(null);
  const link = useRef<DedicatedConnection | null>(null);
  const listeners = useRef(new Set<RouletteListener>());
  const listen = useCallback((listener: RouletteListener) => {
    listeners.current.add(listener);
    return () => void listeners.current.delete(listener);
  }, []);
  const connect = useMemo(
    () => entry.connectDedicated ?? rouletteTableConnector(entry.roomId),
    [entry.connectDedicated, entry.roomId],
  );

  useEffect(() => {
    if (!connected) return;
    /** 接続が切れた時と、閉じた時。終了した試合の結果は、見られるように残す。 */
    const lose = () => {
      lastWheelFrame.current = null;
      setTable(rouletteStateAfterDisconnect);
      setPending(false);
      setChipLimited(false);
    };
    /** 参加の返事の後、最初の状態がまだ届いていない。 */
    let entering = false;
    const receive = (reply: unknown) => {
      const message = reply as RouletteTableMessage;
      if (message.type === "joined") {
        entering = true;
        setPending(false);
        setStatus("");
        return;
      }
      if (message.type === "wheel") {
        lastWheelFrame.current = message.frame;
        for (const listener of listeners.current) listener.wheel(message.frame);
        // 着地したコマだけを、同じ回の卓の状態に入れる。
        if (message.frame.finished)
          setTable((current) =>
            current?.round.id === message.roundId ? { ...current, wheel: message.frame } : current,
          );
        return;
      }
      if (message.type === "error") {
        setPending(false);
        if (rouletteMessageUpdate(message)?.kind === "chipLimit") setChipLimited(true);
        else setStatus(message.code === "full" ? "満席です" : "操作を反映できませんでした");
        return;
      }
      const { state, accepted } = message;
      lastWheelFrame.current = state.wheel;
      // 1つの接続から届くので、順番は入れ替わらない。
      setTable(state);
      // 参加して最初の状態は、参加の知らせとして読む(選んでいたチップを消す)。
      const notice = entering ? { type: "joined" } : message;
      entering = false;
      const update = { ...rouletteStateChanges(notice, state, accepted), state };
      for (const listener of listeners.current) listener.state(update);
      if (accepted) {
        setPending(false);
        setStatus("");
        setChipLimited(false);
      }
    };
    const opened = connect({
      gameId: "roulette",
      onMessage: receive,
      onRetry() {
        for (const listener of listeners.current) listener.disconnect();
        lose();
        setStatus("再接続中");
      },
    });
    link.current = opened;
    return () => {
      link.current = null;
      opened.close();
      lose();
      setStatus("");
    };
  }, [connected, connect]);

  /** 卓の命令を送る。返事が来るまで、次の命令は送れない。 */
  const send = useCallback(
    (command: RouletteCommand) => {
      if (!table || !link.current?.send({ ...command, roundId: table.round.id })) return false;
      setStatus("");
      setPending(true);
      return true;
    },
    [table],
  );

  return {
    table,
    /** 共通の部屋が開始前の状態になったら、前の試合の状態を捨てる。 */
    discard: useCallback(() => setTable(undefined), []),
    status,
    setStatus,
    pending,
    chipLimited,
    lastWheelFrame,
    listen,
    listeners,
    send,
    /** 今の接続へ精算の完了を知らせる関数を返す。後で接続が替わっても、送り先は変わらない。 */
    settlementReporter() {
      const current = link.current;
      return (roundId: number) => void current?.post({ type: "settlementDone", roundId });
    },
  };
}
