// Display names (1 Dec 2026, dev 1.2.1-dev.1: "We should only use the entity name of the entity that we're using."):
//  1. The Speakers tab banner and the In / Leads lines name the player the way Music Assistant does, never Home Assistant's
//     friendly_name for the same entity (speakers-view.ts nameOf / groupName).
//  2. A speaker that is gone leaves no "Saved speaker ... not found. Using ..." message on screen (jukebox-card.ts dropLostTarget).
//  3. Speakers tab row titles for rooms with no name in the card config use Music Assistant's name (mapRooms). A room's own
//     configured name is kept.
//  4. The "Start <name>?" confirm uses Music Assistant's name for the player being started (jukebox-card.ts guard).
//  5. After Music Assistant's player list is in, the Now Playing "Playing on / Paused on / Ready on" line, the "Playing X on
//     <name>" toast source (_targetName), the header pill and the master volume row keep Music Assistant's name even when
//     the player is no longer on the visible list (_targetName would otherwise be empty and fall back to Home Assistant).
// Mock only (dev/mock-ma.js, dev/mock-hass.js). Every Home Assistant media_player gets its friendly_name changed to "HA <name>" after
// load, so a Home Assistant name anywhere in these lines is easy to see. 1024x600.
// Usage: node test/display-names.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';
const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + info : ''}`); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const SPK = `__card.shadowRoot.querySelector('jb-speakers')`, SR = `${SPK}.shadowRoot`;
const ROOMS = ['living_room', 'kitchen', 'garage', 'office', 'master_bedroom', 'guest_room'];
const NAMED = [['Living Room', 'living_room'], ['Kitchen', 'kitchen'], ['Garage', 'garage'], ['Office', 'office'], ['Master Bedroom', 'master_bedroom'], ['Guest Room', 'guest_room']].map(([name, e]) => ({ name, entity: 'media_player.' + e }));
const PLAIN = ROOMS.map((e) => 'media_player.' + e);

async function page(qs, cfg) {
  const p = await browser.newPage(); await hermetic(p); await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1 });
  const ev = (s) => p.evaluate(s);
  const wait = async (s, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(s).catch(() => false)) return true; await sleep(60); } return false; };
  await p.goto(`${BASE}?fresh=1&latency=20&kiosk=1&legacy=0&admin=1&tab=now&${qs}&cfg=${encodeURIComponent(J({ now_playing_show_playing_on: true, ...cfg }))}`);
  await wait('window.__ready === true'); await wait('__card.allowedTargets?.length > 0 && !!__card.selectedTarget');
  return { p, ev, wait };
}
// Home Assistant's names become "HA <name>"
const haNames = (t) => t.ev(`for (const [id, s] of Object.entries(__card.hass.states)) if (id.startsWith('media_player.') && !s.attributes.friendly_name.startsWith('HA ')) window.__setAttrs(id, { friendly_name: 'HA ' + s.attributes.friendly_name })`);
async function openSpeakers(t) {
  await t.ev(`__card.shadowRoot.querySelector('.tab[data-tab="speakers"]').click()`);
  await t.wait(`${SPK}.store?.loaded && !!${SR}.querySelector('[data-room] .where')`); await sleep(400);
}
async function pick(t, name) {
  await t.ev(`(() => { const t = __card.allowedTargets.find((x) => x.name === ${J(name)}); __card.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: t.id } })); })()`);
  await t.wait(`__card.allowedTargets.find((x) => x.id === __card.selectedTarget)?.name === ${J(name)}`); await sleep(500);
}
const lines = (t) => t.ev(`(() => { const r = ${SR}; return { banner: r.querySelector('.banner')?.textContent.trim() ?? '', where: Object.fromEntries([...r.querySelectorAll('[data-room]')].map((x) => [x.dataset.room, x.querySelector('.where')?.textContent.trim()])), title: Object.fromEntries([...r.querySelectorAll('[data-room]')].map((x) => [x.dataset.room, x.querySelector('.vn b')?.textContent.trim()])) }; })()`);

// ---------------- bug 1: Music Assistant names in the banner and the In / Leads lines ----------------
{
  const t = await page('ma=rooms', { rooms: NAMED });
  await haNames(t); await openSpeakers(t);
  const W = (e) => `media_player.${e}`;
  for (const pill of ['Test Group', 'Guest Room', 'Master Bedroom']) {
    await pick(t, pill);
    const l = await lines(t);
    check(`N1 ${pill} pill: the In and Leads lines carry no Home Assistant name`, !Object.values(l.where).some((w) => /\bHA\b/.test(w ?? '')), J(l.where));
    check(`N2 ${pill} pill: Office leads Test Group with Music Assistant's name and the title`, l.where[W('office')] === 'Leads Test Group · So What', J(l.where));
    check(`N3 ${pill} pill: Master Bedroom leads Master Bedroom; Garage is in it`, /^Leads Master Bedroom · /.test(l.where[W('master_bedroom')]) && l.where[W('garage')] === 'In Master Bedroom', J(l.where));
  }
  await pick(t, 'Test Group');
  const l = await lines(t);
  check('N4 Test Group pill: Living Room and Kitchen read "In Test Group"', l.where[W('living_room')] === 'In Test Group' && l.where[W('kitchen')] === 'In Test Group', J(l.where));
  await t.p.close();
}
{
  // rooms with no name of their own in the card config: the lines still use Music Assistant's names
  const t = await page('ma=rooms', { rooms: PLAIN });
  await haNames(t); await openSpeakers(t);
  await pick(t, 'Master Bedroom');
  const l = await lines(t);
  check('N5 rooms without a config name: In / Leads lines use Music Assistant\'s names, not Home Assistant\'s',
    l.where['media_player.office'] === 'Leads Test Group · So What' && /^Leads Master Bedroom · /.test(l.where['media_player.master_bedroom'])
    && l.where['media_player.garage'] === 'In Master Bedroom' && !Object.values(l.where).some((w) => /\bHA\b/.test(w ?? '')), J(l.where));
  check('N8 rooms without a config name: row titles use Music Assistant\'s names, not Home Assistant\'s',
    l.title['media_player.office'] === 'Office' && l.title['media_player.master_bedroom'] === 'Master Bedroom'
    && l.title['media_player.living_room'] === 'Living Room Speaker' && l.title['media_player.kitchen'] === 'Kitchen Speaker'
    && l.title['media_player.garage'] === 'Garage Speaker' && l.title['media_player.guest_room'] === 'Guest Room'
    && !Object.values(l.title).some((n) => /\bHA\b/.test(n ?? '')), J(l.title));
  await t.p.close();
}
{
  // a room's own name in the card config is kept on the row, even when it differs from Music Assistant's name
  const t = await page('ma=rooms', { rooms: NAMED });
  await haNames(t); await openSpeakers(t);
  await pick(t, 'Master Bedroom');
  const l = await lines(t);
  check('N9 a room\'s own configured name is kept on the row title',
    l.title['media_player.office'] === 'Office' && l.title['media_player.living_room'] === 'Living Room'
    && l.title['media_player.kitchen'] === 'Kitchen' && l.title['media_player.garage'] === 'Garage'
    && l.title['media_player.master_bedroom'] === 'Master Bedroom' && l.title['media_player.guest_room'] === 'Guest Room'
    && !Object.values(l.title).some((n) => /\bHA\b/.test(n ?? '')), J(l.title));
  await t.p.close();
}
{
  // a banner (an idle group) and a single speaker's "In <speaker>"
  const t = await page('ma=many', { rooms: NAMED });
  await haNames(t); await openSpeakers(t);
  await pick(t, 'Outdoor');
  const b = (await lines(t)).banner;
  check('N6 banner on an idle group names it as Music Assistant does', /^Outdoor is not playing\./.test(b) && !/\bHA\b/.test(b), b);
  await t.ev(`window.__ma.sync('mock_solo_zone_a', ['wiim_mock_garage'])`);
  await pick(t, 'Zone A');
  await t.wait(`${SR}.querySelector('[data-room="media_player.garage"] .where')?.textContent.startsWith('In ')`, 4000); await sleep(300);
  const l = await lines(t);
  check('N7 a speaker synced to a single speaker reads "In Zone A" (Music Assistant\'s name, not "HA Zone A (HA)")', l.where['media_player.garage'] === 'In Zone A' && !/\bHA\b/.test(l.banner), J(l));
  await t.p.close();
}

// ---------------- bug 2: no "Saved speaker ... not found" message ----------------
{
  const t = await page(`spk=dyn&target=media_player.old_group`, { targets: [] });
  await t.wait(`!!__card.shadowRoot.querySelector('.pill .pn')`, 4000);
  await sleep(1500);
  const s = await t.ev(`({ ls: localStorage.getItem('jukebox-card:target:v1'), ent: __card._config.entity, pn: __card.shadowRoot.querySelector('.pill .pn')?.textContent,
    head: __card.shadowRoot.querySelector('header')?.textContent.replace(/\\s+/g, ' ') ?? '', all: __card.shadowRoot.textContent })`);
  check('M1 a saved speaker that is gone: forgotten, back on Test Group', s.ls === null && s.ent === 'media_player.test_group' && s.pn === 'Test Group', J({ ls: s.ls, ent: s.ent, pn: s.pn }));
  check('M2 ...and no "Saved speaker ... not found. Using ..." message anywhere on the card', !/Saved speaker|not found|Using /i.test(s.all) && !/old group/i.test(s.head), s.head);
  await t.p.close();
}

// ---------------- "Start <name>?" uses Music Assistant's name ----------------
{
  // hijack: start Outdoor while Test Group plays (same setup as speakers.e2e H1). Home Assistant's name is "HA Outdoor".
  const t = await page('spk=dyn&target=media_player.outdoor', { rooms: NAMED });
  await haNames(t);
  await t.wait(`__card._config?.entity === 'media_player.outdoor' && __card.speakers?.live?.ready`, 8000);
  await t.ev(`__card.shadowRoot.querySelector('jb-now')?.shadowRoot?.querySelector('.pp')?.click()`);
  const opened = await t.wait(`${SR}.querySelector('.sp-ask, .st.ask')`, 6000);
  const text = await t.ev(`${SR}.querySelector('.sp-ask, .st.ask')?.textContent.replace(/\s+/g, ' ').trim() ?? ''`);
  check('S1 "Start Outdoor?" uses Music Assistant\'s name, not Home Assistant\'s "HA Outdoor"',
    opened && /^Start Outdoor\?/.test(text) && !/\bHA\b/.test(text), text);
  await t.p.close();
}

// ---------------- after the live list is in, a missing visible list still uses Music Assistant's name ----------------
{
  // Every other player Music Assistant shows is hidden. The configured Player (Test Group) is not hidden, but is busy
  // (active_group), so it is no longer on allowedTargets. Busy is not gone (jad26): the card stays on the configured
  // player, but _targetName used to be dropped and the HA friendly_name appeared on Now Playing, the toast source, the
  // header pill and the Speakers master volume row. (A hidden Player, even a busy one, reads Not Available: P4 below.)
  const t = await page('ma=rooms', { rooms: NAMED });
  await haNames(t);
  await t.wait(`__card.speakers?.live?.ready === true && (__card.allowedTargets?.length ?? 0) > 0`);
  const ids = await t.ev(`__card.allowedTargets.map((x) => x.id)`);
  const evId = await t.ev(`__card.allowedTargets.find((x) => x.entity === __card._config.entity)?.id`);
  await t.ev(`(${JSON.stringify(ids)}).forEach((id) => window.__live.push(id, id === ${JSON.stringify(evId)} ? { hide_in_ui: false, active_group: 'mock_busy_group' } : { hide_in_ui: true }))`);
  await t.wait(`__card.allowedTargets?.length === 0 && __card.speakers?.live?.ready === true`, 6000);
  await sleep(500);
  await t.ev(`__card.shadowRoot.querySelector('.tab[data-tab="speakers"]')?.click()`);
  await t.wait(`!!${SR}?.querySelector('.vr.main .vn')`, 4000).catch(() => {});
  await sleep(400);
  const s = await t.ev(`(() => {
    const c = __card, sr = c.shadowRoot, now = sr.querySelector('jb-now'), spk = sr.querySelector('jb-speakers');
    const eid = c._config?.entity, tn = c._config?._targetName;
    const ha = c.hass?.states[eid]?.attributes?.friendly_name;
    const toast = 'Playing Song on ' + (tn || ha || '');
    return {
      warning: sr.querySelector('hui-warning')?.textContent?.trim() || '',
      tn: tn ?? null,
      where: (now?.shadowRoot?.querySelector('.where')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
      nowVol: (now?.shadowRoot?.querySelector('.vr.main .vn')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
      pill: (sr.querySelector('.pill .pn, .pill.status .pn')?.textContent ?? '').trim(),
      main: (spk?.shadowRoot?.querySelector('.vr.main .vn')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
      toast,
    };
  })()`);
  check('P1 after the list is in, a busy-but-not-hidden player keeps Music Assistant\'s name on _targetName (the play toast source)',
    s.tn === 'Test Group' && !/\bHA\b/.test(s.toast) && s.toast === 'Playing Song on Test Group' && !s.warning, J(s));
  check('P2 Now Playing\'s "Playing on / Paused on / Ready on" line uses that Music Assistant name, not Home Assistant\'s',
    /^(Playing on|Paused on|Ready on) Test Group$/.test(s.where) && !/\bHA\b/.test(s.where), J(s.where));
  check('P3 the header pill and both master volume rows use Music Assistant\'s name, not Home Assistant\'s',
    s.pill === 'Test Group' && s.nowVol === 'Test Group' && s.main === 'Test Group' && !/\bHA\b/.test([s.pill, s.nowVol, s.main].join(' ')), J(s));
  await t.p.close();
}
{
  // jad26: Groups empty and the configured Player itself hidden in Music Assistant (hidden always, even if it were busy): Not Available, no Home Assistant name
  const t = await page('ma=rooms', { rooms: NAMED });
  await haNames(t);
  await t.wait(`__card.speakers?.live?.ready === true && (__card.allowedTargets?.length ?? 0) > 0`);
  const ids = await t.ev(`__card.allowedTargets.map((x) => x.id)`);
  await t.ev(`(${JSON.stringify(ids)}).forEach((id) => window.__live.push(id, { hide_in_ui: true }))`);
  await t.wait(`__card.allowedTargets?.length === 0 && __card.speakers?.live?.ready === true`, 6000);
  await sleep(500);
  const s = await t.ev(`(() => { const sr = __card.shadowRoot; return { warning: sr.querySelector('hui-warning')?.textContent?.trim() || '', all: (sr.textContent ?? '').replace(/\\s+/g, ' ').trim(), pill: !!sr.querySelector('.pill') }; })()`);
  check('P4 the configured Player hidden in Music Assistant (Groups empty): Not Available, no pills, no Home Assistant name',
    s.warning === 'Not Available' && s.all === 'Not Available' && !s.pill && !/\bHA\b/.test(s.all), J(s));
  await t.p.close();
}

await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
