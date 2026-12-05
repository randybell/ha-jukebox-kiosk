// jad30 (JAD-23, 1.2.1-dev.6 report: "All active speakers now have 'Clear Queue' on the popup"). the approved rule: Clear
// queue (and Stop Playback) show only on a lead speaker or a solo player that is playing or paused; never on a group member or
// an idle player. The card decided who leads from active_group / synced_to only. Music Assistant's server sets a member's
// active_group only while the group player is powered or has an active session (models/player_state.py _active_group) and
// synced_to only for a native sync (resolve_synced_to); the group player still lists its members in group_members. With
// active_group null every member of a playing group read as playing alone, so every one got Clear queue.
// Feed shapes (mock only, generic names; many-rooms mock: Test Group led by Test Speaker 1 with Test Speaker 3 and Test Speaker 4, all playing):
//   default             members: active_group = Test Group, synced_to = Test Speaker 1 (the leader)
//   ag=none             members: active_group null, synced_to = Test Speaker 1 (a sync group)
//   ag=none&gsync=none  members: active_group null, synced_to null (a group player without a native sync)
// Play on (SOW Part 2) is checked as it stands: Groups to play on set lists that list by name with a check on the selected
// one; empty lists every player Music Assistant shows, so a speaker just dropped from a group shows at once.
// 1024x600, touch (Chromium) or mouse (WebKit). Chromium and WebKit (WebKit through Playwright: PW_DIR, default /tmp/pw;
// without it the WebKit run is reported as skipped). Usage: node test/lead-clear-queue-feed.e2e.mjs
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { hermetic, svgFor } from './intercept.mjs';
import { devIndex } from './serve.mjs';
const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const VP = { width: 1024, height: 600 };

const PW_DIR = process.env.PW_DIR ?? '/tmp/pw';
let webkit = null;
if (existsSync(`${PW_DIR}/node_modules/playwright`)) ({ webkit } = createRequire(`${PW_DIR}/`)('playwright'));
async function chromium() {
  const b = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
  return { name: 'Chromium', touch: true, close: () => b.close(), async page(q) {
    const p = await b.newPage(); await hermetic(p);
    await p.setViewport({ ...VP, deviceScaleFactor: 1, hasTouch: true });
    await p.goto(BASE + q); return p;
  } };
}
async function wk() {
  const b = await webkit.launch();
  return { name: 'WebKit', touch: false, close: () => b.close(), async page(q) {
    const ctx = await b.newContext({ viewport: VP, hasTouch: true });
    const p = await ctx.newPage();
    await p.route('**/*', (r) => { const u = new URL(r.request().url()); return (u.hostname === '127.0.0.1' && !u.pathname.startsWith('/api/')) || u.protocol === 'data:'
      ? r.continue() : r.fulfill({ status: 200, contentType: 'image/svg+xml', body: svgFor(u.href) }); });
    await p.goto(BASE + q); p.close = () => ctx.close(); return p;
  } };
}

const ROOMS = [['Test Speaker 1', 'office'], ['Test Speaker 3', 'living_room'], ['Test Speaker 4', 'kitchen'], ['Test Speaker 5', 'garage'], ['Test Speaker 6', 'master_bedroom'], ['Test Speaker 2', 'guest_room']];
const RCFG = { library_view: 'rows', rooms: ROOMS.map(([name, e]) => ({ name, entity: `media_player.${e}` })) };
const SPK = `__card.shadowRoot.querySelector('jb-speakers')`, SR = `${SPK}.shadowRoot`, HS = `__card.shadowRoot.querySelector('jb-hold-sheet')`, HR = `${HS}.shadowRoot`, SH = `${HR}.querySelector('.sh')`;
const SV = `__card.shadowRoot.querySelector('jb-search').shadowRoot`, BR = `${SV}.querySelector('jb-browse').shadowRoot`;
const SPEAKER2 = 'media_player.guest_room';
/** Music Assistant's mock still ships the many-rooms names; the live feed is patched so Play on and the assertions use these. */
const MA_NAMES = { wiim_mock_office: 'Test Speaker 1', wiim_mock_guest: 'Test Speaker 2', wiim_mock_living: 'Test Speaker 3', wiim_mock_kitchen: 'Test Speaker 4', wiim_mock_garage: 'Test Speaker 5', wiim_mock_master: 'Test Speaker 6' };

async function page(eng, q, cfg) {
  const p = await eng.page(`?fresh=1&latency=20&kiosk=1&legacy=0&admin=1${q}&tab=now&cfg=${encodeURIComponent(J(cfg))}`);
  const ev = (s) => p.evaluate(s);
  const wait = async (s, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(s).catch(() => false)) return true; await sleep(60); } return false; };
  const ctr = (e) => ev(`(() => { let el; try { el = ${e}; } catch { el = null; } if (!el) return null; el.scrollIntoView?.({ block: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const press = async (r, kind) => {
    if (!r) return;
    if (eng.touch) {
      if (kind === 'tap') await p.touchscreen.tap(r.x, r.y);
      else { await p.touchscreen.touchStart(r.x, r.y); await sleep(700); await p.touchscreen.touchEnd(); }
    } else if (kind === 'tap') await p.mouse.click(r.x, r.y);
    else { await p.mouse.move(r.x, r.y); await p.mouse.down(); await sleep(700); await p.mouse.up(); }
  };
  const tap = async (e) => { const r = await ctr(e); if (r) await press(r, 'tap'); return !!r; };
  const hold = async (e) => { const r = await ctr(e); if (!r) return false; await press(r, 'hold'); await wait(`!!${HS}?.open`, 2000); return ev(`!!${HS}?.open`); };
  await wait('window.__ready === true', 8000); await wait('__card.allowedTargets?.length > 0 && !!__card.selectedTarget');
  await ev(`(() => {
    const map = ${J(MA_NAMES)};
    if (!window.__ma?._jad31Names) {
      const orig = window.__ma.players.bind(window.__ma);
      window.__ma.players = () => orig().map((x) => map[x.player_id] ? { ...x, name: map[x.player_id] } : x);
      window.__ma._jad31Names = true;
    }
    for (const [id, name] of Object.entries(map)) window.__live.push(id, { name });
  })()`);
  await wait(`__card.allowedTargets.some((t) => t.name === 'Test Speaker 2') || __card.allowedTargets.some((t) => t.entity === '${SPEAKER2}')`, 4000);
  return { p, ev, wait, tap, hold };
}
const toTab = async (t, id) => {
  await t.tap(`__card.shadowRoot.querySelector('.tab[data-tab="${id}"]')`);
  await t.wait(`__card._tab === ${J(id)}`, 4000);
  await t.ev('__card.updateComplete');
  // the Speakers panel covers the card while it is still open; wait until the new view is the one on top
  if (id === 'browse') await t.wait(`${SPK} && !${SPK}.open && !!(${SV})`, 4000);
  if (id === 'speakers') await t.wait(`!!${SPK}?.open`, 4000);
};
const sheet = (t) => t.ev(`(() => { if (!${HS}?.open) return null; const s = ${SH};
  if (!s) return null;
  return { rows: [...s.querySelectorAll('.it')].map((b) => b.dataset.action), po: s.querySelector('.po')?.innerText.replace(/\\s+/g, ' ').trim() ?? null,
    list: s.querySelector('.its.list') ? [...s.querySelectorAll('.its.list .it')].map((b) => b.textContent.trim() + (b.getAttribute('aria-checked') === 'true' ? ' ✓' : '')) : null }; })()`);
const cancel = (t) => t.tap(`${HR}.querySelector('.it.cancel')`);
async function speakers(t) {
  await toTab(t, 'speakers');
  await t.wait(`${SPK}.store?.loaded && ${SR}.querySelectorAll('[data-room] .where').length === 6`);
}
async function rowsOf(t, e) { const o = await t.hold(`${SR}.querySelector('[data-room="media_player.${e}"] .vn')`); const s = o ? await sheet(t) : null; if (o) await cancel(t); await t.wait(`!${HS}?.open`, 2000); return s?.rows ?? null; }

// ---------------- Play on: wait for the list itself, not a fixed sleep after the hold ----------------
async function itemSheet(t) {
  await toTab(t, 'browse');
  const tracksBtn = `[...(${SV}?.querySelectorAll('button') ?? [])].find((x) => x.textContent.trim() === 'Tracks')`;
  const hasRows = `${BR}.querySelectorAll('.list .row[data-type="track"]').length > 0`;
  await t.wait(`!!${tracksBtn}`, 8000);
  // wait for the track list itself: a single tap can miss while the Speakers panel or its status chip is still on top
  const rowsUntil = Date.now() + 8000;
  while (Date.now() < rowsUntil) {
    if (await t.ev(hasRows).catch(() => false)) break;
    await t.tap(tracksBtn);
    if (await t.wait(hasRows, 500)) break;
  }
  if (!await t.ev(hasRows).catch(() => false)) return null;
  for (let i = 0; i < 4; i++) {
    await t.hold(`${BR}.querySelector('.list .row[data-type="track"] .rt')`);
    if (await t.wait(`!!${HS}?.open && !!${SH}?.querySelector('.po')`, 2000)) break;
  }
  if (!await t.ev(`!!${HS}?.open && !!${SH}?.querySelector('.po')`)) return null;
  await t.tap(`${SH}.querySelector('.po')`);
  await t.wait(`!!${HS}?.open && !!${SH}?.querySelector('.its.list')`, 4000);
  const t0 = Date.now();
  while (Date.now() - t0 < 2000) {
    const s = await sheet(t);
    if (s?.list) return s;
    if (!await t.ev(`!!${HS}?.open`)) return s;
    await sleep(60);
  }
  return sheet(t);
}

async function run(eng) {
  const T = (n) => `${eng.name}: ${n}`;
  // ---------------- Clear queue: only the lead of a playing group, for every feed shape ----------------
  for (const [label, q] of [['active_group set', ''], ['sync group, active_group null', '&ag=none'], ['group player without sync, active_group and synced_to null', '&ag=none&gsync=none']]) {
    const t = await page(eng, `&ma=rooms${q}`, RCFG);
    await speakers(t);
    const feed = await t.ev(`Object.fromEntries(window.__ma.players().filter((p) => ['wiim_mock_office', 'wiim_mock_living', 'wiim_mock_kitchen'].includes(p.player_id)).map((p) => [p.name, [p.playback_state, p.active_group, p.synced_to]]))`);
    const r = {}; for (const e of ['office', 'living_room', 'kitchen', 'master_bedroom', 'guest_room']) r[e] = await rowsOf(t, e);
    const lines = await t.ev(`Object.fromEntries([...${SR}.querySelectorAll('[data-room]')].map((x) => [x.dataset.room.slice(13), x.querySelector('.where').textContent.trim()]))`);
    check(T(`L1 (${label}) Test Group's speakers all report playing; Test Speaker 1 reads Leads Test Group, the others In Test Group`),
      Object.values(feed).every((v) => v[0] === 'playing') && /^Leads Test Group/.test(lines.office) && /^In Test Group/.test(lines.living_room) && /^In Test Group/.test(lines.kitchen), J({ feed, lines }));
    check(T(`L2 (${label}) the lead (Test Speaker 1) has Stop Playback and Clear queue, above Cancel`), J(r.office?.slice(-3)) === J(['stop', 'clear', 'cancel']), J(r.office));
    check(T(`L3 (${label}) the members (Test Speaker 3, Test Speaker 4) have neither Clear queue nor Stop Playback`),
      !!r.living_room && !!r.kitchen && ![...r.living_room, ...r.kitchen].some((x) => x === 'clear' || x === 'stop'), J({ l: r.living_room, k: r.kitchen }));
    check(T(`L4 (${label}) speakers playing alone or leading their own sync keep both (Test Speaker 2, Test Speaker 6)`),
      ['guest_room', 'master_bedroom'].every((e) => J(r[e]?.slice(-3)) === J(['stop', 'clear', 'cancel'])), J({ g: r.guest_room, m: r.master_bedroom }));
    await t.p.close();
  }

  {
    const t = await page(eng, '&ma=rooms', { ...RCFG, targets: [{ entity: 'media_player.test_group', name: 'Test Group' }, { entity: SPEAKER2, name: 'Test Speaker 2' }] });
    const s = await itemSheet(t);
    check(T('P1 Groups to play on set: the list is every player on that list, by name, with a check on the selected one (Test Group)'),
      J(s?.list) === J(['Test Group ✓', 'Test Speaker 2']) && s?.po === 'Play on: Test Group' && s?.rows.at(-1) === 'cancel', J(s));
    await t.p.close();
  }
  {
    const t = await page(eng, '&ma=rooms', RCFG);
    await speakers(t);
    await t.hold(`${SR}.querySelector('[data-room="${SPEAKER2}"] .vn')`);
    await t.tap(`${HR}.querySelector('[data-action="join"]')`);
    await t.wait(`[...${SR}.querySelectorAll('.st button')].some((b) => b.textContent.trim() === 'Add')`, 4000);
    await t.tap(`[...${SR}.querySelectorAll('.st button')].find((b) => b.textContent.trim() === 'Add')`);
    const joined = await t.wait(`${SR}.querySelector('[data-room="${SPEAKER2}"] .where').textContent.startsWith('In Test Group')`, 8000);
    const s = await itemSheet(t);
    check(T('P2 Groups empty: while Test Speaker 2 is a member of Test Group it is left out (MA playerVisible: a group member)'),
      joined && !!s?.list && !s.list.some((n) => n.startsWith('Test Speaker 2')), J({ joined, s }));
    await cancel(t); await t.wait(`!${HS}?.open`, 2000);
    await speakers(t);
    await t.hold(`${SR}.querySelector('[data-room="${SPEAKER2}"] .vn')`); await t.tap(`${HR}.querySelector('[data-action="drop"]')`);
    await t.wait(`(() => { const w = ${SR}.querySelector('[data-room="${SPEAKER2}"] .where').textContent; return !w.startsWith('In ') && !w.startsWith('Leaving'); })()`, 8000);
    const s2 = await itemSheet(t);
    const ma = await t.ev(`window.__ma.players().filter((p) => p.enabled !== false && p.available !== false && !p.hide_in_ui && !p.synced_to && !p.active_group).map((p) => p.name).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))`);
    check(T('P3 Groups empty: once dropped, Test Speaker 2 is on the list right away; the list is every player and group MA shows, by name, the selected one checked'),
      !!s2?.list?.includes('Test Speaker 2') && J(s2.list.map((n) => n.replace(' ✓', ''))) === J(ma) && s2.list.filter((n) => n.endsWith(' ✓')).length === 1, J({ list: s2?.list, ma }));
    await t.p.close();
  }
}

for (const make of [chromium, ...(webkit ? [wk] : [])]) {
  const eng = await make();
  try { await run(eng); } finally { await eng.close(); }
}
if (!webkit) console.log(`NOTE  WebKit skipped: Playwright not found in ${PW_DIR} (set PW_DIR)`);
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
