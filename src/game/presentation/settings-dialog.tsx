import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import "../../styles/game-settings.css";

/** 参加者の設定画面に出す説明。 */
export const SETTINGS_READONLY_NOTE = "閲覧専用。設定はホストが変更できます。";

/** ルール設定のダイアログの枠。開閉、保存中、失敗の表示、下のボタンを持ち、ゲームの内容は知らない。 */
export function SettingsDialogFrame({
  editable,
  confirmDisabled = false,
  single = false,
  onDismiss,
  onConfirm,
  children,
}: {
  editable: boolean;
  confirmDisabled?: boolean;
  /** 内容が設定の1列だけの場合。 */
  single?: boolean;
  onDismiss(): void;
  /** false を返すと、失敗の文を出して開いたままにする。 */
  onConfirm(): Promise<boolean>;
  children(pending: boolean): ReactNode;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const confirmation = useRef(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const previous = document.activeElement;
    element.showModal();
    return () => {
      if (element.open) element.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  function dismiss() {
    if (!confirmation.current) onDismiss();
  }

  async function confirm() {
    if (!editable || confirmation.current || confirmDisabled) return;
    confirmation.current = true;
    setPending(true);
    setFailed(false);
    try {
      if (await onConfirm()) onDismiss();
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      confirmation.current = false;
      setPending(false);
    }
  }

  return (
    <dialog
      className={single ? "game-settings is-single" : "game-settings"}
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <header className="game-settings-header">
        <h1 id={titleId}>GAME SETTINGS</h1>
      </header>
      <div className="game-settings-content">{children(pending)}</div>
      <footer className="game-settings-footer">
        {failed && <p role="alert">設定を保存できませんでした。もう一度お試しください。</p>}
        {editable ? (
          <>
            <button type="button" onClick={dismiss} disabled={pending}>
              キャンセル
            </button>
            <button
              type="button"
              className="game-settings-confirm"
              disabled={pending || confirmDisabled}
              onClick={confirm}
            >
              {pending ? "保存中…" : "設定を確定する"}
            </button>
          </>
        ) : (
          <button type="button" onClick={dismiss}>
            閉じる
          </button>
        )}
      </footer>
    </dialog>
  );
}

/** 設定の1行。`onStep` がなければ、矢印を出さず値だけを表示する。 */
export function SettingStepper({
  label,
  value,
  disabled,
  onStep,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onStep?(direction: -1 | 1): void;
}) {
  return (
    <div className="game-settings-option" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="game-settings-value">
        {onStep && (
          <button
            type="button"
            aria-label={label + "を前の候補に変更"}
            disabled={disabled}
            onClick={() => onStep(-1)}
          >
            ←
          </button>
        )}
        <output>{value}</output>
        {onStep && (
          <button
            type="button"
            aria-label={label + "を次の候補に変更"}
            disabled={disabled}
            onClick={() => onStep(1)}
          >
            →
          </button>
        )}
      </div>
    </div>
  );
}
