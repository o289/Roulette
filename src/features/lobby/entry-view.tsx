import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { CreatedRoom } from "../../../shared/protocol.ts";
import { isRoomId, ROOM_CODE_LENGTH } from "../../../shared/protocol.ts";
import {
  createRoom,
  enterRoom,
  RoomAdmissionError,
  type EnteredRoom,
} from "../../network/room-client.ts";
import { StarrySky } from "./casino-decor.tsx";
import { EntranceArt } from "./entrance-art.tsx";
import { ReceptionArt } from "./reception-art.tsx";
import "../../styles/entry.css";
import { ENTRANCE_NOTE } from "../../game/presentation/webgl-error/webgl-error.tsx";

/** 扉が開いて、受付に切り替わるまでの時間。 */
const DOOR_MS = 1000;

const PLACARDS = [
  {
    action: "create",
    label: "部屋を作成",
    english: "CREATE ROOM",
    mark: "♛",
    note: "自分の部屋を作って、友達を招待する",
  },
  {
    action: "join",
    label: "部屋に参加",
    english: "JOIN ROOM",
    mark: "♣",
    note: "部屋IDを入れて、友達の部屋に入る",
  },
] as const;

function readRoomId(input: string) {
  const trimmed = input.trim();
  const id = trimmed.length === ROOM_CODE_LENGTH ? trimmed.toUpperCase() : trimmed.toLowerCase();
  return isRoomId(id) ? id : "";
}

export function EntryView({
  onEnter,
  invitedRoomId,
}: {
  onEnter: (room: EnteredRoom) => void;
  invitedRoomId: string | null;
}) {
  const host = useRef<HTMLElement>(null);
  const request = useRef<AbortController | null>(null);
  const created = useRef<CreatedRoom | null>(null);
  const [phase, setPhase] = useState<"door" | "opening" | "reception">("door");
  const [join, setJoin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    if (phase !== "opening") return;
    const timer = window.setTimeout(() => setPhase("reception"), DOOR_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  function openDoor() {
    if (phase !== "door") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPhase(reduced ? "reception" : "opening");
  }

  async function admit(roomId?: string) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setMessage("");
    setBusy(true);
    try {
      const target = roomId
        ? { roomId }
        : (created.current ??= await createRoom(controller.signal));
      const room = await enterRoom(
        target.roomId,
        controller.signal,
        "token" in target ? target.token : undefined,
      );
      if (controller.signal.aborted) room.connection.close();
      else onEnter(room);
    } catch (error) {
      if (!controller.signal.aborted)
        setMessage(
          error instanceof RoomAdmissionError
            ? error.message
            : "部屋に接続できませんでした。時間をおいてお試しください。",
        );
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function submitJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = readRoomId(String(new FormData(event.currentTarget).get("roomId") ?? ""));
    if (!id) {
      setMessage("部屋IDを確認してください。");
      return;
    }
    void admit(id);
  }

  return (
    <main
      className="casino-entry"
      ref={host}
      aria-label="カジノの入口"
      data-phase={phase}
      style={{ "--door-ms": `${DOOR_MS}ms` } as CSSProperties}
    >
      {phase !== "reception" && <StarrySky />}
      <div className="casino-entry-stage">
        {phase !== "reception" ? (
          <>
            <EntranceArt onDoor={openDoor} />
            <button
              type="button"
              className="casino-entry-bubble"
              aria-label="VIP専用扉を開く"
              onClick={openDoor}
            >
              <i aria-hidden="true">♦</i>
              <span>VIP専用扉を開く</span>
              <small>VIP DOOR</small>
            </button>
          </>
        ) : (
          <>
            <ReceptionArt />
            {PLACARDS.map(({ action, label, english, mark, note }) => (
              <button
                key={action}
                type="button"
                className="casino-entry-placard"
                data-action={action}
                aria-label={label}
                disabled={busy || join}
                onClick={() => {
                  if (action === "create") void admit();
                  else {
                    setMessage("");
                    setJoin(true);
                  }
                }}
              >
                <i aria-hidden="true">{mark}</i>
                <span>{label}</span>
                <small>{english}</small>
                <em>{note}</em>
              </button>
            ))}
          </>
        )}
      </div>
      {phase === "door" && <p className="casino-entry-note">{ENTRANCE_NOTE}</p>}
      <button
        className="casino-entry-fullscreen"
        type="button"
        aria-label="全画面の切り替え"
        title="全画面の切り替え"
        onClick={() => {
          const element = host.current;
          if (document.fullscreenElement === element)
            void document.exitFullscreen().catch(() => {});
          else void element?.requestFullscreen().catch(() => {});
        }}
      >
        ⛶
      </button>
      {phase === "reception" && !join && message && (
        <p className="casino-entry-status" role="alert">
          {message}
        </p>
      )}
      {join && (
        <JoinRoomForm
          initialRoomId={readRoomId(invitedRoomId ?? "")}
          busy={busy}
          message={message}
          onSubmit={submitJoin}
          onClose={() => {
            setJoin(false);
            setMessage("");
          }}
        />
      )}
    </main>
  );
}

function JoinRoomForm({
  initialRoomId,
  busy,
  message,
  onSubmit,
  onClose,
}: {
  initialRoomId: string;
  busy: boolean;
  message: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="casino-entry-join"
      aria-labelledby="join-room-heading"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <form onSubmit={onSubmit}>
        <h1 id="join-room-heading">部屋に参加</h1>
        <label>
          部屋ID
          <input
            name="roomId"
            type="text"
            required
            autoComplete="off"
            spellCheck={false}
            placeholder="英数字6文字"
            defaultValue={initialRoomId}
            maxLength={36}
            disabled={busy}
          />
        </label>
        {message && <p role="alert">{message}</p>}
        <div className="casino-entry-join-actions">
          <button type="button" onClick={onClose} disabled={busy}>
            戻る
          </button>
          <button type="submit" disabled={busy}>
            {busy ? "接続中…" : "参加する"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
