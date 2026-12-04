// The selected top-row pill no longer shows the words "Playing on:" (Randy, 1 Dec 2026:
// "The 'Playing On' in the top row pill is unnecessary and uses valuable real estate. It can be removed.").
// The name and the speaker count stay; "Paused on:" and "Speakers:" still show when that is the state.
// Default card setup (legacy=0, no custom options). Mock only. 1024x600; Chromium and WebKit.
// Usage: node test/pill-playing-on.e2e.mjs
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
const PILL = `__card.shadowRoot.querySelector('.pills .pill.sel, .top > .pill')`;
const pillInfo = (p) => ev(p, `(() => { const b = ${PILL}; if (!b) return null; const t = b.innerText.replace(/\\s+/g, ' ').trim();
  return { text: t, pre: b.querySelector('.pl')?.textContent.trim() ?? '', hasPl: !!b.querySelector('.pl'),
    name: b.querySelector('.pn')?.textContent.trim() ?? '', aria: b.getAttribute('aria-label') ?? '',
    h: b.getBoundingClientRect().height, w: b.getBoundingClientRect().width }; })()`);

async function run(eng) {
  const T = (n) => `${eng.name}: ${n}`;
  const p = await eng.page('?fresh=1&latency=20&kiosk=1&legacy=0&admin=1');
  await wait(p, 'window.__ready === true', 8000);
  await wait(p, `__card.speakers?.loaded && !!__card.selectedTarget && !!__card.shadowRoot.querySelector('.pills .pill.sel')`, 8000);
  await sleep(200);
  const a = await pillInfo(p);
  check(T('P1 the selected playing pill keeps the name and the speaker count, and does not say "Playing on:"'),
    !!a && a.name === 'Test Group' && /Test Group · 3 speakers/.test(a.text) && !/Playing on/i.test(a.text) && !a.hasPl && a.pre === '', J(a));
  check(T('P2 its name for assistive tech also drops "Playing on:" and still says the player is selected'),
    !!a && a.aria === 'Test Group, selected', J(a));
  check(T('P3 the pill stays a 48px touch target'), !!a && a.h >= 48 && a.w >= 48, J(a));

  // Pause: the "Paused on:" label is not "Playing on:" and stays (only Playing on: was removed)
  await ev(p, `window.__ma.force('syncgroup_test_group', 'paused')`);
  await wait(p, `${PILL}?.querySelector('.pl')?.textContent.trim() === 'Paused on:'`, 4000);
  const b = await pillInfo(p);
  check(T('P4 when paused the pill still reads "Paused on:" in front of the name'),
    !!b && b.hasPl && b.pre === 'Paused on:' && /Paused on:/.test(b.text) && /Test Group/.test(b.text), J(b));
  await p.close();
}

for (const make of [chromium, ...(webkit ? [wk] : [])]) {
  const eng = await make();
  try { await run(eng); } finally { await eng.close(); }
}
if (!webkit) console.log(`NOTE  WebKit skipped: Playwright not found in ${PW_DIR} (set PW_DIR)`);
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
