// Display names (Randy, 1 Dec 2026, dev 1.2.1-dev.1: "We should only use the entity name of the entity that we're using."):
//  - A speaker that is gone leaves no "Saved speaker ... not found. Using ..." message on screen (jukebox-card.ts dropLostTarget).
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
const RANDY = ['living_room', 'kitchen', 'garage', 'office', 'master_bedroom', 'guest_room'];
const NAMED = [['Living Room', 'living_room'], ['Kitchen', 'kitchen'], ['Garage', 'garage'], ['Office', 'office'], ['Master Bedroom', 'master_bedroom'], ['Guest Room', 'guest_room']].map(([name, e]) => ({ name, entity: 'media_player.' + e }));
const PLAIN = RANDY.map((e) => 'media_player.' + e);

async function page(qs, cfg) {
  const p = await browser.newPage(); await hermetic(p); await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1 });
  const ev = (s) => p.evaluate(s);
  const wait = async (s, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(s).catch(() => false)) return true; await sleep(60); } return false; };
  await p.goto(`${BASE}?fresh=1&latency=20&kiosk=1&legacy=0&admin=1&tab=now&${qs}&cfg=${encodeURIComponent(J(cfg))}`);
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
const lines = (t) => t.ev(`(() => { const r = ${SR}; return { banner: r.querySelector('.banner')?.textContent.trim() ?? '', where: Object.fromEntries([...r.querySelectorAll('[data-room]')].map((x) => [x.dataset.room, x.querySelector('.where')?.textContent.trim()])) }; })()`);

// ---------------- bug 2: no "Saved speaker ... not found" message ----------------
{
  const t = await page(`spk=dyn&target=media_player.old_group`, { targets: [] });
  await t.wait(`!!__card.shadowRoot.querySelector('.pill .pn')`, 4000);
  await sleep(1500);
  const s = await t.ev(`({ ls: localStorage.getItem('jukebox-card:target:v1'), ent: __card._config.entity, pn: __card.shadowRoot.querySelector('.pill .pn')?.textContent,
    head: __card.shadowRoot.querySelector('header')?.textContent.replace(/\\s+/g, ' ') ?? '', all: __card.shadowRoot.textContent })`);
  check('M1 a saved speaker that is gone: forgotten, back on Everywhere', s.ls === null && s.ent === 'media_player.everywhere' && s.pn === 'Everywhere', J({ ls: s.ls, ent: s.ent, pn: s.pn }));
  check('M2 ...and no "Saved speaker ... not found. Using ..." message anywhere on the card', !/Saved speaker|not found|Using /i.test(s.all) && !/old group/i.test(s.head), s.head);
  await t.p.close();
}

await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
