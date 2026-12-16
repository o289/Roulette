import { DEATHMATCH } from './deathmatch.ts';
import { PRACTICE } from './practice.ts';
import { SIMPLE } from './simple.ts';
import { JEWEL_RACE } from './jewel-race.ts';
import type { RouletteVariant } from '../roulette.ts';
import { JEWELRY_VARIANT_RULES } from './roulette-rules.ts';
// scaffold:mode-imports
import { BLUFF } from './bluff.ts';

type Preset = {
  label: string;
  options: readonly number[];
  defaultValue: number;
  unit?: string;
};

type GameModeDefinition = {
  id: string;
  name: string;
  rouletteVariants: readonly RouletteVariant[];
  rouletteRules: typeof JEWELRY_VARIANT_RULES;
  description: readonly { title: string; text: readonly string[] }[];
  presets: Readonly<Record<string, Preset>>;
};

export const GAME_MODES = [DEATHMATCH, SIMPLE, JEWEL_RACE, PRACTICE,
  BLUFF,
  // scaffold:mode-entries
] as const satisfies readonly GameModeDefinition[];

type SettingsFor<Mode extends GameModeDefinition> = Mode extends GameModeDefinition ? {
  readonly mode: Mode['id'];
  readonly variant?: RouletteVariant;
  readonly values: {
    readonly [Key in keyof Mode['presets']]: Mode['presets'][Key]['options'][number];
  };
} : never;

type RegisteredMode = (typeof GAME_MODES)[number];
export type GameSettings = SettingsFor<RegisteredMode>;

export function getGameMode(id: GameSettings['mode']): GameModeDefinition {
  return GAME_MODES.find((mode) => mode.id === id)!;
}

export function selectGameMode<Mode extends GameModeDefinition>(
  current: SettingsFor<GameModeDefinition> | undefined,
  mode: Mode,
): SettingsFor<Mode> {
  if (current?.mode === mode.id) return current as SettingsFor<Mode>;
  const values = Object.fromEntries(
    Object.entries(mode.presets).map(([key, preset]) => [key, preset.defaultValue]),
  ) as SettingsFor<Mode>['values'];
  const variant = current?.variant && mode.rouletteVariants.includes(current.variant)
    ? current.variant
    : mode.rouletteVariants[0] === 'european' ? undefined : mode.rouletteVariants[0];
  return { mode: mode.id, values, ...(variant && { variant }) } as SettingsFor<Mode>;
}

export const DEFAULT_GAME_SETTINGS: SettingsFor<typeof DEATHMATCH> = selectGameMode(undefined, DEATHMATCH);

export function cyclePreset(settings: GameSettings, key: string, direction: -1 | 1): GameSettings {
  const presets = getGameMode(settings.mode).presets;
  if (!Object.hasOwn(presets, key)) return settings;

  const values: Readonly<Record<string, number>> = settings.values;
  const { options } = presets[key];
  const current = options.indexOf(values[key]);
  if (current === -1) return settings;

  const next = (current + direction + options.length) % options.length;
  return { ...settings, values: { ...settings.values, [key]: options[next] } } as GameSettings;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readGameSettings(input: unknown): GameSettings | null {
  if (!isRecord(input) || !Object.hasOwn(input, 'mode') || !Object.hasOwn(input, 'values')) return null;
  const mode = GAME_MODES.find((definition) => definition.id === input.mode);
  const values = input.values;
  if (!mode || !isRecord(values)) return null;

  const presets: GameModeDefinition['presets'] = mode.presets;
  const choices = Object.entries(presets);
  if (Object.keys(values).length !== choices.length) return null;
  for (const [key, preset] of choices) {
    const selection = values[key];
    if (!Object.hasOwn(values, key) || typeof selection !== 'number' || !preset.options.includes(selection)) return null;
  }
  const { variant } = input;
  const allowedVariants: readonly RouletteVariant[] = mode.rouletteVariants;
  if (variant !== undefined && (variant !== 'european' && variant !== 'american' && variant !== 'jewelry'
    || !allowedVariants.includes(variant))) return null;
  const resolvedVariant = variant ?? (mode.rouletteVariants.length === 1 ? mode.rouletteVariants[0] : undefined);
  return { mode: mode.id, values: { ...values }, ...(resolvedVariant && { variant: resolvedVariant }) } as GameSettings;
}
