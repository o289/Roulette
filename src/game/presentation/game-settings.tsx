import { useId, useLayoutEffect, useRef, useState } from 'react';
import { GAME_MODES, cyclePreset, getGameMode, selectGameMode, type GameSettings } from '../../../shared/game-modes/settings.ts';
import type { PublicRoomSettings, RoomRole } from '../../../shared/public-room-state.ts';
import '../../styles/game-settings.css';

type GameSettingsProps = {
  open: boolean;
  role: RoomRole;
  room: PublicRoomSettings;
  onDismiss: () => void;
  onConfirm: (settings: GameSettings) => Promise<boolean>;
};

const numberFormat = new Intl.NumberFormat('ja-JP');

export function GameSettingsDialog({ open, room, role, onDismiss, onConfirm }: GameSettingsProps) {
  if (!open || room.phase !== 'waiting') return null;

  return <SettingsDialog key={role} settings={room.settings} role={role} onDismiss={onDismiss} onConfirm={onConfirm} />;
}

function SettingsDialog({
  settings, role, onDismiss, onConfirm,
}: Omit<GameSettingsProps, 'open' | 'room'> & { settings: GameSettings }) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const confirmation = useRef(false);
  const [draft, setDraft] = useState(settings);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const editable = role === 'host';
  const selected = editable ? draft : settings;
  const mode = getGameMode(selected.mode);
  const values: Readonly<Record<string, number>> = selected.values;

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previous = document.activeElement;
    const preventZoom = (event: WheelEvent) => {
      if (event.ctrlKey) event.preventDefault();
    };
    const preventGesture = (event: Event) => event.preventDefault();
    element.addEventListener('wheel', preventZoom, { passive: false });
    // Safari delivers trackpad pinch gestures as gesture events.
    element.addEventListener('gesturestart', preventGesture);
    element.addEventListener('gesturechange', preventGesture);
    element.showModal();
    return () => {
      element.removeEventListener('wheel', preventZoom);
      element.removeEventListener('gesturestart', preventGesture);
      element.removeEventListener('gesturechange', preventGesture);
      if (element.open) element.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  function dismiss() {
    if (!confirmation.current) onDismiss();
  }

  async function confirm() {
    if (!editable || confirmation.current) return;
    confirmation.current = true;
    setPending(true);
    setFailed(false);
    try {
      if (await onConfirm(draft)) onDismiss();
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      confirmation.current = false;
      setPending(false);
    }
  }

  return (
    <dialog className="game-settings" ref={dialog} aria-labelledby={titleId}
      onContextMenu={(event) => event.preventDefault()}
      onDragStart={(event) => event.preventDefault()}
      onAuxClick={(event) => event.preventDefault()}
      onCancel={(event) => { event.preventDefault(); dismiss(); }}>
      <header className="game-settings-header">
        <h1 id={titleId}>GAME SETTINGS</h1>
      </header>
      <div className="game-settings-content">
        <nav className="game-settings-modes" aria-label="ゲームルール選択">
          <h2>GAME MODE</h2>
          {editable ? GAME_MODES.map((definition) => (
            <button type="button" key={definition.id} aria-pressed={definition.id === mode.id}
              disabled={pending} onClick={() => setDraft((current) => selectGameMode(current, definition))}>
              {definition.name}
            </button>
          )) : <p className="game-settings-mode-name">{mode.name}</p>}
        </nav>
        <article className="game-settings-rules" aria-label="詳細ルール" tabIndex={0}>
          <h2>{mode.name}</h2>
          {mode.description.map((section) => (
            <section key={section.title}>
              <h3>{section.title}</h3>
              {section.text.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
            </section>
          ))}
        </article>
        <section className="game-settings-presets" aria-label="プリセット">
          <h2>設定</h2>
          {Object.entries(mode.presets).map(([key, preset]) => (
            <div className="game-settings-option" key={key} role="group" aria-label={preset.label}>
              <span>{preset.label}</span>
              <div className="game-settings-value">
                {editable && <button type="button" aria-label={preset.label + 'を前の候補に変更'} disabled={pending}
                  onClick={() => setDraft((current) => cyclePreset(current, key, -1))}>←</button>}
                <output>{numberFormat.format(values[key])}{preset.unit}</output>
                {editable && <button type="button" aria-label={preset.label + 'を次の候補に変更'} disabled={pending}
                  onClick={() => setDraft((current) => cyclePreset(current, key, 1))}>→</button>}
              </div>
            </div>
          ))}
          {!editable && <p className="game-settings-readonly">閲覧専用。設定はホストが変更できます。</p>}
        </section>
      </div>
      <footer className="game-settings-footer">
        {failed && <p role="alert">設定を保存できませんでした。もう一度お試しください。</p>}
        {editable ? <>
          <button type="button" onClick={dismiss} disabled={pending}>キャンセル</button>
          <button type="button" className="game-settings-confirm" disabled={pending} onClick={confirm}>
            {pending ? '保存中…' : '設定を確定する'}
          </button>
        </> : <button type="button" onClick={dismiss}>閉じる</button>}
      </footer>
    </dialog>
  );
}
