// Radio stations replace the queue from every entry point; Play Next / add options hidden.
// Usage: node test/radio-replace.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });

const SV = `__card.shadowRoot.querySelector('jb-search')`;
const BR = `__card.shadowRoot.querySelector('jb-browse')`;
const ST = `__card.shadowRoot.querySelector('jb-station')`;
const QV = `__card.shadowRoot.querySelector('jb-queue').shadowRoot`;
// 0.7.9 #37: the queue has songs, so a station asks first; Replace goes ahead
const SC = `__card.shadowRoot.querySelector('jb-station-confirm').shadowRoot`;
const replace = async (p) => { const asked = await wait(p, `!!${SC}.querySelector('.confirm[data-kind=station]')`, 2000); const none = (await plays(p)).length === 0; await tap(p, `${SC}.querySelector('[data-action=confirm]')`); await sleep(250); return asked && none; };

async function open(query = '', vp = { width: 1280, height: 800 }) {
  const page = await browser.newPage();
  await hermetic(page);
  await page.setViewport({ deviceScaleFactor: 1, ...vp });
  await page.goto(`${BASE}?layout=separate&fresh=1&latency=30&kiosk=1${query.includes('tab=') ? '' : '&tab=search'}${query}`);
  await page.waitForFunction('window.__ready === true');
  await sleep(150);
  return page;
}
const wait = (page, fn, timeout = 5000) => page.waitForFunction(fn, { timeout, polling: 40 }).then(() => true, () => false);
const ev = (page, expr) => page.evaluate((e) => eval(e), expr);
async function tap(page, expr) {
  const r = await page.evaluate((expr) => { const el = eval(expr); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, hold: el.matches('.ra-b.hold') }; }, expr);
  if (!r || !r.w) throw new Error('no element: ' + expr);
  // 0.7.10: search / artist Albums row buttons fire on a 500 ms press-and-hold
  if (r.hold) { await page.mouse.move(r.x, r.y); await page.mouse.down(); await sleep(650); await page.mouse.up(); await sleep(60); return; }
  await page.mouse.click(r.x, r.y); await sleep(60);
}
const plays = (p) => ev(p, `window.__calls.filter((c) => c.domain === 'music_assistant' && c.service === 'play_media').map((c) => c.data)`);
const clearPlays = (p) => ev(p, `window.__calls = window.__calls.filter((c) => !(c.domain === 'music_assistant' && c.service === 'play_media'))`);

// ---- Search radio row ----
{
  const p = await open('&tab=search&radio=1&stations=fake');
  await ev(p, `${SV}.setQuery('mockingbird')`);
  await wait(p, `[...${SV}.shadowRoot.querySelectorAll('.row')].some((r) => r.dataset.group === 'radio')`);
  await sleep(150);
  const st = await ev(p, `[...${SV}.shadowRoot.querySelectorAll('.row')].find((r) => r.dataset.group === 'radio').dataset.uri`);
  const row = `${SV}.shadowRoot.querySelector('.row[data-uri="${st}"]')`;
  await ev(p, `${row}.scrollIntoView({ block: 'center' })`); await sleep(80);
  const acts = await ev(p, `[...${row}.querySelectorAll('.ra-b:not(.fav)')].map((b) => b.dataset.act)`);
  check('RR1 search radio row: no inline buttons (#85)', acts.length === 0, J(acts));
  await clearPlays(p);
  // a tap opens the station's pop-up (SOW 30 Nov 2026: the same as a hold); its Open opens the station sheet, whose Play replaces
  await tap(p, `${row}.querySelector('.rt')`);
  await wait(p, `!!__card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot.querySelector('.it[data-action=open]')`); await sleep(150);
  await tap(p, `__card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot.querySelector('.it[data-action=open]')`);
  await wait(p, `!!${ST}?.shadowRoot?.querySelector('[data-action=play]')`);
  await tap(p, `${ST}.shadowRoot.querySelector('[data-action=play]')`); await sleep(250);
  const asked = await replace(p);
  const pl = await plays(p);
  check('RR2 search row → pop-up Open → station sheet Play → asks (queue has songs), Replace → enqueue replace, media_type radio', asked && pl.length === 1 && pl[0].enqueue === 'replace' && pl[0].media_type === 'radio' && pl[0].media_id === st && !('radio_mode' in pl[0]), J(pl));
  // song row still has next
  const songActs = await ev(p, `(() => { const r = [...${SV}.shadowRoot.querySelectorAll('.row')].find((x) => x.dataset.group === 'tracks'); return r ? [...r.querySelectorAll('.ra-b:not(.ra-more)')].map((b) => b.dataset.act) : null; })()`);
  check('RR3 search song row: no inline buttons (#85)', songActs && songActs.length === 0, J(songActs));
  await p.close();
}

// ---- Station sheet Play ----
{
  const p = await open('&tab=browse&lhome=0&radio=lib&stations=fake');
  await wait(p, `${BR}.shadowRoot.querySelector('[data-cat=radio], .cats .fc[data-cat="radio"]')`);
  await ev(p, `(${BR}.shadowRoot.querySelector('.cats .fc[data-cat="radio"], [data-cat=radio]')||{}).click?.()`);
  await wait(p, `${BR}.shadowRoot.querySelectorAll('.grid.radio .tile').length > 0`);
  await sleep(150);
  const tileUri = await ev(p, `${BR}.shadowRoot.querySelector('.grid.radio .tile').dataset.uri`);
  // open sheet via event (same path as tap)
  await ev(p, `(() => { const t = ${BR}.shadowRoot.querySelector('.grid.radio .tile'); const it = { uri: t.dataset.uri, name: t.querySelector('b')?.textContent || 'S', media_type: 'radio' }; ${BR}.dispatchEvent(new CustomEvent('jukebox-station', { detail: { item: it }, bubbles: true, composed: true })); })()`);
  await wait(p, `!!${ST}?.shadowRoot?.querySelector('[data-action=play]')`);
  await clearPlays(p);
  await tap(p, `${ST}.shadowRoot.querySelector('[data-action=play]')`); await sleep(250);
  const asked = await replace(p);
  const pl = await plays(p);
  check('RR4 station sheet Play → asks, Replace → enqueue replace', asked && pl.length === 1 && pl[0].enqueue === 'replace' && pl[0].media_type === 'radio' && pl[0].media_id === tileUri, J(pl));
  await p.close();
}

// ---- Browse long-press menu ----
{
  const p = await open('&tab=browse&lhome=0&radio=lib&stations=fake');
  await wait(p, `${BR}.shadowRoot.querySelector('[data-cat=radio], .cats .fc[data-cat="radio"]')`);
  await ev(p, `(${BR}.shadowRoot.querySelector('.cats .fc[data-cat="radio"], [data-cat=radio]')||{}).click?.()`);
  await wait(p, `${BR}.shadowRoot.querySelectorAll('.grid.radio .tile').length > 0`);
  await sleep(150);
  const box = await ev(p, `(() => { const t = ${BR}.shadowRoot.querySelector('.grid.radio .tile'); const r = t.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2, uri: t.dataset.uri }; })()`);
  await p.mouse.move(box.x, box.y); await p.mouse.down(); await sleep(650); await p.mouse.up(); await sleep(200);
  const menu = await ev(p, `[...__card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot.querySelectorAll('.it')].map((m) => m.dataset.action)`);
  check('RR5 browse radio long-press menu (0.7.10 menu 5): Open + Play now (+cancel), no next/remove', J(menu) === J(['open', 'replace', 'cancel']), J(menu));
  await clearPlays(p);
  await tap(p, `__card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot.querySelector('.it[data-action=replace]')`); await sleep(250);
  const asked = await replace(p);
  const pl = await plays(p);
  check('RR6 browse menu Play Now → asks, Replace → enqueue replace', asked && pl.length === 1 && pl[0].enqueue === 'replace' && pl[0].media_type === 'radio' && pl[0].media_id === box.uri, J(pl));
  await p.close();
}

// ---- Album/playlist unchanged (confirm still for replace) ----
{
  const p = await open('&tab=search&radio=1&stations=fake');
  await ev(p, `${SV}.setQuery('chicago')`);
  await wait(p, `[...${SV}.shadowRoot.querySelectorAll('.row')].some((r) => r.dataset.group === 'playlists')`);
  await sleep(150);
  const prow = await ev(p, `(() => { const r = [...${SV}.shadowRoot.querySelectorAll('.row')].find((x) => x.dataset.group === 'playlists'); return r ? { uri: r.dataset.uri, acts: [...r.querySelectorAll('.ra-b:not(.ra-more)')].map((b) => b.dataset.act) } : null; })()`);
  check('RR7 search playlist row: no inline buttons (#85)', prow && prow.acts.length === 0, J(prow));
  await clearPlays(p);
  const rowSel = `${SV}.shadowRoot.querySelector('.row[data-uri="${prow.uri}"]')`;
  await ev(p, `${rowSel}.scrollIntoView({block:'center'})`); await sleep(80);
  { const r = await ev(p, `(() => { const b = ${rowSel}.querySelector('.rt').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    await p.mouse.move(r.x, r.y); await p.mouse.down(); await sleep(650); await p.mouse.up(); await sleep(250); } // a hold opens the item's pop-up
  await tap(p, `__card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot.querySelector('.it[data-action=next]')`); await sleep(250);
  const pl = await plays(p);
  check('RR8 playlist pop-up Play next still enqueues next', pl.length === 1 && pl[0].enqueue === 'next' && pl[0].media_type === 'playlist', J(pl));
  await p.close();
}

// 0.7.11: RR9 (station rows on the genre page) removed with the genre page.

await browser.close();
console.log(`\nradio-replace.e2e: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
