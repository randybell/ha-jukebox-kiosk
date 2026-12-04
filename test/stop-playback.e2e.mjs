// Clear queue and Stop Playback share one display rule. Both buttons show only on a lead speaker or a solo player that is
// playing or paused. Hide both on every other player — idle players, and players that are in a group but not leading it.
// Stop Playback sends players/cmd/stop for that speaker (Music Assistant's playerCommandStop). Clear queue is also hidden
// when the queue is empty (Music Assistant). Order: Join, Drop, Stop Playback, Clear queue, then Cancel.
// Mock only, the many-rooms mock (ma=rooms). 1024x600, touch.
// Usage: node test/stop-playback.e2e.mjs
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
const CFG = encodeURIComponent(J({ rooms: ROOMS.map(([name, e]) => ({ name, entity: `media_player.${e}` })) }));
const SPK = `__card.shadowRoot.querySelector('jb-speakers')`, SR = `${SPK}.shadowRoot`, HS = `__card.shadowRoot.querySelector('jb-hold-sheet')`, HR = `${HS}.shadowRoot`;
const E = (n) => `media_player.${n}`;
const GUEST = E('guest_room'), KIT = E('kitchen'), LIV = E('living_room'), MASTER = E('master_bedroom'), GAR = E('garage'), OFFICE = E('office');
const QLEN = { every: `window.__queues['media_player.test_group'].items.length`, master: `window.__queues['${MASTER}'].items.length`, guest: `window.__queues['${GUEST}'].items.length` };
const MDI_STOP = 'M18,18H6V6H18V18Z';

async function page(extra = '') {
  const p = await browser.newPage(); await hermetic(p); await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  const ev = (s) => p.evaluate(s);
  const wait = async (s, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(s).catch(() => false)) return true; await sleep(60); } return false; };
  const ctr = (e) => ev(`(() => { let el; try { el = ${e}; } catch { el = null; } if (!el) return null; el.scrollIntoView?.({ block: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const tap = async (e) => { const r = await ctr(e); if (r) await p.touchscreen.tap(r.x, r.y); return !!r; };
  const hold = async (ent) => { const r = await ctr(`${SR}.querySelector('[data-room="${ent}"] .vn')`); if (!r) return false; await p.touchscreen.touchStart(r.x, r.y); await sleep(700); await p.touchscreen.touchEnd(); await sleep(300); return ev(`${HS}.open`); };
  await p.goto(`${BASE}?fresh=1&latency=20&kiosk=1&legacy=0&ma=rooms&admin=1${extra}&tab=now&cfg=${CFG}`);
  await wait('window.__ready === true', 8000); await wait('__card.allowedTargets?.length > 0 && !!__card.selectedTarget');
  await tap(`__card.shadowRoot.querySelector('.tab[data-tab="speakers"]')`);
  await wait(`${SPK}.store?.loaded && ${SR}.querySelectorAll('[data-room] .where').length === 6`); await sleep(400);
  return { p, ev, wait, tap, hold };
}
const sheet = (ev) => ev(`(() => { const h = ${HS}; if (!h.open) return null; const all = [...${HR}.querySelectorAll('.it')]; return { last: all[all.length - 1]?.dataset.action, rows: all.filter((b) => b.dataset.action !== 'cancel').map((b) => ({ id: b.dataset.action, text: b.textContent.trim(), off: b.classList.contains('off'), d: b.querySelector('svg path')?.getAttribute('d') ?? '' })) }; })()`);
const ids = (s) => (s ? s.rows.map((r) => r.id) : null);
const state = (ev, id) => ev(`window.__ma.players().find((x) => x.player_id === ${J(id)})?.playback_state`);
const stops = (ev) => ev(`(window.__calls || []).filter((c) => c.domain === 'ma' && c.service === 'send_command' && c.data.command === 'players/cmd/stop').map((c) => c.data.data.player_id)`);
const toast = (ev) => ev(`${SR}.querySelector('.st .ct')?.textContent ?? ''`);
const reset = (ev) => ev('window.__calls = []; window.__ws.length = 0');
const tapStop = async (t) => { await reset(t.ev); await t.tap(`${HR}.querySelector('[data-action="stop"]')`); };
const cancelBtn = `${HR}.querySelector('[data-action="cancel"]')`;
const PL = { guest: 'wiim_mock_guest', office: 'wiim_mock_office', living: 'wiim_mock_living', kitchen: 'wiim_mock_kitchen', master: 'wiim_mock_master', garage: 'wiim_mock_garage' };

{
  // who is offered it
  const t = await page();
  const got = {};
  for (const e of [OFFICE, MASTER, GUEST, KIT, LIV, GAR]) {
    const opened = await t.hold(e);
    got[e] = opened ? ids(await sheet(t.ev)) : null;
    if (opened) await t.tap(cancelBtn);
    await sleep(250);
  }
  const has = (e, id) => !!got[e]?.includes(id);
  check('S1 offered for a group\'s lead (Office in Test Group; Master Bedroom leading Garage) and for a speaker playing alone (Guest Room)', has(OFFICE, 'stop') && has(MASTER, 'stop') && has(GUEST, 'stop'), J(got));
  check('S2 never for a member: Kitchen and Living Room (in Test Group), Garage (synced to Master Bedroom)', !has(KIT, 'stop') && !has(LIV, 'stop') && !has(GAR, 'stop') && !has(KIT, 'clear') && !has(LIV, 'clear') && !has(GAR, 'clear'), J(got));
  check('S3 Clear queue follows the same rule: offered for Office, Master Bedroom, Guest Room', has(OFFICE, 'clear') && has(MASTER, 'clear') && has(GUEST, 'clear'), J(got));
  await t.hold(GUEST);
  const s = await sheet(t.ev);
  const row = s?.rows.find((r) => r.id === 'stop');
  check('S4 the row reads "Stop Playback" with MA\'s mdi-stop icon, enabled, in the same row style; order Join, Drop, Stop Playback, Clear queue, then Cancel last',
    row?.text === 'Stop Playback' && row.d === MDI_STOP && !row.off && J(ids(s)) === J(['join', 'drop', 'stop', 'clear']) && s.last === 'cancel'
    && await t.ev(`${HR}.querySelector('[data-action="stop"]').className === ${HR}.querySelector('[data-action="clear"]').className`), J(s));
  await t.p.close();
}
{
  // a speaker alone: players/cmd/stop with its own MA player id; only it stops; its queue stays
  const t = await page();
  await t.hold(GUEST);
  await tapStop(t);
  await t.wait(`window.__ma.players().find((x) => x.player_id === '${PL.guest}')?.playback_state !== 'playing'`); await sleep(500);
  const st = await stops(t.ev);
  check('S5 Stop Playback on Guest Room sends players/cmd/stop for Guest Room only, once, and no question first', J(st) === J([PL.guest]), J(st));
  check('S6 only Guest Room stops, and its songs stay (stop is not clear); the other speakers keep playing',
    await state(t.ev, PL.guest) !== 'playing' && await t.ev(QLEN.guest) === 2 && await t.ev(QLEN.every) === 15 && await t.ev(QLEN.master) === 3
    && await state(t.ev, PL.master) === 'playing' && await state(t.ev, PL.office) === 'playing' && !/Couldn't/.test(await toast(t.ev)), await toast(t.ev));
  await sleep(300);
  await t.hold(GUEST);
  const s = await sheet(t.ev);
  check('S7 once it is stopped (idle, songs still there) the pop-up has no Stop Playback and no Clear queue (both only while playing or paused)', ids(s)?.includes('stop') === false && ids(s)?.includes('clear') === false, J(ids(s)));
  await t.p.close();
}
{
  // the leader of Test Group: MA stops the queue the player plays, so the group stops
  const t = await page();
  await t.hold(OFFICE);
  await tapStop(t);
  await t.wait(`window.__ma.players().find((x) => x.player_id === '${PL.office}')?.playback_state !== 'playing'`); await sleep(600);
  check('S8 Stop Playback on Office sends players/cmd/stop for OFFICE (the leader), once', J(await stops(t.ev)) === J([PL.office]), J(await stops(t.ev)));
  check('S9 MA stops the group\'s queue: Office, Living Room and Kitchen all stop, their songs stay; Master Bedroom, Garage and Guest Room keep playing',
    await state(t.ev, PL.office) !== 'playing' && await state(t.ev, PL.living) !== 'playing' && await state(t.ev, PL.kitchen) !== 'playing' && await t.ev(QLEN.every) === 15
    && await state(t.ev, PL.master) === 'playing' && await state(t.ev, PL.guest) === 'playing', J({ o: await state(t.ev, PL.office), m: await state(t.ev, PL.master) }));
  await t.p.close();
}
{
  // the leader of a native sync: Garage follows it
  const t = await page();
  await t.hold(MASTER);
  await tapStop(t);
  await t.wait(`window.__ma.players().find((x) => x.player_id === '${PL.master}')?.playback_state !== 'playing'`); await sleep(500);
  check('S10 Stop Playback on Master Bedroom stops it and Garage (which follows it) with players/cmd/stop for Master Bedroom; Test Group and Guest Room play on',
    J(await stops(t.ev)) === J([PL.master]) && await state(t.ev, PL.master) !== 'playing' && await state(t.ev, PL.garage) !== 'playing'
    && await state(t.ev, PL.office) === 'playing' && await state(t.ev, PL.guest) === 'playing' && await t.ev(QLEN.master) === 3, J(await stops(t.ev)));
  await t.p.close();
}
await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
