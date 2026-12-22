// Phase 1.4: standalone Keyboard section, keyboard-only card without speaker entity, visual editor Keyboard group,
// card-linked keyboard routing across Library search, Queue search, and Separate Library filter, plus popup mode.
// Tested with real touch (touchscreen.tap), mouse (mouse.click), and physical keyboard at 1024x600.
// Usage: node test/keyboard-card.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 450) : ''}`); };
const J = JSON.stringify;

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'],
});

try {
  const p = await browser.newPage();
  await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1`);
  await p.waitForFunction('window.__ready === true');

  // 1. Config validation: keyboard-only requires NO entity; all-6-off throws
  const cfgChecks = await p.evaluate(() => {
    let kbOnlyOk = false, kbOnlyErr = '';
    try {
      const el = document.createElement('jukebox-card');
      el.setConfig({
        type: 'custom:jukebox-card',
        show_now_playing: false, show_speakers: false, show_library: false,
        show_search: false, show_queue: false, show_keyboard: true,
      });
      kbOnlyOk = true;
    } catch (e) { kbOnlyErr = e.message; }

    let allOffErr = '';
    try {
      const el = document.createElement('jukebox-card');
      el.setConfig({
        type: 'custom:jukebox-card', entity: 'media_player.test_group',
        show_header: false, show_now_playing: false, show_speakers: false, show_library: false,
        show_search: false, show_queue: false, show_keyboard: false,
      });
    } catch (e) { allOffErr = e.message; }

    return { kbOnlyOk, kbOnlyErr, allOffErr };
  });
  check('K1 keyboard-only card succeeds in setConfig without entity', cfgChecks.kbOnlyOk, J(cfgChecks));
  check('K2 all 7 sections off throws At least one section must be enabled.',
    cfgChecks.allOffErr.includes('At least one section must be enabled.'), J(cfgChecks));

  // 2. Multi-card dashboard at 1024x600: Library (keyboard: card) + Queue (keyboard: card) + Standalone Keyboard (always, NO entity)
  const setup = await p.evaluate(async () => {
    const { hass, onHass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    const layout = document.createElement('div');
    layout.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;grid-template-rows:330px 254px;gap:8px;padding:8px;width:1024px;height:600px;box-sizing:border-box;background:#111;';
    document.body.appendChild(layout);

    const makeCard = (id, cfg, gridCol = '') => {
      const box = document.createElement('div');
      box.style.cssText = `width:100%;height:100%;overflow:hidden;${gridCol ? 'grid-column:' + gridCol + ';' : ''}`;
      const el = document.createElement('jukebox-card');
      el.id = id;
      el.setConfig({ type: 'custom:jukebox-card', screensaver_minutes: 0, ...cfg });
      el.hass = hass;
      box.appendChild(el);
      layout.appendChild(box);
      return el;
    };

    const cLib = makeCard('c-lib', {
      entity: 'media_player.test_group',
      show_now_playing: false, show_speakers: false, show_queue: false,
      keyboard: 'card',
    });
    const cQueue = makeCard('c-queue', {
      entity: 'media_player.test_group',
      show_now_playing: false, show_speakers: false, show_library: false, show_search: false,
      keyboard: 'card',
    });
    const cKb = makeCard('c-kb', {
      show_now_playing: false, show_speakers: false, show_library: false,
      show_search: false, show_queue: false, show_keyboard: true,
      keyboard_display: 'always',
    }, '1 / -1');

    const all = [cLib, cQueue, cKb];
    onHass((h) => { for (const c of all) c.hass = h; });
    window.__kbCards = { cLib, cQueue, cKb };
    await Promise.all(all.map((c) => c.updateComplete));
    await new Promise((r) => setTimeout(r, 400));

    const libSv = cLib.shadowRoot.querySelector('jb-search')?.shadowRoot;
    const kbHasWarn = !!cKb.shadowRoot.querySelector('hui-warning');
    const kbHasNav = !!cKb.shadowRoot.querySelector('nav.tabs');
    const kbHasKeys = (cKb.shadowRoot.querySelector('jb-keyboard')?.shadowRoot?.querySelectorAll('button.k')?.length ?? 0) > 20;
    const kbRect = cKb.shadowRoot.querySelector('.app')?.getBoundingClientRect();
    return {
      libInlineKb: !!libSv?.querySelector('jb-keyboard'),
      libHasInput: !!libSv?.querySelector('input'),
      kbHasWarn, kbHasNav, kbHasKeys,
      kbW: Math.round(kbRect?.width ?? 0), kbH: Math.round(kbRect?.height ?? 0),
    };
  });
  check('K3 Library card in keyboard:card mode suppresses inline jb-keyboard and native input',
    !setup.libInlineKb && !setup.libHasInput, J(setup));
  check('K4 Standalone Keyboard card renders without speaker entity, no warning, no nav bar, scaled keys',
    !setup.kbHasWarn && !setup.kbHasNav && setup.kbHasKeys && setup.kbW >= 980 && setup.kbH >= 240, J(setup));

  // Helpers for real touch & mouse interaction on cKb keys
  const keyCenter = (cardKey, keyId) => p.evaluate((ck, id) => {
    const kb = window.__kbCards[ck].shadowRoot.querySelector('jb-keyboard');
    const btn = kb?.shadowRoot?.querySelector(`button[data-key="${id}"]`);
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, cardKey, keyId);

  const tapKey = async (keyId, via = 'touch') => {
    const pt = await keyCenter('cKb', keyId);
    if (!pt) throw new Error('Key not found: ' + keyId);
    if (via === 'mouse') await p.mouse.click(pt.x, pt.y);
    else await p.touchscreen.tap(pt.x, pt.y);
    await sleep(50);
  };

  // 3. Tap Library search box (touch) -> highlighted -> type JAZZ via standalone Keyboard card (touch + mouse) -> backspace -> clear
  const libCenter = await p.evaluate(() => {
    const r = window.__kbCards.cLib.shadowRoot.querySelector('jb-search').shadowRoot.querySelector('.qbar').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await p.touchscreen.tap(libCenter.x, libCenter.y);
  await sleep(100);
  const libTargeted = await p.evaluate(() =>
    window.__kbCards.cLib.shadowRoot.querySelector('jb-search').shadowRoot.querySelector('.qbar').classList.contains('kb-targeted'));
  check('K5 tapping Library search highlights .qbar.kb-targeted', libTargeted);

  await tapKey('k-J', 'touch'); await tapKey('k-A', 'touch'); await tapKey('k-Z', 'mouse'); await tapKey('k-Z', 'mouse');
  await sleep(120);
  const afterLibType = await p.evaluate(() => window.__kbCards.cLib.shadowRoot.querySelector('jb-search')._query);
  check('K6 standalone Keyboard card types JAZZ live into Library search (touch + mouse)', afterLibType === 'JAZZ', afterLibType);

  await tapKey('k-bksp', 'touch');
  const afterBksp = await p.evaluate(() => window.__kbCards.cLib.shadowRoot.querySelector('jb-search')._query);
  check('K7 backspace removes last character from Library search', afterBksp === 'JAZ', afterBksp);

  await tapKey('k-clear', 'mouse');
  const afterClear = await p.evaluate(() => window.__kbCards.cLib.shadowRoot.querySelector('jb-search')._query);
  check('K8 clear empties Library search', afterClear === '', afterClear);

  // 4. Open Queue search -> highlight moves from Library to Queue -> typing routes to Queue search
  const queueBtnCenter = await p.evaluate(() => {
    const r = window.__kbCards.cQueue.shadowRoot.querySelector('jb-queue').shadowRoot.querySelector('button[data-action="queue-search"]').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await p.touchscreen.tap(queueBtnCenter.x, queueBtnCenter.y);
  await sleep(150);
  const queueSwitch = await p.evaluate(() => {
    const libStill = window.__kbCards.cLib.shadowRoot.querySelector('jb-search').shadowRoot.querySelector('.qbar').classList.contains('kb-targeted');
    const qv = window.__kbCards.cQueue.shadowRoot.querySelector('jb-queue');
    const qTargeted = qv.shadowRoot.querySelector('.qsq')?.classList.contains('kb-targeted') ?? false;
    const qInlineKb = !!qv.shadowRoot.querySelector('jb-keyboard');
    return { libStill, qTargeted, qInlineKb };
  });
  check('K9 opening Queue search moves active highlight to Queue and suppresses inline Queue keyboard',
    !queueSwitch.libStill && queueSwitch.qTargeted && !queueSwitch.qInlineKb, J(queueSwitch));

  await tapKey('k-M', 'touch'); await tapKey('k-I', 'touch'); await tapKey('k-L', 'mouse');
  const afterQueueType = await p.evaluate(() => ({
    q: window.__kbCards.cQueue.shadowRoot.querySelector('jb-queue')._q,
    lib: window.__kbCards.cLib.shadowRoot.querySelector('jb-search')._query,
  }));
  check('K10 standalone Keyboard card now routes keystrokes to Queue search only (MIL)',
    afterQueueType.q === 'MIL' && afterQueueType.lib === '', J(afterQueueType));

  // 5. Physical keyboard works on active card too
  await p.mouse.click(libCenter.x, libCenter.y);
  await sleep(80);
  await p.keyboard.press('KeyR');
  await p.keyboard.press('KeyO');
  await sleep(60);
  const hwLib = await p.evaluate(() => window.__kbCards.cLib.shadowRoot.querySelector('jb-search')._query);
  check('K11 physical keyboard types into focused card-mode Library search (RO)', hwLib === 'RO', hwLib);

  // 6. Separate Library Filter + Popup mode (keyboard_display: 'popup')
  await p.evaluate(async () => {
    const { hass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    const box1 = document.createElement('div');
    box1.style.cssText = 'width:800px;height:520px;overflow:hidden;';
    const cSep = document.createElement('jukebox-card');
    cSep.setConfig({
      type: 'custom:jukebox-card', entity: 'media_player.test_group',
      library_layout: 'separate',
      show_now_playing: false, show_speakers: false, show_queue: false,
      keyboard: 'card', screensaver_minutes: 0,
    });
    cSep.hass = hass;
    box1.appendChild(cSep);
    document.body.appendChild(box1);

    const cPop = document.createElement('jukebox-card');
    cPop.setConfig({
      type: 'custom:jukebox-card',
      show_now_playing: false, show_speakers: false, show_library: false,
      show_search: false, show_queue: false, show_keyboard: true,
      keyboard_display: 'popup',
    });
    cPop.hass = hass;
    document.body.appendChild(cPop);

    window.__kbCards = { cSep, cKb: cPop };
    await Promise.all([cSep.updateComplete, cPop.updateComplete]);
    await new Promise((r) => setTimeout(r, 400));
  });

  const closedBefore = await p.evaluate(() =>
    window.__kbCards.cKb.shadowRoot.querySelector('[data-kb-popup]')?.getAttribute('data-kb-popup'));

  // Tap Filter button in separate Library tab
  const fltCenter = await p.evaluate(() => {
    const bv = window.__kbCards.cSep.shadowRoot.querySelector('jb-browse');
    const r = bv?.shadowRoot?.querySelector('button[data-act="filter"]')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (fltCenter) await p.touchscreen.tap(fltCenter.x, fltCenter.y);
  await sleep(180);

  const openState = await p.evaluate(() => {
    const bv = window.__kbCards.cSep.shadowRoot.querySelector('jb-browse');
    return {
      openAfter: window.__kbCards.cKb.shadowRoot.querySelector('[data-kb-popup]')?.getAttribute('data-kb-popup'),
      filterTargeted: bv?.shadowRoot?.querySelector('.lfq')?.classList.contains('kb-targeted') ?? false,
      filterInlineKb: !!bv?.shadowRoot?.querySelector('jb-keyboard'),
    };
  });

  await tapKey('k-B', 'touch');
  await tapKey('k-A', 'touch');
  await sleep(80);
  const filterVal = await p.evaluate(() => window.__kbCards.cSep.shadowRoot.querySelector('jb-browse')._lq);

  // Dismiss popup via Hide keyboard handle
  const hideCenter = await p.evaluate(() => {
    const r = window.__kbCards.cKb.shadowRoot.querySelector('jb-keyboard')?.shadowRoot?.querySelector('.kb-handle')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (hideCenter) await p.touchscreen.tap(hideCenter.x, hideCenter.y);
  await sleep(120);
  const closedAfter = await p.evaluate(() =>
    window.__kbCards.cKb.shadowRoot.querySelector('[data-kb-popup]')?.getAttribute('data-kb-popup'));

  check('K12 popup Keyboard starts closed, opens when separate Library filter is tapped, types BA, and dismisses cleanly',
    closedBefore === 'closed' &&
    openState.openAfter === 'open' &&
    openState.filterTargeted &&
    !openState.filterInlineKb &&
    filterVal === 'BA' &&
    closedAfter === 'closed',
    J({ closedBefore, ...openState, filterVal, closedAfter }));


  // Phase 1.5: physical Escape closes the pop-up Keyboard even though the Library card (not the Keyboard card) was tapped last
  const state = () => p.evaluate(() => ({
    popup: window.__kbCards.cKb.shadowRoot.querySelector('[data-kb-popup]')?.getAttribute('data-kb-popup'),
    filter: window.__kbCards.cSep.shadowRoot.querySelector('jb-browse')._lq,
  }));
  const lfqCenter = await p.evaluate(() => {
    const r = window.__kbCards.cSep.shadowRoot.querySelector('jb-browse')?.shadowRoot?.querySelector('.lfq')?.getBoundingClientRect();
    return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (lfqCenter) await p.touchscreen.tap(lfqCenter.x, lfqCenter.y);
  await sleep(180);
  const reopened = await state();
  await p.keyboard.press('Escape');
  await sleep(150);
  const afterEsc = await state();
  check('K13 physical Escape closes the pop-up Keyboard after tapping a search box on another card, and keeps the typed filter',
    reopened.popup === 'open' && afterEsc.popup === 'closed' && afterEsc.filter === 'BA', J({ reopened, afterEsc }));

  // Phase 1.7: standalone Keyboard card sizing
  const kbOnly = { type: 'custom:jukebox-card', screensaver_minutes: 0, show_now_playing: false, show_speakers: false,
    show_library: false, show_search: false, show_queue: false, show_keyboard: true, keyboard_display: 'always' };
  const measureKb = (id) => p.evaluate((id) => {
    const el = window.__kbSize[id];
    const sr = el.shadowRoot;
    const keys = [...(sr.querySelector('jb-keyboard')?.shadowRoot?.querySelectorAll('button.k') ?? [])]
      .map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    const cr = el.getBoundingClientRect();
    const app = sr.querySelector('.app.kb-only')?.getBoundingClientRect();
    const outside = keys.filter((r) => r.top < cr.top - 0.5 || r.bottom > cr.bottom + 0.5 || r.left < cr.left - 0.5 || r.right > cr.right + 0.5).length;
    return {
      cardH: Math.round(cr.height), cardTop: Math.round(cr.top), appH: Math.round(app?.height ?? 0),
      gapTop: keys.length ? Math.round(Math.min(...keys.map((r) => r.top)) - cr.top) : null,
      gapBottom: keys.length ? Math.round(cr.bottom - Math.max(...keys.map((r) => r.bottom))) : null,
      minKeyH: keys.length ? Math.round(Math.min(...keys.map((r) => r.height)) * 10) / 10 : null,
      keys: keys.length, keysOutside: outside, auto: el.hasAttribute('data-kb-auto'),
      vh: window.innerHeight,
    };
  }, id);

  // K14: auto-height wrapper (like HA hui-card in masonry) placed low on the page, below a tall card
  await p.evaluate(async (cfg) => {
    const { hass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;background:#111;';
    const col = document.createElement('div');
    col.style.cssText = 'width:1008px;margin:8px;display:flex;flex-direction:column;gap:8px;';
    document.body.appendChild(col);
    const above = document.createElement('div');
    above.style.cssText = 'height:420px;background:#333;flex:none;';
    col.appendChild(above);
    const hui = document.createElement('hui-card'); // auto-height wrapper, as HA masonry uses
    hui.style.display = 'block';
    const kb = document.createElement('jukebox-card');
    kb.setConfig(cfg);
    kb.hass = hass;
    hui.appendChild(kb);
    col.appendChild(hui);
    // and a Sections cell with rows: auto (no fixed height) holding the same card
    const cell = document.createElement('div');
    cell.className = 'card';
    cell.style.cssText = 'position:relative;';
    const hui2 = document.createElement('hui-card');
    hui2.style.display = 'block';
    const kb2 = document.createElement('jukebox-card');
    kb2.setConfig(cfg);
    kb2.hass = hass;
    hui2.appendChild(kb2);
    cell.appendChild(hui2);
    col.appendChild(cell);
    window.__kbSize = { low: kb, cellAuto: kb2 };
    await Promise.all([kb.updateComplete, kb2.updateComplete]);
    await new Promise((r) => setTimeout(r, 600));
  }, kbOnly);
  const low = await measureKb('low');
  const cellAuto = await measureKb('cellAuto');
  const hugs = (m) => m.keys > 20 && m.cardTop > 300 && m.gapTop !== null && m.gapTop >= 0 && m.gapTop <= 24
    && m.gapBottom >= 0 && m.gapBottom <= 24 && m.cardH < 420 && m.cardH < m.vh && m.minKeyH >= 48;
  check('K14 standalone Keyboard card low on the page in an auto-height wrapper hugs the keys (gaps <= 24px, not stretched to the screen, keys >= 48px)',
    hugs(low), J(low));
  check('K14b standalone Keyboard card in a Sections cell with rows: auto hugs the keys the same way',
    cellAuto.keys > 20 && cellAuto.gapTop >= 0 && cellAuto.gapTop <= 24 && cellAuto.gapBottom >= 0 && cellAuto.gapBottom <= 24
    && cellAuto.cardH < 420 && cellAuto.minKeyH >= 48 && Math.abs(cellAuto.cardH - low.cardH) <= 1, J({ cellAuto, low }));

  // K15: explicitly sized container 900x360, and a Sections cell with a fixed row count (6 rows = 376px)
  await p.evaluate(async (cfg) => {
    const { hass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    const box = document.createElement('div');
    box.style.cssText = 'width:900px;height:360px;overflow:hidden;margin:8px;';
    const kb = document.createElement('jukebox-card');
    kb.setConfig(cfg);
    kb.hass = hass;
    box.appendChild(kb);
    document.body.appendChild(box);
    const cell = document.createElement('div');
    cell.className = 'card fit-rows';
    cell.style.cssText = 'width:900px;height:376px;position:relative;margin:8px;';
    const hui = document.createElement('hui-card');
    hui.style.display = 'block';
    const kb2 = document.createElement('jukebox-card');
    kb2.setConfig(cfg);
    kb2.hass = hass;
    hui.appendChild(kb2);
    cell.appendChild(hui);
    document.body.appendChild(cell);
    window.__kbSize = { box: kb, cell: kb2 };
    await Promise.all([kb.updateComplete, kb2.updateComplete]);
    await new Promise((r) => setTimeout(r, 600));
  }, kbOnly);
  const boxed = await measureKb('box');
  const cellFixed = await measureKb('cell');
  const fits = (m, h) => m.keys > 20 && Math.abs(m.cardH - h) <= 1 && Math.abs(m.appH - h) <= 1 && m.keysOutside === 0
    && m.gapTop >= 0 && m.gapBottom >= 0 && m.minKeyH >= 48 && !m.auto;
  check('K15 standalone Keyboard card in an explicit 900x360 container fits it with no clipping and keys >= 48px',
    fits(boxed, 360), J(boxed));
  check('K15b standalone Keyboard card in a Sections cell with 6 fixed rows fills the 376px cell with no clipping and keys >= 48px',
    fits(cellFixed, 376), J(cellFixed));

  // K15c: resizing that fixed Sections cell taller (resize observer / refit) keeps filling it
  await p.evaluate(() => { window.__kbSize.cell.parentElement.parentElement.style.height = '504px'; });
  await sleep(500);
  const cellTaller = await measureKb('cell');
  check('K15c making the fixed Sections cell taller (8 rows) makes the Keyboard card fill the new 504px height',
    fits(cellTaller, 504), J(cellTaller));
  await p.close();
} finally {
  await browser.close();
}

console.log(`\n${total - failures}/${total} keyboard-card e2e checks passed`);
process.exit(failures ? 1 : 0);
