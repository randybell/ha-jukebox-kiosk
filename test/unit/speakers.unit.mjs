// Unit checks for the 0.5.0 speaker model (src/speakers/model.ts) and the queue-row Play now / Play next calls
// (src/queue-model.ts). Bundled on the fly with the project's rollup setup. Every id below is a placeholder.
// Usage: node test/unit/speakers.unit.mjs     (no browser, no network)
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync } from 'node:fs';

const OUT = new URL('../tmp/unit-speakers/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const bundle = await rollup({ input: ['src/speakers/model.ts', 'src/queue-model.ts', 'src/speakers/ask-hold.ts', 'src/backend/kiosk.ts', 'src/shared.ts'], plugins: [resolve(), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })] });
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
await bundle.close();

// minimal browser shims (queue-model pulls lit in through shared.ts)
globalThis.window = globalThis;
globalThis.HTMLElement ??= class {};
globalThis.customElements ??= { get: () => undefined, define: () => {} };
globalThis.document ??= { createElement: () => ({}), createComment: () => ({}), createTreeWalker: () => ({}), importNode: () => ({}) };
const origWarn = console.warn; console.warn = () => {};

const M = await import(OUT + 'model.mjs');
const Q = await import(OUT + 'queue-model.mjs');
const AH = await import(OUT + 'ask-hold.mjs');
const K = await import(OUT + 'kiosk.mjs');
const S = await import(OUT + 'shared.mjs');

let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const J = JSON.stringify;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// ---------------- MA players (placeholder ids) ----------------
const P = (id, o = {}) => ({ player_id: id, provider: 'wiim', type: 'player', name: id, available: true, playback_state: 'idle', group_members: [], static_group_members: [], supported_features: [], ...o });
const raw = [
  P('spk_living', { name: 'Living Room', playback_state: 'playing', group_members: ['spk_living', 'spk_kitchen'] }),
  P('spk_kitchen', { name: 'Kitchen', playback_state: 'playing', synced_to: 'spk_living' }),
  P('spk_garage', { name: 'Garage' }),
  P('syncgroup_indoor', { type: 'group', provider: 'player_group', name: 'Indoor', playback_state: 'playing', group_members: ['spk_living', 'spk_kitchen'], supported_features: ['set_members'] }),
  P('syncgroup_static', { type: 'group', provider: 'player_group', name: 'Fixed', static_group_members: ['spk_garage', 'spk_living'], supported_features: ['set_members'] }),
  { nope: true },
];
const players = M.parsePlayers({ items: raw });
check('U1 parsePlayers: list or {items}, junk dropped', players.size === 5 && M.parsePlayers(raw).size === 5 && M.parsePlayers(null).size === 0);
check('U2 kindOf: set_members + no static list = dynamic; static list = static (shown as fixed); speaker = player',
  M.kindOf(players.get('syncgroup_indoor')) === 'dynamic' && M.kindOf(players.get('syncgroup_static')) === 'static' && M.kindOf(players.get('spk_garage')) === 'player');
check('U3 membersOf / leaderOf follow MA (leader = unsynced member with group_members)',
  J(M.membersOf(players.get('syncgroup_indoor'), players)) === J(['spk_living', 'spk_kitchen']) && M.leaderOf(players.get('syncgroup_indoor'), players) === 'spk_living');
check('U4 a stopped static group still lists its fixed members', J(M.membersOf(players.get('syncgroup_static'), players)) === J(['spk_garage', 'spk_living']));
check('U5 holderOf: the playing group that holds a speaker', M.holderOf('spk_kitchen', players)?.player_id === 'syncgroup_indoor' && !M.holderOf('spk_garage', players));

// ---------------- permissions (UI lock) ----------------
const admin = { id: 'u-admin', name: 'Owner', is_admin: true }, guest = { id: 'u-guest', name: 'Kitchen Tablet', is_admin: false };
const fixed = { type: 'custom:jukebox-card', entity: 'media_player.test_group' }, dyn = { ...fixed, speaker_mode: 'dynamic' };
check('U6 fixed (0.4 default): nobody groups', !M.canGroup(fixed, admin) && !M.canGroup(fixed, guest));
check('U7 dynamic: admins group, guests do not; grouping_users by name or id', M.canGroup(dyn, admin) && !M.canGroup(dyn, guest)
  && M.canGroup({ ...dyn, grouping_users: ['kitchen tablet'] }, guest) && M.canGroup({ ...dyn, grouping_users: ['u-guest'] }, guest));
check('U8 grouping everyone / nobody', M.canGroup({ ...dyn, grouping: 'everyone' }, guest) && !M.canGroup({ ...dyn, grouping: 'nobody' }, admin));
check('U9 guest_access volume (default) / none', M.canVolume(fixed, guest) && !M.canVolume({ ...fixed, guest_access: 'none' }, guest) && M.canVolume({ ...fixed, guest_access: 'none' }, admin));

// ---------------- presets / plans ----------------
const rooms = [{ entity: 'media_player.living_room', name: 'Living Room', ma: 'spk_living' }, { entity: 'media_player.kitchen', name: 'Kitchen', ma: 'spk_kitchen' }, { entity: 'media_player.garage', name: 'Garage' }];
check('U14 presetSpeakers skips unmapped rooms; validPreset is gone (no card presets)', J(M.presetSpeakers({ name: 'Dinner', members: ['media_player.kitchen', 'media_player.garage'] }, rooms)) === J(['spk_kitchen'])
  && M.validPreset === undefined);
const p1 = M.planMembers(['spk_living', 'spk_kitchen'], ['spk_kitchen', 'spk_garage'], 'spk_living', false);
check('U15 planMembers keeps the leader when leader_drop is block', J(p1) === J({ add: ['spk_garage'], remove: [], kept: ['spk_living'] }), J(p1));
const p2 = M.planMembers(['spk_living', 'spk_kitchen'], [], 'spk_living', true);
check('U16 planMembers never removes the last speaker', p2.remove.length === 1 && p2.kept.length === 1, J(p2));
check('U17 dropBlock: leader (block) / last / allowed',
  M.dropBlock(players.get('syncgroup_indoor'), 'spk_living', players, false) === 'leader' && M.dropBlock(players.get('syncgroup_indoor'), 'spk_kitchen', players, false) === ''
    && M.dropBlock(players.get('syncgroup_indoor'), 'spk_living', players, true) === '' && M.dropBlock(players.get('spk_garage'), 'spk_garage', players, false) === 'last');
// 0.6.3: live shape — a dynamic sync group led by Garage, HA's group entity lists no group_members
{
  const live = M.parsePlayers([
    P('spk_garage', { playback_state: 'playing', group_members: ['spk_garage', 'spk_living', 'spk_kitchen'] }),
    P('spk_living', { playback_state: 'playing', synced_to: 'spk_garage' }), P('spk_kitchen', { playback_state: 'playing', synced_to: 'spk_garage' }),
    P('syncgroup_all', { type: 'group', provider: 'sync_group', playback_state: 'playing', group_members: ['spk_garage', 'spk_living', 'spk_kitchen'], supported_features: ['set_members'] }),
  ]);
  const g = live.get('syncgroup_all');
  check('U17b dynamic sync group: Garage leads; with leader_drop allow (0.6.3 default) every member can drop, the leader too',
    M.kindOf(g) === 'dynamic' && M.leaderOf(g, live) === 'spk_garage' && ['spk_garage', 'spk_living', 'spk_kitchen'].every((s) => M.dropBlock(g, s, live, true) === ''), J(M.membersOf(g, live)));
  const pm = M.planMembers(['spk_garage', 'spk_living', 'spk_kitchen'], ['spk_living', 'spk_kitchen'], 'spk_garage', true);
  check('U17c planMembers (allow) removes the leader', J(pm.remove) === J(['spk_garage']) && pm.add.length === 0, J(pm));
  const solo = M.parsePlayers([P('spk_garage', { playback_state: 'playing' }), P('syncgroup_all', { type: 'group', playback_state: 'playing', group_members: ['spk_garage'], supported_features: ['set_members'] })]);
  check('U17d the last speaker stays blocked even with allow', M.dropBlock(solo.get('syncgroup_all'), 'spk_garage', solo, true) === 'last');
  const E = (state, gm, title = 'Song', id = `lib://track/${title}`, aq) => ({ state, attributes: { group_members: gm, media_title: title, media_content_id: id, ...(aq ? { active_queue: aq } : {}) } });
  check('U17e liveCount (0.7.12: MA members first, see U17f): HA list; [] while playing → MA members, else biggest room on the same title, else 1; idle = 0',
    M.liveCount(E('playing', ['a', 'b']), undefined, []) === 2 && M.liveCount(E('playing', []), ['x', 'y', 'z'], []) === 3
      && M.liveCount(E('playing', []), undefined, [E('playing', ['a', 'b', 'c']), E('playing', []), E('playing', ['q', 'r', 's', 't'], 'Other')]) === 3
      && M.liveCount(E('playing', []), undefined, []) === 1 && M.liveCount(E('idle', ['a']), ['x'], []) === 0 && M.liveCount(undefined, undefined, []) === 0);
  check('U17f 0.7.12: MA members win over a shorter HA list (pill matches the Speakers panel: 4, not 1)',
    M.liveCount(E('playing', ['a']), ['a', 'b', 'c', 'd'], []) === 4 && M.liveCount(E('playing', ['a', 'b']), undefined, []) === 2);
  check('U17h #105 liveCount fallback matches rooms by item id, not title: a different "Intro" (other id or other queue) is not counted',
    M.liveCount(E('playing', [], 'Intro', 'lib://track/1'), undefined, [E('playing', ['a', 'b', 'c', 'd'], 'Intro', 'lib://track/2')]) === 1
      && M.liveCount(E('playing', [], 'Intro', 'lib://track/1', 'q_g'), undefined, [E('playing', ['a', 'b', 'c'], 'Intro', 'lib://track/1', 'q_other')]) === 1
      && M.liveCount(E('playing', [], 'Intro', 'lib://track/1', 'q_g'), undefined, [E('playing', ['a', 'b', 'c'], 'Other name', 'lib://track/1', 'q_g')]) === 3);
  // #101: a plain speaker leading a sync of two others: the pill counts 3 (membersOf alone gave [leader] → 1)
  const sync3 = M.parsePlayers([P('lead', { playback_state: 'playing', group_members: ['lead', 'm1', 'm2'] }), P('m1', { synced_to: 'lead' }), P('m2', { synced_to: 'lead' }), P('solo', { playback_state: 'playing' })]);
  check('U17g #101 pillMembers: a plain leader counts itself plus its synced speakers; a lone speaker 1; groups as membersOf',
    J(M.pillMembers(sync3.get('lead'), sync3)) === J(['lead', 'm1', 'm2']) && M.liveCount(E('playing', ['lead']), M.pillMembers(sync3.get('lead'), sync3), []) === 3
      && J(M.pillMembers(sync3.get('solo'), sync3)) === J(['solo']) && J(M.pillMembers(sync3.get('m1'), sync3)) === J(['m1'])
      && J(M.pillMembers(players.get('syncgroup_indoor'), players)) === J(M.membersOf(players.get('syncgroup_indoor'), players)),
    J(M.pillMembers(sync3.get('lead'), sync3)));
}
const tk = M.takeovers('syncgroup_static', ['spk_kitchen'], players);
check('U18 takeovers: taking a member of a playing dynamic group', tk.length === 1 && tk[0].kind === 'dynamic' && tk[0].group === 'syncgroup_indoor' && !tk[0].last && !tk[0].leader, J(tk));
check('U19 takeoverText for a leader is the re-form warning', /restarts/.test(M.takeoverText({ speaker: 'spk_living', kind: 'dynamic', group: 'syncgroup_indoor', leader: true }, (x) => players.get(x)?.name ?? x)));

// ---------------- queue rows: Play now / Play next ----------------
check('U20 nextShift: (current + 1) - index; 0 for the playing, already-next and played rows',
  Q.nextShift(1, 5) === -3 && Q.nextShift(1, 3) === -1 && Q.nextShift(1, 2) === 0 && Q.nextShift(1, 1) === 0 && Q.nextShift(1, 0) === 0 && Q.nextShift(-1, 4) === 0 && Q.nextShift(0, 4) === -3);

/** fake hass playing the Jukebox Kiosk WebSocket API; ma commands are logged as {s: 'send_command', data: {command, data}} */
function fakeHass(withQueueId = true, { buf, curIdx = 7, ignoreDelete = false, moveErr = '' } = {}) {
  const calls = [];
  const items = ['q0', 'q1', 'q2', 'q3', 'q4', 'q5'].map((id, i) => ({ queue_item_id: id, media_title: `Song ${i}`, media_content_id: `apple_music://track/${i}` }));
  const hass = {
    states: { 'media_player.test_group': { entity_id: 'media_player.test_group', state: 'playing', attributes: { active_queue: 'syncgroup_placeholder' } } },
    user: admin,
    callService: async () => { throw new Error('the queue never uses HA services here'); },
    callWS: async (msg) => {
      const t = String(msg.type).replace('jukebox_kiosk/', '');
      if (t === 'capabilities') return { features: { queue: true, queue_play: true, queue_edit: true, undo: true, ma_commands: true } };
      if (t === 'queue_items') {
        calls.push({ s: 'get_queue_items', data: msg });
        // live 2.10.9 shape: index_in_buffer next to current_index; absent unless the test sets buf
        return { ...(withQueueId ? { queue_id: 'syncgroup_placeholder_q' } : {}), current_index: curIdx, ...(buf === undefined ? {} : { index_in_buffer: buf }), current_item_id: 'q1', total: 40, items };
      }
      if (t !== 'ma') throw new Error('unexpected ' + t);
      const data = { command: msg.command, data: msg.args };
      calls.push({ s: 'send_command', data });
      if (msg.command === 'player_queues/move_item' && moveErr) throw new Error(moveErr);
      if (msg.command === 'player_queues/delete_item' && !ignoreDelete) { const j = items.findIndex((x) => x.queue_item_id === msg.args.item_id_or_index); if (j >= 0) items.splice(j, 1); }
      return null;
    },
  };
  return { calls, hass };
}
/** a QueueModel on the Jukebox Kiosk backend for this fake hass */
async function model(hass) {
  const qm = new Q.QueueModel(); qm.hass = hass;
  qm.entity = 'media_player.test_group';
  qm.configForRemove = { entity: 'media_player.test_group' };
  qm.backend = new K.KioskBackend(() => hass); await qm.backend.ready;
  return qm;
}
{
  const { hass, calls } = fakeHass();
  const qm = await model(hass);
  await qm.refresh();
  check('U21 refresh keeps MA queue_id from queue_items', qm.snap.queueId === 'syncgroup_placeholder_q' && qm.snap.current === 1, J({ q: qm.snap.queueId, c: qm.snap.current }));
  calls.length = 0;
  await qm.playNow('q4');
  const c1 = calls.find((c) => c.s === 'send_command');
  check('U22 playNow → player_queues/play_index {queue_id, index: queue_item_id}',
    c1 && J(c1.data) === J({ command: 'player_queues/play_index', data: { queue_id: 'syncgroup_placeholder_q', index: 'q4' } }), J(c1));
  check('U23 playNow is optimistic (q4 becomes current at once)', qm.snap.items[qm.snap.current].queue_item_id === 'q4');
  await qm.refresh(); calls.length = 0;
  await qm.playNext('q5');
  const c2 = calls.find((c) => c.s === 'send_command');
  check('U24 playNext → player_queues/move_item {queue_id, queue_item_id, pos_shift: (1 + 1) - 5 = -3}',
    c2 && J(c2.data.data) === J({ queue_id: 'syncgroup_placeholder_q', queue_item_id: 'q5', pos_shift: -3 }) && c2.data.command === 'player_queues/move_item', J(c2));
  check('U25 playNext is optimistic (q5 right after the playing row)', qm.snap.items[qm.snap.current + 1].queue_item_id === 'q5', J(qm.snap.items.map((x) => x.queue_item_id)));
  await qm.refresh(); calls.length = 0;
  await qm.playNext('q2'); await qm.playNext('q1'); await qm.playNext('q0');
  check('U26 playNext on the already-next, playing or played row sends nothing', calls.filter((c) => c.s !== 'get_queue_items' && c.s !== 'get_queue' && c.data?.command !== 'player_queues/get').length === 0, J(calls));
}
{
  const { hass, calls } = fakeHass(false);
  const qm = await model(hass);
  await qm.refresh();
  check('U27 #100 no queue_id from the server → no queue id (HA\'s active_queue attribute is never read)', qm.snap.queueId === undefined, String(qm.snap.queueId));
}
{
  const { hass } = fakeHass();
  const base = hass.callWS;
  hass.callWS = async (msg) => String(msg.type).endsWith('/queue_items')
    ? { queue_id: null, no_queue: true, current_index: null, index_in_buffer: null, current_item_id: null, total: 0, offset: 0, items: [] }
    : base(msg);
  const qm = await model(hass);
  await qm.refresh();
  const s = qm.snap;
  check('U27b #100 no_queue → a normal empty state (noQueue, no error, no rows, no queue id)', s.noQueue === true && s.error === '' && s.items.length === 0 && s.queueId === undefined && !s.loading, JSON.stringify(s));
}
// ---------------- queue rows: Remove + Undo ----------------
function undoHass({ addFail = false, itemsFail = false } = {}) {
  const f = fakeHass(), base = f.hass.callWS;
  const rows = ['q0', 'q1', 'q2', 'q4', 'q5', 'qnew'].map((id) => ({ queue_item_id: id, media_item: { uri: id === 'qnew' ? 'apple_music://track/3' : `apple_music://track/${id.slice(1)}` } }));
  f.hass.callWS = async (msg) => {
    const data = { command: msg.command, data: msg.args };
    if (msg.command === 'player_queues/play_media' && addFail) { f.calls.push({ s: 'send_command', data }); throw new Error('play_media refused'); }
    if (msg.command === 'player_queues/items') { f.calls.push({ s: 'send_command', data }); if (itemsFail) throw new Error('items failed'); return rows.slice(msg.args.offset - 6); }
    return base(msg);
  };
  return f;
}
{
  const { hass, calls } = undoHass();
  const qm = await model(hass);
  await qm.refresh(); calls.length = 0;
  check('U29 removedInfo: nothing for the playing row', qm.removedInfo('q1') === undefined && (await qm.removeRow('q1')) === undefined && calls.length === 0);
  const r = await qm.removeRow('q3');
  const c = calls.find((x) => x.s === 'send_command');
  check('U30 removeRow → player_queues/delete_item {queue_id, item_id_or_index: queue_item_id}; optimistic; remembers uri + the row before',
    J(c?.data) === J({ command: 'player_queues/delete_item', data: { queue_id: 'syncgroup_placeholder_q', item_id_or_index: 'q3' } })
      && !qm.snap.items.some((x) => x.queue_item_id === 'q3') && r.uri === 'apple_music://track/3' && r.prevId === 'q2' && r.title === 'Song 3', J({ c, r }));
  calls.length = 0;
  const where = await qm.undoRemove(r);
  const cmds = calls.filter((x) => x.s === 'send_command' && x.data.command !== 'player_queues/get').map((x) => ({ c: x.data.command, d: x.data.data }));
  check('U31 undoRemove: play_media {media: uri, option: add} → items {limit 500 (paged, #105), offset: current_index - 1} → move_item {new id, pos_shift -2}',
    where === 'ok' && J(cmds) === J([
      { c: 'player_queues/play_media', d: { queue_id: 'syncgroup_placeholder_q', media: 'apple_music://track/3', option: 'add' } },
      { c: 'player_queues/items', d: { queue_id: 'syncgroup_placeholder_q', limit: 500, offset: 6 } },
      { c: 'player_queues/move_item', d: { queue_id: 'syncgroup_placeholder_q', queue_item_id: 'qnew', pos_shift: -2 } }]), J(cmds));
}
{
  const { hass } = undoHass({ addFail: true });
  const qm = await model(hass); await qm.refresh();
  const r = await qm.removeRow('q3');
  let threw = false; try { await qm.undoRemove(r); } catch { threw = true; }
  let noUri = false; try { await qm.undoRemove({ ...r, uri: undefined }); } catch { noUri = true; }
  check('U32 undoRemove throws when MA refuses the re-add or there is no URI (the view says it couldn\'t)', threw && noUri);
}
{
  const { hass } = undoHass({ itemsFail: true });
  const qm = await model(hass); await qm.refresh();
  const r = await qm.removeRow('q3');
  check('U33 re-added but the lookup / move fails → \'end\' (added at the end, place not restored)', (await qm.undoRemove(r)) === 'end');
  const r2 = { ...r, before: true };
  check('U34 a removed played row comes back at the end (MA won\'t move into the played part)', (await qm.undoRemove(r2)) === 'end');
}
// ---------------- live MA 2.10.9: buffer boundary, mapping, group config ----------------
check('U36 lockedRow: current + (index_in_buffer - current_index); unknown buffer → current',
  Q.lockedRow(1, 7, 8) === 2 && Q.lockedRow(1, 7, 7) === 1 && Q.lockedRow(1, 7, undefined) === 1 && Q.lockedRow(-1, 7, 8) === -1 && Q.lockedRow(0, 0, 3) === 3);
check('U37 isBufferedError matches MA\'s "<n> is already played/buffered"', Q.isBufferedError(new Error('31 is already played/buffered')) && !Q.isBufferedError(new Error('player unavailable')));
{
  const { hass, calls } = fakeHass(true, { buf: 8 });
  const qm = await model(hass);
  await qm.refresh();
  check('U38 refresh reads index_in_buffer: bufferIndex 8 → locked row 2 (the buffered q2)', qm.snap.bufferIndex === 8 && qm.locked === 2 && qm.isLocked('q2') && !qm.isLocked('q3'), J({ b: qm.snap.bufferIndex, l: qm.locked }));
  calls.length = 0;
  await qm.playNext('q5');
  const c = calls.find((x) => x.s === 'send_command' && x.data.command === 'player_queues/move_item');
  check('U39 playNext with a buffered next track: pos_shift lands right after the buffered row ((2 + 1) - 5 = -2)', c?.data.data.pos_shift === -2 && qm.snap.items[3].queue_item_id === 'q5', J(c?.data));
  await qm.refresh(); calls.length = 0;
  let busy = false; try { await qm.removeRow('q2'); } catch (e) { busy = e instanceof Q.QueueBusy && e.message === 'That track is already loading, so it can\'t be removed right now.'; }
  check('U40 removeRow on the buffered row: refused before any call (QueueBusy, "That track is already loading, so it can\'t be removed right now.")', busy && !calls.some((x) => x.data?.command === 'player_queues/delete_item'));
}
{
  const { hass } = fakeHass(true, { ignoreDelete: true });
  const qm = await model(hass);
  await qm.refresh();
  let busy = false; try { await qm.removeRow('q4'); } catch (e) { busy = e instanceof Q.QueueBusy && e.kind === 'remove' && e.message === 'That track is already loading, so it can\'t be removed right now.'; }
  check('U41 delete answered 200 but ignored (row still there after a re-read) → QueueBusy "That track is already loading, so it can\'t be removed right now." and the row is back', busy && qm.snap.items.some((x) => x.queue_item_id === 'q4'));
}
{
  // MA refuses a delete outright (500 "already played/buffered"): the remove wording, not the move one
  const { hass } = fakeHass(true, { moveErr: '' });
  const qm = await model(hass); await qm.refresh();
  const base = hass.callWS;
  hass.callWS = async (msg) => { if (msg.command === 'player_queues/delete_item') throw new Error('4 is already played/buffered'); return base(msg); };
  let msg = ''; try { await qm.removeRow('q4'); } catch (e) { msg = e instanceof Q.QueueBusy ? e.message : 'other'; }
  check('U41b delete refused by MA (500 "already played/buffered") → "That track is already loading, so it can\'t be removed right now."', msg === 'That track is already loading, so it can\'t be removed right now.', msg);
}
{
  const { hass } = fakeHass(true, { moveErr: '4 is already played/buffered' });
  const qm = await model(hass);
  await qm.refresh();
  let busy = false; try { await qm.playNext('q4'); } catch (e) { busy = e instanceof Q.QueueBusy && e.kind === 'move' && e.message === 'That track is already loading, so it can\'t move right now.'; }
  check('U42 move_item 500 "already played/buffered" → QueueBusy (the view says "That track is already loading, so it can\'t move right now.")', busy);
}
{
  // live 2.10.9 entity shapes: mass_player_id null everywhere, idle groups point active_queue at another group's queue
  const lp = M.parsePlayers([
    P('spk_a', { name: 'Speaker A' }), P('spk_b', { name: 'Speaker B' }),
    P('grp_all', { type: 'group', name: 'All Rooms', playback_state: 'playing', group_members: ['spk_a', 'spk_b'], static_group_members: ['spk_a', 'spk_b'], supported_features: [] }),
    P('grp_in', { type: 'group', name: 'Inside', group_members: ['spk_a', 'spk_b'], supported_features: ['set_members'] }),
  ]);
  const st = (e, state, a) => ({ entity_id: e, state, attributes: { mass_player_id: null, ...a } });
  const lh = { states: {
    'media_player.inside': st('media_player.inside', 'idle', { friendly_name: 'Inside', active_queue: 'grp_all', mass_player_type: 'group', group_members: [] }),
    'media_player.all_rooms': st('media_player.all_rooms', 'playing', { friendly_name: 'All Rooms', active_queue: 'grp_all', mass_player_type: 'group' }),
    'media_player.x': st('media_player.x', 'idle', { friendly_name: 'Unknown', active_queue: 'grp_all' }),
    'media_player.y': st('media_player.y', 'playing', { friendly_name: 'Unknown', active_queue: 'grp_all' }),
  } };
  // #99: HA's entity registry (jukebox_kiosk/player_ids) is the only link; names, active_queue and mass_player_id never count
  const lids = new Map([['media_player.inside', 'grp_in'], ['media_player.all_rooms', 'grp_all']]);
  check('U43 targetMa: the registry id (an idle group whose active_queue points at another group still maps to itself)',
    M.targetMa('media_player.inside', lids) === 'grp_in' && M.targetMa('media_player.all_rooms', lids) === 'grp_all', J([M.targetMa('media_player.inside', lids)]));
  check('U44 targetMa: no registry id → nothing (a playing entity\'s active_queue is not a player id)', M.targetMa('media_player.x', lids) === undefined && M.targetMa('media_player.y', lids) === undefined);
  const cfgIn = M.parseGroupConfig({ values: { group_members: { value: ['spk_a', 'spk_b'] }, dynamic_members: { value: true } } });
  const cfgAll = M.parseGroupConfig({ values: { group_members: { value: ['spk_a', 'spk_b'] }, dynamic_members: { value: false } } });
  check('U45 parseGroupConfig reads values.<key>.value; junk → undefined',
    J(cfgIn) === J({ members: ['spk_a', 'spk_b'], dynamic: true }) && cfgAll.dynamic === false && M.parseGroupConfig(null) === undefined && M.parseGroupConfig({}) === undefined);
  check('U46 kindOf: dynamic_members false → static even with set_members; static_group_members [] + set_members → dynamic',
    M.kindOf(lp.get('grp_in'), cfgAll) === 'static' && M.kindOf(lp.get('grp_in'), cfgIn) === 'dynamic' && M.kindOf(lp.get('grp_in')) === 'dynamic' && M.kindOf(lp.get('grp_all')) === 'static');
  const lrooms = [{ entity: 'media_player.a', name: 'A', ma: 'spk_a' }, { entity: 'media_player.b', name: 'B', ma: 'spk_b' }];
  const tg = [{ entity: 'media_player.all_rooms', name: 'All Rooms' }, { entity: 'media_player.inside', name: 'Inside' }];
  const cf = new Map([['grp_in', cfgIn], ['grp_all', cfgAll]]);
  const ps = M.maPresets(cf, lp, lrooms, tg, lids);
  check('U47 maPresets: "<Group> default" for dynamic groups only (static Test Group-like group skipped)',
    J(ps) === J([{ name: 'Inside default', members: ['media_player.a', 'media_player.b'], target: 'media_player.inside' }]), J(ps));
  check('U48 maPresets: no MA config (unreadable / non-admin) → no presets; an old 6th "card presets" argument is ignored',
    J(M.maPresets(new Map(), lp, lrooms, tg, lids)) === J([]) && J(M.maPresets(cf, lp, lrooms, tg, lids, [{ name: 'X', members: ['media_player.a'] }])) === J(ps));
}

// ---------------- #99: speakers by Music Assistant player id only ----------------
{
  const reg = (platform) => ({ platform });
  const hs = {
    entities: { 'media_player.kitchen': reg('music_assistant'), 'media_player.kitchen_speaker': reg('music_assistant'), 'media_player.den': reg('music_assistant'),
      'media_player.cast_kitchen': reg('cast'), 'media_player.grp': reg('music_assistant'), 'media_player.tv': reg('webostv') },
    states: Object.fromEntries(['media_player.kitchen', 'media_player.kitchen_speaker', 'media_player.den', 'media_player.cast_kitchen', 'media_player.grp', 'media_player.tv']
      .map((e) => [e, { entity_id: e, state: 'idle', attributes: { friendly_name: e === 'media_player.cast_kitchen' ? 'Kitchen Speaker' : e.slice(13), ...(e === 'media_player.grp' || e === 'media_player.tv' ? { mass_player_type: 'group' } : {}) } }])),
  };
  const ip = M.parsePlayers([P('ma_kitchen', { name: 'Kitchen Speaker' }), P('ma_kitchen_speaker', { name: 'Kitchen' }), P('ma_den', { name: 'Renamed in MA' }), P('ma_grp', { type: 'group', name: 'Group' })]);
  const ids = new Map([['media_player.kitchen', 'ma_kitchen'], ['media_player.kitchen_speaker', 'ma_kitchen_speaker'], ['media_player.den', 'ma_den'], ['media_player.grp', 'ma_grp']]);
  const rooms = S.roomsOf({ rooms: ['media_player.kitchen', { entity: 'media_player.kitchen_speaker', name: 'Kitchen Speaker' }, 'media_player.cast_kitchen', { entity: 'media_player.den', name: 'Den' }] }, hs);
  check('U99a roomsOf: a speaker from another integration is left out quietly (even named like an MA room)',
    J(rooms.map((r) => r.entity)) === J(['media_player.kitchen', 'media_player.kitchen_speaker', 'media_player.den']), J(rooms));
  check('U99b roomsOf: nothing is listed until Home Assistant has sent its entity registry',
    S.roomsOf({ rooms: ['media_player.kitchen'] }, { states: hs.states }).length === 0 && S.roomsOf({ rooms: ['media_player.kitchen'] }, undefined).length === 0);
  const mr = M.mapRooms(rooms, ip, ids);
  check('U99c mapRooms: "Kitchen" and "Kitchen Speaker" stay separate, each on its own MA id (MA names crossed on purpose)',
    mr[0].ma === 'ma_kitchen' && mr[1].ma === 'ma_kitchen_speaker', J(mr));
  check('U99d mapRooms: a room renamed in MA (and named differently in HA) still maps by id', mr[2].ma === 'ma_den', J(mr[2]));
  const mp = M.mapRooms([{ entity: 'media_player.kitchen', name: 'K', ma_player: 'ma_den' }, { entity: 'media_player.den', name: 'D', ma_player: 'not_an_ma_player' }], ip, ids);
  check('U99e mapRooms: ma_player wins when it names a real MA player; otherwise the registry id', mp[0].ma === 'ma_den' && mp[1].ma === 'ma_den', J(mp));
  check('U99f mapRooms: no ids read yet → no MA id (never a name guess)', M.mapRooms(rooms, ip, new Map()).every((r) => r.ma === undefined));
  const tAuto = M.targetsOf({ entity: 'media_player.cast_kitchen' }, hs);
  check('U99g targetsOf (automatic): MA groups only; a non-MA card entity is not added', J(tAuto.map((t) => t.entity)) === J(['media_player.grp']), J(tAuto));
  const tCfg = M.targetsOf({ entity: 'media_player.grp', targets: ['media_player.tv', { entity: 'media_player.grp', members: ['media_player.kitchen', 'media_player.cast_kitchen'] }] }, hs);
  check('U99h targetsOf (configured): non-MA targets and members are left out quietly',
    J(tCfg.map((t) => [t.entity, t.members])) === J([['media_player.grp', ['media_player.kitchen']]]), J(tCfg));
  check('U99i targetsOf: no registry yet → no targets', M.targetsOf({ entity: 'media_player.grp' }, { states: hs.states }).length === 0);
}

// ---------------- 0.6.3: Now Playing speaker controls ----------------
{
  const R = (o) => ({ inT: true, where: 'In this group', leader: false, ...o });
  check('U49 inlineButton: member → "Drop <room>"; out → "Add <room>"; held elsewhere → "Add <room> (add from …)"; no act → no button',
    J(M.inlineButton(R({ act: { label: 'Drop', kind: 'drop', dis: false } }), 'Garage')) === J({ add: false, label: 'Drop Garage', dis: false })
    && J(M.inlineButton(R({ inT: false, act: { label: 'Join', kind: 'join', dis: false } }), 'Garage')) === J({ add: true, label: 'Add Garage', dis: false })
    && M.inlineButton(R({ inT: false, act: { label: 'Add from Outdoor', kind: 'take', dis: false } }), 'Garage').label === 'Add Garage (add from outdoor)'
    && M.inlineButton(R({}), 'Garage') === undefined);
  check('U50 inlineButton: last / blocked leader and idle stay visible but disabled (the tap explains)',
    M.inlineButton(R({ act: { label: 'Last', kind: 'blocked', dis: true } }), 'Garage').dis === true
    && J(M.inlineButton(R({ inT: false, act: { label: 'Join', kind: 'idle', dis: true } }), 'Garage')) === J({ add: true, label: 'Add Garage', dis: true }));
  check('U51 inlineLine: plain member → "", leader → "Leads the group", busy → Joining…/Leaving…, out → where',
    M.inlineLine(R({})) === '' && M.inlineLine(R({ leader: true })) === 'Leads the group' && M.inlineLine(R({ busy: 'in' })) === 'Joining…'
    && M.inlineLine(R({ busy: 'out' })) === 'Leaving…' && M.inlineLine(R({ inT: false, where: 'Playing alone · Blue Hour' })) === 'Playing alone · Blue Hour');
  check('U52 pillPrefix: playing/buffering → "Playing on:", paused → "Paused on:", else "Speakers:"',
    M.pillPrefix('playing') === 'Playing on:' && M.pillPrefix('buffering') === 'Playing on:' && M.pillPrefix('paused') === 'Paused on:' && M.pillPrefix('idle') === 'Speakers:' && M.pillPrefix(undefined) === 'Speakers:');
  const hassPill = { states: { 'media_player.test_group': { attributes: { friendly_name: 'Test Group' } } } };
  check('U53 pillName: Home Assistant friendly name, else a cleaned entity id (the header pill and the Speakers tab master row)',
    M.pillName('media_player.test_group', hassPill) === 'Test Group'
    && M.pillName('media_player.indoor', hassPill) === 'indoor'
    && M.pillName(undefined, hassPill) === '');
  const feed = (ready, state) => ({
    loaded: ready, live: { ready },
    ids: new Map([['media_player.group', 'gid']]),
    players: new Map(state == null ? [] : [['gid', { playback_state: state }]]),
  });
  check('U54 playStateOf: the live feed wins when it is in, otherwise Home Assistant, and nothing if both are missing',
    M.playStateOf(feed(true, 'playing'), 'media_player.group', 'paused') === 'playing'
    && M.playStateOf(feed(true, 'paused'), 'media_player.group', 'playing') === 'paused'
    && M.playStateOf(feed(false, 'playing'), 'media_player.group', 'paused') === 'paused'
    && M.playStateOf(undefined, 'media_player.group', 'playing') === 'playing'
    && M.playStateOf(feed(true, 'playing'), 'media_player.other', 'idle') === 'idle'
    && M.playStateOf(undefined, 'media_player.group', undefined) === undefined);
  const H = (gm, rt = 'So What', rid = 'lib://track/so-what', raq) => ({ states: {
    'media_player.test_group': { state: 'playing', attributes: { group_members: gm, media_title: 'So What', media_content_id: 'lib://track/so-what', active_queue: 'q_every' } },
    'media_player.garage': { state: 'playing', attributes: { media_title: rt, media_content_id: rid, ...(raq ? { active_queue: raq } : {}) } } } });
  check('U53 roomElsewhere: HA group_members [] on a playing sync group + same item → in the group (""), different item → that title; listed → ""',
    M.roomElsewhere(H([]), 'media_player.test_group', 'media_player.garage') === '' && M.roomElsewhere(H([], 'Blue Hour', 'lib://track/blue'), 'media_player.test_group', 'media_player.garage') === 'Blue Hour'
    && M.roomElsewhere(H(['media_player.garage'], 'Blue Hour', 'lib://track/blue'), 'media_player.test_group', 'media_player.garage') === ''
    && M.roomElsewhere(H(['media_player.kitchen'], 'Blue Hour', 'lib://track/blue'), 'media_player.test_group', 'media_player.garage') === 'Blue Hour');
  check('U53b #105 roomElsewhere compares ids, not titles: same title with another id or another queue is elsewhere; same id and queue is in',
    M.roomElsewhere(H([], 'So What', 'lib://track/other-so-what'), 'media_player.test_group', 'media_player.garage') === 'So What'
    && M.roomElsewhere(H([], 'So What', 'lib://track/so-what', 'q_garage'), 'media_player.test_group', 'media_player.garage') === 'So What'
    && M.roomElsewhere(H([], 'So What', 'lib://track/so-what', 'q_every'), 'media_player.test_group', 'media_player.garage') === '');
}
await tick(700); // let refreshSoon timers drain
console.warn = origWarn;

// ---------------- 0.6.5 (Q62): a pending chip question survives other status messages ----------------
{
  const h = new AH.AskHold();
  const got = [];
  h.ask((ok) => got.push(ok));
  check('Q62-U1 a question is pending after ask()', h.pending && got.length === 0);
  const shown = h.admit({ text: 'Kitchen joined Indoor' }, false, 1000);
  check('Q62-U2 a non-question message while asking is held, not shown, and does not answer the question', shown === false && h.pending && got.length === 0 && h.waiting?.text === 'Kitchen joined Indoor');
  h.admit({ text: 'refresh error' }, false, 1100);
  check('Q62-U3 the latest held message wins', h.waiting?.text === 'refresh error' && got.length === 0);
  check('Q62-U4 nothing is released while the question is still pending', h.release(() => 4000, 1200) === undefined && h.waiting?.text === 'refresh error');
  h.answer(true);
  check('Q62-U5 answer(true) resolves the question with yes, once', J(got) === '[true]' && !h.pending);
  h.answer(false);
  check('Q62-U6 a second answer is a no-op', J(got) === '[true]');
  const r = h.release(() => 4000, 2100);
  check('Q62-U7 after the answer the held message is released with its remaining time', r?.v.text === 'refresh error' && r.ms === 3000 && h.waiting === undefined, J(r));
}
{
  const h = new AH.AskHold();
  const a = [], b = [];
  h.ask((ok) => a.push(ok));
  const shown = h.admit({ text: 'Add Garage?' }, true);
  h.ask((ok) => b.push(ok));
  check('Q62-U8 a new question replaces the old one (the old one answers no)', shown === true && J(a) === '[false]' && h.pending && b.length === 0);
  h.admit({ text: 'late' }, false, 0);
  check('Q62-U9 a held message that went stale is dropped on release', (h.answer(false), h.release(() => 4000, 3800)) === undefined && J(b) === '[false]');
  check('Q62-U10 with no question pending every message shows at once', new AH.AskHold().admit({ text: 'x' }, false) === true);
}

console.log(`\n${total - failures}/${total} speakers unit checks passed`);
process.exit(failures ? 1 : 0);
