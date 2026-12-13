import assert from 'node:assert/strict';
import { access, cp, mkdtemp, mkdir, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { scaffoldMode } from '../../scripts/scaffold-mode.ts';

const project = path.resolve(import.meta.dirname, '../..');

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'roulette-scaffold-'));
  await mkdir(path.join(root, 'shared'), { recursive: true });
  await cp(path.join(project, 'shared/game-modes'), path.join(root, 'shared/game-modes'), { recursive: true });
  await mkdir(path.join(root, 'server/core/game-modes'), { recursive: true });
  await cp(path.join(project, 'server/core/game-modes/registry.ts'), path.join(root, 'server/core/game-modes/registry.ts'));
  await mkdir(path.join(root, 'tests/server'), { recursive: true });
  await mkdir(path.join(root, 'tests/scripts'), { recursive: true });
  await mkdir(path.join(root, 'rules'), { recursive: true });
  await cp(path.join(project, 'package.json'), path.join(root, 'package.json'));
  await cp(path.join(project, 'AGENTS.md'), path.join(root, 'AGENTS.md'));
  await cp(path.join(project, 'rules/アーキテクチャ.md'), path.join(root, 'rules/アーキテクチャ.md'));
  return root;
}

async function changedFiles(root: string) {
  const files = [
    'package.json', 'shared/game-modes/settings.ts', 'server/core/game-modes/registry.ts',
    'AGENTS.md', 'rules/アーキテクチャ.md',
  ];
  return Promise.all(files.map(async (file) => [file, await readFile(path.join(root, file), 'utf8')] as const));
}

async function exists(file: string) {
  try { await access(file); return true; } catch { return false; }
}

test('scaffold writes a registered, runnable three-file mode starter', async () => {
  const root = await fixture();
  try {
    const outputs = await scaffoldMode(root, 'time-attack');
    assert.equal(outputs.length, 3);
    const shared = await readFile(path.join(root, 'shared/game-modes/settings.ts'), 'utf8');
    const registry = await readFile(path.join(root, 'server/core/game-modes/registry.ts'), 'utf8');
    const mode = await readFile(path.join(root, 'shared/game-modes/time-attack.ts'), 'utf8');
    const rules = await readFile(path.join(root, 'server/core/game-modes/time-attack/rules.ts'), 'utf8');
    const testFile = await readFile(path.join(root, 'tests/server/time-attack.test.ts'), 'utf8');
    assert.match(shared, /import \{ TIME_ATTACK \} from '\.\/time-attack\.ts'/);
    assert.match(shared, /PRACTICE,\s*TIME_ATTACK,/);
    assert.match(registry, /'time-attack': TIME_ATTACK_RULES/);
    assert.match(mode, /id: 'time-attack'/);
    assert.match(rules, /createRankedMatch/);
    assert.match(rules, /settleRankedRound/);
    assert.match(rules, /chooseNpcPlan: chooseSimplePlan/);
    assert.match(testFile, /start, settlement, and NPC rules/);
    assert.match(testFile, /starts and settles one configured ranked round/);
    assert.equal(await exists(path.join(root, 'server/core/game-modes/time-attack')), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects bad IDs, duplicate IDs, and occupied outputs without modifying registrations', async () => {
  const root = await fixture();
  try {
    const original = await changedFiles(root);
    await assert.rejects(scaffoldMode(root, '../time-attack'), /Invalid mode ID/);
    await assert.rejects(scaffoldMode(root, 'practice'), /already registered/);
    await writeFile(path.join(root, 'tests/server/time-attack.test.ts'), 'existing test\n');
    await assert.rejects(scaffoldMode(root, 'time-attack'), /Generation target already exists/);
    assert.deepEqual(await changedFiles(root), original);
    assert.equal(await readFile(path.join(root, 'tests/server/time-attack.test.ts'), 'utf8'), 'existing test\n');
    assert.equal(await exists(path.join(root, 'shared/game-modes/time-attack.ts')), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects mismatched shared/server registration before any writes', async () => {
  const root = await fixture();
  try {
    const registryPath = path.join(root, 'server/core/game-modes/registry.ts');
    const registry = await readFile(registryPath, 'utf8');
    await writeFile(registryPath, registry.replace('  practice: practiceRules,\n', ''));
    const before = await changedFiles(root);
    await assert.rejects(scaffoldMode(root, 'time-attack'), /registrations are inconsistent/);
    assert.deepEqual(await changedFiles(root), before);
    assert.equal(await exists(path.join(root, 'shared/game-modes/time-attack.ts')), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rolls back all earlier file writes after a mid-transaction failure', async () => {
  const root = await fixture();
  try {
    const before = await changedFiles(root);
    let writes = 0;
    let failed = false;
    const io = {
      async writeFile(file: string, data: string, options?: { encoding?: BufferEncoding; flag?: string }) {
        writes++;
        if (writes === 5 && !failed) { failed = true; throw new Error('injected write failure'); }
        return writeFile(file, data, options);
      },
      unlink,
    };
    await assert.rejects(scaffoldMode(root, 'time-attack', io), /All changes were rolled back/);
    assert.deepEqual(await changedFiles(root), before);
    assert.equal(await exists(path.join(root, 'shared/game-modes/time-attack.ts')), false);
    assert.equal(await exists(path.join(root, 'server/core/game-modes/time-attack')), false);
    assert.equal(await exists(path.join(root, 'tests/server/time-attack.test.ts')), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
