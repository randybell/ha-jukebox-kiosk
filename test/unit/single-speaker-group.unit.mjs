// Single speaker selected: which speakers may join or drop, copied from Music Assistant's own app (frontend main, 1 Dec 2026:
// helpers/players.ts canEditPlayerGroup, PlayerBarGroupControl.vue groupMembers / groupCandidates). Placeholder ids; Randy's
// live shape (all six speakers synced to Office in Test Group, Master Bedroom dropped and selected) included.
// Usage: node test/unit/single-speaker-group.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, rmSync } from 'node:fs';

const OUT = new URL('../tmp/unit-single-speaker/', import.meta.url).pathname;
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
const J = JSON.stringify;
const ALL = ['of', 'gr', 'mb', 'ki', 'lr', 'ga'];
const sp = (id, o = {}) => ({ player_id: id, provider: 'wiim', type: 'player', name: id, available: true, powered: true, playback_state: 'idle',
  group_members: [], static_group_members: [], can_group_with: ALL.filter((x) => x !== id), synced_to: null, active_group: null,
  supported_features: ['volume_set', 'set_members'], volume_level: 0.5, enabled: true, hide_in_ui: false, ...o });
const grp = (id, ms, o = {}) => ({ ...sp(id), provider: 'sync_group', type: 'group', can_group_with: [], group_members: ms, ...o });
const map = (...ps) => new Map(ps.map((p) => [p.player_id, p]));

// MA's PlayerBarGroupControl groupCandidates, ported as is (the reference)
const maCandidate = (c, lead) => c.available && !(c.hide_in_ui && c.private) && c.type !== 'unknown' && c.type !== 'source' && c.type !== 'group'
  && (!c.active_group || c.active_group === lead.player_id) && c.player_id !== lead.player_id && lead.can_group_with.includes(c.player_id);
const maCanEdit = (p) => p.supported_features.includes('set_members') && (p.can_group_with.length > 0 || p.group_members.some((id) => id !== p.player_id && !p.static_group_members.includes(id)));

// U1 Randy's live shape after dropping Master Bedroom from Test Group: the others are synced to Office in Test Group
{
  const of = sp('of', { group_members: ['of', 'gr', 'ki', 'lr', 'ga'], active_group: 'ev', playback_state: 'playing' });
  const others = ['gr', 'ki', 'lr', 'ga'].map((id) => sp(id, { synced_to: 'of', can_group_with: [], active_group: 'ev', playback_state: 'playing' }));
  const mb = sp('mb');
  const P = map(of, mb, ...others, grp('ev', ['of', 'gr', 'ki', 'lr', 'ga'], { playback_state: 'playing' }));
  check('U1 Master Bedroom (alone, set_members, can_group_with) leads its own sync: MA canEditPlayerGroup', M.canLeadSync(mb) && maCanEdit(mb));
  const offered = [...P.values()].filter((c) => M.canJoinSync(c, mb)).map((c) => c.player_id);
  check('U2 none of the speakers in Test Group is offered to Master Bedroom (MA: active_group set)', offered.length === 0, J(offered));
  check('U3 a speaker synced to Office in Test Group cannot lead (MA: no can_group_with, no members)', !M.canLeadSync(others[0]) && !maCanEdit(others[0]));
  check('U4 Office, leading Test Group\'s sync, can edit it (MA lists it too)', M.canLeadSync(of) === maCanEdit(of) && M.canLeadSync(of));
}
// U5 every combination of candidate fields agrees with MA's candidate filter
{
  const lead = sp('mb', { can_group_with: ['ki', 'lr'] });
  let n = 0, bad = [];
  for (const available of [true, false]) for (const hide of [true, false]) for (const priv of [true, false]) for (const type of ['player', 'group', 'source', 'unknown'])
    for (const ag of [null, 'ev', 'mb']) for (const st of [null, 'of']) for (const id of ['ki', 'ga', 'mb']) {
      const c = sp(id, { available, hide_in_ui: hide, private: priv, type, active_group: ag, synced_to: st });
      n++; if (M.canJoinSync(c, lead) !== maCandidate(c, lead)) bad.push(J({ available, hide, priv, type, ag, st, id }));
    }
  check(`U5 canJoinSync equals MA's groupCandidates for all ${n} combinations`, !bad.length, bad.slice(0, 3).join(' '));
}
// U6 members: the leader first, then its synced speakers; a group id never counts; a plain speaker alone is just itself
{
  const lead = sp('mb', { group_members: ['mb', 'ki', 'ev', 'ki'] });
  const P = map(lead, sp('ki'), grp('ev', []));
  check('U6 syncMembersOf: [leader, ...synced], no group, no repeats', J(M.syncMembersOf(lead, P)) === J(['mb', 'ki']), J(M.syncMembersOf(lead, P)));
  check('U7 a speaker alone: [itself]', J(M.syncMembersOf(sp('mb'), P)) === J(['mb']));
}
// U8 no set_members, or nothing to group with: no sync to edit (MA hides its group control)
check('U8 no set_members: cannot lead', !M.canLeadSync(sp('x', { supported_features: ['volume_set'] })));
check('U9 empty can_group_with and no members: cannot lead', !M.canLeadSync(sp('x', { can_group_with: [] })));
check('U10 a group is never a single-speaker leader', !M.canLeadSync(grp('ev', ['ki'])));
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
