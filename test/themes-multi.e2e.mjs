// Screens for more than one player and queue (SOW 30 Nov 2026, Themes part): the Play on row and list in the library
// item pop-up, and the row of player pills in the header. Mock only (ma=many: five players playing or paused at once).
// 1024x600 only, touch, mouse and keyboard; Chromium and WebKit (WebKit through Playwright: PW_DIR, default /tmp/pw;
// without it the WebKit run is reported as skipped). Every id is a placeholder; no rule names a player.
// Usage: node test/themes-multi.e2e.mjs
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

// ---- engines: Chromium (puppeteer-core, like every other test) and WebKit (Playwright) ----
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
const names = (p, k) => ev(p, `(__card.${k} ?? []).map((t) => t.name)`);

async function open(eng, q = '') {
  const p = await eng.page(`?fresh=1&latency=20&kiosk=1&legacy=0${q.includes('&tab=') ? '' : '&tab=now'}&ma=many${q}`);
  await wait(p, 'window.__ready === true', 8000);
  await wait(p, `__card.allowedTargets?.length > 0`, 6000);
  return p;
}

const ctr = (p, e) => ev(p, `(() => { const el = ${e}; if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()`);
const plays = (p) => ev(p, `(window.__calls || []).filter((c) => c.domain === 'music_assistant' && c.service === 'play_media').length`);
const HS = `__card.shadowRoot.querySelector('jb-hold-sheet')`, SH = `${HS}.shadowRoot.querySelector('.sh')`;
const SV = `__card.shadowRoot.querySelector('jb-search').shadowRoot`;
const ROWS = encodeURIComponent(JSON.stringify({ library_view: 'rows' }));
/** the pop-up as shown: what comes after the item header, in order, and the Play on list */
const sheet = (p) => ev(p, `(() => { const s = ${SH}; if (!s) return null; const kids = [...s.children].filter((x) => !x.classList.contains('hd'));
  const po = s.querySelector('.po'), list = s.querySelector('.its.list'), cancel = s.querySelector('.it.cancel'), sr = s.getBoundingClientRect(), cr = cancel?.getBoundingClientRect();
  return { order: kids.map((x) => x.classList.contains('po') ? 'playon' : x.classList.contains('its') ? (x.classList.contains('list') ? 'list' : 'choices') : x.classList.contains('cancel') ? 'cancel' : x.className),
    po: po ? { text: po.innerText.replace(/\\s+/g, ' ').trim(), icon: !!po.querySelector('svg.i'), h: po.getBoundingClientRect().height, exp: po.getAttribute('aria-expanded') } : null,
    list: list ? [...list.querySelectorAll('.it')].map((b) => b.textContent.trim() + (b.getAttribute('aria-checked') === 'true' ? ' ✓' : '')) : null,
    minH: Math.min(...[...s.querySelectorAll('button')].map((b) => b.getBoundingClientRect().height)),
    cancel: !!cancel && cancel.textContent.trim() === 'Cancel', cancelShown: !!cr && cr.top >= sr.top - 1 && cr.bottom <= sr.bottom + 1,
    closeX: [...s.querySelectorAll('button')].filter((b) => b !== cancel && (b.dataset.action === 'close' || /^close$/i.test(b.getAttribute('aria-label') ?? ''))).length,
    noScroll: s.scrollHeight <= s.clientHeight + 1, maxH: getComputedStyle(s).maxHeight }; })()`);
/** tap or click the middle of a box from ctr(); nothing when it isn't there (so a missing control fails its check, not the run) */
async function press(p, r, how) { if (!r) return; if (how === 'touch') await p.touchscreen.tap(r.x, r.y); else await p.mouse.click(r.x, r.y); }
async function libSheet(p, how) {
  const BR = `${SV}.querySelector('jb-browse').shadowRoot`;
  const tr = await ctr(p, `[...${SV}.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Tracks')`);
  await p.mouse.click(tr.x, tr.y);
  await wait(p, `${BR}.querySelectorAll('.list .row[data-type="track"]').length > 0`, 8000);
  const r = await ctr(p, `${BR}.querySelector('.list .row[data-type="track"] .rt')`);
  if (how === 'touch') await p.touchscreen.tap(r.x, r.y);
  else if (how === 'hold') { await p.mouse.move(r.x, r.y); await p.mouse.down(); await sleep(650); await p.mouse.up(); }
  else await p.mouse.click(r.x, r.y);
  await wait(p, `!!${SH}?.querySelector('.po')`, 4000);
  await sleep(300);
}

async function run(eng) {
  const T = (n) => `${eng.name}: ${n}`;
  // ---------------- Play on in the library item pop-up ----------------
  for (const how of ['touch', 'mouse', 'hold']) {
    const p = await open(eng, `&tab=browse&cfg=${ROWS}`);
    await wait(p, `!!__card.selectedTarget`);
    await libSheet(p, how);
    const selName = await ev(p, `__card.allowedTargets.find((t) => t.id === __card.selectedTarget)?.name`);
    let s = await sheet(p);
    check(T(`PO1 (${how}) the library item pop-up's top choice is Play on: speaker icon, "Play on:", the selected player's Music Assistant name, a way into the list`),
      !!s && s.order[0] === 'playon' && s.po.icon && s.po.text === `Play on: ${selName}` && s.po.exp === 'false' && !/\(HA\)/.test(s.po.text), J(s));
    check(T(`PO2 (${how}) Play on and the item's 6 choices (7 rows) plus Cancel fit in the shared pop-up without scrolling, every button at least 48px`), !!s?.po && s.noScroll && s.minH >= 48 && s.cancel, J(s));
    if (how !== 'touch') { await p.close(); continue; }
    const po = await ctr(p, `${SH}.querySelector('.po')`);
    await press(p, po, 'touch'); await sleep(300);
    s = await sheet(p);
    const all = await names(p, 'allowedTargets');
    check(T('PO3 a tap on Play on opens the list inside the same pop-up: every player on the card\'s list by name, a check on the selected one, Cancel stays, no close X'),
      J(s.order) === J(['playon', 'list', 'cancel']) && J(s.list) === J(all.map((n) => n + (n === selName ? ' ✓' : ''))) && s.cancel && s.closeX === 0 && s.po.exp === 'true', J(s));
    check(T('PO4 the list keeps the shared maximum height and Cancel stays in view'), !!s?.list && s.cancelShown && s.minH >= 48, J(s));
    await ev(p, `window.__calls = []`);
    const pick = all.find((n) => n !== selName);
    const pr = await ctr(p, `[...${SH}.querySelectorAll('.its.list .it')].find((b) => b.textContent.trim() === ${J(pick)})`);
    await press(p, pr, 'touch'); await sleep(400);
    s = await sheet(p);
    check(T('PO5 picking a player selects it, the pop-up and the list stay open, the check follows the pick, nothing plays'),
      !!s && J(s.order) === J(['playon', 'list', 'cancel']) && J(s.list) === J(all.map((n) => n + (n === pick ? ' ✓' : ''))) && s.po.text === `Play on: ${pick}`
        && (await ev(p, `__card.allowedTargets.find((t) => t.id === __card.selectedTarget)?.name`)) === pick && (await plays(p)) === 0, J(s));
    const po2 = await ctr(p, `${SH}.querySelector('.po')`);
    await press(p, po2, 'mouse'); await sleep(300);
    s = await sheet(p);
    check(T('PO6 a click on Play on again goes back to the choices'), !!s && s.order[0] === 'playon' && s.order[1] === 'choices' && s.po.exp === 'false', J(s));
    await press(p, await ctr(p, `${SH}.querySelector('.po')`), 'mouse'); await sleep(300);
    const listUp = !!(await sheet(p))?.list;
    await p.keyboard.press('Escape'); await sleep(250);
    check(T('PO7 the keyboard closes the pop-up from the Play on list (Escape)'), listUp && !(await ev(p, `!!${HS}.state`)));
    await libSheet(p, 'mouse');
    await press(p, await ctr(p, `${SH}.querySelector('.po')`), 'mouse'); await sleep(300);
    const listUp2 = !!(await sheet(p))?.list;
    await press(p, await ctr(p, `${SH}.querySelector('.it.cancel')`), 'mouse'); await sleep(250);
    check(T('PO8 Cancel under the Play on list closes the pop-up'), listUp2 && !(await ev(p, `!!${HS}.state`)));
    await p.close();
  }
  // @@PILLS@@
}

for (const make of [chromium, ...(webkit ? [wk] : [])]) {
  const eng = await make();
  try { await run(eng); } finally { await eng.close(); }
}
if (!webkit) console.log(`NOTE  WebKit skipped: Playwright not found in ${PW_DIR} (set PW_DIR)`);
console.log(`\n${total - failures}/${total} themes multi-player checks passed`);
process.exit(failures ? 1 : 0);
