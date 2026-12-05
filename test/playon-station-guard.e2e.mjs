// Play on a station: the start guard and the station Replace / Cancel question (its confirm button reads Play) read the player the pick switched to.
// Plays go to the selected player; after Play on (Play now) switches players, the question asks about THAT player's queue (asked
// when it has songs, not asked when it has none) and the play goes to it. Cancel plays nothing. Mock only (ma=many: seven players,
// each on its own queue: Test Group 15 songs, Indoor 3, Zone A 2, Outdoor none). 1024x600 only, touch; Chromium and WebKit
// (WebKit through Playwright: PW_DIR, default /tmp/pw; without it the WebKit run is reported as skipped).
// Usage: node test/playon-station-guard.e2e.mjs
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
const ctr = (p, e) => ev(p, `(() => { let el; try { el = ${e}; } catch { el = null; } if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
async function tap(p, e) { const r = await ctr(p, e); if (!r) return false; if (TOUCH) await p.touchscreen.tap(r.x, r.y); else await p.mouse.click(r.x, r.y); return true; }
let TOUCH = true; // touch on Chromium; WebKit's synthesized touch does not reach the pop-up rows, so it clicks
const HS = `__card.shadowRoot.querySelector('jb-hold-sheet')`, HR = `${HS}.shadowRoot`, SH = `${HR}.querySelector('.sh')`;
const BR = `__card.shadowRoot.querySelector('jb-browse').shadowRoot`;
const SC = `__card.shadowRoot.querySelector('jb-station-confirm').shadowRoot`;   // the station question
const SP = `__card.shadowRoot.querySelector('jb-speakers').shadowRoot`;           // the start guard ("Start <player>?")
const station = `${SC}.querySelector('.confirm')`, start = `${SP}.querySelector('.confirm')`;
const btn = (root, action) => `${root}.querySelector('.confirm [data-action="${action}"]')`;
const plays = (p) => ev(p, `(window.__calls || []).filter((c) => c.domain === 'music_assistant' && c.service === 'play_media').map((c) => [c.data.enqueue, c.target?.entity_id ?? c.data.entity_id, c.data.media_id])`);
const selName = (p) => ev(p, `__card.allowedTargets.find((t) => t.id === __card.selectedTarget)?.name`);
const qLen = (p) => ev(p, `__card.queue.snap.items.length`);
const dialogs = (p) => ev(p, `({ station: !!${station}, start: ${start}?.querySelector('#cf-q, .cf-h, h2, h3')?.textContent.trim() ?? (${start} ? ${start}.textContent.trim().slice(0, 40) : null) })`);

/** a station pressed in Browse > Radio, Play on <name>, Play now. Resolves with the dialogs showing once it settles. */
async function playOnStation(eng, startQ, name) {
  const p = await eng.page(`?fresh=1&latency=20&kiosk=1&legacy=0&ma=many&layout=separate&tab=browse&lhome=0&radio=lib${startQ}`);
  await wait(p, 'window.__ready === true', 8000);
  await wait(p, `__card.allowedTargets?.length > 0 && !!__card.selectedTarget`, 6000);
  await ev(p, `${BR}.querySelector('[data-cat="radio"]')?.click()`);
  await wait(p, `!!${BR}.querySelector('.tile[data-type="radio"]')`, 5000);
  await wait(p, `__card.queue.snap.at > 0 && !__card.queue.snap.loading`, 6000);
  await sleep(500);
  const from = { name: await selName(p), queue: await qLen(p) };
  await tap(p, `${BR}.querySelector('.tile[data-type="radio"]')`);
  await wait(p, `!!${SH}?.querySelector('.po')`, 4000); await sleep(300);
  await tap(p, `${SH}.querySelector('.po')`); await sleep(300);
  await tap(p, `[...${SH}.querySelectorAll('.its.list .it')].find((b) => b.textContent.trim() === ${J(name)})`); await sleep(300);
  await ev(p, 'window.__calls = []');
  await tap(p, `${HR}.querySelector('.confirm [data-action="confirm"]')`);
  await wait(p, `!!${station} || !!${start}`, 4000); await sleep(500);
  return { p, from };
}
/** a station pressed with no Play on (the selected player stays) */
async function playHere(eng, startQ) {
  const p = await eng.page(`?fresh=1&latency=20&kiosk=1&legacy=0&ma=many&layout=separate&tab=browse&lhome=0&radio=lib${startQ}`);
  await wait(p, 'window.__ready === true', 8000);
  await wait(p, `__card.allowedTargets?.length > 0 && !!__card.selectedTarget`, 6000);
  await ev(p, `${BR}.querySelector('[data-cat="radio"]')?.click()`);
  await wait(p, `!!${BR}.querySelector('.tile[data-type="radio"]')`, 5000);
  await wait(p, `__card.queue.snap.at > 0 && !__card.queue.snap.loading`, 6000);
  await sleep(500);
  await tap(p, `${BR}.querySelector('.tile[data-type="radio"]')`);
  await wait(p, `!!${SH}?.querySelector('.it[data-action="replace"], .it')`, 4000); await sleep(300);
  await ev(p, 'window.__calls = []');
  await tap(p, `[...${SH}.querySelectorAll('.it')].find((b) => /Play now/i.test(b.textContent))`);
  await wait(p, `!!${station} || !!${start} || (window.__calls || []).length > 0`, 4000); await sleep(500);
  return p;
}
const isStation = (m) => typeof m?.[2] === 'string' && /radio/i.test(m[2]);

async function run(eng) {
  const T = (n) => `${eng.name}: ${n}`; TOUCH = eng.name === 'Chromium';
  // A: Test Group (15 songs) -> Play on Outdoor (no songs): nothing to replace, so no station question; the start guard asks as it does today
  {
    const { p, from } = await playOnStation(eng, '', 'Outdoor');
    const d = await dialogs(p);
    check(T('A1 from a player with songs, Play on a player with none: the station question is not asked (the new player\'s queue is empty)'),
      from.name === 'Test Group' && from.queue > 0 && (await selName(p)) === 'Outdoor' && d.station === false, J({ from, d }));
    check(T('A2 the start guard still asks about the new player and nothing plays before it is answered'), /Start Outdoor/.test(d.start ?? '') && (await plays(p)).length === 0, J({ d, calls: await plays(p) }));
    await tap(p, btn(SP, 'confirm')); await sleep(800);
    const pl = await plays(p);
    check(T('A3 Start plays the station once, replacing, on the new player'), pl.length === 1 && pl[0][0] === 'replace' && pl[0][1] === 'media_player.outdoor' && isStation(pl[0]), J(pl));
    await p.close();
  }
  // B: Test Group (15 songs) -> Play on Indoor (3 songs): the question asks; Cancel plays nothing, Play plays on Indoor
  for (const answer of ['Cancel', 'Play']) {
    const { p, from } = await playOnStation(eng, '', 'Indoor');
    const d = await dialogs(p);
    check(T(`B1 (${answer}) from songs, Play on a player with songs: the station question is asked`), from.name === 'Test Group' && (await selName(p)) === 'Indoor' && d.station === true, J({ from, d }));
    check(T(`B2 (${answer}) nothing plays until it is answered`), (await plays(p)).length === 0, J(await plays(p)));
    await tap(p, btn(SC, answer === 'Cancel' ? 'cancel' : 'confirm')); await sleep(800);
    const pl = await plays(p);
    if (answer === 'Cancel') check(T('B3 (Cancel) nothing is sent anywhere; the pick keeps Indoor selected'), pl.length === 0 && (await selName(p)) === 'Indoor', J({ pl, sel: await selName(p) }));
    else check(T('B3 (Play) the station is sent once, replacing, to Indoor (the new player)'), pl.length === 1 && pl[0][0] === 'replace' && pl[0][1] === 'media_player.indoor' && isStation(pl[0]), J(pl));
    await p.close();
  }
  // C: Outdoor (no songs) -> Play on Indoor (3 songs): the old player's queue was empty, the new one's is not: the question is asked
  {
    const { p, from } = await playOnStation(eng, '&target=media_player.outdoor', 'Indoor');
    const d = await dialogs(p);
    check(T('C1 from a player with no songs, Play on a player with songs: the station question is asked (not skipped on the old player\'s empty queue)'),
      from.name === 'Outdoor' && from.queue === 0 && (await selName(p)) === 'Indoor' && d.station === true, J({ from, d }));
    await tap(p, btn(SC, 'confirm')); await sleep(800);
    const pl = await plays(p);
    check(T('C2 Play sends the station once, replacing, to Indoor'), pl.length === 1 && pl[0][0] === 'replace' && pl[0][1] === 'media_player.indoor' && isStation(pl[0]), J(pl));
    await p.close();
  }
  // D: Test Group -> Play on Zone A (2 songs): the same, a second player with songs
  {
    const { p } = await playOnStation(eng, '', 'Zone A');
    const d = await dialogs(p);
    await tap(p, btn(SC, 'confirm')); await sleep(800);
    const pl = await plays(p);
    check(T('D1 Play on another player with songs: asked, and Play goes to that player'), d.station === true && pl.length === 1 && pl[0][1] === 'media_player.zone_a', J({ d, pl }));
    await p.close();
  }
  // E: no Play on: the selected player's queue decides, as before (Test Group has songs: asked; Play plays on Test Group)
  {
    const p = await playHere(eng, '');
    const d = await dialogs(p);
    await tap(p, btn(SC, 'confirm'));
    // Test Group is idle in the mock, so the start guard asks next, as it does today
    await wait(p, `!!${start}`, 3000); const d2 = await dialogs(p); await tap(p, btn(SP, 'confirm')); await sleep(800);
    const pl = await plays(p);
    check(T('E1 without Play on the question and the play use the selected player as before (question, then the start guard, then play)'), d.station === true && /Start Test Group/.test(d2.start ?? '') && pl.length === 1 && pl[0][1] === 'media_player.test_group', J({ d, d2, pl }));
    await p.close();
  }
}

for (const make of [chromium, ...(webkit ? [wk] : [])]) {
  const eng = await make();
  try { await run(eng); } finally { await eng.close(); }
}
if (!webkit) console.log(`NOTE  WebKit skipped: Playwright not found in ${PW_DIR} (set PW_DIR)`);
console.log(`\n${total - failures}/${total} playon-station-guard checks passed`);
process.exit(failures ? 1 : 0);
