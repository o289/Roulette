import { mkdir, readFile, writeFile } from 'node:fs/promises';

// Workers can instantiate a bundled Wasm module, but cannot compile Rapier's inline bytes at runtime.
const entry = new URL(import.meta.resolve('@dimforge/rapier3d-compat'));
const output = new URL('./.generated/', import.meta.url);
const source = await readFile(entry, 'utf8');
const wasm = await readFile(new URL('./rapier_wasm3d_bg.wasm', entry));
const initializer = /module_or_path:[\w$]+\.toByteArray\("([A-Za-z0-9+/=]{10000,})"\)\.buffer/g;
const matches = [...source.matchAll(initializer)];
if (matches.length !== 1 || !Buffer.from(matches[0][1], 'base64').equals(wasm)) {
  throw new Error('Rapier WebAssembly initializer changed. Check the Worker build adapter.');
}
await mkdir(output, { recursive: true });
async function writeIfChanged(name: string, content: Buffer) {
  const path = new URL(name, output);
  const previous = await readFile(path).catch((error) => {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
    return null;
  });
  if (!previous?.equals(content)) await writeFile(path, content);
}

await writeIfChanged('rapier.wasm', wasm);
await writeIfChanged('rapier.ts', Buffer.from(
  'import rapierModule from "./rapier.wasm";\n' + source.replace(initializer, 'module_or_path:rapierModule'),
));
