// Screens for more than one player and queue (SOW 30 Nov 2026, Themes part): the setup editor wording and layout.
// Usage: node test/unit/themes-multi.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync } from 'node:fs';

const OUT = new URL('../tmp/unit-themes-multi/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const bundle = await rollup({
  onwarn: (w, def) => { if (w.code !== 'THIS_IS_UNDEFINED') def(w); },
  input: ['src/editor.ts'],
  plugins: [resolve({ exportConditions: ['node'] }), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })],
});
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
await bundle.close();
globalThis.window ??= globalThis;
const Ed = await import(OUT + 'editor.mjs');

const J = JSON.stringify;
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }

const all = J(Ed.editorSchema({})) + J(Ed.LABELS);
check('E4 the Groups to play on label says empty means every player Music Assistant shows',
  Ed.LABELS.targets === 'Groups to play on (empty = every player Music Assistant shows)', Ed.LABELS.targets);
check('E5 the old "every speaker group" wording is gone', !all.includes('every speaker group'));

console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
