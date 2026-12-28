// Speakers tab: an error in the top-right status chip wraps so the whole message is readable, instead of being cut off
// next to the Close button. 1024x600 only. Touch (tap, hold, swipe), mouse and physical keyboard (Esc).
// Usage: node test/speakers-error-wrap.e2e.mjs (SHOTS=<dir> writes screenshots)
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

// 1. Drop fails (no answer in time), touch hold + touch tap. 44 characters or fewer: used to stay on one line and get cut off.
{
  const p = await open('&grp=timeout');
  await openSpeakers(p);
  await holdAction(p, A, 'drop');
  const got = await dropErr(p);
  const m = await chipInfo(p);
  await shot(p, 'drop-timeout-error');
  check('E1 touch: drop fails → error chip shows "Couldn\'t drop Speaker One: no answer in time"', got && m?.text === "Couldn't drop Speaker One: no answer in time", J(m));
  check('E2 the whole error message is visible (no character cut off), it wraps, and the chip stays inside the card', readable(m) && m.lines >= 2, J(m));
  check('E3 the error chip keeps its Close button, clear of the text', m?.close === 'Close' && m?.closeClear === true, J(m));
  await swipeUp(p);
  const m2 = await chipInfo(p);
  check('E4 a swipe on the speaker list leaves the error chip readable', readable(m2) && m2.text === m?.text, J(m2));
  await p.keyboard.press('Escape');
  check('E5 Esc on the physical keyboard dismisses the error chip', await wait(p, `!${SR}.querySelector('.st')`, 2000));
  await p.close();
}
// 2. Drop fails straight away (short error), mouse hold + click, Close by mouse.
{
  const p = await open('&grp=fail');
  await openSpeakers(p, 'mouse');
  await holdAction(p, A, 'drop', 'mouse');
  const got = await dropErr(p);
  const m = await chipInfo(p);
  await shot(p, 'drop-fail-error');
  check('E6 mouse: drop fails → short error "Couldn\'t drop Speaker One: player unavailable" fully visible', got && m?.text === "Couldn't drop Speaker One: player unavailable" && readable(m), J(m));
  await mouseClick(p, `${SR}.querySelector('.st .cx')`);
  check('E7 mouse click on Close dismisses the error chip', await wait(p, `!${SR}.querySelector('.st')`, 2000));
  await p.close();
}
// 3. Adding a speaker that plays elsewhere asks first; confirming, then the add fails.
{
  const p = await open('&grp=fail');
  await openSpeakers(p);
  await holdAction(p, C, 'join');
  const asked = await wait(p, `!!${SR}.querySelector('.st.ask')`, 3000);
  const ask = await chipInfo(p);
  await shot(p, 'ask-chip');
  check('E8 the question chip still has its action button and Close, and shows its whole text', asked && ask?.kind === 'ask' && ask.outside === 0 && !ask.cutX && !ask.cutY && ask.btns.includes('Add') && ask.btns.includes('Close'), J(ask));
  await touchTap(p, `${SR}.querySelector('.st.ask [data-action=confirm]')`);
  const got = await wait(p, `/Couldn't add/.test(${SR}.querySelector('.st .ct')?.textContent ?? '')`, 6000);
  const m = await chipInfo(p);
  await shot(p, 'add-fail-error');
  check('E9 touch: add fails → error "Couldn\'t add Speaker Three: player unavailable" fully visible', got && m?.text === "Couldn't add Speaker Three: player unavailable" && readable(m), J(m));
  await touchTap(p, `${SR}.querySelector('.st .cx')`);
  check('E10 touch tap on Close dismisses the error chip', await wait(p, `!${SR}.querySelector('.st')`, 2000));
  await p.close();
}
// 4. Long error (the longest message the card writes itself), plus info chips.
{
  const p = await open('');
  await openSpeakers(p);
  const long = "Couldn't move to Speaker Three: speaker grouping needs the Jukebox Kiosk integration. Still on Test Group.";
  await ev(p, `${SPK}.notify(${J(long)}, 'error')`);
  const m = await chipInfo(p);
  await shot(p, 'long-error');
  check('E11 a long error message is fully visible, wraps onto more than one line, and stays inside the card', m?.text === long && readable(m) && m.lines >= 2, J(m));
  await p.keyboard.press('Escape');
  await wait(p, `!${SR}.querySelector('.st')`, 2000);
  await ev(p, `${SPK}.notify('Speaker Three joined Test Group', 'info')`);
  const i1 = await chipInfo(p);
  check('E12 a short info chip is unchanged: one line, not wrapped', i1?.kind === 'info' && !i1.wrap && i1.lines === 1 && i1.outside === 0, J(i1));
  await ev(p, `${SPK}.notify('Speaker Three joined Test Group and the other speakers are following along with the same music now', 'info')`);
  const i2 = await chipInfo(p);
  await shot(p, 'info-long');
  check('E13 a long info chip still wraps as before, fully visible', i2?.kind === 'info' && i2.wrap && i2.lines >= 2 && i2.outside === 0 && !i2.cutY, J(i2));
  await p.close();
}
// 5. Undo chip and busy chip after a successful join.
{
  const p = await open('');
  await openSpeakers(p);
  await holdAction(p, C, 'join');
  await wait(p, `!!${SR}.querySelector('.st.ask')`, 3000);
  await touchTap(p, `${SR}.querySelector('.st.ask [data-action=confirm]')`);
  const joined = await wait(p, `!!${SR}.querySelector('.st [data-action=undo]')`, 6000);
  const u = await chipInfo(p);
  await shot(p, 'undo-chip');
  check('E14 the joined chip with Undo still shows its full text and the Undo button', joined && u?.kind === 'info' && u.outside === 0 && !u.cutX && u.btns.includes('Undo'), J(u));
  let busy = false, b = null;
  if (joined) {
    const r = await rect(p, `${SR}.querySelector('.st [data-action=undo]')`);
    await p.touchscreen.tap(r.x, r.y);
    busy = await wait(p, `${SR}.querySelector('.st')?.dataset.kind === 'busy'`, 2000);
    // read straight away: the busy chip is replaced by "Undone" as soon as Undo finishes
    b = await ev(p, `(() => { const c = ${SR}.querySelector('.st'); if (!c) return null; const t = c.querySelector('.ct'); return { kind: c.dataset.kind, text: t.textContent, cutX: t.scrollWidth > t.clientWidth + 1 }; })()`);
    await sleep(300);
    await shot(p, 'busy-chip');
  }
  check('E15 the busy chip ("Undoing…") still shows its full text', busy && b?.kind === 'busy' && b.text === 'Undoing…' && !b.cutX, J({ busy, b }));
  await p.close();
}


// 6. QA rework: the 3-line limit is gone for errors. A 99-character drop error is fully visible on a 1024-wide and a
//    340-wide card; a ~400-character Music Assistant pass-through error is fully readable; an error taller than the card
//    scrolls inside the chip (touch swipe, mouse wheel, keyboard) and the chip stays inside the card.
const DROP99 = "Couldn't drop Test Speaker With A Very Long Name: Music Assistant did not answer in time. Try again";
const PASS400 = "Couldn't drop Test Speaker With A Very Long Name: " + "Music Assistant reported that the player did not respond to the grouping command because the connection to the speaker was lost while the group was being changed and the request could not be completed. ".repeat(2).trim();
const HUGE = "Couldn't drop Test Speaker With A Very Long Name: " + "Music Assistant reported that the player did not respond to the grouping command because the connection to the speaker was lost while the group was being changed and the request could not be completed. ".repeat(8).trim() + " END OF MESSAGE";
async function setWidth(p, w) {
  await ev(p, `(() => { __card.style.width = '${w}px'; })()`);
  await sleep(300);
}
async function showErr(p, text) {
  await p.keyboard.press('Escape');
  await wait(p, `!${SR}.querySelector('.st')`, 2000);
  await ev(p, `${SPK}.notify(${J(text)}, 'error')`);
  await sleep(350);
}
// Full geometry: every character's box, the text box, the chip, the card and the speakers area; plus the pixels in the
// chip's bottom padding band (below the text box), which must hold no text.
async function errGeom(p) {
  return ev(p, `(() => { const spk = ${SPK}; const c = spk.shadowRoot.querySelector('.st'); if (!c) return null; const t = c.querySelector('.ct');
    const cr = c.getBoundingClientRect(), tr = t.getBoundingClientRect(), card = __card.getBoundingClientRect(), hr = spk.getBoundingClientRect();
    const node = [...t.childNodes].find((n) => n.nodeType === 3); const chars = [];
    if (node) { const rg = document.createRange();
      for (let i = 0; i < node.length; i++) { rg.setStart(node, i); rg.setEnd(node, i + 1); const q = rg.getBoundingClientRect();
        if (!q.width && !q.height) continue; chars.push({ i, top: q.top, bottom: q.bottom, left: q.left, right: q.right }); } }
    const inBox = (q) => q.top >= tr.top - 0.5 && q.bottom <= tr.bottom + 0.5 && q.left >= tr.left - 0.5 && q.right <= tr.right + 0.5;
    const lines = new Set(chars.map((q) => Math.round(q.top)));
    return { kind: c.dataset.kind, text: t.textContent, chars: chars.length, shown: chars.filter(inBox).length, lines: lines.size,
      hOutside: chars.filter((q) => q.left < tr.left - 0.5 || q.right > tr.right + 0.5).length,
      scrollTop: t.scrollTop, scrollMax: t.scrollHeight - t.clientHeight, tabindex: t.getAttribute('tabindex'),
      textBox: { top: tr.top, bottom: tr.bottom }, overflowY: getComputedStyle(t).overflowY,
      padBleed: chars.filter((q) => q.top >= tr.bottom - parseFloat(getComputedStyle(t).paddingBottom) - 0.5 && q.top < tr.bottom - 0.5).length, chip: { top: cr.top, bottom: cr.bottom, left: cr.left, right: cr.right },
      host: { top: hr.top, bottom: hr.bottom }, card: { top: card.top, bottom: card.bottom, left: card.left, right: card.right },
      inCard: cr.left >= card.left - 0.5 && cr.right <= card.right + 0.5 && cr.top >= card.top - 0.5 && cr.bottom <= card.bottom + 0.5,
      inHost: cr.top >= hr.top - 0.5 && cr.bottom <= hr.bottom + 0.5,
      close: c.querySelector('.cx')?.textContent.trim() ?? null }; })()`);
}
const allShown = (m) => !!m && m.kind === 'error' && m.chars > 0 && m.shown === m.chars && m.hOutside === 0 && m.inCard && m.inHost;
// Pixels in the band between the bottom of the text box and the bottom edge of the chip: count pixels that differ from the
// chip fill (sampled at the chip's left padding). Text bleeding into the padding shows up here.
async function paddingBleed(p) {
  const g = await errGeom(p);
  if (!g) return null;
  const buf = await p.screenshot({ encoding: 'base64', clip: { x: Math.floor(g.chip.left), y: Math.floor(g.textBox.bottom) + 1, width: Math.ceil(g.chip.right - g.chip.left), height: Math.max(1, Math.floor(g.chip.bottom) - Math.floor(g.textBox.bottom) - 2) } });
  return ev(p, `(async () => { const img = new Image(); img.src = 'data:image/png;base64,${buf}'; await img.decode();
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height; const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
    const d = cx.getImageData(0, 0, cv.width, cv.height).data; const rows = []; for (let y = 0; y < cv.height; y++) { const i = (y * cv.width + Math.floor(cv.width / 2)) * 4; rows.push([d[i], d[i+1], d[i+2]].join(',')); } const fi = (2 * cv.width + Math.floor(cv.width / 2)) * 4; const fill = [d[fi], d[fi + 1], d[fi + 2]];
    let diff = 0, n = 0; for (let i = 0; i < d.length; i += 4) { n++; if (d[i] + d[i + 1] + d[i + 2] - fill[0] - fill[1] - fill[2] > 90) diff++; /* text is lighter than the chip fill; darker pixels are the rounded corners */ }
    const cols = new Set(); for (let i = 0; i < d.length; i += 4) cols.add([d[i],d[i+1],d[i+2]].join(',')); return { diff, n, w: cv.width, h: cv.height, cols: [...cols].slice(0, 6), rows }; })()`);
}
async function scrollText(p, to) { await ev(p, `(() => { ${SR}.querySelector('.st .ct').scrollTop = ${to}; })()`); await sleep(150); }
async function textCenter(p) { return rect(p, `${SR}.querySelector('.st .ct')`); }
async function touchSwipeText(p) {
  const r = await textCenter(p); const cdp = await p.createCDPSession();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y + 120 }] });
  for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: r.x, y: r.y + 120 - i * 20 }] }); await sleep(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(900);
}
for (const w of [1024, 340]) {
  const p = await open('');
  await openSpeakers(p);
  await setWidth(p, w);
  const tag = `${w}-wide card`;
  // 99-character drop error
  await showErr(p, DROP99);
  let m = await errGeom(p);
  await shot(p, `after-${w}-drop99`);
  const bleed99 = await paddingBleed(p);
  check(`E16 ${tag}: the 99-character drop error is fully visible (${DROP99.length} characters, ${m?.lines} lines)`, DROP99.length === 99 && m?.text === DROP99 && allShown(m) && m.scrollMax <= 1, J(m));
  check(`E17 ${tag}: no partial line shows in the error chip's bottom padding`, bleed99 && bleed99.diff === 0 && m.padBleed === 0, J({ bleed99, padBleed: m.padBleed }));
  check(`E18 ${tag}: an error that fits does not join the Tab order`, m?.tabindex === null, J(m));
  // ~400-character pass-through error
  await showErr(p, PASS400);
  m = await errGeom(p);
  await shot(p, `after-${w}-pass400`);
  const fits = m && m.scrollMax <= 1;
  let end = m, swiped = null;
  if (!fits) { await touchSwipeText(p); swiped = await errGeom(p); await scrollText(p, 1e6); end = await errGeom(p); await shot(p, `after-${w}-pass400-end`); }
  check(`E19 ${tag}: the ~400-character pass-through error (${PASS400.length} characters) is fully readable${fits ? '' : ' by scrolling'} and stays inside the card`,
    m?.text === PASS400 && m.inCard && m.inHost && m.hOutside === 0 && (fits ? allShown(m) : m.overflowY === 'auto' && swiped.scrollTop > 20 && end.scrollTop >= end.scrollMax - 1 && end.inCard && end.padBleed === 0), J({ m, swiped, end }));
  // error taller than the card: scrolls inside the chip
  await showErr(p, HUGE);
  m = await errGeom(p);
  await shot(p, `after-${w}-huge-top`);
  const bleedHuge = await paddingBleed(p);
  check(`E20 ${tag}: an error taller than the card stays inside the card and its text scrolls inside the chip`, m?.text === HUGE && m.inCard && m.inHost && m.scrollMax > 20 && m.shown < m.chars && m.hOutside === 0, J(m));
  check(`E21 ${tag}: the scrolling error chip keeps its bottom padding clear of text`, bleedHuge && bleedHuge.diff === 0 && m.padBleed === 0, J({ bleedHuge, padBleed: m.padBleed }));
  check(`E22 ${tag}: the scrolling error text can be reached with Tab`, m?.tabindex === '0', J(m));
  await touchSwipeText(p);
  const t1 = await errGeom(p);
  check(`E23 ${tag}: a touch swipe up on the error text scrolls it`, t1 && t1.scrollTop > 20 && t1.inCard, J({ before: m?.scrollTop, after: t1?.scrollTop }));
  await scrollText(p, 0);
  const c = await textCenter(p);
  await p.mouse.move(c.x, c.y); await p.mouse.wheel({ deltaY: 240 }); await sleep(400);
  const t2 = await errGeom(p);
  check(`E24 ${tag}: the mouse wheel over the error text scrolls it`, t2 && t2.scrollTop > 20, J({ after: t2?.scrollTop }));
  await scrollText(p, 0);
  await ev(p, `(() => { ${SR}.activeElement?.blur?.(); document.activeElement?.blur?.(); })()`);
  let tabbed = false;
  for (let i = 0; i < 12 && !tabbed; i++) { await p.keyboard.press('Tab'); await sleep(80); tabbed = await ev(p, `${SR}.activeElement?.classList.contains('ct') === true`); }
  await p.keyboard.press('End'); await sleep(300);
  const t3 = await errGeom(p);
  await shot(p, `after-${w}-huge-end`);
  const lastShown = t3 && t3.shown > 0 && t3.scrollTop >= t3.scrollMax - 1;
  check(`E25 ${tag}: Tab reaches the error text and End on the physical keyboard scrolls to the end, where the last line is visible`, tabbed && lastShown && t3.inCard, J({ tabbed, top: t3?.scrollTop, max: t3?.scrollMax }));
  await p.keyboard.press('Home'); await sleep(300);
  const t4 = await errGeom(p);
  check(`E26 ${tag}: Home on the physical keyboard scrolls back to the start`, t4 && t4.scrollTop === 0, J({ top: t4?.scrollTop }));
  await p.keyboard.press('Escape');
  check(`E27 ${tag}: Esc on the physical keyboard still dismisses the error chip`, await wait(p, `!${SR}.querySelector('.st')`, 2000));
  await p.close();
}
// 7. info, question and busy chips keep the base look: same classes, same text styling (one line or the 3-line wrap).
{
  const p = await open('');
  await openSpeakers(p);
  const style = () => ev(p, `(() => { const c = ${SR}.querySelector('.st'); const t = c.querySelector('.ct'); const s = getComputedStyle(t); const cs = getComputedStyle(c);
    return { kind: c.dataset.kind, cls: c.className, display: s.display, clamp: s.webkitLineClamp, whiteSpace: s.whiteSpace, overflowY: s.overflowY, pad: s.padding, margin: s.margin, tabindex: t.getAttribute('tabindex'), maxH: cs.maxHeight }; })()`);
  await ev(p, `${SPK}.notify('Speaker Three joined Test Group and the other speakers are following along with the same music now', 'info')`);
  await sleep(300);
  const i = await style();
  check('E28 a long info chip keeps the 3-line wrap style and no scroll', i?.kind === 'info' && i.clamp === '3' && i.tabindex === null && i.maxH === 'none', J(i));
  await p.keyboard.press('Escape');
  await ev(p, `${SPK}.notify('Undoing…', 'busy')`).catch(() => {});
  await p.close();
}

await browser.close();
console.log(`\nspeakers-error-wrap: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
