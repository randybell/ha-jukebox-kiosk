// Speakers / Zones: a speaker's status line is the same under every pill (Randy, 1 Dec 2026, dev 1.2.0-dev.4: "When you click on
// the 'Test Group' or 'Master Bedroom' Pill the Guest Room says 'Playing Alone'. When you click on the Guest Room Pill it just
// says In Guest Room."). Music Assistant has no "in itself": a single speaker that plays with no one else is playing alone (or paused,
// or idle) whichever player the card has selected. Before this, the selected single speaker with no members read "In <its own name>"
// (speakers-view.ts roomState treated it as a member of its own sync).
// Mock ma=randy (Randy's live state): Test Group plays on Office (leader), Living Room and Kitchen; Master Bedroom leads a sync with
// Garage; Guest Room plays alone on its own track. Each lead speaker's line is the same on every pill: Leads plus the group name,
// then the song title (or just Leads plus the group name when there is no title).
// Usage: node test/speaker-status-pill.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';
const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const rooms = [['Living Room', 'living_room'], ['Kitchen', 'kitchen'], ['Garage', 'garage'], ['Office', 'office'], ['Master Bedroom', 'master_bedroom'], ['Guest Room', 'guest_room']].map(([name, e]) => ({ name, entity: 'media_player.' + e }));
const CFG = encodeURIComponent(J({ rooms }));
const SPK = `__card.shadowRoot.querySelector('jb-speakers')`, SR = `${SPK}.shadowRoot`;
const PILLS = ['Test Group', 'Master Bedroom', 'Guest Room'];

async function page() {
  const p = await browser.newPage(); await hermetic(p); await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  const ev = (s) => p.evaluate(s);
  const wait = async (s, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(s).catch(() => false)) return true; await sleep(60); } return false; };
  await p.goto(`${BASE}?fresh=1&latency=20&kiosk=1&legacy=0&admin=1&ma=randy&tab=now&cfg=${CFG}`);
  await wait('window.__ready === true', 8000); await wait('__card.allowedTargets?.length > 0 && !!__card.selectedTarget');
  const r = await ev(`(() => { const el = __card.shadowRoot.querySelector('.tab[data-tab="speakers"]'); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
  await p.touchscreen.tap(r.x, r.y);
  return { p, ev, wait };
}
/** every room's status line with `pill` selected */
async function lines(t, pill) {
  const id = await t.ev(`__card.allowedTargets.find((x) => x.name === ${J(pill)})?.id`);
  await t.ev(`__card.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: ${J(id)} } }))`);
  await t.wait(`__card.selectedTarget === ${J(id)} && !!${SR}?.querySelector('[data-room] .where')`); await sleep(500);
  return t.ev(`Object.fromEntries([...${SR}.querySelectorAll('[data-room]')].map((r) => [r.querySelector('b').textContent.trim(), r.querySelector('.where').textContent.trim()]))`);
}
const gr = (all) => J(Object.fromEntries(PILLS.map((p) => [p, all[p]['Guest Room']])));

{
  const t = await page();
  const all = {};
  for (const p of PILLS) all[p] = await lines(t, p);
  const same = PILLS.every((p) => all[p]['Guest Room'] === 'Playing alone · Florida Somewhere');
  check('S1 Guest Room (playing alone) reads "Playing alone · Florida Somewhere" under Test Group, Master Bedroom and its own pill', same, gr(all));
  const evTitle = await t.ev(`window.__hass.states['media_player.test_group'].attributes.media_title`);
  const office = `Leads Test Group · ${evTitle}`, master = 'Leads Master Bedroom · Riding With Private Malone';
  check('S2 Guest Room selected: Garage stays In Master Bedroom; the two leads keep the same Leads lines as under every other pill',
    all['Guest Room'].Garage === 'In Master Bedroom'
    && all['Guest Room'].Office === office
    && all['Guest Room']['Master Bedroom'] === master, J({ evTitle, ...all['Guest Room'] }));
  check('L1 a playing lead shows the group name plus the song title: Office is "Leads Test Group · " and Test Group\'s current title',
    !!evTitle && all['Test Group'].Office === office, J({ evTitle, o: all['Test Group'].Office }));
  check('L2 each lead speaker\'s line is the same on every pill (Office leads Test Group; Master Bedroom leads its sync)',
    PILLS.every((p) => all[p].Office === office && all[p]['Master Bedroom'] === master),
    J(Object.fromEntries(PILLS.map((p) => [p, { Office: all[p].Office, Master: all[p]['Master Bedroom'] }]))));
  // paused and idle: Guest Room's own pill still says what the other pills say
  await t.ev(`window.__ma.solo.wiim_mock_guest = { ...window.__ma.solo.wiim_mock_guest, state: 'paused' }; window.__ma.force('syncgroup_mock_outdoor', 'idle')`); await sleep(500);
  const paused = {}; for (const p of PILLS) paused[p] = await lines(t, p);
  check('S4 Guest Room paused reads "Paused · Florida Somewhere" under every pill', PILLS.every((p) => paused[p]['Guest Room'] === 'Paused · Florida Somewhere'), gr(paused));
  await t.ev(`window.__ma.solo.wiim_mock_guest = { ...window.__ma.solo.wiim_mock_guest, state: 'idle' }; window.__ma.force('syncgroup_mock_outdoor', 'idle')`); await sleep(500);
  const idle = {}; for (const p of ['Test Group', 'Master Bedroom', 'Guest Room']) idle[p] = await lines(t, p);
  check('S5 Guest Room idle reads "Not playing" under every pill', PILLS.every((p) => idle[p]['Guest Room'] === 'Not playing'), gr(idle));
  // a lead with no title: just "Leads <group name>" (the same · title style leaves the separator off when there is no title)
  await t.ev(`window.__setNowPlaying({ title: '', radio: false }); window.__ma.solo.wiim_mock_master = { ...window.__ma.solo.wiim_mock_master, title: '' }; window.__ma.force('syncgroup_test_group', 'playing')`);
  await sleep(500);
  const none = {}; for (const p of PILLS) none[p] = await lines(t, p);
  check('L3 a lead with no title reads just "Leads" plus the group name, the same on every pill',
    PILLS.every((p) => none[p].Office === 'Leads Test Group' && none[p]['Master Bedroom'] === 'Leads Master Bedroom'),
    J(Object.fromEntries(PILLS.map((p) => [p, { Office: none[p].Office, Master: none[p]['Master Bedroom'] }]))));
  await t.p.close();
}
await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
