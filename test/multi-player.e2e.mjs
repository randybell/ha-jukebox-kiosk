// More than one player and queue (SOW 30 Nov 2026), back end: the card's player list, the active ones, the selected one,
// and every tab following it. Mock only (ma=many: five players playing or paused at once, each on its own queue).
// 1024x600 only, with touch, mouse and keyboard; Chromium and WebKit (WebKit through Playwright: PW_DIR, default
// /tmp/pw; without it the WebKit run is reported as skipped). Every id is a placeholder; no rule names a player.
// Usage: node test/multi-player.e2e.mjs
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { hermetic, svgFor } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const J = (x) => JSON.stringify(x);
const VP = { width: 1024, height: 600 };

// ---- engines: Chromium (puppeteer-core, like every other test) and WebKit (Playwright) ----
const PW_DIR = process.env.PW_DIR ?? '/tmp/pw';
let webkit = null;
if (existsSync(`${PW_DIR}/node_modules/playwright`)) ({ webkit } = createRequire(`${PW_DIR}/`)('playwright'));
async function chromium() {
  const b = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
  return { name: 'Chromium', close: () => b.close(), async page(q) {
    const p = await b.newPage(); await hermetic(p);
    await p.setViewport({ ...VP, deviceScaleFactor: 1, hasTouch: true });
    await p.goto(BASE + q); return p;
  } };
}
async function wk() {
  const b = await webkit.launch();
  return { name: 'WebKit', close: () => b.close(), async page(q) {
    const ctx = await b.newContext({ viewport: VP, hasTouch: true });
    const p = await ctx.newPage();
    await p.route('**/*', (r) => { const u = new URL(r.request().url()); return (u.hostname === '127.0.0.1' && !u.pathname.startsWith('/api/')) || u.protocol === 'data:'
      ? r.continue() : r.fulfill({ status: 200, contentType: 'image/svg+xml', body: svgFor(u.href) }); });
    await p.goto(BASE + q); p.close = () => ctx.close(); return p;
  } };
}

const ev = (p, s) => p.evaluate(s);
async function wait(p, s, ms = 5000) { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(p, s).catch(() => false)) return true; await sleep(60); } return false; }
const names = (p, k) => ev(p, `(__card.${k} ?? []).map((t) => t.name)`);
const ALL = ['Indoor', 'Outdoor', 'Test Group', 'Zone A', 'Zone B', 'Zone C', 'Zone D'];
const DYN = { targets: ['media_player.test_group', 'media_player.indoor', 'media_player.zone_c'] };
// the dev page's Player setting is media_player.test_group (on the list, idle): the card starts there (start order step 2)
const START = 'syncgroup_test_group';
// a Player setting that is not on the card's list (a speaker inside a group). In the mock it is also hidden; tests that need it
// usable un-hide it (jad26: hidden always reads Not Available; a non-hidden busy player stays usable), so step 2 is skipped
const OFFLIST = { entity: 'media_player.kitchen' };
const showKitchen = (p) => ev(p, `(() => {
  const orig = window.__ma.players.bind(window.__ma);
  window.__ma.players = () => orig().map((x) => x.player_id === 'wiim_mock_kitchen' ? { ...x, hide_in_ui: false } : x);
  window.__live.push('wiim_mock_kitchen', { hide_in_ui: false });
})()`);


/** A confirmed join: Music Assistant's server publishes the group's or leader's group_members and the child's
 *  synced_to / active_group from the same derived state (models/player_state.py derive_player_state,
 *  _group_members, resolve_synced_to, _active_group — the last only once the player is already in
 *  group.state.group_members). Each PLAYER_UPDATED is a separate event (controllers/players/state_updates.py),
 *  so the group's update is sent first here (the source of truth), then the child's. */
const confirmJoin = (p, parentId, childId, childPatch, parentPatch = {}) => ev(p, `(() => {
  const parent = (window.__ma.players() ?? []).find((x) => x.player_id === ${J(parentId)});
  const ms = [...(parent?.group_members ?? [])];
  if (!ms.includes(${J(childId)})) ms.push(${J(childId)});
  window.__live.push(${J(parentId)}, { group_members: ms, ...${J(parentPatch)} });
  window.__live.push(${J(childId)}, ${J(childPatch)});
})()`);

async function open(eng, q = '') {
  const p = await eng.page(`?fresh=1&latency=20&kiosk=1&legacy=0${q.includes('&tab=') ? '' : '&tab=now'}&ma=many${q}`);
  await wait(p, 'window.__ready === true', 8000);
  await wait(p, `__card.allowedTargets?.length > 0`, 6000);
  return p;
}

async function run(eng) {
  const T = (n) => `${eng.name}: ${n}`;
  // ---------------- the card's player list ----------------
  {
    const p = await open(eng);
    const a = await names(p, 'allowedTargets');
    check(T('L1 an empty Groups to play on lists every player Music Assistant shows, groups and single players, by name'), J(a) === J(ALL), J(a));
    const ids = await ev(p, `(__card.allowedTargets ?? []).map((t) => t.id + '>' + t.entity)`);
    check(T('L2 each entry is a Music Assistant player id with the Home Assistant entity it plays through'),
      ids.includes('syncgroup_mock_indoor>media_player.indoor') && ids.includes('mock_solo_zone_a>media_player.zone_a'), J(ids));
    check(T('L3 hidden players (speakers Music Assistant hides) are not listed'), !(await ev(p, `!__card.allowedTargets || __card.allowedTargets.some((t) => /wiim_mock/.test(t.id))`)));
    check(T('L4 names are Music Assistant\'s, not Home Assistant\'s'), a.length > 0 && !a.some((n) => /\(HA\)/.test(n)));
    // live: Music Assistant hides one, turns one off, makes one unavailable, joins one into a group
    // (a real join updates both sides: the group's group_members, then the child's synced_to / active_group)
    await ev(p, `window.__live.push('mock_solo_zone_a', { hide_in_ui: true })`);
    await ev(p, `window.__live.push('mock_solo_zone_b', { enabled: false })`);
    await ev(p, `window.__live.push('mock_solo_zone_c', { available: false })`);
    await confirmJoin(p, 'syncgroup_mock_indoor', 'mock_solo_zone_d', { synced_to: 'syncgroup_mock_indoor', active_group: 'syncgroup_mock_indoor' });
    await confirmJoin(p, 'syncgroup_test_group', 'syncgroup_mock_outdoor', { active_group: 'syncgroup_test_group' }, { playback_state: 'playing' });
    await wait(p, `__card.allowedTargets?.length === 2`);
    check(T('L5 a player hidden, off, unavailable, synced to another or part of an active group leaves the list at once'), J(await names(p, 'allowedTargets')) === J(['Indoor', 'Test Group']), J(await names(p, 'allowedTargets')));
    await ev(p, `window.__live.push('mock_solo_zone_a', { hide_in_ui: false, name: 'Aardvark Room' })`);
    await wait(p, `__card.allowedTargets?.length === 3`);
    check(T('L6 a player shown again comes back, under its new Music Assistant name, in name order'), J(await names(p, 'allowedTargets')) === J(['Aardvark Room', 'Indoor', 'Test Group']), J(await names(p, 'allowedTargets')));
    await p.close();
  }
  {
    const p = await open(eng, `&cfg=${encodeURIComponent(J(DYN))}`);
    const a = await names(p, 'allowedTargets');
    check(T('L7 Groups to play on limits the card to those players (a one-zone card never sees the others)'), J(a) === J(['Indoor', 'Test Group', 'Zone C']), J(a));
    await p.close();
  }
  // ---------------- the active players ----------------
  {
    const p = await open(eng);
    const a = await names(p, 'activeTargets');
    check(T('A1 the active players: playing or paused, on the card\'s list, by name (five at once: enough to need More)'), J(a) === J(['Indoor', 'Zone A', 'Zone B', 'Zone C', 'Zone D']), J(a));
    await ev(p, `window.__live.push('mock_solo_zone_b', { playback_state: 'idle' })`);
    await ev(p, `window.__live.push('syncgroup_test_group', { playback_state: 'paused' })`);
    await wait(p, `(__card.activeTargets ?? []).length === 5 && __card.activeTargets.some((t) => t.name === 'Test Group')`);
    check(T('A2 live: a player that stops leaves, one that is paused joins'), J(await names(p, 'activeTargets')) === J(['Indoor', 'Test Group', 'Zone A', 'Zone C', 'Zone D']), J(await names(p, 'activeTargets')));
    await p.close();
  }
  {
    const p = await open(eng, `&cfg=${encodeURIComponent(J(DYN))}`);
    check(T('A3 only players on the card\'s list can be active pills'), J(await names(p, 'activeTargets')) === J(['Indoor', 'Zone C']), J(await names(p, 'activeTargets')));
    await p.close();
  }
  // ---------------- the selected player ----------------
  const sel = (p) => ev(p, `[__card.selectedTarget, __card._config?.entity, (() => { try { return localStorage.getItem('jukebox-card:target:v1'); } catch { return 'x'; } })()]`);
  const npTitle = (p) => ev(p, `__card.shadowRoot.querySelector('jb-now')?.shadowRoot?.querySelector('.ti, .title, h1, h2')?.textContent?.trim() ?? ''`);
  {
    const p = await open(eng, `&cfg=${encodeURIComponent(J(OFFLIST))}`);
    await showKitchen(p);
    await wait(p, `__card.selectedTarget === 'syncgroup_mock_indoor'`);
    const [id, ent, saved] = await sel(p);
    check(T('S1 nothing saved, Player setting not on the list: the card starts on the first playing or paused player, and every tab follows it (config entity)'), id === 'syncgroup_mock_indoor' && ent === 'media_player.indoor', J({ id, ent }));
    check(T('S2 a pick the card made by itself is not remembered'), id === 'syncgroup_mock_indoor' && ent === 'media_player.indoor' && saved === null, J({ id, ent, saved }));
    await p.close();
  }
  {
    const p = await open(eng, `&target=media_player.zone_c&cfg=${encodeURIComponent(J(OFFLIST))}`);
    await showKitchen(p);
    await wait(p, `__card.selectedTarget === 'mock_solo_zone_c'`);
    check(T('S3 this screen\'s last pick wins when it is on the card\'s list'), J((await sel(p)).slice(0, 2)) === J(['mock_solo_zone_c', 'media_player.zone_c']), J(await sel(p)));
    await ev(p, `window.__live.push('mock_solo_zone_c', { playback_state: 'idle' })`);
    await sleep(500);
    check(T('S4 the selected player stops: it stays selected (and the tabs stay on it)'), J((await sel(p)).slice(0, 2)) === J(['mock_solo_zone_c', 'media_player.zone_c']), J(await sel(p)));
    // child-only first: the group has not confirmed the join yet (a short lag; MA emits each PLAYER_UPDATED separately)
    await ev(p, `window.__live.push('mock_solo_zone_c', { synced_to: 'syncgroup_mock_indoor' })`);
    await sleep(400);
    const lag = { sel: await sel(p), listed: await ev(p, `__card.allowedTargets.some((t) => t.id === 'mock_solo_zone_c')`) };
    await confirmJoin(p, 'syncgroup_mock_indoor', 'mock_solo_zone_c', { synced_to: 'syncgroup_mock_indoor', active_group: 'syncgroup_mock_indoor' });
    await wait(p, `__card.selectedTarget === 'syncgroup_mock_indoor'`);
    check(T('S5a a child-only link (Indoor has not confirmed the join) keeps Zone C listed and selected until the group confirms, then the card retargets'),
      lag.listed === true && J(lag.sel.slice(0, 2)) === J(['mock_solo_zone_c', 'media_player.zone_c'])
      && J((await sel(p)).slice(0, 2)) === J(['syncgroup_mock_indoor', 'media_player.indoor'])
      && !(await ev(p, `__card.allowedTargets.some((t) => t.id === 'mock_solo_zone_c')`)), J({ lag, after: await sel(p) }));
    check(T('S5 the selected player leaves the list (joined into a group): the card picks again, first playing or paused'), J((await sel(p)).slice(0, 2)) === J(['syncgroup_mock_indoor', 'media_player.indoor']), J(await sel(p)));
    await p.close();
  }
  {
    const p = await open(eng, `&target=media_player.zone_a&cfg=${encodeURIComponent(J({ ...DYN, ...OFFLIST }))}`);
    await wait(p, `__card.selectedTarget === 'syncgroup_mock_indoor'`);
    check(T('S6 a last pick that is not on the card\'s list is skipped'), (await sel(p))[0] === 'syncgroup_mock_indoor', J(await sel(p)));
    await p.close();
  }
  {
    const p = await open(eng, `&cfg=${encodeURIComponent(J({ targets: ['media_player.outdoor'] }))}`);
    await wait(p, `__card.selectedTarget === 'syncgroup_mock_outdoor'`);
    check(T('S7 nothing on the list is playing or paused: the first one on the list'), J((await sel(p)).slice(0, 2)) === J(['syncgroup_mock_outdoor', 'media_player.outdoor']), J(await sel(p)));
    await p.close();
  }
  {
    const p = await open(eng);
    await wait(p, `__card.selectedTarget === '${START}'`);
    check(T('S8 nothing saved: the Player setting wins when it is on the card\'s list, even when it is not playing (start order step 2)'),
      J((await sel(p)).slice(0, 3)) === J([START, 'media_player.test_group', null]), J(await sel(p)));
    await p.close();
  }
  {
    const p0 = await open(eng);
    await wait(p0, `__card.selectedTarget === '${START}' || __card.selectedTarget === 'syncgroup_mock_indoor'`);
    const step2 = (await sel(p0))[0] === START;
    const step2info = await sel(p0);
    await p0.close();
    const p = await open(eng, '&target=media_player.zone_c');
    await wait(p, `__card.selectedTarget === 'mock_solo_zone_c'`);
    check(T('S9 this screen\'s last pick still wins over the Player setting'),
      step2 && (await sel(p))[0] === 'mock_solo_zone_c', J({ step2: step2info, last: await sel(p) }));
    await confirmJoin(p, 'syncgroup_mock_indoor', 'mock_solo_zone_c', { synced_to: 'syncgroup_mock_indoor', active_group: 'syncgroup_mock_indoor' });
    await wait(p, `__card.selectedTarget === '${START}'`);
    check(T('S10 the selected player leaves the list: picked again by the start order, so the Player setting'), J((await sel(p)).slice(0, 2)) === J([START, 'media_player.test_group']), J(await sel(p)));
    await p.close();
  }
  // ---------------- selecting a player: every tab, the queue and plays follow ----------------
  const ctr = (p, x) => ev(p, `(() => { const e = ${x}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const fireSel = (p, from, id) => ev(p, `(${from}).dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: '${id}' }, bubbles: true, composed: true }))`);
  const NOW = `__card.shadowRoot.querySelector('jb-now')`;
  const plays = (p) => ev(p, `(window.__calls || []).filter((c) => c.domain === 'music_assistant' && c.service === 'play_media').map((c) => [c.data.enqueue, c.target?.entity_id])`);
  {
    const p = await open(eng); // not an admin: selecting needs no permission
    await wait(p, `__card.selectedTarget === '${START}'`);
    await fireSel(p, `${NOW}.shadowRoot.firstElementChild ?? ${NOW}`, 'mock_solo_zone_a');
    await wait(p, `__card.selectedTarget === 'mock_solo_zone_a'`);
    const [id, ent, saved] = await sel(p);
    check(T('F1 jukebox-select-target {id} from inside a tab selects that player and remembers it on this device (no admin needed)'),
      id === 'mock_solo_zone_a' && ent === 'media_player.zone_a' && saved === 'media_player.zone_a', J({ id, ent, saved }));
    const np = await wait(p, `${NOW}.config?.entity === 'media_player.zone_a' && /So What/.test(${NOW}.shadowRoot.textContent)`);
    check(T('F2 Now Playing follows the selected player (its song)'), np);
    const spk = await ev(p, `__card.shadowRoot.querySelector('jb-speakers')?.config?.entity ?? null`);
    check(T('F3 Speakers / Zones follows the selected player'), spk === 'media_player.zone_a', J(spk));
    const q = await ctr(p, `__card.shadowRoot.querySelector('.tab[data-tab="queue"]')`);
    await p.touchscreen.tap(q.x, q.y);
    const ql = await wait(p, `__card.queue.snap.items.some((i) => /Dreams/.test(i.media_title)) && /Dreams/.test(__card.shadowRoot.querySelector('jb-queue').shadowRoot.textContent)`, 6000);
    check(T('F4 the Queue tab (opened by touch) shows the selected player\'s queue'), ql, J(await ev(p, `__card.queue.snap.items.map((i) => i.media_title)`)));
    check(T('F5 queue commands go to the selected player\'s queue'), (await ev(p, `__card.queue.liveQueueId?.()`)) === 'mock_solo_zone_a', J(await ev(p, `__card.queue.liveQueueId?.()`)));
    await fireSel(p, `__card`, 'not_on_the_list');
    await sleep(200);
    check(T('F6 an id that is not on the card\'s list is ignored'), (await sel(p))[0] === 'mock_solo_zone_a');
    await p.close();
  }
  // ---------------- Play on in the press-and-hold pop-up ----------------
  {
    const p = await open(eng, '&tab=browse');
    await wait(p, `__card.selectedTarget === '${START}'`);
    const SV = `__card.shadowRoot.querySelector('jb-search').shadowRoot`, HS = `__card.shadowRoot.querySelector('jb-hold-sheet')`;
    const qb = await ctr(p, `${SV}.querySelector('.qbar')`); await p.mouse.click(qb.x, qb.y); await sleep(300);
    await p.keyboard.type('EAG', { delay: 50 });
    await wait(p, `!!${SV}.querySelector('.row[data-type="playlist"]')`, 6000);
    const r = await ctr(p, `${SV}.querySelector('.row[data-type="playlist"] .rt')`);
    await p.mouse.move(r.x, r.y); await p.mouse.down(); await sleep(650); await p.mouse.up(); await sleep(200);
    const st = await ev(p, `({ open: !!${HS}.state, playOn: ${HS}.state?.playOn === true, n: (${HS}.allowedTargets ?? []).length, sel: ${HS}.selectedTarget })`);
    check(T('P1 a library item\'s press-and-hold pop-up (mouse hold) carries Play on: the card\'s players and the selected one'),
      st.open && st.playOn && st.n === 7 && st.sel === START, J(st));
    await fireSel(p, `${HS}.shadowRoot.querySelector('.sh') ?? ${HS}`, 'mock_solo_zone_b');
    await wait(p, `__card.selectedTarget === 'mock_solo_zone_b'`);
    const st2 = await ev(p, `({ open: !!${HS}.state, sel: ${HS}.selectedTarget, ent: __card._config.entity })`);
    check(T('P2 picking a player in Play on changes the card\'s selected player, and the pop-up stays open'), st2.open && st2.sel === 'mock_solo_zone_b' && st2.ent === 'media_player.zone_b', J(st2));
    const add = await ctr(p, `${HS}.shadowRoot.querySelector('.it[data-action="add"]')`); await p.mouse.click(add.x, add.y); await sleep(400);
    const pl = await plays(p);
    check(T('P3 the pop-up\'s play then goes to the player picked in Play on'), J(pl.at(-1)) === J(['add', 'media_player.zone_b']), J(pl));
    await p.mouse.move(r.x, r.y); await p.mouse.down(); await sleep(650); await p.mouse.up(); await sleep(200);
    await p.keyboard.press('Escape'); await sleep(200);
    check(T('P4 the keyboard still closes the pop-up (Escape), and the selection stays'), !(await ev(p, `!!${HS}.state`)) && (await sel(p))[0] === 'mock_solo_zone_b');
    await p.close();
  }
  {
    const p = await open(eng, '&tab=queue');
    await wait(p, `__card.queue.snap.items.length > 0`, 6000);
    const QV = `__card.shadowRoot.querySelector('jb-queue').shadowRoot`;
    await wait(p, `!!${QV}.querySelector('.qr .rt')`, 6000);
    const HS = `__card.shadowRoot.querySelector('jb-hold-sheet')`;
    await sleep(500);
    let r = null;
    for (let i = 0; i < 3 && !(await ev(p, `!!${HS}?.state`)); i++) {
      r = await ctr(p, `[...${QV}.querySelectorAll('.qr .rt')][1]`);
      if (r) { await p.mouse.move(r.x, r.y); await p.mouse.down(); await sleep(750); await p.mouse.up(); await sleep(300); }
    }
    const p5 = await ev(p, `({ open: !!${HS}?.state, playOn: ${HS}?.state?.playOn, keys: ${HS}?.state ? Object.keys(${HS}.state) : null, hooked: Array.isArray(${HS}?.allowedTargets) && typeof ${HS}?.selectedTarget === 'string' })`);
    check(T('P5 the Queue pop-up does not carry Play on'), !!r && p5.open && !p5.playOn && p5.hooked, J(p5));
    await p.close();
  }
  // ---------------- names in play messages come from Music Assistant ----------------
  {
    const p = await open(eng, '&tab=browse');
    await wait(p, `__card.selectedTarget === '${START}'`);
    await fireSel(p, `__card`, 'mock_solo_zone_c');
    await wait(p, `__card.selectedTarget === 'mock_solo_zone_c'`);
    const SV = `__card.shadowRoot.querySelector('jb-search').shadowRoot`, HS = `__card.shadowRoot.querySelector('jb-hold-sheet')`;
    const SD = `${SV}.querySelector('jb-detail')?.shadowRoot`;
    const qb = await ctr(p, `${SV}.querySelector('.qbar')`); await p.mouse.click(qb.x, qb.y); await sleep(300);
    await p.keyboard.type('EAG', { delay: 50 });
    await wait(p, `!!${SV}.querySelector('.row[data-type="playlist"]')`, 6000);
    const r = await ctr(p, `${SV}.querySelector('.row[data-type="playlist"] .rt')`);
    await p.mouse.move(r.x, r.y); await p.mouse.down(); await sleep(650); await p.mouse.up(); await sleep(200);
    const ob = await ctr(p, `${HS}.shadowRoot.querySelector('.it[data-action="open"]')`);
    if (ob) await p.mouse.click(ob.x, ob.y);
    await wait(p, `!!${SD}?.querySelector('.pbtn[data-action="play"]')`, 6000);
    const pb = await ctr(p, `${SD}.querySelector('.pbtn[data-action="play"]')`);
    if (pb) { await p.mouse.click(pb.x, pb.y); await sleep(300); }
    const cb = await ctr(p, `${SD}.querySelector('.confirm [data-action="confirm"]')`);
    if (cb) await p.mouse.click(cb.x, cb.y);
    await wait(p, `/^Playing /.test(${SD}?.querySelector('.toast')?.textContent ?? '')`, 4000);
    const msg = await ev(p, `${SD}?.querySelector('.toast')?.textContent?.trim() ?? ''`);
    check(T('N1 the play message names the selected player the way Music Assistant does (not Home Assistant\'s name)'),
      / on Zone C$/.test(msg) && !/\(HA\)/.test(msg), J(msg));
    await p.close();
  }
  // ---------------- Now Playing and Speakers / Zones names come from Music Assistant ----------------
  {
    const p = await open(eng, '&tab=now&cfg=' + encodeURIComponent(J({ now_playing_show_playing_on: true })));
    await wait(p, `__card.selectedTarget === '${START}'`);
    await fireSel(p, `__card`, 'mock_solo_zone_c');
    await wait(p, `__card.selectedTarget === 'mock_solo_zone_c' && ${NOW}.config?.entity === 'media_player.zone_c'`);
    const seen = await ev(p, `({
      where: (${NOW}.shadowRoot.querySelector('.where')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
      nowVol: (${NOW}.shadowRoot.querySelector('.vr.main .vn')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
    })`);
    check(T("N3 Now Playing's \"Paused on\" chip uses Music Assistant's name, matching the pill, not Home Assistant's"),
      seen.where === 'Paused on Zone C' && !/\(HA\)/.test(seen.where), J(seen.where));
    check(T("N4 Now Playing's master volume row uses the same Music Assistant name as the pill"),
      seen.nowVol === 'Zone C' && !/\(HA\)/.test(seen.nowVol), J(seen.nowVol));
    const tab = await ctr(p, `__card.shadowRoot.querySelector('.tab[data-tab="speakers"]')`);
    if (tab) { await p.mouse.click(tab.x, tab.y); await sleep(200); }
    const SPK = `__card.shadowRoot.querySelector('jb-speakers')`;
    await wait(p, `__card._tab === 'speakers' && !!${SPK}?.shadowRoot?.querySelector('.vr.main .vn')`);
    const spkVol = await ev(p, `(${SPK}.shadowRoot.querySelector('.vr.main .vn')?.textContent ?? '').replace(/\\s+/g, ' ').trim()`);
    check(T('N5 Speakers / Zones master volume row uses the same Music Assistant name as the pill'),
      spkVol === 'Zone C' && !/\(HA\)/.test(spkVol), J(spkVol));
    await p.close();
  }
  // ---------------- a set Groups to play on with no Music Assistant player is no players, not every player ----------------
  {
    const CFG = { entity: 'media_player.test_group', targets: ['media_player.kitchen_2'] };
    const p = await eng.page(`?fresh=1&latency=20&kiosk=1&legacy=0&tab=now&ma=many&nonma=1&cfg=${encodeURIComponent(J(CFG))}`);
    await wait(p, 'window.__ready === true', 8000);
    await wait(p, `__card.speakers?.live?.ready === true`, 6000);
    await wait(p, `__card.shadowRoot?.querySelector('hui-warning') || __card._config?.entity === 'media_player.test_group'`, 4000);
    const st = await ev(p, `({
      ready: !!__card.speakers?.live?.ready,
      allowed: (__card.allowedTargets ?? []).map((t) => t.entity),
      entity: __card._config?.entity,
      sel: __card.selectedTarget || '',
      warning: (__card.shadowRoot.querySelector('hui-warning')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
      pills: !!__card.shadowRoot.querySelector('.pill'),
      views: !!(__card.shadowRoot.querySelector('jb-now') || __card.shadowRoot.querySelector('jb-search') || __card.shadowRoot.querySelector('jb-speakers')),
    })`);
    check(T('E5 a set Groups to play on that is not a Music Assistant player is no players: the card reads "Not Available" (no id, no HA warning text), and nothing else runs'),
      st.ready && J(st.allowed) === J([]) && st.entity === 'media_player.kitchen_2' && !st.sel
      && st.warning === 'Not Available' && !st.pills && !st.views,
      J(st));
    const n0 = await ev(p, `window.__calls.length`);
    await ev(p, `window.__card?.shadowRoot?.querySelectorAll('[data-action="play"], .pbtn').forEach((b) => b.click())`);
    await sleep(400);
    const plays = await ev(p, `({
      player: typeof __card.player === 'function' ? __card.player() : 'missing',
      queue: __card.queue?.entity ?? '',
      entity: __card._config?.entity,
      after: window.__calls.slice(${n0}).filter((c) => c.service === 'play_media').map((c) => c.target?.entity_id ?? c.data?.entity_id),
      anyTestGroup: window.__calls.filter((c) => c.service === 'play_media').some((c) => [c.target?.entity_id, c.data?.entity_id].flat().includes('media_player.test_group')),
    })`);
    check(T('E6 in that state, plays are blocked and do not go to the Player setting'),
      plays.player === '' && plays.queue === '' && plays.entity === 'media_player.kitchen_2' && plays.after.length === 0 && !plays.anyTestGroup,
      J(plays));
    await p.close();
  }
  {
    const p = await open(eng, `&cfg=${encodeURIComponent(J({ targets: ['media_player.zone_a'] }))}`);
    await ev(p, `window.__live.push('mock_solo_zone_a', { hide_in_ui: true })`);
    await wait(p, `__card.speakers?.live?.ready === true && __card.allowedTargets?.length === 0`, 4000);
    await wait(p, `__card.shadowRoot?.querySelector('hui-warning') || __card._config?.entity === 'media_player.test_group'`, 4000);
    const st = await ev(p, `({
      allowed: (__card.allowedTargets ?? []).length,
      entity: __card._config?.entity,
      sel: __card.selectedTarget || '',
      warning: (__card.shadowRoot.querySelector('hui-warning')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
      pills: !!__card.shadowRoot.querySelector('.pill'),
    })`);
    check(T('E7 a set Groups to play on whose only Music Assistant player is hidden is also no players: the card reads "Not Available", and no fallback to the Player setting'),
      st.allowed === 0 && st.entity === 'media_player.zone_a' && !st.sel
      && st.warning === 'Not Available' && !st.pills,
      J(st));
    await p.close();
  }
  {
    // the same words when that only player is unavailable in Music Assistant (not hidden): "Not Available", no id
    const p = await open(eng, `&cfg=${encodeURIComponent(J({ targets: ['media_player.zone_a'] }))}`);
    await ev(p, `window.__live.push('mock_solo_zone_a', { available: false })`);
    await wait(p, `__card.speakers?.live?.ready === true && __card.allowedTargets?.length === 0`, 4000);
    await wait(p, `__card.shadowRoot?.querySelector('hui-warning')`, 4000);
    const st = await ev(p, `({
      allowed: (__card.allowedTargets ?? []).length,
      sel: __card.selectedTarget || '',
      el: __card.shadowRoot.querySelector('hui-warning')?.tagName ?? '',
      warning: (__card.shadowRoot.querySelector('hui-warning')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
      all: (__card.shadowRoot.textContent ?? '').replace(/\\s+/g, ' ').trim(),
      pills: !!__card.shadowRoot.querySelector('.pill'),
      vp: [innerWidth, innerHeight],
    })`);
    check(T('E7b a set Groups to play on whose only Music Assistant player is unavailable reads "Not Available" at 1024x600: the same spot, no player id, no "Entity not available"'),
      st.allowed === 0 && !st.sel && st.el === 'HUI-WARNING' && st.warning === 'Not Available' && st.all === 'Not Available' && !/media_player|Entity/i.test(st.all) && !st.pills && st.vp[0] === 1024 && st.vp[1] === 600,
      J(st));
    await p.close();
  }
  // @@NEXT@@
}

for (const make of [chromium, ...(webkit ? [wk] : [])]) {
  const eng = await make();
  try { await run(eng); } finally { await eng.close(); }
}
if (!webkit) console.log(`NOTE  WebKit skipped: Playwright not found in ${PW_DIR} (set PW_DIR)`);
console.log(`\n${total - failures}/${total} multi-player checks passed`);
process.exit(failures ? 1 : 0);
