import { useEffect, useRef, useState } from "react";
import { type SplenderSettings } from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { SPLENDER_PRESETS } from "../../../shared/games/splender-roulette/modes/simple.ts";
import {
  SETTINGS_READONLY_NOTE,
  SettingStepper,
  SettingsDialogFrame,
} from "../common/presentation/settings-dialog.tsx";

type SettingKey = "initialCoins" | "target" | "actionSeconds" | "betSeconds";
const SETTINGS: ReadonlyArray<{
  key: SettingKey;
  label: string;
  unit: string;
  values: readonly number[];
}> = [
  { key: "initialCoins", label: "開始コイン", unit: "", values: SPLENDER_PRESETS.initialCoins },
  { key: "target", label: "目標ポイント", unit: "", values: SPLENDER_PRESETS.target },
  { key: "actionSeconds", label: "行動時間", unit: "秒", values: SPLENDER_PRESETS.actions },
  { key: "betSeconds", label: "BET時間", unit: "秒", values: SPLENDER_PRESETS.bets },
];

type Request = { settings: SplenderSettings; resolve(saved: boolean): void };

/** SPLENDER ROULETTE のルール設定。部屋に反映されるか、失敗の知らせが来るまで「保存中」にする。 */
export function SplenderSettingsDialog({
  settings,
  editable,
  feedback,
  confirmDisabled,
  onDismiss,
  onSettings,
}: {
  settings: SplenderSettings;
  editable: boolean;
  feedback: string;
  confirmDisabled: boolean;
  onDismiss(): void;
  onSettings(settings: SplenderSettings): boolean;
}) {
  // 自分で選んだ項目だけを覚える。選んでいない項目は、いつも保存されている値を表示する。
  const [edits, setEdits] = useState<Partial<Pick<SplenderSettings, SettingKey>>>({});
  const draft = { ...settings, ...(editable ? edits : {}) };
  const request = useRef<Request | null>(null);

  function finish(saved: boolean) {
    request.current?.resolve(saved);
    request.current = null;
  }

  useEffect(() => {
    const sent = request.current?.settings;
    if (sent && SETTINGS.every(({ key }) => settings[key] === sent[key])) finish(true);
  }, [settings]);

  useEffect(() => {
    if (feedback) finish(false);
  }, [feedback]);

  function confirm() {
    if (SETTINGS.every(({ key }) => draft[key] === settings[key])) return Promise.resolve(true);
    // NPCの性格はこの画面で変えないので、確定する時点の値を送る。
    const next = { ...draft, npcPreferences: settings.npcPreferences };
    if (!onSettings(next)) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      request.current = { settings: next, resolve };
    });
  }

  function step(key: SettingKey, values: readonly number[], direction: -1 | 1) {
    const next = (values.indexOf(draft[key]) + direction + values.length) % values.length;
    setEdits((current) => ({ ...current, [key]: values[next] }));
  }

  return (
    <SettingsDialogFrame
      editable={editable}
      confirmDisabled={confirmDisabled}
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
              disabled={pending || confirmDisabled}
              onStep={editable ? (direction) => step(key, values, direction) : undefined}
            />
          ))}
          {!editable && <p className="game-settings-readonly">{SETTINGS_READONLY_NOTE}</p>}
        </section>
      )}
    </SettingsDialogFrame>
  );
}
