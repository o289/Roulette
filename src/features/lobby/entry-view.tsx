import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CreatedRoom } from "../../../shared/protocol.ts";
import { isRoomId, ROOM_CODE_LENGTH } from "../../../shared/protocol.ts";
import {
  createRoom,
  enterRoom,
  RoomAdmissionError,
  type EnteredRoom,
} from "../../network/room-client.ts";
import { EntranceScene, type Placard, type PlacardLayout } from "./entrance-scene.ts";
import type { EntrancePhase } from "./entrance-motion.ts";
import "../../styles/entry.css";
import { ENTRANCE_NOTE } from "../../game/presentation/webgl-error/webgl-error.tsx";

const PLACARDS: readonly { action: Placard; label: string; english: string }[] = [
  { action: "create", label: "部屋を作成", english: "CREATE ROOM" },
  { action: "join", label: "部屋に参加", english: "JOIN ROOM" },
];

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
  const viewport = useRef<HTMLDivElement>(null);
  const scene = useRef<EntranceScene | null>(null);
  const request = useRef<AbortController | null>(null);
  const created = useRef<CreatedRoom | null>(null);
  const [phase, setPhase] = useState<EntrancePhase>("door");
  const [ready, setReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [activeDoor, setActiveDoor] = useState(false);
  const [layout, setLayout] = useState<PlacardLayout>();
  const [placardsReady, setPlacardsReady] = useState(false);
  const [join, setJoin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const element = viewport.current;
      if (!element) return;
      try {
        const instance = new EntranceScene(element, setPhase, setLayout);
        scene.current = instance;
        void instance
          .load()
          .then(() => {
            if (scene.current === instance) setReady(true);
          })
          .catch(() => {
            if (scene.current === instance) {
              instance.dispose();
              scene.current = null;
              setLoadFailed(true);
            }
          });
      } catch {
        setLoadFailed(true);
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      scene.current?.dispose();
      scene.current = null;
      request.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (phase !== "reception") return;
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 210;
    const timer = window.setTimeout(() => setPlacardsReady(true), delay);
    return () => window.clearTimeout(timer);
  }, [phase]);

  function openDoor() {
    if (!ready) return;
    setActiveDoor(false);
    scene.current?.enter();
  }

  async function admit(roomId?: string) {
    if (request.current || !placardsReady) return;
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
      data-phase={ready ? phase : "loading"}
    >
      <div
        ref={viewport}
        className={activeDoor ? "casino-entry-scene is-door" : "casino-entry-scene"}
        onPointerMove={(event) => {
          if (ready && phase === "door")
            setActiveDoor(scene.current?.isDoorAt(event.clientX, event.clientY) ?? false);
        }}
        onPointerLeave={() => {
          if (activeDoor) setActiveDoor(false);
        }}
        onClick={(event) => {
          if (scene.current?.isDoorAt(event.clientX, event.clientY)) openDoor();
        }}
      />
      {loadFailed && (
        <p className="casino-entry-status" role="alert">
          入口を表示できませんでした。ページを再読み込みしてください。
        </p>
      )}
      {!loadFailed && phase === "door" && <p className="casino-entry-note">{ENTRANCE_NOTE}</p>}
      {ready && phase === "door" && (
        <button type="button" className="casino-entry-door-key" onClick={openDoor}>
          VIP専用扉を開く
        </button>
      )}
      {ready && (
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
      )}
      {phase === "reception" &&
        layout &&
        PLACARDS.map(({ action, label, english }) => (
          <button
            key={action}
            type="button"
            className="casino-entry-placard"
            style={layout[action]}
            aria-label={label}
            disabled={!placardsReady || busy || join}
            onClick={() => {
              if (action === "create") void admit();
              else {
                setMessage("");
                setJoin(true);
              }
            }}
          >
            <span>{english}</span>
            <small>{label}</small>
          </button>
        ))}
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
