// Minor release before flexible layouts: visual editor option "Keyboard" (applies everywhere in the card) (keyboard: on_screen | system).
// Default / on_screen: built-in keyboard and readonly search box exactly as in 1.2.2. system: no built-in keyboard, a real text field
// typed into with the device keyboard or a physical keyboard, and the list fills the freed space.
// Card sizes: 1024x600, small 500x420, wide 1280x500, tall 600x900, full screen 1280x800. Touch tap, mouse click, physical keyboard.
// Usage: node test/keyboard-option.e2e.mjs (own dev server). SHOTS=<dir> also writes screenshots.
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex, devRoot } from './serve.mjs';

const BASE = await devIndex();
const ROOT = await devRoot();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 500) : ''}`); };
const J = JSON.stringify;
const SHOTS = process.env.SHOTS;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const SV = `[...__card.shadowRoot.querySelectorAll('jb-search')].find((x) => x.active).shadowRoot`;
const ev = (p, e) => p.evaluate((x) => eval(x), e);
const center = (p, expr) => p.evaluate((e) => { const el = eval(e); if (!el) return null; el.scrollIntoView?.({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, expr);
const SIZES = [
  { name: '1024x600', width: 1024, height: 600 },
  { name: 'small 500x420', width: 500, height: 420 },
  { name: 'wide 1280x500', width: 1280, height: 500 },
  { name: 'tall 600x900', width: 600, height: 900 },
  { name: 'full screen 1280x800', width: 1280, height: 800 },
];
const open = async (size, cfg = {}, extra = '') => {
  const p = await browser.newPage(); await hermetic(p);
  await p.setViewport({ width: size.width, height: size.height, deviceScaleFactor: 1, hasTouch: true });
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1${extra}&tab=${extra.includes("tab=search") ? "search" : "browse"}&cfg=${encodeURIComponent(J(cfg))}`);
  await p.waitForFunction('window.__ready === true'); await p.waitForFunction(`(() => { const s = [...__card.shadowRoot.querySelectorAll('jb-search')].find((x) => x.active); return !!s && s.getBoundingClientRect().height > 0; })()`, { timeout: 8000 }).catch(() => {});
  await sleep(900);
  return p;
};
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/kbopt-${name}.png` }); };
const state = (p) => ev(p, `(() => {
  const r = ${SV}; const sx = r.querySelector('.sx'); const kb = r.querySelector('jb-keyboard');
  const kbr = kb?.getBoundingClientRect(); const q = r.querySelector('.qbar .q'); const inp = r.querySelector('.qbar input');
  const res = r.querySelector('.res'); const sxr = sx.getBoundingClientRect(); const rr = res.getBoundingClientRect();
  const cs = getComputedStyle(sx);
  return { kb: !!kb, kbVisible: !!kb && kbr.width > 0 && kbr.height > 0 && getComputedStyle(kb).display !== 'none',
    kbOpen: !!r.querySelector('.kb-open'), qTag: q?.tagName, qType: q?.getAttribute('type'), inputs: r.querySelectorAll('input').length,
    readonly: !!r.querySelector('.q[aria-readonly="true"]'), label: q?.getAttribute('aria-label'),
    query: inp ? inp.value : (r.querySelector('.q')?.dataset.query ?? null), shown: r.querySelector('.res')?.dataset.shownQuery ?? null,
    sys: sx.classList.contains('kb-sys'),
    bottomGap: Math.round((sxr.bottom - (parseFloat(cs.paddingBottom) || 0)) - rr.bottom),
    rightGap: Math.round((sxr.right - (parseFloat(cs.paddingRight) || 0)) - rr.right),
    resW: Math.round(rr.width), sxW: Math.round(sxr.width), resH: Math.round(rr.height),
    areas: cs.gridTemplateAreas };
})()`);
const activeInInput = (p) => ev(p, `${SV}.activeElement?.matches?.('.qbar input') ?? false`);

for (const size of SIZES) try {
  // ---------------- default: on-screen keyboard, unchanged ----------------
  for (const [label, cfg] of [['default', {}], ["keyboard: 'on_screen'", { keyboard: 'on_screen' }]]) {
    const p = await open(size, cfg);
    const s = await state(p);
    check(`${size.name} ${label}: built-in keyboard visible, no text field, readonly search box`,
      s.kbVisible && s.inputs === 0 && s.readonly && s.qTag === 'DIV' && !s.sys, J(s));
    const c = await center(p, `${SV}.querySelector('jb-keyboard').shadowRoot.querySelector('.k[data-key="k-T"]')`);
    if (c) await p.touchscreen.tap(c.x, c.y);
    await sleep(500);
    const t = await state(p);
    check(`${size.name} ${label}: tapping an on-screen key still types into the search box`, !!c && (t.query ?? '').length === 1, J({ c, q: t.query }));
    await p.close();
  }

  // ---------------- keyboard: system ----------------
  const p = await open(size, { keyboard: 'system' });
  const s = await state(p);
  check(`${size.name} system: no built-in keyboard and no Keyboard pill`, !s.kb && !s.kbOpen, J(s));
  check(`${size.name} system: the search box is a real <input type="search"> labelled "Search music"`,
    s.qTag === 'INPUT' && s.qType === 'search' && s.label === 'Search music' && s.inputs === 1, J(s));
  check(`${size.name} system: the list fills the freed keyboard space (no dead gap below or beside it)`,
    s.bottomGap <= 1 && s.rightGap <= 1, J(s));
  await shot(p, `${size.width}x${size.height}-system`);

  // touch tap focuses the field (the device keyboard opens for a focused text field)
  const c = await center(p, `${SV}.querySelector('.qbar input')`);
  if (c) await p.touchscreen.tap(c.x, c.y); await sleep(200);
  check(`${size.name} system: a touch tap on the search box focuses the text field`, await activeInInput(p));

  // physical keyboard typing, no double typing
  await p.keyboard.type('test'); await sleep(900);
  let t = await state(p);
  check(`${size.name} system: typing "test" gives exactly "test" (no double typing)`, t.query === 'test', J(t.query));
  await p.waitForFunction((e) => (eval(e) ?? '').toLowerCase() === 'test', { timeout: 5000 }, `${SV}.querySelector('.res')?.dataset.shownQuery`).catch(() => {});
  t = await state(p);
  check(`${size.name} system: the search runs for the typed text`, (t.shown ?? '').toLowerCase() === 'test', J(t.shown));
  await p.keyboard.press('Backspace'); await sleep(700);
  t = await state(p);
  check(`${size.name} system: Backspace removes one letter`, t.query === 'tes', J(t.query));
  await p.keyboard.press('Enter'); await sleep(700);
  t = await state(p);
  check(`${size.name} system: Enter keeps the text and searches it`, t.query === 'tes' && (t.shown ?? '').toLowerCase() === 'tes' && await activeInInput(p), J(t));
  await p.keyboard.press('Escape'); await sleep(700);
  t = await state(p);
  check(`${size.name} system: Escape clears the search box`, t.query === '', J(t.query));

  // type again, then the Clear (x) button
  await p.keyboard.type('ab'); await sleep(700);
  const x = await center(p, `${SV}.querySelector('.qbar .qx')`);
  if (x) await p.touchscreen.tap(x.x, x.y);
  await sleep(700);
  t = await state(p);
  check(`${size.name} system: the Clear (x) button clears the search box`, !!x && t.query === '', J({ x: !!x, q: t.query }));

  // mouse click focuses too
  if (c) await p.mouse.click(c.x, c.y); await sleep(200);
  check(`${size.name} system: a mouse click on the search box focuses the text field`, await activeInInput(p));
  await p.close();
} catch (e) { check(`${size.name}: the checks ran without an error`, false, e.message); }

// ---------------- separate Library and Search tabs: the Search tab follows the same setting ----------------
{
  const size = SIZES[0];
  const p = await open(size, { keyboard: 'system', library_layout: 'separate' }, '&layout=separate&tab=search');
  const s = await state(p);
  check('1024x600 separate layout, Search tab, system: no built-in keyboard, real text field, no dead gap', !s.kb && !s.kbOpen && s.qTag === 'INPUT' && s.bottomGap <= 1 && s.rightGap <= 1, J(s));
  await p.close();
  const d = await open(size, { library_layout: 'separate' }, '&layout=separate&tab=search');
  const t = await state(d);
  check('1024x600 separate layout, Search tab, default: built-in keyboard and readonly search box', t.kbVisible && t.inputs === 0 && t.readonly, J(t));
  await d.close();
}

// ---------------- library_keyboard: tap with system: still no Keyboard pill ----------------
{
  const p = await open(SIZES[1], { keyboard: 'system', library_keyboard: 'tap' });
  const s = await state(p);
  check('small 500x420 system + library_keyboard tap: no Keyboard pill, no dead gap', !s.kb && !s.kbOpen && s.bottomGap <= 1, J(s));
  await p.close();
}

// ---------------- invalid value is refused ----------------
{
  const p = await browser.newPage(); await hermetic(p);
  await p.goto(`${BASE}?fresh=1`); await p.waitForFunction('window.__ready === true');
  const msg = await p.evaluate(() => { const c = document.createElement('jukebox-card'); try { c.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_speaker_1', keyboard: 'bogus' }); return ''; } catch (e) { return e.message; } });
  check("setConfig refuses unknown keyboard values with a clear error", msg === 'jukebox-card: keyboard must be one of on_screen, system, card.', msg);
  const ok = await p.evaluate(() => ['on_screen', 'system', undefined].map((k) => { const c = document.createElement('jukebox-card'); try { c.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_speaker_1', ...(k ? { keyboard: k } : {}) }); return true; } catch { return false; } }));
  check('setConfig accepts on_screen, system and unset', J(ok) === J([true, true, true]), J(ok));
  await p.close();
}

// ---------------- visual editor ----------------
try {
  const p = await browser.newPage(); await hermetic(p); await p.setViewport({ width: 900, height: 1500, deviceScaleFactor: 1 });
  const base = { type: 'custom:jukebox-card', entity: 'media_player.test_speaker_1' };
  const F = `__editor.shadowRoot.querySelector('.panel[data-section=keyboard] ha-form')`;
  const openEd = async (cfg) => { await p.goto(`${ROOT}editor.html?fresh=1&cfg=${encodeURIComponent(J({ show_keyboard: true, ...cfg }))}`); await p.waitForFunction('window.__editor && __editor.shadowRoot && __editor.shadowRoot.querySelector("ha-form")', { timeout: 8000 }); await sleep(400); await p.evaluate(() => { __editor.toggleExpand('keyboard'); }); await sleep(200); };
  const field = () => ev(p, `(() => { const r = ${F}.querySelector('[data-name=keyboard]'); if (!r) return null; const s = r.querySelector('select');
    return { label: r.textContent.trim().split('\\n')[0].trim(), value: s?.value, options: [...(s?.options ?? [])].map((o) => [o.value, o.textContent]) }; })()`);
  const pick = async (v) => { await ev(p, `(() => { const s = ${F}.querySelector('[data-name=keyboard] select'); s.value = ${J(v)}; s.dispatchEvent(new Event('change')); })()`); await sleep(300); };
  const last = async () => (await ev(p, '__changes')).at(-1) ?? {};

  await openEd(base);
  let f = await field();
  check('editor: shows the Keyboard dropdown set to On-screen keyboard by default', !!f && f.value === 'on_screen' && J(f.options) === J([['on_screen', 'On-screen keyboard'], ['system', 'System keyboard'], ['card', 'Use the keyboard card']]), J(f));
  await pick('system');
  let ch = await last();
  check('editor: picking System keyboard saves keyboard: system', ch.keyboard === 'system', J(ch));
  await shot(p, 'editor-system');
  await pick('on_screen');
  ch = await last();
  check('editor: switching back to On-screen keyboard', ch.keyboard === undefined || ch.keyboard === 'on_screen', J(ch));
  await openEd({ ...base, keyboard: 'system' });
  f = await field();
  check('editor: a saved system choice shows System keyboard', f?.value === 'system', J(f));
  await p.close();
} catch (e) { check('editor: the checks ran without an error', false, e.message); }


// ---------------- everywhere: Queue tab "Search queue" and the separate Library tab's Filter ----------------
// system: no built-in keyboard anywhere in the card, a real <input type="search">, typing filters live with no double typing,
// Backspace / paste / Enter / Escape / Clear work, and the list fills the freed keyboard space.
const allKb = (p) => ev(p, `(() => { let n = 0; const walk = (root) => { n += root.querySelectorAll('jb-keyboard').length; for (const el of root.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot); }; walk(__card.shadowRoot); return n; })()`);
const tapSel = async (p, expr, mouse = false) => { const c = await center(p, expr); if (!c) return false; if (mouse) await p.mouse.click(c.x, c.y); else await p.touchscreen.tap(c.x, c.y); await sleep(500); return true; };
const paste = async (p, text) => { const cdp = await p.createCDPSession(); await cdp.send('Input.insertText', { text }); await cdp.detach(); await sleep(700); };
const SURF = {
  queue: {
    tag: 'jb-queue', extra: '&tab=queue', cfg: {}, btn: '[data-action="queue-search"]',
    input: '.qsq input', readonly: '.qsq[aria-readonly="true"]', clear: null, label: 'Search the queue', word: 'love',
  },
  browse: {
    tag: 'jb-browse', extra: '&layout=separate&tab=browse', cfg: { library_layout: 'separate' }, btn: '[data-act="filter"]',
    input: '.lfq input', readonly: '.lfq .lfv:not(input)', clear: '.lfq .lfx', label: 'Filter this list', word: 'love',
  },
};
const surfState = (p, S) => ev(p, `(() => {
  const q = '${S.tag}' === 'jb-queue';
  const R = __card.shadowRoot.querySelector('${S.tag}').shadowRoot; const inp = R.querySelector('${S.input}');
  const box = R.querySelector(q ? '.qsq' : '.lfq'); const res = R.querySelector(q ? '.qres' : '.scroll'); const host = R.querySelector(q ? '.qsx' : '.bx');
  const rr = res?.getBoundingClientRect(); const hr = host?.getBoundingClientRect();
  const lfv = box?.querySelector('.lfv');
  return { open: !!box, kb: R.querySelectorAll('jb-keyboard').length, readonly: !!R.querySelector('${S.readonly}'),
    inputs: R.querySelectorAll('input').length, tag: inp?.tagName ?? null, type: inp?.getAttribute('type') ?? null,
    label: inp?.getAttribute('aria-label') ?? null,
    value: inp ? inp.value : (q ? (box?.dataset.query ?? null) : (lfv ? (lfv.classList.contains('ph') ? '' : lfv.textContent) : null)),
    focused: !!inp && R.activeElement === inp, rows: R.querySelectorAll(q ? '.qres .qr' : '.scroll .tile, .scroll .row, .scroll .drow').length,
    matches: R.querySelector('.qsbar small')?.textContent ?? null, split: !!R.querySelector('.lsplit'),
    bottomGap: rr && hr ? Math.round(hr.bottom - rr.bottom) : null, rightGap: rr && hr ? Math.round(hr.right - rr.right) : null,
    // the view's own normal padding (no keyboard space)
    padB: host ? Math.round(parseFloat(getComputedStyle(host).paddingBottom) || 0) : 0, padR: host ? Math.round(parseFloat(getComputedStyle(host).paddingRight) || 0) : 0 };
})()`);
const openSurf = async (size, name, cfg) => {
  const S = SURF[name];
  const p = await browser.newPage(); await hermetic(p);
  await p.setViewport({ width: size.width, height: size.height, deviceScaleFactor: 1, hasTouch: true });
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1${S.extra}&cfg=${encodeURIComponent(J({ ...S.cfg, ...cfg }))}`);
  await p.waitForFunction('window.__ready === true');
  await p.waitForFunction(`(() => { const v = __card.shadowRoot.querySelector('${S.tag}'); return !!v && v.getBoundingClientRect().height > 0; })()`, { timeout: 8000 }).catch(() => {});
  await sleep(1200);
  return p;
};
for (const size of SIZES) for (const name of ['queue', 'browse']) try {
  const S = SURF[name];
  const what = name === 'queue' ? 'Queue tab, Search queue' : 'separate Library tab, Filter';
  const V = `__card.shadowRoot.querySelector('${S.tag}').shadowRoot`;
  // default and on_screen: built-in keyboard, unchanged
  for (const [label, cfg] of [['default', {}], ["keyboard: 'on_screen'", { keyboard: 'on_screen' }]]) {
    const p = await openSurf(size, name, cfg);
    await tapSel(p, `${V}.querySelector('${S.btn}')`);
    const s = await surfState(p, S);
    check(`${size.name} ${what}, ${label}: built-in keyboard shown, readonly box, no text field`, s.open && s.kb === 1 && s.readonly && s.inputs === 0, J(s));
    const k = await center(p, `${V}.querySelector('jb-keyboard').shadowRoot.querySelector('.k[data-key="k-T"]')`);
    if (k) await p.touchscreen.tap(k.x, k.y); await sleep(600);
    const t = await surfState(p, S);
    check(`${size.name} ${what}, ${label}: tapping an on-screen key still types`, !!k && String(t.value ?? '').toLowerCase() === 't', J({ k: !!k, t }));
    await p.close();
  }
  // system
  const p = await openSurf(size, name, { keyboard: 'system' });
  await tapSel(p, `${V}.querySelector('${S.btn}')`);
  let s = await surfState(p, S);
  check(`${size.name} ${what}, system: the search box opens with no built-in keyboard anywhere in the card`, s.open && s.kb === 0 && (await allKb(p)) === 0 && !s.split, J(s));
  check(`${size.name} ${what}, system: the box is a real <input type="search"> labelled "${S.label}"`, s.tag === 'INPUT' && s.type === 'search' && s.label === S.label && s.inputs === 1, J(s));
  check(`${size.name} ${what}, system: the list fills the freed keyboard space (no dead gap below or beside it)`,
    s.bottomGap !== null && s.bottomGap <= s.padB + 1 && s.rightGap !== null && s.rightGap <= s.padR + 1, J(s));
  await shot(p, `${name}-${size.width}x${size.height}-system`);
  check(`${size.name} ${what}, system: a touch tap on the box focuses the text field`, await tapSel(p, `${V}.querySelector('${S.input}')`) && (await surfState(p, S)).focused);
  const before = (await surfState(p, S)).rows;
  await p.keyboard.type(S.word); await sleep(1000);
  s = await surfState(p, S);
  check(`${size.name} ${what}, system: typing "${S.word}" gives exactly "${S.word}" (no double typing)`, s.value === S.word, J(s));
  check(`${size.name} ${what}, system: the list filters live as you type`, s.rows < before, J({ before, after: s.rows, matches: s.matches }));
  await p.keyboard.press('Backspace'); await sleep(800);
  s = await surfState(p, S);
  check(`${size.name} ${what}, system: Backspace removes one letter`, s.value === S.word.slice(0, -1), J(s.value));
  await paste(p, 'x');
  s = await surfState(p, S);
  check(`${size.name} ${what}, system: pasted text is added once`, s.value === S.word.slice(0, -1) + 'x', J(s.value));
  await p.keyboard.press('Enter'); await sleep(600);
  s = await surfState(p, S);
  check(`${size.name} ${what}, system: Enter keeps the text and the focus`, s.value === S.word.slice(0, -1) + 'x' && s.focused, J(s));
  if (S.clear) {
    const x = await tapSel(p, `${V}.querySelector('${S.clear}')`);
    s = await surfState(p, S);
    check(`${size.name} ${what}, system: the Clear (x) button clears the filter text`, x && s.value === '' && s.open, J({ x, s }));
  }
  await tapSel(p, `${V}.querySelector('${S.input}')`, true);
  s = await surfState(p, S);
  check(`${size.name} ${what}, system: a mouse click on the box focuses the text field`, s.focused, J(s));
  await p.keyboard.type('ab'); await sleep(800);
  await p.keyboard.press('Escape'); await sleep(700);
  s = await surfState(p, S);
  if (name === 'queue') check(`${size.name} ${what}, system: Escape closes the queue search`, !s.open && s.kb === 0, J(s));
  else check(`${size.name} ${what}, system: Escape leaves the filter as the tab's own Escape does (text kept, no built-in keyboard)`, s.open && s.value === 'ab' && s.kb === 0, J(s));
  await p.close();
} catch (e) { check(`${size.name} ${name}: the checks ran without an error`, false, e.message); }

await browser.close();
console.log(`\nkeyboard-option e2e: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
