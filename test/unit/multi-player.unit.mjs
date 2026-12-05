// More than one player and queue (SOW 30 Nov 2026): the card's player list, the active ones, the selected one.
// Bundled on the fly; no browser, no network. Every id below is a placeholder; no rule names a player.
// Usage: node test/unit/multi-player.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, existsSync, rmSync, readFileSync } from 'node:fs';

const OUT = new URL('../tmp/unit-multi-player/', import.meta.url).pathname;
rmSync(OUT, { recursive: true, force: true });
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

// ---------------- 2. the card's player list (allowedTargets) ----------------
const P = (id, o = {}) => ({ player_id: id, provider: 'x', type: 'player', name: id.toUpperCase(), available: true, powered: true, playback_state: 'idle',
  group_members: [], static_group_members: [], can_group_with: [], synced_to: null, active_group: null, supported_features: [], volume_level: null,
  group_volume: null, group_volume_muted: null, volume_control: 'none', mute_control: 'none', enabled: true, hide_in_ui: false, ...o });
const players = new Map([
  ['g1', P('g1', { type: 'group', name: 'beta group', group_members: ['ing'] })], ['p1', P('p1', { name: 'Alpha', group_members: ['p1', 'syn'] })], ['p2', P('p2', { name: 'Ça va' })],
  ['hid', P('hid', { hide_in_ui: true })], ['off', P('off', { enabled: false })], ['na', P('na', { available: false })],
  ['syn', P('syn', { synced_to: 'p1' })], ['ing', P('ing', { active_group: 'g1' })], ['src', P('src', { type: 'source' })], ['noent', P('noent', { name: 'Aaa' })],
]);
const ids = new Map([['media_player.g1', 'g1'], ['media_player.p1', 'p1'], ['media_player.p2', 'p2'], ['media_player.hid', 'hid'], ['media_player.off', 'off'],
  ['media_player.na', 'na'], ['media_player.syn', 'syn'], ['media_player.ing', 'ing'], ['media_player.src', 'src']]);
const al = (c) => (T.allowedTargets ? T.allowedTargets(c, players, ids) : null);
check('A1 empty list: every player Music Assistant shows, groups and single players, sorted by name (case and accents ignored)',
  J(al({})?.map((t) => t.name)) === J(['Alpha', 'beta group', 'Ça va']), J(al({})));
check('A2 hidden, off, unavailable, synced, part of an active group, capture-only, or with no Home Assistant entity: left out',
  !!al({}) && !al({}).some((t) => ['hid', 'off', 'na', 'syn', 'ing', 'src', 'noent'].includes(t.id)));
check('A3 each entry: Music Assistant id, the entity it plays through, Music Assistant name, state and type',
  J(al({})?.[0]) === J({ id: 'p1', entity: 'media_player.p1', name: 'Alpha', state: 'idle', type: 'player' }), J(al({})?.[0]));
check('A4 Groups to play on limits the list (entity ids or {entity}), still by name and still only what Music Assistant shows',
  J(al({ targets: ['media_player.p2', { entity: 'media_player.g1' }, 'media_player.hid', 'media_player.unknown'] })?.map((t) => t.id)) === J(['g1', 'p2']));
check('A5 the list never depends on a player name in the code', !!T.allowedTargets && !/test.?group/i.test(T.allowedTargets.toString()));

// Music Assistant's PlayerType (frontend interfaces.ts:440-452): only type 'group' is a dedicated group.
// A multi-channel set or a stereo pair (an older server's name for the same thing) is one player made of several
// speakers that play as one, not a group. A temporary sync does not change the type.
{
  const typed = new Map([
    ['g1', P('g1', { type: 'group', name: 'beta group' })],
    ['p1', P('p1', { name: 'Alpha' })],
    ['mc', P('mc', { type: 'multi_channel', name: 'Delta set' })],
    ['sp', P('sp', { type: 'stereo_pair', name: 'Echo pair' })],
    ['synlead', P('synlead', { name: 'Fox lead', group_members: ['synlead', 'other'] })],
  ]);
  const typedIds = new Map([['media_player.g1', 'g1'], ['media_player.p1', 'p1'], ['media_player.mc', 'mc'],
    ['media_player.sp', 'sp'], ['media_player.synlead', 'synlead']]);
  const tl = T.allowedTargets ? T.allowedTargets({}, typed, typedIds) : [];
  const typ = (id) => tl.find((t) => t.id === id)?.type;
  check('A6 a Music Assistant group player has type group', typ('g1') === 'group', typ('g1'));
  check('A7 a single speaker has type player', typ('p1') === 'player', typ('p1'));
  check('A8 a multi-channel set (several speakers that play as one) has type player, not group', typ('mc') === 'player', typ('mc'));
  check('A9 a stereo pair as an older server reports it has type player, not group', typ('sp') === 'player', typ('sp'));
  check('A10 a speaker leading a sync still has type player (the type is what it is, not whether others are synced to it)', typ('synlead') === 'player', typ('synlead'));
}

// ---------------- 3. the active players (activeTargets) ----------------
const st = new Map([...players].map(([k, v]) => [k, { ...v }]));
st.get('p1').playback_state = 'playing'; st.get('g1').playback_state = 'paused'; st.get('p2').playback_state = 'buffering';
const act = T.activeTargets ? T.activeTargets(T.allowedTargets({}, st, ids)) : null;
check('B1 active = playing or paused (as Music Assistant), same order as the list', J(act?.map((t) => t.id)) === J(['p1', 'g1']), J(act));
check('B2 idle and buffering are not active (Music Assistant counts only playing and paused)', !!act && !act.some((t) => t.id === 'p2'));

// ---------------- 4. the selected player (pickTarget) ----------------
const list = T.allowedTargets ? T.allowedTargets({}, st, ids) : [];
const pk = (saved, cur) => (T.pickTarget ? T.pickTarget(list, saved, cur)?.id : 'missing');
check('S1 nothing saved: the first playing or paused one', pk(undefined, undefined) === 'p1', pk());
check('S2 this screen\'s last pick wins when it is on the list, even when it is idle', pk('media_player.p2', undefined) === 'p2', pk('media_player.p2'));
check('S3 a last pick that is not on the list is skipped', pk('media_player.hid', undefined) === 'p1');
check('S4 the one selected now stays selected while it is on the list (a stopped player stays)', pk('media_player.g1', 'p2') === 'p2');
check('S5 the selected one left the list: picked again by the same order', pk('media_player.g1', 'gone') === 'g1' && pk(undefined, 'gone') === 'p1');
const pkp = (saved, cur, player) => (T.pickTarget ? T.pickTarget(list, saved, cur, player)?.id : 'missing');
check('S7 nothing saved: the Player setting wins over the first playing or paused one when it is on the list', pkp(undefined, undefined, 'media_player.p2') === 'p2', pkp(undefined, undefined, 'media_player.p2'));
check('S8 this screen\'s last pick still wins over the Player setting',
  pkp(undefined, undefined, 'media_player.p2') === 'p2' && pkp('media_player.g1', undefined, 'media_player.p2') === 'g1',
  J({ without: pkp(undefined, undefined, 'media_player.p2'), with: pkp('media_player.g1', undefined, 'media_player.p2') }));
check('S9 a Player setting that is not on the list is skipped',
  pkp(undefined, undefined, 'media_player.p2') === 'p2' && pkp(undefined, undefined, 'media_player.hid') === 'p1',
  J({ onlist: pkp(undefined, undefined, 'media_player.p2'), offlist: pkp(undefined, undefined, 'media_player.hid') }));
check('S10 the selected one left the list: picked again by the same order (the Player setting second)', pkp(undefined, 'gone', 'media_player.p2') === 'p2');
const idle = T.allowedTargets ? T.allowedTargets({}, players, ids) : [];
check('S6 nothing active: the first on the list; an empty list: nothing', T.pickTarget?.(idle, undefined, undefined)?.id === 'p1' && T.pickTarget?.([], 'media_player.p1', 'p1') === undefined);

// @@NEXT@@

// ---------------- 6. names in play messages come from Music Assistant ----------------
{
  const hassN = { states: { 'media_player.p1': { state: 'idle', attributes: { friendly_name: 'P1 by Home Assistant' } } } };
  const it = { name: 'Song', uri: 'x://1', media_type: 'track' };
  const m1 = S.playMessage(hassN, { type: 'custom:jukebox-card', entity: 'media_player.p1', _targetName: 'P1 by MA' }, it, 'play', false, false);
  check('N1 the play message uses the selected player\'s Music Assistant name', m1 === 'Playing Song on P1 by MA', m1);
  const m2 = S.playMessage(hassN, { type: 'custom:jukebox-card', entity: 'media_player.p1', _targetName: 'P1 by MA' }, it, 'play', false, true);
  check('N2 the shuffle message uses it too', m2 === 'Shuffling Song on P1 by MA', m2);
  const m3 = S.playMessage(hassN, { type: 'custom:jukebox-card', entity: 'media_player.p1' }, it, 'play', false, false);
  check('N3 with no live feed (no Music Assistant name) the message is as before', m3 === 'Playing Song on P1 by Home Assistant' && m1 === 'Playing Song on P1 by MA', J({ m3, m1 }));
}

// ---------------- 7. Now Playing and Speakers / Zones names come from Music Assistant ----------------
// The header pill already uses Music Assistant's name. Now Playing's "Paused on …" / "Playing on …" chip, its master
// volume row, and the Speakers / Zones master volume row must use the same name (config._targetName), not Home Assistant's.
{
  const nowSrc = readFileSync(new URL('../../src/now-view.ts', import.meta.url), 'utf8');
  const spkSrc = readFileSync(new URL('../../src/speakers-view.ts', import.meta.url), 'utf8');
  check('N4 Now Playing\'s chip and master volume row use Music Assistant\'s name (config._targetName) when the live feed has set it',
    /const where = this\.config\._targetName \|\|/.test(nowSrc) && /this\.volRow\(this\.eid, where\)/.test(nowSrc));
  check('N5 the Speakers / Zones master volume row uses Music Assistant\'s name (config._targetName) when the live feed has set it',
    /mainRow\([^\n]*_targetName \|\| pillName/.test(spkSrc));
}

// ---------------- 8. a set Groups to play on list with no Music Assistant player is no players, not every player ----------------
// The live feed is in, Groups to play on is set, but none of those is a playable Music Assistant player: that is no
// players. The first configured entity is returned so the card can show its existing missing / not-a-Music-Assistant-player
// warning. There is no fallback to the Player setting. An empty or missing list still means every player Music Assistant shows.
{
  const np = (c, allowed, ready) => (typeof T.noPlayerFromList === 'function' ? T.noPlayerFromList(c, allowed, ready) : 'missing');
  check('E1 an empty or missing Groups to play on is not the no-player case, even when nothing is on the list yet (empty means every player Music Assistant shows)',
    np({}, [], true) === undefined && np({ targets: [] }, [], true) === undefined);
  check('E2 the live feed is not in yet: a set list with nothing playable yet is not the no-player case (the card still waits for the feed)',
    np({ targets: ['media_player.cast'] }, [], false) === undefined);
  check('E3 the live feed is in and the list has a playable Music Assistant player: not the no-player case',
    np({ targets: ['media_player.cast', 'media_player.p1'] }, [{ entity: 'media_player.p1' }], true) === undefined);
  check('E4 the live feed is in, Groups to play on is set, and none of those is a playable Music Assistant player: the first configured entity (a string or {entity}), no Player setting fallback',
    np({ targets: ['media_player.cast'] }, [], true) === 'media_player.cast'
    && np({ targets: [{ entity: 'media_player.cast' }, { entity: 'media_player.other' }] }, [], true) === 'media_player.cast',
    J({ a: np({ targets: ['media_player.cast'] }, [], true), b: np({ targets: [{ entity: 'media_player.cast' }, { entity: 'media_player.other' }] }, [], true) }));
}


// jad26 (2 Dec 2026): Groups to play on empty, the Player setting is the configured speaker. Music Assistant's flags decide.
// jad29: configuredPlayerGone() was removed (only this unit test called it); the card decides this in speakerGone(), which uses
// maUnavailable() for Music Assistant's flags. The live-feed and Groups-set gates are the card's (e2e: Q4a, G1-G5).
{
  const mk = (o = {}) => ({ player_id: 'ma_p1', enabled: true, available: true, hide_in_ui: false, type: 'player', synced_to: null, active_group: null, ...o });
  const gone = (p) => (typeof T.maUnavailable === 'function' ? T.maUnavailable(p) : 'missing');
  check('N1 the Player has MA flags available, shown, enabled, a player: not gone', gone(mk()) === false);
  check('N2 hidden, available:false, enabled:false, type source, or missing from MA\'s list: gone',
    gone(mk({ hide_in_ui: true })) === true && gone(mk({ available: false })) === true && gone(mk({ enabled: false })) === true
    && gone(mk({ type: 'source' })) === true && gone(undefined) === true);
  check('N3 busy is not gone: synced_to or active_group, when the player is not hidden',
    gone(mk({ synced_to: 'ma_x' })) === false && gone(mk({ active_group: 'ma_x' })) === false);
  check('N3b hidden always gone, even when busy (synced_to or active_group)',
    gone(mk({ hide_in_ui: true, active_group: 'ma_x' })) === true && gone(mk({ hide_in_ui: true, synced_to: 'ma_x' })) === true);
  check('N6 option A: another saved or tapped pick never keeps the card working when the Player is gone', typeof T.otherPickKeepsCard === 'function' && T.otherPickKeepsCard({ id: 'x', entity: 'media_player.x', name: 'X', state: 'idle', type: 'player' }) === false);
  check('N7 configuredPlayerGone() is gone: only this unit test used it (jad29)', typeof T.configuredPlayerGone === 'undefined');
}

// ---------------- jad30 (JAD-23): a speaker just dropped from a group (its link is no longer confirmed by the group) ----------------
{
  const mkp = (o) => new Map([...players, ['ing', P('ing', { name: 'Dropped', ...o })]]);
  const names = (ps) => T.allowedTargets({}, ps, ids).map((t) => t.name);
  check('J1 a speaker whose active_group still names a group that no longer lists it is shown (stale link)', J(names(mkp({ active_group: 'g1' }).set('g1', P('g1', { type: 'group', name: 'beta group', group_members: [] })))) === J(['Alpha', 'beta group', 'Ça va', 'Dropped']));
  check('J2 a speaker whose synced_to still names a leader that no longer lists it is shown (stale link)', J(names(mkp({ synced_to: 'p2' }))) === J(['Alpha', 'beta group', 'Ça va', 'Dropped']));
  check('J3 a link the group does confirm keeps the speaker off the list (member)', J(names(mkp({ active_group: 'g1' }))) === J(['Alpha', 'beta group', 'Ça va']));
}
// ---------------- jad30 (JAD-23): who leads a playing group when its members report active_group null ----------------
{
  const g = P('grp', { type: 'group', name: 'Test Group', playback_state: 'playing', group_members: ['m1', 'm2', 'm3'] });
  const mk = (o) => new Map([['grp', g], ...['m1', 'm2', 'm3'].map((id) => [id, P(id, { playback_state: 'playing', ...o(id) })])]);
  const roles = (ps) => ['m1', 'm2', 'm3'].map((id) => M.playRole(ps.get(id), ps));
  check('R1 group player without a native sync, members active_group null and synced_to null: the first member leads, the others are members',
    J(roles(mk(() => ({})))) === J(['lead', 'member', 'member']), J(roles(mk(() => ({})))));
  check('R2 sync group, active_group null: the sync leader leads, the speakers synced to it are members',
    J(roles(mk((id) => (id === 'm1' ? { group_members: ['m1', 'm2', 'm3'] } : { synced_to: 'm1' })))) === J(['lead', 'member', 'member']));
  check('R3 active_group set (as before): the same answer', J(roles(mk((id) => ({ active_group: 'grp', ...(id === 'm1' ? { group_members: ['m1', 'm2', 'm3'] } : { synced_to: 'm1' }) })))) === J(['lead', 'member', 'member']));
}
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
