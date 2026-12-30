import { useEffect, useRef, useState } from "react";
import {
  INITIAL_CHIPS_OPTIONS,
  ROUND_OPTIONS,
  TURN_SECONDS_OPTIONS,
  type GrandSevenSettings,
} from "../../../shared/games/grand-seven/settings.ts";
import {
  SETTINGS_READONLY_NOTE,
  SettingStepper,
  SettingsDialogFrame,
} from "../common/presentation/settings-dialog.tsx";

const SETTINGS: ReadonlyArray<{
  key: keyof GrandSevenSettings;
  label: string;
  unit: string;
  values: readonly number[];
}> = [
  { key: "initialChips", label: "初期チップ", unit: "", values: INITIAL_CHIPS_OPTIONS },
  { key: "rounds", label: "ラウンド", unit: "ラウンド", values: ROUND_OPTIONS },
  { key: "turnSeconds", label: "制限時間", unit: "秒", values: TURN_SECONDS_OPTIONS },
];

type Request = { settings: GrandSevenSettings; resolve(saved: boolean): void };

const same = (a: GrandSevenSettings, b: GrandSevenSettings) =>
  SETTINGS.every(({ key }) => a[key] === b[key]);

/** GRAND SEVEN のルール設定。部屋に反映されるか、失敗の知らせが来るまで「保存中」にする。 */
export function GrandSevenSettingsDialog({
  settings,
  editable,
  feedback,
  onDismiss,
  onSettings,
}: {
  settings: GrandSevenSettings;
  editable: boolean;
  feedback: string;
  onDismiss(): void;
  onSettings(settings: GrandSevenSettings): boolean;
}) {
  // 自分で選んだ項目だけを覚える。選んでいない項目は、保存されている値を表示する。
  const [edits, setEdits] = useState<Partial<GrandSevenSettings>>({});
  const draft: GrandSevenSettings = { ...settings, ...(editable ? edits : {}) };
  const request = useRef<Request | null>(null);

  function finish(saved: boolean) {
    request.current?.resolve(saved);
    request.current = null;
  }

  useEffect(() => {
    if (request.current && same(settings, request.current.settings)) finish(true);
  }, [settings]);

  useEffect(() => {
    if (feedback) finish(false);
  }, [feedback]);

  function confirm() {
    if (same(draft, settings)) return Promise.resolve(true);
    if (!onSettings(draft)) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      request.current = { settings: draft, resolve };
    });
  }

  function step(key: keyof GrandSevenSettings, values: readonly number[], direction: -1 | 1) {
    const next = (values.indexOf(draft[key]) + direction + values.length) % values.length;
    setEdits((current) => ({ ...current, [key]: values[next] }));
  }

  return (
    <SettingsDialogFrame
      editable={editable}
      confirmDisabled={false}
      single
      onDismiss={onDismiss}
      onConfirm={confirm}
    >
      {(pending) => (
        <section aria-label="設定">
          {SETTINGS.map(({ key, label, unit, values }) => (
            <SettingStepper
              key={key}
              label={label}
              value={draft[key].toLocaleString("ja-JP") + unit}
              disabled={pending}
              onStep={editable ? (direction) => step(key, values, direction) : undefined}
            />
          ))}
          {!editable && <p className="game-settings-readonly">{SETTINGS_READONLY_NOTE}</p>}
        </section>
      )}
    </SettingsDialogFrame>
  );
}
