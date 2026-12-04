// jad30 (JAD-23, 1.2.1-dev.6 report: "All active speakers now have 'Clear Queue' on the popup"). Randy's approved rule: Clear
// queue (and Stop Playback) show only on a lead speaker or a solo player that is playing or paused; never on a group member or
// an idle player. The card decided who leads from active_group / synced_to only. Music Assistant's server sets a member's
// active_group only while the group player is powered or has an active session (models/player_state.py _active_group) and
// synced_to only for a native sync (resolve_synced_to); the group player still lists its members in group_members. With
// active_group null every member of a playing group read as playing alone, so every one got Clear queue.
// Feed shapes (mock only, generic names; many-rooms mock: Test Group led by Office with Living Room and Kitchen, all playing):
//   default             members: active_group = Test Group, synced_to = Office (the leader)
//   ag=none             members: active_group null, synced_to = Office (a sync group)
//   ag=none&gsync=none  members: active_group null, synced_to null (a group player without a native sync)
// Play on (SOW Part 2) is checked as it stands: Groups to play on set lists that list by name with a check on the selected
// one; empty lists every player Music Assistant shows, so a speaker just dropped from a group shows at once.
// 1024x600, touch. Usage: node test/lead-clear-queue-feed.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';
const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const ROOMS = [['Office', 'office'], ['Living Room', 'living_room'], ['Kitchen', 'kitchen'], ['Garage', 'garage'], ['Master Bedroom', 'master_bedroom'], ['Guest Room', 'guest_room']];
const RCFG = { library_view: 'rows', rooms: ROOMS.map(([name, e]) => ({ name, entity: `media_player.${e}` })) };
const SPK = `__card.shadowRoot.querySelector('jb-speakers')`, SR = `${SPK}.shadowRoot`, HS = `__card.shadowRoot.querySelector('jb-hold-sheet')`, HR = `${HS}.shadowRoot`, SH = `${HR}.querySelector('.sh')`;
const SV = `__card.shadowRoot.querySelector('jb-search').shadowRoot`, BR = `${SV}.querySelector('jb-browse').shadowRoot`;
const GUEST = 'media_player.guest_room';

async function page(q, cfg) {
  const p = await browser.newPage(); await hermetic(p); await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  const ev = (s) => p.evaluate(s);
  const wait = async (s, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(s).catch(() => false)) return true; await sleep(60); } return false; };
  const ctr = (e) => ev(`(() => { let el; try { el = ${e}; } catch { el = null; } if (!el) return null; el.scrollIntoView?.({ block: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const tap = async (e) => { const r = await ctr(e); if (r) await p.touchscreen.tap(r.x, r.y); return !!r; };
  const hold = async (e) => { const r = await ctr(e); if (!r) return false; await p.touchscreen.touchStart(r.x, r.y); await sleep(700); await p.touchscreen.touchEnd(); await sleep(300); return ev(`!!${HS}.open`); };
  await p.goto(`${BASE}?fresh=1&latency=20&kiosk=1&legacy=0&admin=1${q}&tab=now&cfg=${encodeURIComponent(J(cfg))}`);
  await wait('window.__ready === true', 8000); await wait('__card.allowedTargets?.length > 0 && !!__card.selectedTarget');
  return { p, ev, wait, tap, hold };
}
const toTab = async (t, id) => { await t.tap(`__card.shadowRoot.querySelector('.tab[data-tab="${id}"]')`); await sleep(400); };
const sheet = (t) => t.ev(`(() => { if (!${HS}.open) return null; const s = ${SH};
  return { rows: [...s.querySelectorAll('.it')].map((b) => b.dataset.action), po: s.querySelector('.po')?.innerText.replace(/\\s+/g, ' ').trim() ?? null,
    list: s.querySelector('.its.list') ? [...s.querySelectorAll('.its.list .it')].map((b) => b.textContent.trim() + (b.getAttribute('aria-checked') === 'true' ? ' ✓' : '')) : null }; })()`);
const cancel = (t) => t.tap(`${HR}.querySelector('.it.cancel')`);
async function speakers(t) { await toTab(t, 'speakers'); await t.wait(`${SPK}.store?.loaded && ${SR}.querySelectorAll('[data-room] .where').length === 6`); await sleep(400); }
async function rowsOf(t, e) { const o = await t.hold(`${SR}.querySelector('[data-room="media_player.${e}"] .vn')`); const s = o ? await sheet(t) : null; if (o) await cancel(t); await sleep(250); return s?.rows ?? null; }

// ---------------- Clear queue: only the lead of a playing group, for every feed shape ----------------
for (const [label, q] of [['active_group set', ''], ['sync group, active_group null', '&ag=none'], ['group player without sync, active_group and synced_to null', '&ag=none&gsync=none']]) {
  const t = await page(`&ma=rooms${q}`, RCFG);
  await speakers(t);
  const feed = await t.ev(`Object.fromEntries(window.__ma.players().filter((p) => ['wiim_mock_office', 'wiim_mock_living', 'wiim_mock_kitchen'].includes(p.player_id)).map((p) => [p.name, [p.playback_state, p.active_group, p.synced_to]]))`);
  const r = {}; for (const e of ['office', 'living_room', 'kitchen', 'master_bedroom', 'guest_room']) r[e] = await rowsOf(t, e);
  const lines = await t.ev(`Object.fromEntries([...${SR}.querySelectorAll('[data-room]')].map((x) => [x.dataset.room.slice(13), x.querySelector('.where').textContent.trim()]))`);
  check(`L1 (${label}) Test Group's speakers all report playing; Office reads Leads Test Group, the others In Test Group`,
    Object.values(feed).every((v) => v[0] === 'playing') && /^Leads Test Group/.test(lines.office) && /^In Test Group/.test(lines.living_room) && /^In Test Group/.test(lines.kitchen), J({ feed, lines }));
  check(`L2 (${label}) the lead (Office) has Stop Playback and Clear queue, above Cancel`, J(r.office?.slice(-3)) === J(['stop', 'clear', 'cancel']), J(r.office));
  check(`L3 (${label}) the members (Living Room, Kitchen) have neither Clear queue nor Stop Playback`,
    !!r.living_room && !!r.kitchen && ![...r.living_room, ...r.kitchen].some((x) => x === 'clear' || x === 'stop'), J({ l: r.living_room, k: r.kitchen }));
  check(`L4 (${label}) speakers playing alone or leading their own sync keep both (Guest Room, Master Bedroom)`,
    ['guest_room', 'master_bedroom'].every((e) => J(r[e]?.slice(-3)) === J(['stop', 'clear', 'cancel'])), J({ g: r.guest_room, m: r.master_bedroom }));
  await t.p.close();
}

// ---------------- Play on (SOW Part 2) ----------------
async function itemSheet(t) {
  await toTab(t, 'browse');
  await t.tap(`[...${SV}.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Tracks')`); await sleep(200);
  await t.wait(`${BR}.querySelectorAll('.list .row[data-type="track"]').length > 0`, 8000);
  await t.hold(`${BR}.querySelector('.list .row[data-type="track"] .rt')`);
  await t.wait(`!!${SH}?.querySelector('.po')`, 4000); await sleep(300);
  await t.tap(`${SH}.querySelector('.po')`); await t.wait(`!!${SH}?.querySelector('.its.list')`, 2000); await sleep(250);
  return sheet(t);
}
{
  const t = await page('&ma=rooms', { ...RCFG, targets: [{ entity: 'media_player.test_group', name: 'Test Group' }, { entity: GUEST, name: 'Guest Room' }] });
  const s = await itemSheet(t);
  check('P1 Groups to play on set: the list is every player on that list, by name, with a check on the selected one (Test Group)',
    J(s?.list) === J(['Guest Room', 'Test Group ✓']) && s?.po === 'Play on: Test Group' && s?.rows.at(-1) === 'cancel', J(s));
  await t.p.close();
}
{
  const t = await page('&ma=rooms', RCFG);
  await speakers(t);
  await t.hold(`${SR}.querySelector('[data-room="${GUEST}"] .vn')`); await t.tap(`${HR}.querySelector('[data-action="join"]')`); await sleep(400);
  await t.tap(`[...${SR}.querySelectorAll('.st button')].find((b) => b.textContent.trim() === 'Add')`);
  const joined = await t.wait(`${SR}.querySelector('[data-room="${GUEST}"] .where').textContent.startsWith('In Test Group')`, 8000);
  let s = await itemSheet(t);
  check('P2 Groups empty: while Guest Room is a member of Test Group it is left out (MA playerVisible: a group member)', joined && !!s?.list && !s.list.some((n) => n.startsWith('Guest Room')), J({ joined, s }));
  await cancel(t); await sleep(300);
  await speakers(t);
  await t.hold(`${SR}.querySelector('[data-room="${GUEST}"] .vn')`); await t.tap(`${HR}.querySelector('[data-action="drop"]')`);
  await t.wait(`(() => { const w = ${SR}.querySelector('[data-room="${GUEST}"] .where').textContent; return !w.startsWith('In ') && !w.startsWith('Leaving'); })()`, 8000); await sleep(600);
  s = await itemSheet(t);
  const ma = await t.ev(`window.__ma.players().filter((p) => p.enabled !== false && p.available !== false && !p.hide_in_ui && !p.synced_to && !p.active_group).map((p) => p.name).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))`);
  check('P3 Groups empty: once dropped, Guest Room is on the list right away; the list is every player and group MA shows, by name, the selected one checked',
    !!s?.list?.includes('Guest Room') && J(s.list.map((n) => n.replace(' ✓', ''))) === J(ma) && s.list.filter((n) => n.endsWith(' ✓')).length === 1, J({ list: s?.list, ma }));
  await t.p.close();
}
await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
