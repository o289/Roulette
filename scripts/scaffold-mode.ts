import { lstat, mkdir, readFile, readdir, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

type FileIo = {
  writeFile(
    file: string,
    data: string,
    options?: { encoding?: BufferEncoding; flag?: string },
  ): Promise<unknown>;
  unlink(file: string): Promise<void>;
};

type Change = { file: string; next: string; isNew?: boolean };
const SCRIPT_COMMAND = "node --experimental-strip-types scripts/scaffold-mode.ts";
const SHARED_IMPORT_MARKER = "// scaffold:mode-imports";
const SHARED_ENTRY_MARKER = "// scaffold:mode-entries";
const SERVER_IMPORT_MARKER = "// scaffold:mode-imports";
const SERVER_ENTRY_MARKER = "// scaffold:mode-entries";

function assertModeId(id: string) {
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id)) {
    throw new Error(`Invalid mode ID "${id}". Use lowercase kebab-case, for example time-attack.`);
  }
}

function symbols(id: string) {
  const parts = id.split("-");
  const camel =
    parts[0] +
    parts
      .slice(1)
      .map((part) => part[0]!.toUpperCase() + part.slice(1))
      .join("");
  const pascal = camel[0]!.toUpperCase() + camel.slice(1);
  const upper = parts.join("_").toUpperCase();
  const title = parts.map((part) => part[0]!.toUpperCase() + part.slice(1)).join(" ");
  return { camel, pascal, upper, title };
}

async function exists(file: string) {
  try {
    await lstat(file);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

function sharedIds(settingsSource: string, sharedFiles: ReadonlyMap<string, string>) {
  const list = settingsSource.match(
    /export const GAME_MODES = \[([\s\S]*?)\] as const satisfies readonly GameModeDefinition\[\];/,
  );
  if (!list || !settingsSource.includes(SHARED_IMPORT_MARKER))
    throw new Error("Shared GAME_MODES registration markers are missing.");
  const imports = [
    ...settingsSource.matchAll(
      /import\s+\{\s*([A-Z][A-Z0-9_]*)\s*\}\s+from\s+['"]\.\/([a-z0-9-]+)\.ts['"];?/g,
    ),
  ];
  const imported = new Map<string, string>();
  for (const [, symbol, file] of imports) {
    const source = sharedFiles.get(`${file}.ts`);
    const id = source?.match(/\bid:\s*['"]([^'"]+)['"]/i)?.[1];
    if (id) {
      if (imported.has(symbol!)) throw new Error(`Shared mode import "${symbol}" is duplicated.`);
      imported.set(symbol!, id);
    }
  }
  const referenced = [...list[1]!.matchAll(/\b[A-Z][A-Z0-9_]*\b/g)].map(([symbol]) => symbol);
  const registered = [...imported]
    .filter(([symbol]) => referenced.includes(symbol))
    .map(([, id]) => id);
  if (
    registered.length !== imported.size ||
    new Set(registered).size !== registered.length ||
    referenced.length !== imported.size ||
    referenced.some((symbol) => !imported.has(symbol))
  ) {
    throw new Error("Shared mode imports and GAME_MODES entries do not match.");
  }
  return registered;
}

function serverIds(registrySource: string) {
  if (
    !registrySource.includes(SERVER_IMPORT_MARKER) ||
    !registrySource.includes(SERVER_ENTRY_MARKER)
  ) {
    throw new Error("Server mode registration markers are missing.");
  }
  const table = registrySource.match(/export const SERVER_GAME_MODES:[\s\S]*?= \{([\s\S]*?)\n\};/);
  if (!table) throw new Error("SERVER_GAME_MODES registration table is missing.");
  return [...table[1]!.matchAll(/^\s*(?:'([^']+)'|([A-Za-z_$][\w$]*))\s*:/gm)].map(
    ([, quoted, identifier]) => quoted ?? identifier!,
  );
}

function modeSource(id: string) {
  const { pascal, upper, title } = symbols(id);
  return `import { DEATHMATCH } from './deathmatch.ts';
import { JEWELRY_VARIANT_RULES } from './roulette-rules.ts';

export const ${upper} = {
  id: '${id}',
  name: '${title.toUpperCase()}',
  rouletteVariants: DEATHMATCH.rouletteVariants,
  rouletteRules: JEWELRY_VARIANT_RULES,
  description: [
    { title: '${title}', text: ['${title}のルールをここに記述します。'] },
  ],
  presets: {
    rounds: { label: 'ラウンド数', options: [3, 5, 10, 15, 20], defaultValue: 10, unit: 'ラウンド' },
    initialFunds: { label: '初期資産', options: [2500, 5000, 10000, 20000], defaultValue: 5000 },
    minimumBet: { label: '最低BET額', options: [100, 250, 500, 1000], defaultValue: 250 },
    betDurationSeconds: { label: 'BET受付時間', options: [15, 30, 60, 90, 120], defaultValue: 60, unit: '秒' },
  },
} as const;

export type ${pascal}Settings = {
  readonly [Key in keyof typeof ${upper}.presets]: (typeof ${upper}.presets)[Key]['options'][number];
};
`;
}

function rulesSource(id: string) {
  const { upper } = symbols(id);
  return `import type { ServerGameModeRules } from '../registry.ts';
import { createRankedMatch, settleRankedRound } from '../ranked/rules.ts';
import { chooseSimplePlan } from '../simple/npc-strategy.ts';

export const ${upper}_RULES: ServerGameModeRules = {
  start(settings, owners, now) {
    if (settings.mode !== '${id}') throw new TypeError('${id} rules received different settings');
    const { initialFunds, minimumBet, betDurationSeconds, rounds } = settings.values;
    const { ledger, match } = createRankedMatch(initialFunds, minimumBet, owners,
      now + betDurationSeconds * 1000, { roundLimit: rounds });
    return { kind: 'match', mode: settings.mode, ledger, match, initialFunds };
  },
  settle(settings, match, ledger, roundId, now) {
    if (settings.mode !== '${id}') throw new TypeError('${id} rules received different settings');
    return settleRankedRound(match, ledger, roundId, now, match.roundNumber >= match.competition!.roundLimit!);
  },
  chooseNpcPlan: chooseSimplePlan,
};
`;
}

function testSource(id: string) {
  const { upper } = symbols(id);
  return `import assert from 'node:assert/strict';
import test from 'node:test';
import { getGameMode, selectGameMode } from '../../shared/game-modes/settings.ts';
import { ${upper} } from '../../shared/game-modes/${id}.ts';
import { ${upper}_RULES } from '../../server/core/game-modes/${id}/rules.ts';

test('${id}が開始・精算・NPCルールに登録される', () => {
  assert.equal(getGameMode('${id}'), ${upper});
  assert.equal(typeof ${upper}_RULES.start, 'function');
  assert.equal(typeof ${upper}_RULES.settle, 'function');
  assert.equal(typeof ${upper}_RULES.chooseNpcPlan, 'function');
});

test('${id}が設定どおり開始し、順位戦を1ラウンド精算する', () => {
  const settings = selectGameMode(undefined, ${upper});
  const started = ${upper}_RULES.start(settings, ['red', 'blue'], 1000);
  assert.equal(started.kind, 'match');
  if (started.kind !== 'match') return;
  assert.equal(started.match.endsAt, 61_000);
  assert.equal(started.match.competition?.roundLimit, settings.values.rounds);
  const settled = ${upper}_RULES.settle(settings, started.match, started.ledger, 7, 61_000);
  assert.equal(settled.competition?.settledRounds, 1);
  assert.equal(settled.competition?.pendingPresentation?.id, 7);
});
`;
}

function insertAfterMarker(source: string, marker: string, addition: string) {
  const index = source.indexOf(marker);
  if (index < 0 || source.indexOf(marker, index + marker.length) !== -1)
    throw new Error(`Expected one marker: ${marker}`);
  const end = index + marker.length;
  return `${source.slice(0, end)}\n${addition}${source.slice(end)}`;
}

function sharedSettingsWithMode(source: string, id: string) {
  const { upper } = symbols(id);
  let next = insertAfterMarker(
    source,
    SHARED_IMPORT_MARKER,
    `import { ${upper} } from './${id}.ts';`,
  );
  const list = next.match(
    /export const GAME_MODES = \[([\s\S]*?)\] as const satisfies readonly GameModeDefinition\[\];/,
  );
  if (!list) throw new Error("Could not find the GAME_MODES entry list.");
  const updated = list[0]!.replace(SHARED_ENTRY_MARKER, `${upper},\n  ${SHARED_ENTRY_MARKER}`);
  return next.replace(list[0]!, updated);
}

function serverRegistryWithMode(source: string, id: string) {
  const { upper } = symbols(id);
  let next = insertAfterMarker(
    source,
    SERVER_IMPORT_MARKER,
    `import { ${upper}_RULES } from './${id}/rules.ts';`,
  );
  const table = next.match(/export const SERVER_GAME_MODES:[\s\S]*?= \{([\s\S]*?)\n\};/);
  if (!table || !table[0]!.includes(SERVER_ENTRY_MARKER))
    throw new Error("Could not find SERVER_GAME_MODES entries.");
  const updated = table[0]!.replace(
    SERVER_ENTRY_MARKER,
    `'${id}': ${upper}_RULES,\n  ${SERVER_ENTRY_MARKER}`,
  );
  return next.replace(table[0]!, updated);
}

function docsHaveInstructions(agents: string, architecture: string) {
  return (
    agents.includes("npm run scaffold:mode -- <id>") &&
    architecture.includes("npm run scaffold:mode -- <id>") &&
    architecture.includes("サーバールールの開始状態、精算条件")
  );
}

export async function scaffoldMode(root: string, id: string, io: FileIo = { writeFile, unlink }) {
  assertModeId(id);
  const paths = {
    package: path.join(root, "package.json"),
    settings: path.join(root, "shared/game-modes/settings.ts"),
    registry: path.join(root, "server/core/game-modes/registry.ts"),
    agents: path.join(root, "AGENTS.md"),
    architecture: path.join(root, "rules/アーキテクチャ.md"),
    sharedDirectory: path.join(root, "shared/game-modes"),
    modeDirectory: path.join(root, `server/core/game-modes/${id}`),
    testsDirectory: path.join(root, "tests/server"),
    outputMode: path.join(root, `shared/game-modes/${id}.ts`),
    outputRules: path.join(root, `server/core/game-modes/${id}/rules.ts`),
    outputTest: path.join(root, `tests/server/${id}.test.ts`),
  };
  const [packageText, settingsText, registryText, agentsText, architectureText] = await Promise.all(
    [
      readFile(paths.package, "utf8"),
      readFile(paths.settings, "utf8"),
      readFile(paths.registry, "utf8"),
      readFile(paths.agents, "utf8"),
      readFile(paths.architecture, "utf8"),
    ],
  );
  const packageJson = JSON.parse(packageText) as { scripts?: Record<string, string> };
  const sharedFiles = new Map<string, string>();
  for (const file of await readdir(paths.sharedDirectory)) {
    if (file.endsWith(".ts"))
      sharedFiles.set(file, await readFile(path.join(paths.sharedDirectory, file), "utf8"));
  }
  const sharedModes = sharedIds(settingsText, sharedFiles);
  const serverModes = serverIds(registryText);
  if (
    new Set(serverModes).size !== serverModes.length ||
    sharedModes.length !== serverModes.length ||
    sharedModes.some((registeredId) => !serverModes.includes(registeredId))
  ) {
    throw new Error(
      "Shared GAME_MODES and SERVER_GAME_MODES registrations are inconsistent. No files were changed.",
    );
  }
  const sharedFileIds = [...sharedFiles.values()].flatMap((source) => {
    const found = [...source.matchAll(/\bid:\s*['"]([^'"]+)['"]/g)].map((match) => match[1]!);
    return found;
  });
  if (sharedFileIds.includes(id) || sharedModes.includes(id))
    throw new Error(`Mode ID "${id}" is already registered.`);
  if (packageJson.scripts?.["scaffold:mode"] !== SCRIPT_COMMAND)
    throw new Error("package.json scaffold:mode command is missing or inconsistent.");
  if (
    packageJson.scripts?.["test:scaffold"] !==
    "node --experimental-strip-types --test tests/scripts/*.test.ts"
  ) {
    throw new Error("package.json test:scaffold command is missing or inconsistent.");
  }
  if (!docsHaveInstructions(agentsText, architectureText))
    throw new Error("Mode scaffolding guidance is missing or inconsistent.");
  if (!settingsText.includes(SHARED_ENTRY_MARKER) || !registryText.includes(SERVER_ENTRY_MARKER)) {
    throw new Error("A mode registration destination is missing. No files were changed.");
  }
  for (const output of [
    paths.outputMode,
    paths.outputRules,
    paths.outputTest,
    paths.modeDirectory,
  ]) {
    if (await exists(output))
      throw new Error(`Generation target already exists: ${path.relative(root, output)}`);
  }
  for (const directory of [
    paths.sharedDirectory,
    path.dirname(paths.modeDirectory),
    paths.testsDirectory,
  ]) {
    const info = await lstat(directory);
    if (!info.isDirectory())
      throw new Error(`Generation directory is not a directory: ${path.relative(root, directory)}`);
  }

  const nextPackage = `${JSON.stringify(packageJson, null, 2)}\n`;
  const changes: Change[] = [
    { file: paths.outputMode, next: modeSource(id), isNew: true },
    { file: paths.outputRules, next: rulesSource(id), isNew: true },
    { file: paths.outputTest, next: testSource(id), isNew: true },
    { file: paths.package, next: nextPackage },
    { file: paths.settings, next: sharedSettingsWithMode(settingsText, id) },
    { file: paths.registry, next: serverRegistryWithMode(registryText, id) },
  ];
  const originals = new Map<string, string>();
  for (const change of changes)
    if (!change.isNew) originals.set(change.file, await readFile(change.file, "utf8"));
  let madeModeDirectory = false;
  const attempted: Change[] = [];
  let failedWrite: Change | undefined;
  try {
    await mkdir(paths.modeDirectory);
    madeModeDirectory = true;
    for (const change of changes) {
      attempted.push(change);
      try {
        await io.writeFile(change.file, change.next, {
          encoding: "utf8",
          ...(change.isNew && { flag: "wx" }),
        });
      } catch (error) {
        failedWrite = change;
        throw error;
      }
    }
  } catch (error) {
    const rollbackErrors: unknown[] = [];
    for (const change of attempted.reverse()) {
      try {
        if (change.isNew) {
          if (!(change === failedWrite && (error as NodeJS.ErrnoException).code === "EEXIST"))
            await io.unlink(change.file);
        } else await io.writeFile(change.file, originals.get(change.file)!, { encoding: "utf8" });
      } catch (rollbackError) {
        if ((rollbackError as NodeJS.ErrnoException).code !== "ENOENT")
          rollbackErrors.push(rollbackError);
      }
    }
    if (madeModeDirectory) {
      try {
        await rmdir(paths.modeDirectory);
      } catch (rollbackError) {
        if ((rollbackError as NodeJS.ErrnoException).code !== "ENOENT")
          rollbackErrors.push(rollbackError);
      }
    }
    const details = rollbackErrors.length
      ? ` Rollback had ${rollbackErrors.length} error(s).`
      : " All changes were rolled back.";
    throw new Error(`Could not scaffold mode "${id}": ${(error as Error).message}.${details}`, {
      cause: error,
    });
  }
  return [paths.outputMode, paths.outputRules, paths.outputTest];
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (args.length !== 1)
    throw new Error("Usage: npm run scaffold:mode -- <lowercase-kebab-case-id>");
  const files = await scaffoldMode(root, args[0]!);
  console.log(`Created ${files.map((file) => path.relative(root, file)).join(", ")}`);
}
