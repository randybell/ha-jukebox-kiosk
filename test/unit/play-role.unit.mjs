// Clear queue and Stop Playback share one display rule. Both buttons show only on a lead speaker or a solo player that is
// playing or paused. Hide both on every other player — idle players, and players that are in a group but not leading it.
// Clear queue is also hidden when the queue is empty (Music Assistant, player_menu_items.ts). Placeholder ids.
// Usage: node test/unit/play-role.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, rmSync } from 'node:fs';

const OUT = new URL('../tmp/unit-play-role/', import.meta.url).pathname;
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
const P = (o) => ({ ...o, player_id: o.id, type: o.type ?? 'player', group_members: o.group_members ?? [], static_group_members: [], can_group_with: [], supported_features: [], synced_to: o.synced_to ?? null, active_group: o.active_group ?? null, playback_state: o.state ?? 'playing' });
const players = M.parsePlayers([
  P({ id: 'grp', type: 'group', group_members: ['off', 'liv', 'kit'], supported_features: ['set_members'] }),
  P({ id: 'off', active_group: 'grp', group_members: ['off', 'liv', 'kit'], state: 'playing' }),
  P({ id: 'liv', active_group: 'grp', synced_to: 'off', state: 'playing' }),
  P({ id: 'kit', active_group: 'grp', synced_to: 'off', state: 'paused' }),
  P({ id: 'mas', group_members: ['mas', 'gar'], state: 'idle' }),
  P({ id: 'gar', synced_to: 'mas', state: 'idle' }),
  P({ id: 'gst', state: 'paused' }),
  P({ id: 'idl', state: 'idle' }),
]);
const role = (id) => M.playRole(players.get(id), players);
const show = (id) => M.showQueueActions(players.get(id), players);
check('R1 playing lead (Office in a group): both buttons show', role('off') === 'lead' && show('off') === true);
check('R2 a group member that is not leading (playing or paused): hide both', role('liv') === 'member' && role('kit') === 'member' && show('liv') === false && show('kit') === false);
check('R3 idle lead (Master Bedroom leading a native sync): hide both', role('mas') === 'lead' && show('mas') === false);
check('R4 idle solo: hide both', role('idl') === 'alone' && show('idl') === false);
check('R5 paused solo: both buttons show', role('gst') === 'alone' && show('gst') === true);
check('R6 no such player: hide both', M.showQueueActions(undefined, players) === false);
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
