import { DEATHMATCH } from "./modes/deathmatch.ts";
import { PRACTICE } from "./modes/practice.ts";
import { SIMPLE } from "./modes/simple.ts";
import { JEWEL_RACE } from "./modes/jewel-race.ts";
import type { RouletteVariant } from "../common/roulette.ts";
import { JEWELRY_VARIANT_RULES } from "../common/roulette-rules.ts";
// scaffold:mode-imports
import { TARGET_RACE } from "./modes/target-race.ts";
import { BLUFF } from "./modes/bluff.ts";

type Preset = {
  label: string;
  options: readonly number[];
  defaultValue: number;
  unit?: string;
};

export type GameModeDefinition = {
  id: string;
  name: string;
  rouletteVariants: readonly RouletteVariant[];
  rouletteRules: typeof JEWELRY_VARIANT_RULES;
  description: readonly { title: string; text: readonly string[] }[];
  presets: Readonly<Record<string, Preset>>;
};

export const GAME_MODES = [
  DEATHMATCH,
  SIMPLE,
  JEWEL_RACE,
  PRACTICE,
  BLUFF,
  TARGET_RACE,
  // scaffold:mode-entries
] as const satisfies readonly GameModeDefinition[];

type SettingsFor<Mode extends GameModeDefinition> = Mode extends GameModeDefinition
  ? {
      readonly mode: Mode["id"];
      readonly variant?: RouletteVariant;
      readonly values: {
        readonly [Key in keyof Mode["presets"]]: Mode["presets"][Key]["options"][number];
      };
    }
  : never;

export function availableTargetAssets(initialFunds: number) {
  return TARGET_RACE.presets.targetAssets.options.filter((target) => target > initialFunds);
}

type RegisteredMode = (typeof GAME_MODES)[number];
export type GameSettings = SettingsFor<RegisteredMode>;

export function getGameMode(id: GameSettings["mode"]): GameModeDefinition {
  return GAME_MODES.find((mode) => mode.id === id)!;
}

export function selectGameMode<Mode extends GameModeDefinition>(
  current: SettingsFor<GameModeDefinition> | undefined,
  mode: Mode,
): SettingsFor<Mode> {
  if (current?.mode === mode.id) return current as SettingsFor<Mode>;
  const defaults = Object.fromEntries(
    Object.entries(mode.presets).map(([key, preset]) => [key, preset.defaultValue]),
  );
  if (mode.id === "target-race" && defaults.targetAssets <= defaults.initialFunds) {
    defaults.targetAssets =
      availableTargetAssets(defaults.initialFunds)[0] ?? defaults.targetAssets;
  }
  const values = defaults as SettingsFor<Mode>["values"];
  const variant =
    current?.variant && mode.rouletteVariants.includes(current.variant)
      ? current.variant
      : mode.rouletteVariants[0] === "european"
        ? undefined
        : mode.rouletteVariants[0];
  return { mode: mode.id, values, ...(variant && { variant }) } as SettingsFor<Mode>;
}

export const DEFAULT_GAME_SETTINGS: SettingsFor<typeof DEATHMATCH> = selectGameMode(
  undefined,
  DEATHMATCH,
);

export function cyclePreset(settings: GameSettings, key: string, direction: -1 | 1): GameSettings {
  const presets = getGameMode(settings.mode).presets;
  if (!Object.hasOwn(presets, key)) return settings;

  const values: Readonly<Record<string, number>> = settings.values;
  const options =
    settings.mode === "target-race" && key === "targetAssets"
      ? availableTargetAssets(settings.values.initialFunds)
      : presets[key].options;
  const current = (options as readonly number[]).indexOf(values[key]);
  if (current === -1) return settings;

  const next = (current + direction + options.length) % options.length;
  const updated = {
    ...settings,
    values: { ...settings.values, [key]: options[next] },
  } as GameSettings;
  if (updated.mode !== "target-race" || updated.values.targetAssets > updated.values.initialFunds)
    return updated;
  const nextTarget = availableTargetAssets(updated.values.initialFunds)[0];
  return nextTarget === undefined
    ? updated
    : { ...updated, values: { ...updated.values, targetAssets: nextTarget } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readGameSettings(input: unknown): GameSettings | null {
  if (!isRecord(input) || !Object.hasOwn(input, "mode") || !Object.hasOwn(input, "values"))
    return null;
  const mode = GAME_MODES.find((definition) => definition.id === input.mode);
  const values = input.values;
  if (!mode || !isRecord(values)) return null;

  const presets: GameModeDefinition["presets"] = mode.presets;
  const choices = Object.entries(presets);
  if (Object.keys(values).length !== choices.length) return null;
  for (const [key, preset] of choices) {
    const selection = values[key];
    if (
      !Object.hasOwn(values, key) ||
      typeof selection !== "number" ||
      !preset.options.includes(selection)
    )
      return null;
  }
  if (
    mode.id === "target-race" &&
    !availableTargetAssets(values.initialFunds as number).some(
      (target) => target === values.targetAssets,
    )
  )
    return null;
  const { variant } = input;
  const allowedVariants: readonly RouletteVariant[] = mode.rouletteVariants;
  if (
    variant !== undefined &&
    ((variant !== "european" && variant !== "american" && variant !== "jewelry") ||
      !allowedVariants.includes(variant))
  )
    return null;
  const resolvedVariant =
    variant ?? (mode.rouletteVariants.length === 1 ? mode.rouletteVariants[0] : undefined);
  return {
    mode: mode.id,
    values: { ...values },
    ...(resolvedVariant && { variant: resolvedVariant }),
  } as GameSettings;
}
