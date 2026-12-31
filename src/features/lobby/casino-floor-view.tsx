import { useEffect, useRef, useState } from "react";
import { CASINO_FLOOR_GAMES, type CasinoFloorGameId } from "../../../shared/casino-games.ts";
import type { RoomCommand, RoomSnapshot } from "../../../shared/protocol.ts";
import { CHIP_OWNERS, type ChipOwner } from "../../../shared/games/common/state/chip-model.ts";
import { CasinoGameCard } from "./casino-game-card.tsx";
import { CasinoMap } from "./casino-map.tsx";
import "../../styles/casino-floor.css";

export function CasinoFloorView({
  state,
  pending,
  sceneReady,
  sceneFailure,
  send,
  roomId,
  host,
  onInvite,
  onLeave,
  leaveError,
  inviteStatus,
  inviteUrl,
}: {
  state: RoomSnapshot;
  pending: boolean;
  sceneReady: boolean;
  sceneFailure: boolean;
  send(command: RoomCommand): boolean;
  roomId: string;
  host: boolean;
  onInvite(): void;
  onLeave(): void;
  leaveError: boolean;
  inviteStatus?: "copied" | "manual";
  inviteUrl: string;
}) {
  const floor = state.floor;
  const previousFocus = useRef<HTMLElement | null>(null);
  /** 開いている画面。ルーム情報か、説明を出すゲーム。 */
  const [dialog, setDialog] = useState<"room" | CasinoFloorGameId | null>(null);
  const currentGame = floor?.targetGameId
    ? CASINO_FLOOR_GAMES.find((game) => game.id === floor.targetGameId)
    : undefined;
  const pendingFloor = floor?.phase === "transitioning";

  useEffect(() => {
    if (floor?.phase !== "transitioning") return;
    // 入室が始まったら、説明画面を閉じて、準備中の表示を見せる。
    setDialog(null);
  }, [floor?.phase]);

  useEffect(() => {
    if (floor?.phase !== "transitioning" || (!sceneReady && !sceneFailure)) return;
    send({ type: sceneFailure ? "gameFailed" : "gameReady", transitionId: floor.transitionId });
    // `floor` 全体を依存にすると、状態が届くたびに送り直し、全員へ状態が配信され続ける。
    // 遷移の番号と段階が変わったときだけ送る。
  }, [floor?.phase, floor?.transitionId, sceneReady, sceneFailure, send]);

  useEffect(() => {
    if (!dialog) return;
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const container = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
    const focusable = () => [
      ...(container?.querySelectorAll<HTMLElement>(
        "button:not(:disabled), [href], input:not(:disabled)",
      ) ?? []),
    ];
    focusable()[0]?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setDialog(null);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0],
        last = items.at(-1)!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", keydown);
    return () => {
      window.removeEventListener("keydown", keydown);
      previousFocus.current?.focus();
    };
  }, [dialog]);

  return (
    <div className="casino-floor-view">
      {/* 準備中と失敗の表示の間は、裏の地図をキーボードでも操作できないようにする。 */}
      <div inert={pendingFloor || floor?.status === "failed"}>
        <CasinoMap onSelect={setDialog} />
      </div>
      {dialog && dialog !== "room" && (
        <CasinoGameCard
          gameId={dialog}
          host={host}
          disabled={pending || floor?.phase !== "floor"}
          onClose={() => setDialog(null)}
          onEnter={() =>
            send({
              type: "enterGame",
              gameId: dialog,
              transitionId: (floor?.transitionId ?? 0) + 1,
            })
          }
        />
      )}
      <nav className="casino-floor-toolbar" aria-label="ルーム操作">
        <button type="button" onClick={() => setDialog("room")}>
          ルーム情報
        </button>
        <button type="button" onClick={onLeave}>
          退出
        </button>
      </nav>
      {leaveError && (
        <p role="alert" className="casino-floor-alert">
          再接続してから退出してください
        </p>
      )}
      {pendingFloor && (
        <div className="casino-floor-loading" role="status">
          <strong>{currentGame?.name ?? "ROULETTE"}</strong>
          <span>テーブルを準備しています</span>
          <i />
        </div>
      )}
      {floor?.status === "failed" && (
        <div className="casino-floor-loading" role="alert">
          <strong>{currentGame?.name ?? "ROULETTE"}</strong>
          <span>テーブルの読み込みに失敗しました</span>
          {host && floor.targetGameId && (
            <button
              type="button"
              onClick={() =>
                send({
                  type: "enterGame",
                  gameId: floor.targetGameId!,
                  transitionId: floor.transitionId + 1,
                })
              }
            >
              再試行
            </button>
          )}
          {!host && <span>ホストの再試行を待っています</span>}
        </div>
      )}
      {dialog === "room" && (
        <div
          className="casino-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDialog(null);
          }}
        >
          <section
            className="casino-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="casino-modal-title"
          >
            <h2 id="casino-modal-title">ルーム情報</h2>
            <dl>
              <dt>ルームID</dt>
              <dd>{roomId}</dd>
              <dt>参加人数</dt>
              <dd>{state.players?.length ?? 0} / 6</dd>
              <dt>場所</dt>
              <dd>カジノフロア</dd>
            </dl>
            <ul>
              {state.players?.map((owner: ChipOwner) => (
                <li key={owner}>
                  <i style={{ background: CHIP_OWNERS[owner].color }} />
                  {CHIP_OWNERS[owner].name}
                  {owner === state.owner && "（自分）"}
                  {owner === state.owner && state.role === "host" && " · HOST"}
                </li>
              ))}
            </ul>
            <button type="button" onClick={onInvite}>
              招待リンクをコピー
            </button>
            {inviteStatus === "copied" && <p role="status">招待URLをコピーしました</p>}
            {inviteStatus === "manual" && (
              <input
                aria-label="招待URL"
                value={inviteUrl}
                readOnly
                onFocus={(event) => event.currentTarget.select()}
              />
            )}
            <button autoFocus type="button" onClick={() => setDialog(null)}>
              閉じる
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
