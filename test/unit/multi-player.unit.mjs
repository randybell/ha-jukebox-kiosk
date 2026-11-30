// More than one player and queue (SOW 30 Nov 2026): the card's player list, the active ones, the selected one.
// Bundled on the fly; no browser, no network. Every id below is a placeholder; no rule names a player.
// Usage: node test/unit/multi-player.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, existsSync } from 'node:fs';

const OUT = new URL('../tmp/unit-multi-player/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const inputs = ['src/speakers/model.ts', 'src/editor.ts', 'src/shared.ts'];
if (existsSync('src/speakers/targets.ts')) inputs.push('src/speakers/targets.ts');
const bundle = await rollup({
  onwarn: (w, def) => { if (w.code !== 'THIS_IS_UNDEFINED') def(w); },
  input: inputs,
  plugins: [resolve({ exportConditions: ['node'] }), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })],
});
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
await bundle.close();
globalThis.window ??= globalThis;
const M = await import(OUT + 'model.mjs');
const Ed = await import(OUT + 'editor.mjs');
const S = await import(OUT + 'shared.mjs');
const T = existsSync(OUT + 'targets.mjs') ? await import(OUT + 'targets.mjs') : {};

let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const J = JSON.stringify;
const flat = (c) => Ed.editorSchema(c).flatMap((x) => x.schema ?? [x]);

// ---------------- 1. "Volume only" is gone ----------------
check('V1 an old speaker_mode: fixed is ignored: the card works the way "Choose speakers" does',
  typeof M.alwaysChoose === 'function' && M.alwaysChoose({ entity: 'media_player.p1', speaker_mode: 'fixed' }).speaker_mode === 'dynamic');
check('V2 a config without speaker_mode also works the "Choose speakers" way (no migration, nothing else changes)',
  typeof M.alwaysChoose === 'function' && J(M.alwaysChoose({ entity: 'media_player.p1', targets: ['media_player.g1'] })) === J({ entity: 'media_player.p1', targets: ['media_player.g1'], speaker_mode: 'dynamic' }));
check('V3 the editor no longer offers a speaker mode, and Groups to play on shows for every card',
  !flat({}).some((x) => x.name === 'speaker_mode') && flat({}).some((x) => x.name === 'targets') && flat({ speaker_mode: 'fixed' }).some((x) => x.name === 'targets'),
  J(flat({}).map((x) => x.name)));
check('V4 no "Volume only" choice and no shown default for speaker_mode',
  !('speaker_mode' in Ed.SHOWN_DEFAULTS) && !J(Ed.editorSchema({})).includes('Volume only'));

// @@NEXT@@

console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
