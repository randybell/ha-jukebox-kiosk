// Music Assistant's Clear queue rule (frontend helpers/player_menu_items.ts): shown only while the speaker's active queue has items;
// the queue is the active one, so a group member clears the group's queue. Placeholder ids.
// Usage: node test/unit/clear-queue.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, rmSync } from 'node:fs';

const OUT = new URL('../tmp/unit-clear-queue/', import.meta.url).pathname;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const bundle = await rollup({
  onwarn: (w, def) => { if (w.code !== 'THIS_IS_UNDEFINED') def(w); },
  input: ['src/speakers/model.ts'],
  plugins: [resolve({ exportConditions: ['node'] }), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })],
});
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
await bundle.close();
globalThis.window ??= globalThis;
const M = await import(OUT + 'model.mjs');

let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const q = (id, items) => [id, { items }];
const queues = new Map([q('syncgroup_everywhere', 15), q('master', 3), q('guest', 2), q('empty', 0)]);
check('U1 a speaker alone: its own queue with songs is the one to clear', M.queueToClear('guest', queues) === 'guest');
check('U2 a group member: the active queue is the group\'s, so that is the one to clear', M.queueToClear('syncgroup_everywhere', queues) === 'syncgroup_everywhere');
check('U3 an empty queue: nothing to clear (MA hides Clear queue)', M.queueToClear('empty', queues) === undefined);
check('U4 no active queue (idle speaker, an outside source): nothing to clear', M.queueToClear(null, queues) === undefined && M.queueToClear(undefined, queues) === undefined && M.queueToClear('', queues) === undefined);
check('U5 a queue the feed does not list: nothing to clear', M.queueToClear('unknown', queues) === undefined);
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
