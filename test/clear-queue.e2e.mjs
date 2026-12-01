// JAD-19 (Randy, 1 Dec 2026): "There is no good way to stop playback on a single speaker. I'd like to add a 'Clear Queue' to the
// speaker popups." Speakers / Zones: the touch-and-hold pop-up of a speaker gets Music Assistant's own Clear queue (frontend
// helpers/player_menu_items.ts: label "Clear queue", icon mdi-cancel, shown only while the player's queue has items, no question
// asked; server player_queues/clear empties the queue and stops it). The command goes to the speaker's ACTIVE queue, the one it
// plays by MA's rule: a member of Everywhere clears Everywhere's queue and so stops every speaker in it.
// Mock only, Randy's real setup (ma=randy): Everywhere (3 songs ... 15 items) led by Office with Living Room and Kitchen; Master
// Bedroom leads Garage and plays its own queue (3 items); Guest Room plays its own queue alone (2 items). 1024x600, touch.
// Usage: node test/clear-queue.e2e.mjs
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
const GUEST = 'media_player.guest_room', KIT = 'media_player.kitchen', MASTER = 'media_player.master_bedroom', GAR = 'media_player.garage', OFFICE = 'media_player.office';
const QLEN = { every: `window.__queues['media_player.everywhere'].items.length`, master: `window.__queues['${MASTER}'].items.length`, guest: `window.__queues['${GUEST}'].items.length` };

async function page(admin = true) {
  const p = await browser.newPage(); await hermetic(p); await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  const ev = (s) => p.evaluate(s);
  const wait = async (s, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(s).catch(() => false)) return true; await sleep(60); } return false; };
  const ctr = (e) => ev(`(() => { let el; try { el = ${e}; } catch { el = null; } if (!el) return null; el.scrollIntoView?.({ block: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const tap = async (e) => { const r = await ctr(e); if (r) await p.touchscreen.tap(r.x, r.y); return !!r; };
  const hold = async (ent) => { const r = await ctr(`${SR}.querySelector('[data-room="${ent}"] .vn')`); if (!r) return false; await p.touchscreen.touchStart(r.x, r.y); await sleep(700); await p.touchscreen.touchEnd(); await sleep(300); return ev(`${HS}.open`); };
  await p.goto(`${BASE}?fresh=1&latency=20&kiosk=1&legacy=0&ma=randy${admin ? '&admin=1' : ''}&tab=now&cfg=${CFG}`);
  await wait('window.__ready === true', 8000); await wait('__card.allowedTargets?.length > 0 && !!__card.selectedTarget');
  await tap(`__card.shadowRoot.querySelector('.tab[data-tab="speakers"]')`);
  await wait(`${SPK}.store?.loaded && ${SR}.querySelectorAll('[data-room] .where').length === 6`); await sleep(400);
  return { p, ev, wait, tap, hold };
}
// the rows of the open pop-up above Cancel
const sheet = (ev) => ev(`(() => { const h = ${HS}; if (!h.open) return null; return { name: h.state?.item?.name, rows: [...${HR}.querySelectorAll('.it')].filter((b) => b.dataset.action !== 'cancel').map((b) => ({ id: b.dataset.action, text: b.textContent.trim(), off: b.classList.contains('off'), d: b.querySelector('svg path')?.getAttribute('d') ?? '' })) }; })()`);
const clears = (ev) => ev(`(window.__calls || []).filter((c) => c.domain === 'ma' && c.service === 'send_command').map((c) => c.data).filter((d) => d.command === 'player_queues/clear').map((d) => d.data)`);
const state = (ev, ent) => ev(`window.__ma.players().find((x) => x.player_id === ${J(ent)})?.playback_state`);
const MDI_CANCEL = 'M12 2C17.5 2 22 6.5 22 12S17.5 22 12 22 2 17.5 2 12 6.5 2 12 2M12 4C10.1 4 8.4 4.6 7.1 5.7L18.3 16.9C19.3 15.5 20 13.8 20 12C20 7.6 16.4 4 12 4M16.9 18.3L5.7 7.1C4.6 8.4 4 10.1 4 12C4 16.4 7.6 20 12 20C13.9 20 15.6 19.4 16.9 18.3Z';
const cancelBtn = `${HR}.querySelector('[data-action="cancel"]')`;

{
  // a speaker playing alone: its own queue only
  const t = await page();
  const start = await t.ev(`({ every: ${QLEN.every}, master: ${QLEN.master}, guest: ${QLEN.guest} })`);
  check('K0 Randy\'s setup: Everywhere 15 songs, Master Bedroom 3, Guest Room 2; Guest Room plays alone', start.every === 15 && start.master === 3 && start.guest === 2 && await state(t.ev, 'wiim_mock_guest') === 'playing', J(start));
  const opened = await t.hold(GUEST);
  const s = await sheet(t.ev);
  check('K1 a hold on Guest Room opens its pop-up: Join, Drop, Clear queue (in that order), then Cancel', opened && J(s.rows.map((r) => r.id)) === J(['join', 'drop', 'clear']), J(s));
  const row = s?.rows.find((r) => r.id === 'clear');
  check('K2 the row is Music Assistant\'s: label "Clear queue", icon mdi-cancel, enabled, same row style as Join and Drop', row?.text === 'Clear queue' && row.d === MDI_CANCEL && !row.off
    && await t.ev(`${HR}.querySelector('[data-action="clear"]').className === ${HR}.querySelector('[data-action="join"]').className.replace(' off', '')`), J(row));
  await t.ev('window.__calls = []');
  await t.tap(`${HR}.querySelector('[data-action="clear"]')`);
  await t.wait(`${QLEN.guest} === 0`);
  await sleep(500);
  const c = await clears(t.ev);
  check('K3 Clear queue sends player_queues/clear with Guest Room\'s own queue id, once, and no question first (no chip, no dialog)',
    c.length === 1 && c[0].queue_id === 'wiim_mock_guest' && !(await t.ev(`!!${SR}.querySelector('.chip.ask, .ask') || !!${SPK}.asking`)), J(c));
  const after = await t.ev(`({ every: ${QLEN.every}, master: ${QLEN.master}, guest: ${QLEN.guest} })`);
  check('K4 only Guest Room\'s queue is cleared; Everywhere and Master Bedroom keep their songs and keep playing',
    after.guest === 0 && after.every === 15 && after.master === 3 && await state(t.ev, 'wiim_mock_guest') !== 'playing' && await state(t.ev, 'wiim_mock_master') === 'playing'
    && await state(t.ev, 'wiim_mock_kitchen') === 'playing' && await state(t.ev, 'wiim_mock_office') === 'playing', J(after));
  // MA hides Clear queue when the queue is empty
  const re = await t.hold(GUEST);
  const s2 = await sheet(t.ev);
  check('K5 with Guest Room\'s queue empty the pop-up has no Clear queue (Join and Drop stay)', re && J(s2.rows.map((r) => r.id)) === J(['join', 'drop']), J(s2));
  if (re) await t.tap(cancelBtn);
  await t.p.close();
}
{
  // a member of the playing group: the group's queue, and every speaker in the group stops
  const t = await page();
  const opened = await t.hold(KIT);
  const s = await sheet(t.ev);
  check('K6 a hold on Kitchen (in Everywhere) shows Clear queue as well (enabled), Drop enabled', opened && s.rows.map((r) => r.id).join() === 'join,drop,clear' && !s.rows[2].off && !s.rows[1].off && s.rows[0].off, J(s));
  await t.ev('window.__calls = []');
  await t.tap(`${HR}.querySelector('[data-action="clear"]')`);
  await t.wait(`${QLEN.every} === 0`);
  await sleep(600);
  const c = await clears(t.ev);
  check('K7 it sends player_queues/clear with the GROUP\'s queue id (syncgroup_everywhere), not Kitchen\'s', c.length === 1 && c[0].queue_id === 'syncgroup_everywhere', J(c));
  const after = await t.ev(`({ every: ${QLEN.every}, master: ${QLEN.master}, guest: ${QLEN.guest} })`);
  check('K8 Everywhere\'s queue is empty and Office, Living Room and Kitchen all stopped (as in MA); the other queues are untouched and still play',
    after.every === 0 && await state(t.ev, 'wiim_mock_office') !== 'playing' && await state(t.ev, 'wiim_mock_living') !== 'playing' && await state(t.ev, 'wiim_mock_kitchen') !== 'playing'
    && after.master === 3 && after.guest === 2 && await state(t.ev, 'wiim_mock_master') === 'playing' && await state(t.ev, 'wiim_mock_guest') === 'playing', J(after));
  const re = await t.hold(KIT);
  const s2 = await sheet(t.ev);
  check('K9 Kitchen now plays no queue with songs: its pop-up has no Clear queue', !s2 || !s2.rows.some((r) => r.id === 'clear'), J(s2));
  if (re) await t.tap(cancelBtn);
  await t.p.close();
}
{
  // Master Bedroom leads Garage: its own queue; Garage follows it, so a hold on Garage clears Master Bedroom's queue
  const t = await page();
  await t.hold(GAR);
  const sg = await sheet(t.ev);
  check('K10 Garage (synced to Master Bedroom) offers Clear queue too', !!sg?.rows.some((r) => r.id === 'clear'), J(sg));
  await t.ev('window.__calls = []');
  await t.tap(`${HR}.querySelector('[data-action="clear"]')`);
  await t.wait(`${QLEN.master} === 0`);
  await sleep(400);
  const c = await clears(t.ev);
  check('K11 a member of a native sync clears the LEADER\'s queue (Master Bedroom), as MA\'s active queue says; Everywhere is not touched',
    c.length === 1 && c[0].queue_id === 'wiim_mock_master' && await t.ev(QLEN.every) === 15 && await state(t.ev, 'wiim_mock_master') !== 'playing', J(c));
  await t.p.close();
}
{
  // not an admin (the card's default: grouping is for admins): no Join / Drop act, but a queue to clear still opens the pop-up
  const t = await page(false);
  const acts = await t.ev(`Object.fromEntries([...${SR}.querySelectorAll('[data-room]')].map((r) => [r.dataset.room, r.dataset.act]))`);
  const opened = await t.hold(GUEST);
  const s = await sheet(t.ev);
  check('K12 no grouping rights (no Join/Drop act on any row), yet a hold on Guest Room opens a pop-up with Clear queue only', Object.values(acts).every((a) => !a) && opened && J(s.rows.map((r) => r.id)) === J(['clear']), J({ acts, s }));
  await t.ev('window.__calls = []');
  await t.tap(`${HR}.querySelector('[data-action="clear"]')`);
  await t.wait(`${QLEN.guest} === 0`);
  const c = await clears(t.ev);
  check('K13 and it clears Guest Room\'s queue', c.length === 1 && c[0].queue_id === 'wiim_mock_guest', J(c));
  await t.p.close();
}
await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
