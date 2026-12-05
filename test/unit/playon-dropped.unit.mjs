// Play on after a speaker is dropped from a playing group (dev 1.2.0): one dropped speaker shows in Play on,
// another does not. Diagnostic reproduction with mocks only (no HA, no MA, no network). Every id is a placeholder.
// Also (L1-L4) the Speakers / Zones label for such a speaker: it must name the group MA says holds it (active_group).
// Usage: node test/unit/playon-dropped.unit.mjs
//
// Copies, so the card is checked against Music Assistant itself and not against itself:
//  - maPlayerVisible: MA frontend 2.17.297 src/helpers/players.ts:41-78 playerVisible(player) with its defaults
//    (allowGroupChilds/allowNeedsSetup/allowSources false), as used by composables/useOrderedPlayers.ts:19-31 (MA's player list).
//  - maActiveGroup: MA server 2.10.9 music_assistant/models/player.py:2900-2932 __final_active_group (same text in 2.10.13
//    at 2910-2944): the first enabled, available group that is not explicitly powered off, that is powered on OR holds an
//    active session, and whose group_members lists the player. It does NOT require the group to be playing.
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, rmSync } from 'node:fs';

const OUT = new URL('../tmp/unit-playon-dropped/', import.meta.url).pathname;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const bundle = await rollup({
  onwarn: (w, def) => { if (w.code !== 'THIS_IS_UNDEFINED') def(w); },
  input: ['src/speakers/model.ts', 'src/speakers/targets.ts', 'src/speakers-view.ts'],
  plugins: [resolve({ exportConditions: ['node'] }), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })],
});
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
await bundle.close();
globalThis.window ??= globalThis;
const M = await import(OUT + 'model.mjs');
const T = await import(OUT + 'targets.mjs');
const V = await import(OUT + 'speakers-view.mjs');

let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const J = JSON.stringify;

// MA frontend 2.17.297 helpers/players.ts playerVisible, defaults (no builtin player, no user player_filter in a mock)
function maPlayerVisible(p) {
  if (!p.enabled) return false;
  if (p.type === 'source') return false;
  if (p.synced_to) return false;
  if (p.active_group) return false;
  if (!p.available) return false;
  if (p.hide_in_ui) return false;
  return true;
}
// MA server 2.10.9 models/player.py __final_active_group
function maActiveGroup(pid, raw) {
  for (const g of raw) {
    if (g.type !== 'group' || g.player_id === pid || !g.available || !g.enabled) continue;
    if (g.powered === false) continue;
    if (g.powered !== true && !g.is_active_session) continue;
    if (g.group_members.includes(pid)) return g.player_id;
  }
  return null;
}

const P = (id, o = {}) => ({ player_id: id, provider: 'x', type: 'player', name: id, available: true, powered: true, playback_state: 'idle',
  group_members: [], static_group_members: [], can_group_with: [], synced_to: null, active_group: null, supported_features: [], volume_level: null,
  group_volume: null, group_volume_muted: null, volume_control: 'none', mute_control: 'none', enabled: true, hide_in_ui: false, ...o });
const G = (id, members, o = {}) => P(id, { type: 'group', provider: 'sync_group', supported_features: ['set_members'], group_members: members, ...o });

/** MA's player list after `dropped` left the playing group `ev`; `idleGroups` = the other groups as MA reports them. */
function world(dropped, idleGroups) {
  const spk = ['sa', 'sb', 'sc', 'sd', 'se'];
  const kept = spk.filter((s) => s !== dropped);
  const raw = [
    G('ev', kept, { playback_state: 'playing', is_active_session: true }),
    ...idleGroups,
    ...spk.map((s) => P(s, { playback_state: s === dropped ? 'idle' : 'playing', synced_to: s === dropped || s === kept[0] ? null : kept[0],
      group_members: s === kept[0] ? kept : [] })),
  ];
  for (const p of raw) if (p.type !== 'group') p.active_group = maActiveGroup(p.player_id, raw);
  const players = M.parsePlayers(raw);
  const ids = new Map(raw.map((p) => [`media_player.${p.player_id}`, p.player_id]));
  const card = T.allowedTargets({}, players, ids).map((t) => t.id).sort();
  const ma = raw.filter(maPlayerVisible).map((p) => p.player_id).sort();
  return { raw, players, ids, card, ma };
}

// Idle groups the way MA 2.10.9 reported them live (ha/p4/grp/raw.json, 1 Nov): Indoor and Outdoor idle with powered: true and
// their configured members in group_members.
const indoorWith = (m) => G('in', m, { powered: true, playback_state: 'idle' });
const outdoor = G('out', ['sc'], { powered: true, playback_state: 'idle' });

// 1. a dropped speaker that is also a member of another powered-on idle group (sd here)
const a = world('sd', [indoorWith(['sa', 'sb', 'sd']), outdoor]);
check('R1 MA itself gives the dropped speaker active_group = the idle, powered-on group that also lists it',
  a.raw.find((p) => p.player_id === 'sd').active_group === 'in');
check('R2 so MA\'s own player list leaves it out, and the card\'s Play on list is exactly MA\'s list',
  J(a.card) === J(a.ma) && !a.card.includes('sd'), `card ${J(a.card)} ma ${J(a.ma)}`);
check('R3 Speakers / Zones says "Not playing" for it: holderOf only counts a playing or paused group',
  M.holderOf('sd', a.players, 'ev') === undefined);

// 2. a dropped speaker that no other powered-on group lists (se here)
const b = world('se', [indoorWith(['sa', 'sb', 'sd']), outdoor]);
check('R4 with no other powered-on group listing it, MA gives it no active_group and shows it; the card shows it too',
  b.raw.find((p) => p.player_id === 'se').active_group === null && J(b.card) === J(b.ma) && b.card.includes('se'), `card ${J(b.card)} ma ${J(b.ma)}`);

// 3. the other MA fields that hide a player give the same two screens ("Not playing", not in Play on)
for (const [k, v] of [['synced_to', 'sa'], ['hide_in_ui', true], ['available', false]]) {
  const c = world('se', [indoorWith(['sa', 'sb', 'sd']), outdoor]);
  // a link the leader confirms (an unconfirmed synced_to is stale and the speaker shows, see targets.ts staleLink)
  const raw = c.raw.map((p) => (p.player_id === 'se' ? { ...p, [k]: v } : k === 'synced_to' && p.player_id === 'sa' ? { ...p, group_members: [...p.group_members, 'se'] } : p));
  const players = M.parsePlayers(raw);
  const card = T.allowedTargets({}, players, c.ids).map((t) => t.id).sort();
  const ma = raw.filter(maPlayerVisible).map((p) => p.player_id).sort();
  check(`R5 ${k} = ${J(v)} on the dropped speaker: card and MA both leave it out`, J(card) === J(ma) && !card.includes('se'), `card ${J(card)} ma ${J(ma)}`);
}

// 4. the only card-only cause: no Music Assistant media_player for it in Home Assistant's registry (jukebox_kiosk/player_ids)
{
  const c = world('se', [indoorWith(['sa', 'sb', 'sd']), outdoor]);
  const ids = new Map([...c.ids].filter(([, pid]) => pid !== 'se'));
  const card = T.allowedTargets({}, c.players, ids).map((t) => t.id).sort();
  check('R6 card-only: with no registry entry the card leaves out a player MA shows (expected to differ from MA)',
    !card.includes('se') && c.ma.includes('se'), `card ${J(card)} ma ${J(c.ma)}`);
}

// ---------------- the Speakers / Zones label (roomState), with the card's own element code ----------------
// This case: Test Group plays, Guest Room was dropped; Indoor is idle, switched on, and lists Guest Room.
function zones(raw) {
  for (const p of raw) if (p.type !== 'group') p.active_group = maActiveGroup(p.player_id, raw);
  const players = M.parsePlayers(raw);
  const ids = new Map(raw.map((p) => [`media_player.${p.player_id}`, p.player_id]));
  const entities = Object.fromEntries([...ids.keys()].map((e) => [e, { entity_id: e, platform: 'music_assistant' }]));
  const states = Object.fromEntries(raw.map((p) => [`media_player.${p.player_id}`, { entity_id: `media_player.${p.player_id}`,
    state: p.playback_state, attributes: { friendly_name: p.name, ...(p.type === 'group' ? { mass_player_type: 'group' } : {}) } }]));
  const el = Object.create(V.JbSpeakers.prototype);
  // own plain fields over Lit's reactive accessors: no element is created or rendered
  const own = (o) => { for (const [k, v] of Object.entries(o)) Object.defineProperty(el, k, { value: v, writable: true }); };
  own({
    config: { entity: 'media_player.ev', speaker_mode: 'dynamic', grouping: 'everyone',
      rooms: raw.filter((p) => p.type !== 'group').map((p) => `media_player.${p.player_id}`) },
    hass: { states, entities, user: { is_admin: true } },
    store: { players, ids, loaded: true, configs: new Map() },
    _busy: new Map(), _optOut: new Map(),
  });
  const x = el.ctx();
  return (id) => el.roomState(x.rooms.find((r) => r.ma === id), x, true);
}
const spk = (id, name, o) => P(id, { name, ...o });
const rooms = () => [
  G('ev', ['lr', 'ki', 'ga', 'mb'], { name: 'Test Group', playback_state: 'playing', is_active_session: true }),
  G('in', ['lr', 'ki', 'gr'], { name: 'Indoor', powered: true, playback_state: 'idle' }),
  G('out', ['ga'], { name: 'Outdoor', powered: true, playback_state: 'idle' }),
  spk('lr', 'Living Room', { playback_state: 'playing', synced_to: 'ga' }), spk('ki', 'Kitchen', { playback_state: 'playing', synced_to: 'ga' }),
  spk('ga', 'Garage', { playback_state: 'playing', group_members: ['ga', 'lr', 'ki', 'mb'] }),
  spk('mb', 'Master Bedroom', { playback_state: 'playing', synced_to: 'ga' }), spk('gr', 'Guest Room'),
];
{
  const raw = rooms(), rs = zones(raw);
  check('L0 mock: MA gives the dropped Guest Room active_group = Indoor (idle, switched on, lists it)', raw.find((p) => p.player_id === 'gr').active_group === 'in');
  const g = rs('gr');
  check('L1 Speakers / Zones says "In Indoor" for it (the group MA says holds it), not "Not playing"', g.where === 'In Indoor', J(g.where));
  check('L2 its grouping button is unchanged (Join into the playing group)', g.act?.label === 'Join' && g.inT === false, J(g.act?.label));
  check('L3 a speaker in the playing group still says "In Test Group"', rs('mb').where === 'In Test Group', J(rs('mb').where));
}
{
  // Master Bedroom dropped instead, and no switched-on group lists it: MA gives no active_group, so "Not playing" stays
  const raw = rooms().map((p) => (p.player_id === 'ev' ? { ...p, group_members: ['lr', 'ki', 'ga'] } : p.player_id === 'mb' ? { ...p, synced_to: null, playback_state: 'idle' }
    : p.player_id === 'gr' ? { ...p, synced_to: 'ga', playback_state: 'playing' } : p.player_id === 'ga' ? { ...p, group_members: ['ga', 'lr', 'ki', 'gr'] } : p));
  raw[0].group_members.push('gr');
  const rs = zones(raw);
  check('L4 a dropped speaker no switched-on group lists still says "Not playing"', rs('mb').where === 'Not playing', J(rs('mb').where));
}

console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
