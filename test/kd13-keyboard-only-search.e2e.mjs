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
    const r = await window.__mk({ show_now_playing: true, show_speakers: true, show_library: true, show_search: true, show_queue: true, library_layout: layout, default_tab: 'browse', keyboard: 'card', keyboard_display: 'popup', rooms: [{ name: 'Test Speaker 1', entity: 'media_player.living_room' }, { name: 'Test Speaker 2', entity: 'media_player.kitchen' }], ...rightExtra });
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

  // =========================================================================
  // Follow-up fixes
  // =========================================================================
  const cardState = (name) => p.evaluate((name) => {
    const vis = (el) => !!el && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
    const c = window[name];
    const sv = c.shadowRoot.querySelector('jb-search');
    const bv = c.shadowRoot.querySelector('jb-browse') ?? sv?.shadowRoot?.querySelector('jb-browse');
    const qv = c.shadowRoot.querySelector('jb-queue');
    return { connected: c.isConnected, tab: c._tab,
      kbBoxes: window.__all(c.shadowRoot, '.kb-sq').filter(vis).length,
      kbBox: [...window.__all(c.shadowRoot, '.kb-sq')].filter(vis)[0]?.getAttribute('data-query') ?? null,
      boxes: window.__all(c.shadowRoot, '.qbar, .lfq, .qsq, input.qs').filter(vis).length,
      boxText: window.__all(c.shadowRoot, '.qbar, .lfq, .qsq').filter(vis).map((b) => b.getAttribute('data-query') ?? b.querySelector('[data-query]')?.getAttribute('data-query') ?? b.textContent.trim()),
      chips: bv ? [...bv.shadowRoot.querySelectorAll('.scope .sc')].filter(vis).map((x) => x.textContent.trim().replace(/\s+/g, ' ')) : [],
      searchQ: sv?._query ?? null, browseLq: bv?._lq ?? null, queueQ: qv?._q ?? null, queueSearch: qv?._search ?? null,
      qSearching: qv ? !!qv.shadowRoot.querySelector('.qx.searching') : null };
  }, name);
  const centerOf = (name, sel) => p.evaluate((name, sel) => { const c = window[name]; const el = c.shadowRoot.querySelector(sel) ?? c.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector(sel) ?? c.shadowRoot.querySelector('jb-queue')?.shadowRoot?.querySelector(sel); return window.__center(el); }, name, sel);
  const setTab = (name, t) => p.evaluate(async (name, t) => { const c = window[name]; const b = c.shadowRoot.querySelector('button.tab[data-tab="' + t + '"]'); if (b) b.click(); else { c._tab = t; c.requestUpdate(); } await c.updateComplete; await new Promise((r) => setTimeout(r, 500)); }, name, t);
  const typeOn = async (name, s, mode = 'touch') => { for (const ch of s) { const pt2 = await p.evaluate((name, ch) => window.__center(window[name].shadowRoot.querySelector('jb-keyboard')?.shadowRoot?.querySelector('button[data-key="k-' + ch + '"]')), name, ch); await tap(pt2, mode); } await sleep(500); };
  const kbQuery = () => p.evaluate(() => window.__kb.shadowRoot.querySelector('.kb-sq')?.getAttribute('data-query') ?? null);

  // ---- 1. A card with a Keyboard tab counts only while its Keyboard tab is showing ----
  const buildPair = (aCfg, bCfg = {}) => p.evaluate(async (aCfg, bCfg) => {
    const { hass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;padding:0;background:var(--primary-background-color,#111);width:1024px;height:600px;overflow:hidden;';
    const view = document.createElement('div');
    view.style.cssText = 'display:flex;gap:8px;padding:8px;align-items:flex-start;box-sizing:border-box;width:1024px;height:600px;overflow:hidden;';
    document.body.appendChild(view);
    const left = window.__section(12, 500), right = window.__section(12, 500);
    view.append(left, right);
    const base = { show_now_playing: true, show_speakers: true, show_library: true, show_search: true, show_queue: true, keyboard: 'card', default_tab: 'browse' };
    const a = await window.__mk({ ...base, ...aCfg });
    const b = await window.__mk({ ...base, keyboard_display: 'popup', ...bCfg });
    window.__cell(left, 584, 12, a); window.__cell(right, 584, 12, b);
    window.__a = a; window.__b = b; window.__kb = a;
    await Promise.all([a.updateComplete, b.updateComplete]); await new Promise((r) => setTimeout(r, 900));
    for (const c of [a, b]) c.hass = hass;
    await new Promise((r) => setTimeout(r, 600));
  }, aCfg, bCfg);

  for (const disp of ['popup', 'always']) {
    const D = `Keyboard tab card (${disp})`;
    await buildPair({ show_keyboard: true, keyboard_show_search: true, keyboard_display: disp });
    let a = await cardState('__a'), b = await cardState('__b');
    check(`${D}: left on its Library tab, its Keyboard search box is not on screen and both cards keep their own search box`,
      a.tab === 'browse' && a.kbBoxes === 0 && a.boxes >= 1 && b.boxes >= 1, { a, b });

    await setTab('__a', 'keyboard');
    a = await cardState('__a'); b = await cardState('__b');
    check(`${D}: with its Keyboard tab selected, its search box is the only search box`, a.kbBoxes === 1 && a.boxes === 0 && b.boxes === 0, { a, b });
    await tap(await centerOf('__b', 'button.tab[data-tab="browse"]'), 'touch'); await sleep(300);
    await typeOn('__a', 'BL', 'touch'); await p.keyboard.press('u'); await sleep(700);
    a = await cardState('__a'); b = await cardState('__b');
    // the other card's Library tab was tapped last, so both the on-screen keys and the physical key go to that card's Library,
    // not to this card's own Library, which is not on screen
    check(`${D}: on-screen keys and a physical key on its Keyboard tab go to the other card's Library, tapped last, not to its own hidden Library`,
      a.kbBox === 'BLU' && b.searchQ === 'BLU' && a.searchQ === '' && a.boxes === 0 && b.boxes === 0, { a, b });

    await tap(await centerOf('__a', 'button.tab[data-tab="browse"]'), 'mouse'); await sleep(500);
    a = await cardState('__a'); b = await cardState('__b');
    check(`${D}: leaving its Keyboard tab gives both cards their own search boxes back`, a.tab === 'browse' && a.kbBoxes === 0 && a.boxes >= 1 && b.boxes >= 1, { a, b });
  }

  // keyboard-only card with its header (shown as a tabbed card): same rule
  await buildPair({ show_header: true, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false, show_keyboard: true, keyboard_show_search: true, keyboard_display: 'always' });
  {
    let a = await cardState('__a'), b = await cardState('__b');
    const aKbTab = a.tab;
    if (aKbTab !== 'keyboard') {
      check('keyboard-only card with header: Keyboard tab not showing keeps the other card\'s search box', a.kbBoxes === 0 && b.boxes >= 1, { a, b });
    }
    await setTab('__a', 'keyboard');
    a = await cardState('__a'); b = await cardState('__b');
    check(`keyboard-only card with header (started on ${aKbTab}): on its Keyboard tab its search box is the only search box`, a.kbBoxes === 1 && b.boxes === 0, { a, b });
  }

  // ---- 2. Leftovers when the mode ends ----
  for (const layout of ['separate', 'combined']) {
    const L = layout === 'separate' ? 'separate Library' : 'combined Library';
    for (const end of ['remove', 'off']) {
      const E = end === 'remove' ? 'Keyboard card removed' : 'Keyboard search box turned off';
      const endMode = () => end === 'remove'
        ? p.evaluate(async () => { window.__kb.parentElement.remove(); await new Promise((r) => setTimeout(r, 600)); })
        : p.evaluate(async () => { const kb = window.__kb; kb.setConfig({ ...kb._config, keyboard_show_search: false }); kb.requestUpdate(); await kb.updateComplete; await new Promise((r) => setTimeout(r, 600)); });

      // Queue: not filtered after the mode ends, stored text dropped, next "Search queue" starts empty
      await build(layout); await setTab('__r', 'queue'); await keys('BL', 'touch'); await sleep(300);
      let s = await state();
      check(`${L}: queue typed from the Keyboard card is filtered`, s.queueQ === 'BL' && s.boxes === 0, s);
      await endMode();
      let r = await cardState('__r');
      check(`${L}, ${E}: the Queue is no longer filtered and holds no hidden filter text`, r.qSearching === false && r.queueQ === '' && r.boxes === 0, r);
      await tap(await centerOf('__r', 'button[data-action="queue-search"]'), 'touch'); await sleep(400);
      r = await cardState('__r');
      check(`${L}, ${E}: the next "Search queue" tap opens an empty Queue search`, r.queueSearch === true && r.queueQ === '' && r.boxes === 1 && r.boxText.every((t) => t === ''), r);

      // Library: leftover stays visible in its own box (combined) or its Filter chip (separate)
      await build(layout); await setTab('__r', 'browse'); await keys('BL', 'touch'); await sleep(500);
      await endMode();
      r = await cardState('__r');
      if (layout === 'combined') check(`${L}, ${E}: the Library's own search box comes back showing the typed text`, r.boxes === 1 && r.boxText.includes('BL') && r.searchQ === 'BL', r);
      else check(`${L}, ${E}: the Library keeps the filter and shows it in its Filter chip`, r.browseLq === 'BL' && r.chips.some((c) => c.includes('BL')), r);

      if (layout === 'separate') {
        await build(layout); await setTab('__r', 'search'); await keys('BL', 'touch'); await sleep(700);
        await endMode();
        r = await cardState('__r');
        check(`${L}, ${E}: the Search tab's own search box comes back showing the typed text`, r.boxes === 1 && r.boxText.includes('BL') && r.searchQ === 'BL', r);
      }
    }
    // leaving a Keyboard tab ends the mode too: the card's own Library/Search keeps its text visible
    await buildPair({ show_keyboard: true, keyboard_show_search: true, keyboard_display: 'popup' }, { library_layout: layout });
    await setTab('__a', 'keyboard');
    await typeOn('__a', 'BL', 'mouse'); await sleep(500);
    await setTab('__a', 'browse');
    if (layout === 'separate') await setTab('__b', 'search');
    let a = await cardState('__a'), b = await cardState('__b');
    const kept = a.boxes === 1 && a.boxText.some((t) => t.includes('BL')); // the Keyboard tab card uses the default combined Library
    check(`${L}: leaving the Keyboard tab brings the cards' own search boxes back with the typed Library text visible`, a.searchQ === 'BL' && kept && b.boxes >= 1, { a, b });
  }

  // ---- 4. Escape while the Keyboard card's search box follows the Queue ----
  for (const layout of ['separate', 'combined']) {
    const L = layout === 'separate' ? 'separate Library' : 'combined Library';
    await build(layout); await setTab('__r', 'queue'); await keys('BL', 'touch'); await sleep(300);
    const rc = await p.evaluate(() => { const r = window.__r.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 30 }; });
    await tap(rc, 'touch'); await sleep(200);
    await p.keyboard.press('Escape'); await sleep(600);
    let s = await state();
    check(`${L}: Escape clears the queue filter and the box above the keyboard`, s.queueQ === '' && s.kbBox === '' && s.boxes === 0, s);
    // typing again after Escape still works
    await keys('C', 'mouse'); await sleep(300);
    s = await state();
    check(`${L}: after Escape, keys search the queue again`, s.queueQ === 'C' && s.kbBox === 'C', s);
  }
  // outside this mode: Escape on the Queue with its search closed changes nothing, and Queue search still opens and closes as before
  await build('separate', { ...KB, keyboard_show_search: false }); await setTab('__r', 'queue');
  await p.keyboard.press('Escape'); await sleep(400);
  {
    let r = await cardState('__r');
    check('outside this mode: Escape on the closed Queue search changes nothing', r.queueSearch === false && r.queueQ === '', r);
    await tap(await centerOf('__r', 'button[data-action="queue-search"]'), 'touch'); await sleep(400);
    r = await cardState('__r');
    check('outside this mode: "Search queue" opens the Queue search as before', r.queueSearch === true && r.boxes === 1, r);
    const rc = await p.evaluate(() => { const r = window.__r.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 30 }; });
    await tap(rc, 'touch'); await sleep(200);
    await p.keyboard.press('Escape'); await sleep(400);
    r = await cardState('__r');
    check('outside this mode: Escape closes the open Queue search as before', r.queueSearch === false, r);
  }


  // ---- 6. On-screen keys on a Keyboard tab follow the other card tapped last, like physical keys ----
  const keyOn = (name, k) => p.evaluate((name, k) => window.__center(window[name].shadowRoot.querySelector('jb-keyboard')?.shadowRoot?.querySelector('button[data-key="k-' + k + '"]')), name, k);
  const tapTab = async (name, t, mode = 'touch') => { await tap(await centerOf(name, 'button.tab[data-tab="' + t + '"]'), mode); await sleep(400); };
  const clearAll = async (name) => { for (let i = 0; i < 4; i++) await p.keyboard.press('Backspace'); await sleep(400); };
  for (const disp of ['popup', 'always']) {
    const D = `Keyboard tab card (${disp})`;
    for (const mode of ['touch', 'mouse']) {
      await buildPair({ show_keyboard: true, keyboard_show_search: true, keyboard_display: disp });
      await setTab('__a', 'keyboard');
      await tapTab('__b', 'queue', mode);
      await tap(await keyOn('__a', 'P'), mode); await tap(await keyOn('__a', 'O'), mode); await sleep(500);
      let a = await cardState('__a'), b = await cardState('__b');
      check(`${D}, ${mode}: the other card's Queue tapped last, then PO on the Keyboard tab's on-screen keys, searches that Queue and not this card's own hidden Library`,
        b.tab === 'queue' && b.queueQ === 'PO' && a.searchQ === '' && a.kbBox === 'PO', { a, b });
      await tapTab('__b', 'queue', mode);
      await clearAll();
      await p.keyboard.type('po'); await sleep(600);
      a = await cardState('__a'); b = await cardState('__b');
      check(`${D}, ${mode}: the same PO on a physical keyboard searches the other card's Queue`, b.queueQ === 'PO' && a.searchQ === '', { a, b });

      // the Keyboard tab button itself: tap the other card's Queue, then open the Keyboard tab by tapping its tab button
      await buildPair({ show_keyboard: true, keyboard_show_search: true, keyboard_display: disp });
      await tapTab('__b', 'queue', mode);
      await tapTab('__a', 'keyboard', mode);
      await tap(await keyOn('__a', 'P'), mode); await tap(await keyOn('__a', 'O'), mode); await sleep(500);
      a = await cardState('__a'); b = await cardState('__b');
      check(`${D}, ${mode}: opening the Keyboard tab with its tab button after the other card's Queue was tapped keeps the keys on that Queue`,
        a.tab === 'keyboard' && b.queueQ === 'PO' && a.searchQ === '', { a, b });
    }
    // the Keyboard tab card's own other tab still counts: after tapping its own Library tab, then its Keyboard tab, keys go to its Library
    await buildPair({ show_keyboard: true, keyboard_show_search: true, keyboard_display: disp });
    await tapTab('__b', 'queue');
    await tapTab('__a', 'browse');
    await tapTab('__a', 'keyboard');
    await typeOn('__a', 'PO', 'touch'); await sleep(400);
    let a = await cardState('__a'), b = await cardState('__b');
    check(`${D}: after its own Library tab was tapped, its Keyboard tab's keys go to its own Library`, a.searchQ === 'PO' && b.queueQ === '', { a, b });
  }
  // ---- 8. While its Keyboard tab is showing, a header tap or a tab-bar-edge tap on the Keyboard tab card keeps the keys on the other card tapped last ----
  const headerPoint = (name) => p.evaluate((name) => window.__center(window[name].shadowRoot.querySelector('header.top')), name);
  const tabEdgePoint = (name) => p.evaluate((name) => { const nv = window[name].shadowRoot.querySelector('nav.tabs'); const r = nv.getBoundingClientRect(); return { x: r.left + 1, y: r.top + r.height / 2 }; }, name);
  const headerCtl = (name, sel) => p.evaluate((name, sel) => { const el = [...window[name].shadowRoot.querySelectorAll(sel)].find((x) => x.getBoundingClientRect().width > 0); return window.__center(el); }, name, sel);
  for (const disp of ['popup', 'always']) {
    for (const hdr of [true, false]) {
      const D = 'Keyboard tab card (' + disp + ', header ' + (hdr ? 'on' : 'off') + ')';
      for (const mode of ['touch', 'mouse']) {
        const spots = hdr ? [['header', headerPoint], ['speaker pill', (n) => headerCtl(n, '.pill')], ['More', (n) => headerCtl(n, '.pill.pmore')], ['tab-bar edge', tabEdgePoint]] : [['tab-bar edge', tabEdgePoint]];
        for (const [what, where] of spots) {
          for (const keysMode of ['onscreen', 'physical']) {
            await buildPair({ show_header: hdr, show_keyboard: true, keyboard_show_search: true, keyboard_display: disp });
            await setTab('__a', 'keyboard');
            await tapTab('__b', 'queue', mode);
            const spot = await where('__a');
            if (!spot) { check(D + ', ' + mode + ': ' + what + ' is on screen', false); continue; }
            await tap(spot, mode);
            await p.keyboard.press('Escape'); await sleep(300);
            if (keysMode === 'onscreen') { await tap(await keyOn('__a', 'P'), mode); await tap(await keyOn('__a', 'O'), mode); await sleep(500); }
            else { await p.keyboard.type('po'); await sleep(600); }
            const a = await cardState('__a'), b = await cardState('__b');
            check(D + ', ' + mode + ": other card's Queue tapped last, then a " + what + ' tap on the Keyboard tab card, ' + (keysMode === 'onscreen' ? 'on-screen' : 'physical') + ' PO searches that Queue',
              a.tab === 'keyboard' && b.queueQ === 'PO' && (a.searchQ ?? '') === '', { a, b });
          }
        }
        if (hdr) {
          // other tab buttons on the Keyboard tab card still count, with its header on
          await buildPair({ show_header: true, show_keyboard: true, keyboard_show_search: true, keyboard_display: disp });
          await setTab('__a', 'keyboard');
          await tapTab('__b', 'queue', mode);
          await tapTab('__a', 'browse', mode);
          await tapTab('__a', 'keyboard', mode);
          await tap(await keyOn('__a', 'P'), mode); await tap(await keyOn('__a', 'O'), mode); await sleep(500);
          const a = await cardState('__a'), b = await cardState('__b');
          check(D + ', ' + mode + ": its own Library tab tapped, then its Keyboard tab, on-screen PO still goes to its own Library", (a.searchQ ?? a.browseLq) === 'PO' && b.queueQ === '', { a, b });
        }
      }
    }
  }

  // a Keyboard tab card alone on the page: its keys fall back to its own Library
  await buildPair({ show_keyboard: true, keyboard_show_search: true, keyboard_display: 'popup' });
  await p.evaluate(async () => { window.__b.parentElement.remove(); await new Promise((r) => setTimeout(r, 600)); });
  await setTab('__a', 'keyboard');
  await typeOn('__a', 'PO', 'touch'); await sleep(400);
  {
    const a = await cardState('__a');
    check('Keyboard tab card alone on the page: its on-screen keys go to its own Library', a.searchQ === 'PO' && a.kbBox === 'PO', a);
  }

  // ---- 7. Escape clears the Keyboard card's search box whichever card was tapped last ----
  const tapCardTop = async (name) => { await tap(await p.evaluate((name) => { const r = window[name].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 8 }; }, name), 'touch'); await sleep(200); };
  for (const layout of ['separate', 'combined']) {
    const L = layout === 'separate' ? 'separate Library' : 'combined Library';
    for (const [t, field] of [['queue', 'queueQ'], ['browse', layout === 'separate' ? 'browseLq' : 'searchQ'], ['search', 'searchQ']]) {
      if (layout === 'combined' && t === 'search') continue;
      for (const who of ['__kb', '__r']) {
        await build(layout); await tapTab('__r', t);
        await keys('BL', 'touch'); await sleep(300);
        await tapCardTop(who);
        let s = await state();
        const typed = s[field] === 'BL' && s.kbBox === 'BL';
        await p.keyboard.press('Escape'); await sleep(600);
        s = await state();
        check(`${L}: ${t} text typed from the Keyboard card, ${who === '__kb' ? 'Keyboard card' : 'other card'} tapped last, Escape clears it and the box above the keyboard`,
          typed && s[field] === '' && s.kbBox === '' && s.boxes === 0 && s.tab === t, { typed, ...s });
      }
    }
  }
  // Escape still closes a hold sheet on the content card first and keeps the typed text
  for (const layout of ['separate', 'combined']) {
    const L = layout === 'separate' ? 'separate Library' : 'combined Library';
    await build(layout); await tapTab('__r', 'queue');
    await keys('E', 'touch'); await sleep(300);
    const row = await p.evaluate(() => window.__center([...window.__r.shadowRoot.querySelector('jb-queue').shadowRoot.querySelectorAll('.qr.next')].filter((e) => e.getBoundingClientRect().height > 10)[0]));
    await p.touchscreen.touchStart(row.x, row.y); await sleep(900); await p.touchscreen.touchEnd(); await sleep(500);
    const sheetOpen = () => p.evaluate(() => !!window.__r._sheet);
    const opened = await sheetOpen();
    await tap(await p.evaluate(() => { const r = window.__r.shadowRoot.querySelector('jb-hold-sheet').shadowRoot.querySelector('.sh').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 12 }; }), 'touch');
    await p.keyboard.press('Escape'); await sleep(500);
    let s = await state();
    check(`${L}: with a hold sheet open on the Queue, the first Escape closes the sheet and keeps the queue filter text`, opened && !(await sheetOpen()) && s.queueQ === 'E' && s.kbBox === 'E', { opened, ...s });
    await p.keyboard.press('Escape'); await sleep(500);
    s = await state();
    check(`${L}: the next Escape then clears the queue filter text and the box above the keyboard`, s.queueQ === '' && s.kbBox === '', s);
  }

  // ---- 5. Removed cards are dropped; a new content card is still followed ----
  await build('combined');
  await p.evaluate(async () => { window.__np.parentElement.remove(); window.__r.parentElement.remove(); await new Promise((r) => setTimeout(r, 500)); });
  await p.evaluate(async () => {
    const { hass } = await import('./mock-hass.js');
    const sec = document.querySelectorAll('hui-grid-section')[1];
    const n = await window.__mk({ show_now_playing: true, show_speakers: true, show_library: true, show_search: true, show_queue: true, library_layout: 'combined', default_tab: 'browse', keyboard: 'card', keyboard_display: 'popup' });
    window.__cell(sec, 584, 12, n); window.__r2 = n; await n.updateComplete; n.hass = hass; await new Promise((r) => setTimeout(r, 900));
  });
  await typeOn('__kb', 'BL', 'touch'); await sleep(500);
  {
    const r2 = await cardState('__r2');
    const kbq = await kbQuery();
    check('after the content card is removed and a new one added, typing on the Keyboard card reaches the new card', kbq === 'BL' && r2.searchQ === 'BL' && r2.boxes === 0, { kbq, r2 });
  }
} finally {
  await browser.close();
}
console.log(`\n${total - failures}/${total} KD-13 checks passed`);
process.exit(failures ? 1 : 0);
