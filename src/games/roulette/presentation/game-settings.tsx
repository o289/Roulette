import { bluffFrequencyLabel } from "../../../../shared/games/roulette/modes/bluff.ts";
import { useState } from "react";
import {
  GAME_MODES,
  cyclePreset,
  getGameMode,
  readGameSettings,
  selectGameMode,
  type GameSettings,
} from "../../../../shared/games/roulette/settings.ts";
import {
  DEFAULT_ROULETTE_VARIANT,
  type RouletteVariant,
} from "../../../../shared/games/common/roulette.ts";
import type {
  PublicRoomSettings,
  RoomRole,
} from "../../../../shared/games/roulette/public-room-state.ts";
import {
  SETTINGS_READONLY_NOTE,
  SettingStepper,
  SettingsDialogFrame,
} from "../../common/presentation/settings-dialog.tsx";

type GameSettingsProps = {
  open: boolean;
  role: RoomRole;
  room: PublicRoomSettings;
  onDismiss: () => void;
  onConfirm: (settings: GameSettings) => Promise<boolean>;
};

const numberFormat = new Intl.NumberFormat("ja-JP");

export function GameSettingsDialog({ open, room, role, onDismiss, onConfirm }: GameSettingsProps) {
  if (!open || room.phase !== "waiting") return null;

  return (
    <SettingsDialog
      key={role}
      settings={room.settings}
      role={role}
      onDismiss={onDismiss}
      onConfirm={onConfirm}
    />
  );
}

function SettingsDialog({
  settings,
  role,
  onDismiss,
  onConfirm,
}: Omit<GameSettingsProps, "open" | "room"> & { settings: GameSettings }) {
  const [draft, setDraft] = useState(settings);
  const editable = role === "host";
  const selected = editable ? draft : settings;
  const mode = getGameMode(selected.mode);
  const values: Readonly<Record<string, number>> = selected.values;

  return (
    <SettingsDialogFrame
      editable={editable}
      confirmDisabled={!readGameSettings(draft)}
      onDismiss={onDismiss}
      onConfirm={() => onConfirm(draft)}
    >
      {(pending) => (
        <>
          <nav className="game-settings-modes" aria-label="ゲームルール選択">
            <h2>GAME MODE</h2>
            {editable ? (
              GAME_MODES.map((definition) => (
                <button
                  type="button"
                  key={definition.id}
                  aria-pressed={definition.id === mode.id}
                  disabled={pending}
                  onClick={() => setDraft((current) => selectGameMode(current, definition))}
                >
                  {definition.name}
                </button>
              ))
            ) : (
              <p className="game-settings-mode-name">{mode.name}</p>
            )}
            <div className="game-settings-variants" role="group" aria-label="ルーレット方式">
              <h2>ルーレット方式</h2>
              {(Object.entries(rouletteVariants) as [RouletteVariant, string][])
                .filter(([id]) => mode.rouletteVariants.includes(id))
                .map(([id, label]) =>
                  editable && mode.rouletteVariants.length > 1 ? (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={(selected.variant ?? DEFAULT_ROULETTE_VARIANT) === id}
                      disabled={pending}
                      onClick={() => setDraft((current) => ({ ...current, variant: id }))}
                    >
                      {label}
                    </button>
                  ) : (
                    (selected.variant ?? DEFAULT_ROULETTE_VARIANT) === id && (
                      <p key={id} className="game-settings-mode-name">
                        {selected.mode === "jewelRace" ? "ジュエリー" : label}
                      </p>
                    )
                  ),
                )}
            </div>
          </nav>
          <article className="game-settings-rules" aria-label="詳細ルール" tabIndex={0}>
            <h2>{mode.name}</h2>
            {mode.description.map((section) => (
              <section key={section.title}>
                <h3>{section.title}</h3>
                {section.text.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </section>
            ))}
          </article>
          <section className="game-settings-presets" aria-label="プリセット">
            {Object.keys(mode.presets).length > 0 && <h2>設定</h2>}
            {Object.entries(mode.presets).map(([key, preset]) => (
              <SettingStepper
                key={key}
                label={preset.label}
                value={
                  (key === "liarFrequency"
                    ? bluffFrequencyLabel(values[key])
                    : numberFormat.format(values[key])) + (preset.unit ?? "")
                }
                disabled={pending}
                onStep={
                  editable
                    ? (direction) => setDraft((current) => cyclePreset(current, key, direction))
                    : undefined
                }
              />
            ))}
            {!editable && <p className="game-settings-readonly">{SETTINGS_READONLY_NOTE}</p>}
          </section>
        </>
      )}
    </SettingsDialogFrame>
  );
}

const rouletteVariants: Record<RouletteVariant, string> = {
  european: "ヨーロピアン式",
  american: "アメリカン式",
  jewelry: "ジュエリー式",
};
