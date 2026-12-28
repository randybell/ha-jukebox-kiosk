// Speakers / Zones tab: a short question in the top-right status chip (kind ask, next to its action button and Close)
// wraps and shows its whole text, like a long question already does, instead of staying on one line and ending in "…".
// 1024x600, and a 340-wide card. Touch (tap, hold, swipe), mouse and physical keyboard (Esc). Generic speaker names only.
// Usage: node test/speakers-ask-wrap.e2e.mjs (SHOTS=<dir> writes screenshots)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';
import { hooksBuild } from './hooks-build.mjs';
hooksBuild();

const BASE = await devIndex();
const SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0, total = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });

// Generic speaker names only.
const CFG = { rooms: [['living_room', 'Speaker One'], ['kitchen', 'Speaker Two'], ['garage', 'Speaker Three']].map(([k, name]) => ({ name, entity: 'media_player.' + k })) };
const A = 'media_player.living_room', C = 'media_player.garage';
const SPK = "__card.shadowRoot.querySelector('jb-speakers')";
const SR = SPK + '.shadowRoot';
const ev = (p, e) => p.evaluate((e) => eval(e), e);
const rect = (p, e) => p.evaluate((e) => { const el = eval(e); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, e);
const wait = (p, fn, timeout = 6000) => p.waitForFunction(fn, { timeout, polling: 40 }).then(() => true, () => false);

async function open(query) {
  const p = await browser.newPage();
  await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  await p.evaluateOnNewDocument(() => { window.__jbErrorMs = 60000; window.__jbAskMs = 60000; window.__jbUndoMs = 60000; });
  await p.goto(`${BASE}?hooks=1&fresh=1&latency=30&gap=500&tab=now&legacy=0&spk=dyn&admin=1&ma=split&target=media_player.indoor&cfg=${encodeURIComponent(J(CFG))}${query}`);
  await p.waitForFunction('window.__ready === true');
  await sleep(200);
  return p;
}
async function touchTap(p, e) { const r = await rect(p, e); if (!r) throw new Error('nothing to tap: ' + e); await p.touchscreen.tap(r.x, r.y); await sleep(120); }
async function mouseClick(p, e) { const r = await rect(p, e); if (!r) throw new Error('nothing to click: ' + e); await p.mouse.click(r.x, r.y); await sleep(120); }
async function swipeUp(p) {
  const r = await rect(p, SR + ".querySelector('.rooms')");
  const cdp = await p.createCDPSession();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y + 60 }] });
  for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: r.x, y: r.y + 60 - i * 15 }] }); await sleep(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(200);
}
async function openSpeakers(p, how = 'touch') {
  const tab = "__card.shadowRoot.querySelector('.tab[data-tab=\"speakers\"]')";
  if (how === 'mouse') await mouseClick(p, tab); else await touchTap(p, tab);
  await wait(p, `${SPK}.open && ${SPK}.store?.loaded && !!${SR}.querySelector('[data-room]')`);
  await sleep(300);
}
const HS = "__card.shadowRoot.querySelector('jb-hold-sheet')?.shadowRoot";
async function holdAction(p, entity, action, how = 'touch') {
  const row = `${SR}.querySelector('[data-room="${entity}"] .vn')`;
  const r = await rect(p, row);
  if (!r) throw new Error('no row ' + entity);
  let ok;
  if (how === 'mouse') {
    await p.mouse.move(r.x, r.y); await p.mouse.down();
    ok = await wait(p, "__card.shadowRoot.querySelector('jb-hold-sheet')?.open === true", 3000);
    await p.mouse.up();
  } else {
    const cdp = await p.createCDPSession();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y }] });
    ok = await wait(p, "__card.shadowRoot.querySelector('jb-hold-sheet')?.open === true", 3000);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await sleep(150);
  if (!ok) throw new Error('hold sheet did not open for ' + entity);
  const item = `${HS}?.querySelector('.it[data-action=${action}]')`;
  if (how === 'mouse') await mouseClick(p, item); else await touchTap(p, item);
}
async function chipInfo(p) {
  await sleep(300);
  return ev(p, `(() => { const c = ${SR}.querySelector('.st'); if (!c) return null; const t = c.querySelector('.ct');
    const cr = c.getBoundingClientRect(), tr = t.getBoundingClientRect(), card = __card.getBoundingClientRect();
    const cx = c.querySelector('.cx'); const xr = cx?.getBoundingClientRect();
    const node = [...t.childNodes].find((n) => n.nodeType === 3); let outside = 0; const lines = new Set();
    if (node && node.nodeType === 3) { const rg = document.createRange();
      for (let i = 0; i < node.length; i++) { rg.setStart(node, i); rg.setEnd(node, i + 1); const q = rg.getBoundingClientRect();
        if (!q.width && !q.height) continue; lines.add(Math.round(q.top));
        if (q.right > tr.right + 0.5 || q.left < tr.left - 0.5 || q.bottom > tr.bottom + 0.5 || q.top < tr.top - 0.5) outside++; } }
    return { kind: c.dataset.kind, text: t.textContent, wrap: c.classList.contains('wrap'), outside, lines: lines.size,
      cutX: t.scrollWidth > t.clientWidth + 1, cutY: t.scrollHeight > t.clientHeight + 1,
      chip: { l: Math.round(cr.left), t: Math.round(cr.top), r: Math.round(cr.right), b: Math.round(cr.bottom) },
      inCard: cr.left >= card.left - 0.5 && cr.right <= card.right + 0.5 && cr.bottom <= card.bottom + 0.5,
      close: cx ? cx.textContent.trim() : null, closeClear: xr ? xr.left >= tr.right - 0.5 : null,
      btns: [...c.querySelectorAll('button')].map((b) => b.textContent.trim()) }; })()`);
}
const readable = (m) => !!m && m.kind === 'error' && m.outside === 0 && !m.cutX && !m.cutY && m.inCard && m.closeClear !== false;
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };
const dropErr = (p) => wait(p, `/Couldn't drop/.test(${SR}.querySelector('.st .ct')?.textContent ?? '')`, 15000);

async function setWidth(p, w) { await ev(p, `(() => { __card.style.width = '${w}px'; })()`); await sleep(400); }
const askJoin = async (p, how) => { await holdAction(p, C, 'join', how); return wait(p, `!!${SR}.querySelector('.st.ask')`, 3000); };
const Q = 'Speaker Three stops what it is playing.';
// the whole question is visible: every character inside the text box, nothing overflowing, no one-line "…" cut, chip in the card, buttons clear of the text
const full = (m) => !!m && m.kind === 'ask' && m.text === Q && m.outside === 0 && !m.cutX && !m.cutY && m.inCard && m.closeClear === true;
const gone = (p) => wait(p, `!${SR}.querySelector('.st.ask')`, 2000);
// no stray "·": the question chip has no separator element and no "·" anywhere in its text; also reports whether the Undo chip still has its separator
const sepInfo = (p) => ev(p, `(() => { const c = ${SR}.querySelector('.st'); if (!c) return null; return { kind: c.dataset.kind, seps: c.querySelectorAll('.sep').length, dot: c.textContent.includes('·'), text: c.textContent.replace(/\\s+/g, ' ').trim() }; })()`);
const noDot = (s) => !!s && s.kind === 'ask' && s.seps === 0 && !s.dot;

// 1. Touch: hold Speaker Three (playing alone) and Join. The short question (44 characters or fewer) shows in full at 1024x600 and on a 340-wide card.
{
  const p = await open('');
  await openSpeakers(p);
  const asked = await askJoin(p, 'touch');
  const m = await chipInfo(p);
  await shot(p, 'ask-1024');
  check('A1 touch: Join on Speaker Three asks "Speaker Three stops what it is playing." with Add and Close', asked && m?.kind === 'ask' && m.text === Q && m.text.length <= 44 && m.btns.includes('Add') && m.close === 'Close', J(m));
  check('A2 1024x600: the whole short question is visible (no letter cut off, no "…") and the chip stays inside the card', full(m), J(m));
  const s2 = await sepInfo(p);
  check('A2b 1024x600: no stray "·" between the question and the Add button', noDot(s2), J(s2));
  await swipeUp(p);
  const ms = await chipInfo(p);
  check('A3 a swipe on the speaker list leaves the short question fully visible', full(ms), J(ms));
  await setWidth(p, 340);
  const n = await chipInfo(p);
  await shot(p, 'ask-340');
  check('A4 340-wide card: the whole short question is visible (no letter cut off, no "…") and the chip stays inside the card', full(n), J(n));
  const s4 = await sepInfo(p);
  check('A4b 340-wide card: no stray "·" between the question and the Add button', noDot(s4), J(s4));
  await touchTap(p, `${SR}.querySelector('.st.ask .cx')`);
  check('A5 touch tap on Close dismisses the question', await gone(p));
  await p.close();
}
// 2. Mouse and physical keyboard.
{
  const p = await open('');
  await openSpeakers(p, 'mouse');
  const asked = await askJoin(p, 'mouse');
  const m = await chipInfo(p);
  check('A6 mouse: the short question is fully visible at 1024x600', asked && full(m), J(m));
  await p.keyboard.press('Escape');
  check('A7 Esc on the physical keyboard dismisses the question', await gone(p));
  const asked2 = await askJoin(p, 'mouse');
  await setWidth(p, 340);
  const n = await chipInfo(p);
  check('A8 mouse, 340-wide card: the short question is fully visible', asked2 && full(n), J(n));
  await mouseClick(p, `${SR}.querySelector('.st.ask .cx')`);
  check('A9 mouse click on Close dismisses the question', await gone(p));
  await p.close();
}
// 3. Answering the question still works: Add joins Speaker Three.
{
  const p = await open('');
  await openSpeakers(p);
  await askJoin(p, 'touch');
  await touchTap(p, `${SR}.querySelector('.st.ask [data-action=confirm]')`);
  const joined = await wait(p, `${SR}.querySelector('[data-room="${C}"]')?.classList.contains('in')`, 6000);
  check('A10 touch tap on Add still joins Speaker Three', joined && !(await ev(p, `!!${SR}.querySelector('.st.ask')`)));
  await wait(p, `!!${SR}.querySelector('.st [data-action=undo]')`, 6000);
  const su = await sepInfo(p);
  await shot(p, 'undo-1024');
  check('A11 the Undo chip is unchanged: it keeps its "·" before the Undo button', su?.seps === 1 && su.dot && su.text.includes('Undo'), J(su));
  await p.close();
}

await browser.close();
console.log(`\nspeakers-ask-wrap: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
