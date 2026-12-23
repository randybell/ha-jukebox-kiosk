// KD-13 E2E: when a Keyboard card has "Show search box above keyboard" on, that box is the only search box.
// Card Test 3 layout at 1024x600 with the real HA default dark theme: Now Playing over the Keyboard card on the left,
// speakers / library / search / queue on the right (separate and combined Library). Touch taps, mouse clicks, physical keyboard,
// swipe, and the leftover Library Filter and Queue "Search queue" buttons. Also: behavior unchanged when no Keyboard card
// shows its search box, and a closed pop-up Keyboard card keeps the other cards' search boxes (they open the pop-up).
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const THEME = [readFileSync(new URL('../dev/themes/ha-default-dark.css', import.meta.url), 'utf8'), readFileSync(new URL('../dev/themes/ha-card.css', import.meta.url), 'utf8')].join('\n');
const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + JSON.stringify(info).slice(0, 600) : ''}`); };

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
try {
  const p = await browser.newPage();
  await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1&ma=many`);
  await p.waitForFunction('window.__ready === true');
  await p.addStyleTag({ content: THEME });
  await p.evaluate(() => {
    window.__all = (root, sel) => { const res = []; const stack = [root]; while (stack.length) { const r = stack.pop(); res.push(...(r.querySelectorAll?.(sel) ?? [])); for (const el of r.querySelectorAll?.('*') ?? []) if (el.shadowRoot) stack.push(el.shadowRoot); } return res; };
    window.__center = (el) => { const r = el?.getBoundingClientRect(); return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; };
    window.__section = (cols, width) => {
      const s = document.createElement('hui-grid-section');
      s.attachShadow({ mode: 'open' }).innerHTML = `<style>:host{display:block}.container{--row-height:56px;--row-gap:8px;--column-gap:8px;grid-template-columns:repeat(${cols},minmax(0,1fr));row-gap:var(--row-gap);column-gap:var(--column-gap);grid-auto-rows:auto;display:grid;position:relative}.card{border-radius:12px;grid-row:span var(--row-size,1);grid-column:span min(var(--column-size,1),${cols});position:relative;overflow:hidden}.card.sized{height:var(--cell-h)}.card:has(>*){display:block}hui-card{display:block;height:100%;overflow:hidden}</style><div class="container"></div>`;
      s.style.cssText = `display:block;width:${width}px;flex:none;`;
      return s;
    };
    window.__cell = (sec, h, cols, child) => {
      const c = document.createElement('div'); c.className = 'card sized';
      c.style.setProperty('--cell-h', `${h}px`); c.style.setProperty('--column-size', String(cols));
      const hui = document.createElement('hui-card'); hui.appendChild(child); c.appendChild(hui);
      sec.shadowRoot.querySelector('.container').appendChild(c);
      return c;
    };
    window.__mk = async (cfg) => { const { hass } = await import('./mock-hass.js'); const el = document.createElement('jukebox-card'); el.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.indoor', screensaver_minutes: 0, ...cfg }); el.hass = hass; return el; };
  });

  const KB = { show_header: false, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false, show_keyboard: true, keyboard_show_search: true };
  const build = (layout, kbCfg = KB, rightExtra = {}) => p.evaluate(async (layout, kbCfg, rightExtra) => {
    const { hass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;padding:0;background:var(--primary-background-color,#111);width:1024px;height:600px;overflow:hidden;';
    const view = document.createElement('div');
    view.style.cssText = 'display:flex;gap:8px;padding:8px;align-items:flex-start;box-sizing:border-box;width:1024px;height:600px;overflow:hidden;';
    document.body.appendChild(view);
    const left = window.__section(12, 400), right = window.__section(12, 600);
    view.append(left, right);
    const np = await window.__mk({ show_header: false, show_now_playing: true, show_speakers: false, show_library: false, show_search: false, show_queue: false });
    const kb = await window.__mk(kbCfg);
    const r = await window.__mk({ show_now_playing: true, show_speakers: true, show_library: true, show_search: true, show_queue: true, library_layout: layout, default_tab: 'browse', keyboard: 'card', keyboard_display: 'popup', rooms: [{ name: 'Living Room', entity: 'media_player.living_room' }, { name: 'Kitchen', entity: 'media_player.kitchen' }], ...rightExtra });
    window.__cell(left, 250, 12, np); window.__cell(left, 326, 12, kb); window.__cell(right, 584, 12, r);
    window.__np = np; window.__kb = kb; window.__r = r;
    await Promise.all([np.updateComplete, kb.updateComplete, r.updateComplete]);
    await new Promise((res) => setTimeout(res, 800));
    for (const c of [np, kb, r]) c.hass = hass;
    await new Promise((res) => setTimeout(res, 500));
  }, layout, kbCfg, rightExtra);

  const state = () => p.evaluate(() => {
    const kb = window.__kb, r = window.__r;
    const vis = (el) => !!el && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
    const sv = r.shadowRoot.querySelector('jb-search');
    const bv = r.shadowRoot.querySelector('jb-browse') ?? sv?.shadowRoot?.querySelector('jb-browse');
    const qv = r.shadowRoot.querySelector('jb-queue');
    return {
      tab: r._tab,
      kbBox: kb.shadowRoot.querySelector('.kb-sq')?.getAttribute('data-query') ?? null,
      kbBoxes: window.__all(kb.shadowRoot, '.kb-sq').filter(vis).length,
      kbResults: window.__all(kb.shadowRoot, '.res, .qres').length,
      boxes: window.__all(r.shadowRoot, '.qbar, .lfq, .qsq, input.qs').filter(vis).length,
      popup: window.__all(document, '.kb-popup-sheet').filter(vis).length,
      searchQ: sv?._query ?? null, browseLq: bv?._lq ?? null, queueQ: qv?._q ?? null,
    };
  });
  const pt = (fn, arg) => p.evaluate(fn, arg);
  const tap = async (point, mode = 'touch') => { if (!point) throw new Error('no point'); if (mode === 'touch') await p.touchscreen.tap(point.x, point.y); else await p.mouse.click(point.x, point.y); await sleep(250); };
  const kbBox = () => pt(() => window.__center(window.__kb.shadowRoot.querySelector('.kb-sq')));
  const kbKey = (k) => pt((k) => window.__center(window.__kb.shadowRoot.querySelector('jb-keyboard')?.shadowRoot?.querySelector(`button[data-key="${k}"]`)), k);
  const tab = (t) => pt((t) => window.__center(window.__r.shadowRoot.querySelector(`button.tab[data-tab="${t}"]`)), t);
  const rightEl = (sel) => pt((sel) => { const r = window.__r; const bv = r.shadowRoot.querySelector('jb-browse') ?? r.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('jb-browse'); return window.__center(r.shadowRoot.querySelector(sel) ?? bv?.shadowRoot?.querySelector(sel) ?? r.shadowRoot.querySelector('jb-queue')?.shadowRoot?.querySelector(sel)); }, sel);
  const keys = async (s, mode = 'touch') => { for (const ch of s) await tap(await kbKey(`k-${ch}`), mode); await sleep(500); };
  const clearKb = async () => { const c = await pt(() => window.__center(window.__kb.shadowRoot.querySelector('.kb-sq-x'))); if (c) await tap(c, 'touch'); await sleep(300); };

  for (const layout of ['separate', 'combined']) {
    const L = layout === 'separate' ? 'separate Library' : 'combined Library';
    await build(layout);
    let s = await state();
    check(`${L}: the Keyboard card shows its search box and the right card shows no search box of its own on Library`, s.kbBoxes === 1 && s.boxes === 0, s);

    // tap the box above the keyboard, then type with touch keys, a mouse click and the physical keyboard
    await tap(await kbBox(), 'touch');
    await keys('JA', 'touch'); await keys('Z', 'mouse');
    s = await state();
    const libQ = layout === 'separate' ? s.browseLq : s.searchQ;
    check(`${L}: tapping the box above the keyboard, then on-screen keys (touch + mouse), filters/searches the Library on the right card`, s.kbBox === 'JAZ' && libQ === 'JAZ' && s.boxes === 0 && s.kbResults === 0, s);
    await p.keyboard.press('z'); await sleep(500);
    s = await state();
    check(`${L}: a physical keyboard types once into the box above the keyboard and the Library`, s.kbBox === 'JAZZ' && (layout === 'separate' ? s.browseLq : s.searchQ) === 'JAZZ', s);
    await p.keyboard.press('Backspace'); await sleep(500);
    s = await state();
    check(`${L}: physical Backspace removes one letter`, s.kbBox === 'JAZ' && (layout === 'separate' ? s.browseLq : s.searchQ) === 'JAZ', s);

    if (layout === 'separate') {
      // Library Filter button: no second box, typed text kept
      await tap(await rightEl('button[data-act="filter"]'), 'touch');
      s = await state();
      check('separate Library: tapping the Filter button opens no second search box and keeps the text above the keyboard', s.boxes === 0 && s.kbBox === 'JAZ' && s.browseLq === 'JAZ', s);
      await tap(await rightEl('button[data-act="filter"]'), 'mouse');
      s = await state();
      check('separate Library: tapping Filter again (mouse) opens no second search box and keeps the text', s.boxes === 0 && s.kbBox === 'JAZ' && s.browseLq === 'JAZ', s);

      await tap(await tab('search'), 'touch'); await sleep(400);
      s = await state();
      check('separate Search: the Search tab shows no search box of its own; the box above the keyboard follows it (shows its own empty text)', s.boxes === 0 && s.kbBox === '', s);
      await keys('BL', 'touch'); await p.keyboard.press('u'); await sleep(700);
      s = await state();
      check('separate Search: typing on the Keyboard card searches on the Search tab without opening a search box there', s.kbBox === 'BLU' && s.searchQ === 'BLU' && s.browseLq === 'JAZ' && s.boxes === 0, s);
    }

    await tap(await tab('queue'), 'touch'); await sleep(500);
    s = await state();
    check(`${L}: the Queue tab shows no search box of its own; the box above the keyboard follows it`, s.boxes === 0 && s.kbBox === '', s);
    await keys('B', 'touch'); await sleep(300);
    s = await state();
    check(`${L}: typing on the Keyboard card searches the queue without opening Queue search first`, s.kbBox === 'B' && s.queueQ === 'B' && s.boxes === 0, s);
    await tap(await rightEl('button[data-action="queue-search"]'), 'touch');
    s = await state();
    check(`${L}: tapping "Search queue" opens no second search box and keeps the text above the keyboard`, s.boxes === 0 && s.kbBox === 'B' && s.queueQ === 'B', s);
    await tap(await rightEl('button[data-action="queue-search"]'), 'mouse');
    s = await state();
    check(`${L}: tapping "Search queue" again (mouse) opens no second search box and keeps the text`, s.boxes === 0 && s.kbBox === 'B' && s.queueQ === 'B', s);
    await keys('C', 'mouse'); await sleep(300);
    s = await state();
    check(`${L}: after the "Search queue" taps, keys still search the queue`, s.kbBox === 'BC' && s.queueQ === 'BC', s);

    // swipe the queue results / list: nothing typed changes
    const qp = await pt(() => { const r = window.__r.shadowRoot.querySelector('jb-queue').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await p.touchscreen.touchStart(qp.x, qp.y); await p.touchscreen.touchMove(qp.x, qp.y - 60); await p.touchscreen.touchEnd(); await sleep(300);
    s = await state();
    check(`${L}: a swipe on the Queue card leaves the typed text alone`, s.kbBox === 'BC' && s.queueQ === 'BC', s);

    // Now Playing on the right card: no tab switch, text kept and applied to Library or Search
    await tap(await tab('browse'), 'touch'); await sleep(400);
    await tap(await tab('now'), 'touch'); await sleep(400);
    s = await state();
    const before = s.kbBox;
    await keys('Q', 'touch'); await sleep(300);
    s = await state();
    const applied = layout === 'separate' ? s.browseLq === 'JAZQ' : s.searchQ === 'JAZQ';
    check(`${L}: on the right card's Now Playing, typing keeps the text and applies it to Library without switching the tab`, s.tab === 'now' && s.kbBox === before + 'Q' && applied, { before, ...s });

    // Speakers on the right card (set directly: the Speakers tab only shows with several speaker entities)
    await p.evaluate(async () => { const r = window.__r; const b = r.shadowRoot.querySelector('button.tab[data-tab="speakers"]'); if (b) b.click(); await r.updateComplete; }); await sleep(400);
    s = await state();
    const spkTab = s.tab;
    const spkBefore = s.kbBox;
    await keys('W', 'mouse'); await sleep(300);
    s = await state();
    check(`${L}: on the right card's Speakers, typing keeps the text, applies it to Library and does not switch the tab`, s.tab === 'speakers' && spkTab === 'speakers' && s.kbBox === spkBefore + 'W' && (layout === 'separate' ? s.browseLq : s.searchQ) === spkBefore + 'W', { spkBefore, spkTab, ...s });
    await p.evaluate(async () => { const r = window.__r; r._tab = 'browse'; r.requestUpdate(); await r.updateComplete; }); await sleep(300);

    // Clear on the Keyboard card clears the followed section
    await tap(await tab('browse'), 'touch'); await sleep(400);
    await clearKb();
    s = await state();
    check(`${L}: Clear on the Keyboard card clears the box above the keyboard and the Library`, s.kbBox === '' && (layout === 'separate' ? s.browseLq : s.searchQ) === '', s);
  }

  // No Keyboard card with its search box: existing behavior stays (right card keeps its own search boxes)
  await build('combined', { ...KB, keyboard_show_search: false });
  let s = await state();
  check('no Keyboard search box: the combined Library keeps its own search box', s.kbBoxes === 0 && s.boxes >= 1, s);
  await build('combined', { ...KB, keyboard_show_search: false }, { keyboard: 'on_screen' });
  s = await state();
  check('no Keyboard search box, built-in keyboard: the combined Library keeps its own search box', s.boxes >= 1, s);

  // A closed pop-up Keyboard card: its search box is not on screen, so the other card keeps its own box to open the pop-up
  await build('combined', { ...KB, keyboard_display: 'popup' });
  s = await state();
  check('closed pop-up Keyboard card with search box on: the linked Library keeps its own search box to open the pop-up', s.boxes >= 1, s);
} finally {
  await browser.close();
}
console.log(`\n${total - failures}/${total} KD-13 checks passed`);
process.exit(failures ? 1 : 0);
