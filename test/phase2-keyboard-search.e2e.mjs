// Phase 2.5 E2E: keyboard_display ('always' vs 'popup') on all built-in keyboard surfaces (combined Library,
// Queue search, separate Library filter), standalone popup Keyboard card with show_header unset/true,
// keyboard_show_search live-synced Search box above Keyboard card, and library_show_search: false.
// Phase 2.6: pop-up keyboard in the top layer on a small Search card of a multi-card Sections dashboard, category chips vs
// keyboard on a short narrow Search card (always), standalone popup Keyboard card keeps height 0 while open.
// Tested at 1024x600 with real HA default dark theme, realistic generic speaker names, touch, mouse, and physical keyboard.
// Usage: node test/phase2-keyboard-search.e2e.mjs [--shots /path/to/dir]
import puppeteer from 'puppeteer-core';
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const shotsIdx = process.argv.indexOf('--shots');
const SHOTS_DIR = shotsIdx >= 0 ? process.argv[shotsIdx + 1] : '';
if (SHOTS_DIR) mkdirSync(SHOTS_DIR, { recursive: true });

const HA_DARK_CSS = readFileSync(new URL('../dev/themes/ha-default-dark.css', import.meta.url), 'utf8');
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
  await p.setRequestInterception(true);
  p.on('request', async (req) => {
    if (/mock-ma\.js/.test(req.url())) {
      const t = await (await fetch(req.url())).text();
      const body = t.replace("name: 'Indoor'", "name: 'Living Room'")
        .replace("'Zone A'", "'Dining Room'")
        .replace("'Zone B'", "'Office'")
        .replace("'Zone C'", "'Patio'")
        .replace("'Zone D'", "'Bedroom'");
      return req.respond({ status: 200, contentType: 'application/javascript', body });
    }
  });
  await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1&ma=many`);
  await p.waitForFunction('window.__ready === true');
  await p.addStyleTag({ content: HA_DARK_CSS });

  // =========================================================================
  // 1. Built-in keyboard: 'on_screen' + keyboard_display: 'popup' on Combined Library (1024x600)
  // =========================================================================
  const libPopupInit = await p.evaluate(async () => {
    const { hass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;padding:0;background:var(--primary-background-color, #111);width:1024px;height:600px;overflow:hidden;';
    const card = document.createElement('jukebox-card');
    card.setConfig({
      type: 'custom:jukebox-card',
      entity: 'media_player.indoor',
      screensaver_minutes: 0,
      default_tab: 'browse',
      keyboard: 'on_screen',
      keyboard_display: 'popup',
    });
    card.hass = hass;
    document.body.appendChild(card);
    window.__card = card;
    await card.updateComplete;
    await new Promise((r) => setTimeout(r, 450));
    const sv = card.shadowRoot.querySelector('jb-search');
    const sr = sv?.shadowRoot;
    const resRect = sr?.querySelector('section.res')?.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    return {
      inlineKb: !!sr?.querySelector('.sx > jb-keyboard'),
      popupOpen: !!sr?.querySelector('[data-kb-popup="open"]'),
      resW: Math.round(resRect?.width ?? 0),
      cardW: Math.round(cardRect.width),
      hasQbar: !!sr?.querySelector('.qbar'),
    };
  });
  check('P1 built-in on_screen + popup on Combined Library starts closed with full-width grid at 1024x600',
    !libPopupInit.inlineKb && !libPopupInit.popupOpen && libPopupInit.hasQbar && libPopupInit.resW >= libPopupInit.cardW - 80,
    J(libPopupInit));

  // Tap search box -> opens bottom popup sheet
  const qbarPt = await p.evaluate(() => {
    const r = window.__card.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('.qbar')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (qbarPt) await p.touchscreen.tap(qbarPt.x, qbarPt.y);
  await sleep(220);

  const libPopupOpen = await p.evaluate(() => {
    const sr = window.__card.shadowRoot.querySelector('jb-search')?.shadowRoot;
    const sheet = sr?.querySelector('.kb-popup-sheet');
    const scrim = sr?.querySelector('.kb-popup-scrim');
    const kb = sheet?.querySelector('jb-keyboard');
    const keys = [...(kb?.shadowRoot?.querySelectorAll('button.k') ?? [])].map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    const sRect = sheet?.getBoundingClientRect();
    const minKeyH = keys.length ? Math.min(...keys.map((r) => r.height)) : 0;
    const handle = kb?.shadowRoot?.querySelector('.kb-handle')?.getBoundingClientRect();
    return {
      open: !!sheet && !!scrim,
      inViewport: !!sRect && sRect.top >= 0 && sRect.bottom <= 601 && sRect.left >= 0 && sRect.right <= 1025,
      sheetH: Math.round(sRect?.height ?? 0),
      minKeyH: Math.round(minKeyH * 10) / 10,
      hasHandle: !!handle && handle.height >= 47.5,
      keys: keys.length,
    };
  });
  check('P2 tapping Library search box opens bottom pop-up keyboard sheet with >=48px keys and Hide handle',
    libPopupOpen.open && libPopupOpen.inViewport && libPopupOpen.minKeyH >= 47.5 && libPopupOpen.hasHandle && libPopupOpen.keys > 20,
    J(libPopupOpen));

  // Type 'J' and 'A' via touch + mouse on the popup keyboard
  const tapPopupKey = async (keyId, mode = 'touch') => {
    const pt = await p.evaluate((id) => {
      const kb = window.__card.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('.kb-popup-sheet jb-keyboard');
      const r = kb?.shadowRoot?.querySelector(`button[data-key="${id}"]`)?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    }, keyId);
    if (!pt) throw new Error('missing key ' + keyId);
    if (mode === 'touch') await p.touchscreen.tap(pt.x, pt.y);
    else await p.mouse.click(pt.x, pt.y);
    await sleep(60);
  };
  await tapPopupKey('k-J', 'touch');
  await tapPopupKey('k-A', 'mouse');
  await sleep(150);

  if (SHOTS_DIR) {
    await p.screenshot({ path: join(SHOTS_DIR, 'kb-popup-onscreen.png') });
  }

  // Close via Hide handle -> preserves query
  const hidePt = await p.evaluate(() => {
    const kb = window.__card.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('.kb-popup-sheet jb-keyboard');
    const r = kb?.shadowRoot?.querySelector('.kb-handle')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (hidePt) await p.touchscreen.tap(hidePt.x, hidePt.y);
  await sleep(150);
  const afterHide = await p.evaluate(() => {
    const sr = window.__card.shadowRoot.querySelector('jb-search')?.shadowRoot;
    return {
      open: !!sr?.querySelector('.kb-popup-sheet'),
      query: sr?.querySelector('[data-query]')?.getAttribute('data-query') ?? '',
    };
  });
  check('P3 tapping Hide closes built-in pop-up keyboard and preserves typed query',
    !afterHide.open && afterHide.query === 'JA', J(afterHide));

  // Reopen, then close via scrim tap -> preserves query
  if (qbarPt) await p.mouse.click(qbarPt.x, qbarPt.y);
  await sleep(150);
  await p.touchscreen.tap(512, 40); // top scrim area
  await sleep(150);
  const afterScrim = await p.evaluate(() => {
    const sr = window.__card.shadowRoot.querySelector('jb-search')?.shadowRoot;
    return {
      open: !!sr?.querySelector('.kb-popup-sheet'),
      query: sr?.querySelector('[data-query]')?.getAttribute('data-query') ?? '',
    };
  });
  check('P4 tapping scrim closes built-in pop-up keyboard and preserves typed query',
    !afterScrim.open && afterScrim.query === 'JA', J(afterScrim));

  // Reopen, then press physical Escape -> closes popup preserving query
  if (qbarPt) await p.touchscreen.tap(qbarPt.x, qbarPt.y);
  await sleep(150);
  await p.keyboard.press('Escape');
  await sleep(150);
  const afterEsc = await p.evaluate(() => {
    const sr = window.__card.shadowRoot.querySelector('jb-search')?.shadowRoot;
    return {
      open: !!sr?.querySelector('.kb-popup-sheet'),
      query: sr?.querySelector('[data-query]')?.getAttribute('data-query') ?? '',
    };
  });
  check('P5 physical Escape closes built-in pop-up keyboard and preserves typed query',
    !afterEsc.open && afterEsc.query === 'JA', J(afterEsc));

  // =========================================================================
  // 2. Built-in on_screen + popup on Queue search
  // =========================================================================
  const queueTabPt = await p.evaluate(() => {
    const r = window.__card.shadowRoot.querySelector('button[data-tab="queue"]')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (queueTabPt) await p.touchscreen.tap(queueTabPt.x, queueTabPt.y);
  await sleep(250);
  const qSearchBtn = await p.evaluate(() => {
    const r = window.__card.shadowRoot.querySelector('jb-queue')?.shadowRoot?.querySelector('button[data-action="queue-search"]')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (qSearchBtn) await p.touchscreen.tap(qSearchBtn.x, qSearchBtn.y);
  await sleep(180);

  const qPopupClosed = await p.evaluate(() => {
    const sr = window.__card.shadowRoot.querySelector('jb-queue')?.shadowRoot;
    return {
      inlineKb: !!sr?.querySelector('jb-keyboard.qkbd'),
      popupOpen: !!sr?.querySelector('.kb-popup-sheet'),
      hasBox: !!sr?.querySelector('.qsq'),
    };
  });
  check('P6 Queue search in on_screen + popup starts with no inline keyboard and popup closed',
    !qPopupClosed.inlineKb && !qPopupClosed.popupOpen && qPopupClosed.hasBox, J(qPopupClosed));

  const qsqPt = await p.evaluate(() => {
    const r = window.__card.shadowRoot.querySelector('jb-queue')?.shadowRoot?.querySelector('.qsq')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (qsqPt) await p.touchscreen.tap(qsqPt.x, qsqPt.y);
  await sleep(180);
  const qKeyPt = await p.evaluate(() => {
    const kb = window.__card.shadowRoot.querySelector('jb-queue')?.shadowRoot?.querySelector('.kb-popup-sheet jb-keyboard');
    const r = kb?.shadowRoot?.querySelector('button[data-key="k-R"]')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (qKeyPt) await p.touchscreen.tap(qKeyPt.x, qKeyPt.y);
  await sleep(100);
  const qHidePt = await p.evaluate(() => {
    const kb = window.__card.shadowRoot.querySelector('jb-queue')?.shadowRoot?.querySelector('.kb-popup-sheet jb-keyboard');
    const r = kb?.shadowRoot?.querySelector('.kb-handle')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (qHidePt) await p.touchscreen.tap(qHidePt.x, qHidePt.y);
  await sleep(120);
  const qAfter = await p.evaluate(() => {
    const sr = window.__card.shadowRoot.querySelector('jb-queue')?.shadowRoot;
    return {
      open: !!sr?.querySelector('.kb-popup-sheet'),
      query: sr?.querySelector('.qsq')?.getAttribute('data-query') ?? '',
    };
  });
  check('P7 tapping Queue search box opens popup, types R, and Hide closes preserving R',
    !!qKeyPt && !qAfter.open && qAfter.query === 'R', J({ qKeyPt: !!qKeyPt, qAfter }));

  // =========================================================================
  // 3. Built-in on_screen + popup on Separate Library filter
  // =========================================================================
  const sepPopup = await p.evaluate(async () => {
    const { hass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    const card = document.createElement('jukebox-card');
    card.setConfig({
      type: 'custom:jukebox-card',
      entity: 'media_player.indoor',
      screensaver_minutes: 0,
      library_layout: 'separate',
      default_tab: 'browse',
      keyboard: 'on_screen',
      keyboard_display: 'popup',
    });
    card.hass = hass;
    document.body.appendChild(card);
    window.__card = card;
    await card.updateComplete;
    await new Promise((r) => setTimeout(r, 400));
    const flt = card.shadowRoot.querySelector('jb-browse')?.shadowRoot?.querySelector('button[data-act="filter"]')?.getBoundingClientRect();
    return flt ? { x: flt.left + flt.width / 2, y: flt.top + flt.height / 2 } : null;
  });
  if (sepPopup) await p.touchscreen.tap(sepPopup.x, sepPopup.y);
  await sleep(180);
  const sepBeforeTap = await p.evaluate(() => {
    const sr = window.__card.shadowRoot.querySelector('jb-browse')?.shadowRoot;
    return {
      inlineKb: !!sr?.querySelector('.lkcol jb-keyboard'),
      popupOpen: !!sr?.querySelector('.kb-popup-sheet'),
      hasBox: !!sr?.querySelector('.lfq'),
    };
  });
  const lfqPt = await p.evaluate(() => {
    const r = window.__card.shadowRoot.querySelector('jb-browse')?.shadowRoot?.querySelector('.lfq')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (lfqPt) await p.touchscreen.tap(lfqPt.x, lfqPt.y);
  await sleep(180);
  const bKeyPt = await p.evaluate(() => {
    const kb = window.__card.shadowRoot.querySelector('jb-browse')?.shadowRoot?.querySelector('.kb-popup-sheet jb-keyboard');
    const r = kb?.shadowRoot?.querySelector('button[data-key="k-M"]')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (bKeyPt) await p.touchscreen.tap(bKeyPt.x, bKeyPt.y);
  await sleep(100);
  const bHidePt = await p.evaluate(() => {
    const kb = window.__card.shadowRoot.querySelector('jb-browse')?.shadowRoot?.querySelector('.kb-popup-sheet jb-keyboard');
    const r = kb?.shadowRoot?.querySelector('.kb-handle')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (bHidePt) await p.touchscreen.tap(bHidePt.x, bHidePt.y);
  await sleep(120);
  const sepAfter = await p.evaluate(() => {
    const bv = window.__card.shadowRoot.querySelector('jb-browse');
    return {
      open: !!bv?.shadowRoot?.querySelector('.kb-popup-sheet'),
      query: bv?._lq ?? '',
      hasBox: !!bv?.shadowRoot?.querySelector('.lfq'),
    };
  });
  check('P8 Separate Library filter in on_screen + popup starts closed, opens popup on tap, types M, Hide preserves M',
    !sepBeforeTap.inlineKb && !sepBeforeTap.popupOpen && sepBeforeTap.hasBox && !!bKeyPt && !sepAfter.open && sepAfter.query === 'M' && sepAfter.hasBox,
    J({ sepBeforeTap, bKeyPt: !!bKeyPt, sepAfter }));

  // =========================================================================
  // 4. Built-in on_screen + always (default) stays unchanged
  // =========================================================================
  const alwaysState = await p.evaluate(async () => {
    const { hass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    const card = document.createElement('jukebox-card');
    card.setConfig({
      type: 'custom:jukebox-card',
      entity: 'media_player.indoor',
      screensaver_minutes: 0,
      default_tab: 'browse',
      keyboard: 'on_screen',
      keyboard_display: 'always',
    });
    card.hass = hass;
    document.body.appendChild(card);
    await card.updateComplete;
    await new Promise((r) => setTimeout(r, 350));
    const sr = card.shadowRoot.querySelector('jb-search')?.shadowRoot;
    return {
      inlineKb: !!sr?.querySelector('.sx > jb-keyboard'),
      popupOpen: !!sr?.querySelector('.kb-popup-sheet'),
    };
  });
  check('P9 built-in on_screen + always keeps inline keyboard pinned open',
    alwaysState.inlineKb && !alwaysState.popupOpen, J(alwaysState));

  // =========================================================================
  // 5. Standalone Keyboard card with keyboard_display: 'popup' works even when show_header is true or unset
  // =========================================================================
  const popupWithHdr = await p.evaluate(async () => {
    const { hass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    const lib = document.createElement('jukebox-card');
    lib.setConfig({
      type: 'custom:jukebox-card',
      entity: 'media_player.indoor',
      screensaver_minutes: 0,
      show_now_playing: false, show_speakers: false, show_queue: false,
      keyboard: 'card',
    });
    lib.hass = hass;
    const kbTrue = document.createElement('jukebox-card');
    kbTrue.setConfig({
      type: 'custom:jukebox-card',
      show_header: true,
      show_now_playing: false, show_speakers: false, show_library: false,
      show_search: false, show_queue: false, show_keyboard: true,
      keyboard_display: 'popup',
      keyboard_show_search: true,
    });
    kbTrue.hass = hass;
    document.body.append(lib, kbTrue);
    window.__popCards = { lib, kbTrue };
    await Promise.all([lib.updateComplete, kbTrue.updateComplete]);
    await new Promise((r) => setTimeout(r, 350));
    return {
      collapsed: kbTrue.hasAttribute('data-kb-collapsed'),
      state: kbTrue.shadowRoot.querySelector('[data-kb-popup]')?.getAttribute('data-kb-popup'),
      hasHeader: !!kbTrue.shadowRoot.querySelector('.top'),
    };
  });
  check('P10 standalone Keyboard card with show_header: true + keyboard_display: popup enters popup mode without entity',
    popupWithHdr.collapsed && popupWithHdr.state === 'closed' && !popupWithHdr.hasHeader, J(popupWithHdr));

  // Tap Library search box -> popup opens WITH search bar above keys
  const libQbarPt = await p.evaluate(() => {
    const r = window.__popCards.lib.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('.qbar')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (libQbarPt) await p.touchscreen.tap(libQbarPt.x, libQbarPt.y);
  await sleep(200);
  const popOpenCheck = await p.evaluate(() => {
    const sr = window.__popCards.kbTrue.shadowRoot;
    const sbar = sr.querySelector('.kb-sbar')?.getBoundingClientRect();
    const kb = sr.querySelector('jb-keyboard')?.getBoundingClientRect();
    return {
      state: sr.querySelector('[data-kb-popup]')?.getAttribute('data-kb-popup'),
      hasSbar: !!sbar && sbar.height >= 47.5,
      sbarAboveKb: !!sbar && !!kb && sbar.bottom <= kb.top + 1,
    };
  });
  check('P11 tapping linked Library opens popup Keyboard card with Search box directly above keys',
    popOpenCheck.state === 'open' && popOpenCheck.hasSbar && popOpenCheck.sbarAboveKb, J(popOpenCheck));

  // =========================================================================
  // 6. Split layout at 1024x600: Standalone Keyboard card (always + keyboard_show_search: true)
  //    + Library card (keyboard: 'card', library_show_search: false) + Queue card (keyboard: 'card')
  // =========================================================================
  const splitSetup = await p.evaluate(async () => {
    const { hass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;padding:0;background:var(--primary-background-color, #111);width:1024px;height:600px;overflow:hidden;';
    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;grid-template-rows:220px 356px;gap:8px;padding:8px;width:1024px;height:600px;box-sizing:border-box;';
    document.body.appendChild(grid);

    const mount = (cfg, col = '') => {
      const wrap = document.createElement('div');
      wrap.style.cssText = `width:100%;height:100%;overflow:hidden;${col ? 'grid-column:' + col + ';' : ''}`;
      const el = document.createElement('jukebox-card');
      el.setConfig({ type: 'custom:jukebox-card', screensaver_minutes: 0, ...cfg });
      el.hass = hass;
      wrap.appendChild(el);
      grid.appendChild(wrap);
      return el;
    };

    const cLib = mount({
      entity: 'media_player.indoor',
      show_header: false, show_now_playing: false, show_speakers: false, show_queue: false,
      keyboard: 'card',
      library_show_search: false,
    });
    const cQueue = mount({
      entity: 'media_player.indoor',
      show_header: false, show_now_playing: false, show_speakers: false, show_library: false, show_search: false,
      keyboard: 'card',
    });
    const cKb = mount({
      show_header: false, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false,
      show_keyboard: true,
      keyboard_display: 'always',
      keyboard_show_search: true,
    }, '1 / -1');

    window.__split = { cLib, cQueue, cKb };
    await Promise.all([cLib.updateComplete, cQueue.updateComplete, cKb.updateComplete]);
    await new Promise((r) => setTimeout(r, 450));

    const libSr = cLib.shadowRoot.querySelector('jb-search')?.shadowRoot;
    const kbSr = cKb.shadowRoot;
    const sbarR = kbSr.querySelector('.kb-sbar')?.getBoundingClientRect();
    const kbR = kbSr.querySelector('jb-keyboard')?.getBoundingClientRect();
    const keys = [...(kbSr.querySelector('jb-keyboard')?.shadowRoot?.querySelectorAll('button.k') ?? [])].map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    return {
      libHasQbar: !!libSr?.querySelector('.qbar'),
      libHasCats: (libSr?.querySelectorAll('.lcats button')?.length ?? 0) > 0,
      kbHasSbar: !!sbarR && sbarR.height >= 47.5,
      sbarAboveKb: !!sbarR && !!kbR && sbarR.bottom <= kbR.top + 1,
      minKeyH: keys.length ? Math.round(Math.min(...keys.map((r) => r.height)) * 10) / 10 : 0,
      kbPlaceholder: kbSr.querySelector('.kb-sq-ph')?.textContent?.trim() ?? '',
    };
  });
  check('P12 library_show_search: false hides Library search bar while keeping categories; Keyboard card shows search bar above >=48px keys',
    !splitSetup.libHasQbar && splitSetup.libHasCats && splitSetup.kbHasSbar && splitSetup.sbarAboveKb && splitSetup.minKeyH >= 47.5,
    J(splitSetup));

  // Auto-bind: type 'J', 'A' on Keyboard card without tapping Library first!
  const tapKbCardKey = async (keyId, mode = 'touch') => {
    const pt = await p.evaluate((id) => {
      const kb = window.__split.cKb.shadowRoot.querySelector('jb-keyboard');
      const r = kb?.shadowRoot?.querySelector(`button[data-key="${id}"]`)?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    }, keyId);
    if (!pt) throw new Error('missing split key ' + keyId);
    if (mode === 'touch') await p.touchscreen.tap(pt.x, pt.y);
    else await p.mouse.click(pt.x, pt.y);
    await sleep(60);
  };
  await tapKbCardKey('k-J', 'touch');
  await tapKbCardKey('k-A', 'mouse');
  // Physical keyboard typing while Keyboard card is active -> should type 'Z' once (no double-typing!)
  await p.keyboard.press('z');
  await sleep(200);

  const syncedLib = await p.evaluate(() => {
    const libQ = window.__split.cLib.shadowRoot.querySelector('jb-search')._query;
    const kbQ = window.__split.cKb.shadowRoot.querySelector('.kb-sq')?.getAttribute('data-query') ?? '';
    const clr = window.__split.cKb.shadowRoot.querySelector('.kb-sq-x')?.getBoundingClientRect();
    return { libQ, kbQ, clrW: Math.round(clr?.width ?? 0), clrH: Math.round(clr?.height ?? 0) };
  });
  check('P13 auto-binds to Library with library_show_search: false, syncs touch+mouse+physical keys without double-typing, and shows >=48px Clear button',
    syncedLib.libQ === 'JAZ' && syncedLib.kbQ === 'JAZ' && syncedLib.clrW >= 48 && syncedLib.clrH >= 48,
    J(syncedLib));

  if (SHOTS_DIR) {
    await p.screenshot({ path: join(SHOTS_DIR, 'kb-card-with-search.png') });
  }

  // Tap Clear on Keyboard card -> clears both Keyboard card and Library
  const clrPt = await p.evaluate(() => {
    const r = window.__split.cKb.shadowRoot.querySelector('.kb-sq-x')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (clrPt) await p.touchscreen.tap(clrPt.x, clrPt.y);
  await sleep(120);
  const afterClr = await p.evaluate(() => ({
    libQ: window.__split.cLib.shadowRoot.querySelector('jb-search')._query,
    kbQ: window.__split.cKb.shadowRoot.querySelector('.kb-sq')?.getAttribute('data-query') ?? '',
  }));
  check('P14 tapping Clear on Keyboard card clears both Keyboard search box and Library query',
    afterClr.libQ === '' && afterClr.kbQ === '', J(afterClr));

  // Switch active target to Queue search -> Keyboard card placeholder & text switch to Queue!
  const qBtn2 = await p.evaluate(() => {
    const r = window.__split.cQueue.shadowRoot.querySelector('jb-queue')?.shadowRoot?.querySelector('button[data-action="queue-search"]')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (qBtn2) await p.touchscreen.tap(qBtn2.x, qBtn2.y);
  await sleep(150);
  await tapKbCardKey('k-B', 'touch');
  await sleep(120);
  const syncedQueue = await p.evaluate(() => ({
    queueQ: window.__split.cQueue.shadowRoot.querySelector('jb-queue')?._q ?? '',
    queueBoxShown: !!window.__split.cQueue.shadowRoot.querySelector('jb-queue')?.shadowRoot?.querySelector('.qsq'),
    kbQ: window.__split.cKb.shadowRoot.querySelector('.kb-sq')?.getAttribute('data-query') ?? '',
    libQ: window.__split.cLib.shadowRoot.querySelector('jb-search')._query,
  }));
  check('P15 switching to Queue search updates Keyboard search box live and leaves Library untouched; the Queue card shows no search box of its own (KD-13)',
    syncedQueue.queueQ === 'B' && syncedQueue.kbQ === 'B' && syncedQueue.libQ === '' && !syncedQueue.queueBoxShown, J(syncedQueue));

  // =========================================================================
  // Phase 2.6: pop-up keyboard in the browser top layer on a small card of a multi-card Sections dashboard,
  // narrow short Search card in 'always' mode (category chips vs keyboard), standalone popup Keyboard card height.
  // =========================================================================
  const byId = (id) => p.evaluate((id) => {
    for (const s of document.querySelectorAll('hui-grid-section')) { const e = s.shadowRoot.getElementById(id); if (e) return true; }
    return !!document.getElementById(id);
  }, id);
  void byId;
  // Multi-card Sections layout: left section with a small Search card (340x440 cell, clipping wrapper like HA), right section
  // with a combined Library / Queue card.
  const buildMulti = (searchCfg, opts = {}) => p.evaluate(async (searchCfg, opts) => {
    const { hass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;padding:0;background:var(--primary-background-color,#111);width:1024px;height:600px;overflow:hidden;';
    const base = { type: 'custom:jukebox-card', entity: 'media_player.indoor', screensaver_minutes: 0 };
    const mk = (id, cfg) => { const el = document.createElement('jukebox-card'); el.id = id; el.setConfig({ ...base, ...cfg }); el.hass = hass; return el; };
    const section = (cols, width) => {
      const s = document.createElement('hui-grid-section');
      s.attachShadow({ mode: 'open' }).innerHTML = `<style>:host{display:block}.container{--row-height:56px;--row-gap:8px;--column-gap:8px;grid-template-columns:repeat(${cols},minmax(0,1fr));row-gap:var(--row-gap);column-gap:var(--column-gap);grid-auto-rows:auto;display:grid;position:relative}.card{border-radius:12px;grid-row:span var(--row-size,1);grid-column:span min(var(--column-size,1),${cols});position:relative;overflow:hidden}.card.sized{height:var(--cell-h)}.card:has(>*){display:block}hui-card{display:block;height:100%;overflow:hidden}</style><div class="container"></div>`;
      s.style.cssText = `display:block;width:${width}px;flex:none;`;
      return s;
    };
    const cell = (sec, id, h, cols, child) => {
      const c = document.createElement('div'); c.className = 'card sized'; c.id = `cell-${id}`;
      c.style.setProperty('--cell-h', `${h}px`); c.style.setProperty('--column-size', String(cols));
      const hui = document.createElement('hui-card'); hui.appendChild(child); c.appendChild(hui);
      sec.shadowRoot.querySelector('.container').appendChild(c);
    };
    const view = document.createElement('div');
    view.style.cssText = 'display:flex;gap:8px;padding:8px;align-items:flex-start;box-sizing:border-box;width:1024px;height:600px;overflow:hidden;';
    document.body.appendChild(view);
    const left = section(12, 340), right = section(24, 660);
    view.append(left, right);
    const sx = mk('sx', { show_header: false, show_now_playing: false, show_speakers: false, show_library: false, show_search: true, show_queue: false, keyboard: 'on_screen', ...searchCfg });
    cell(left, 'np', 136, 12, mk('np', { show_speakers: false, show_library: false, show_search: false, show_queue: false, default_tab: 'now' }));
    cell(left, 'sx', 440, 12, sx);
    const lib = mk('lib', { show_now_playing: false, show_speakers: false, show_library: true, show_search: false, show_queue: true, default_tab: 'browse', keyboard: opts.rightKeyboard ?? 'on_screen', keyboard_display: 'popup' });
    cell(right, 'lib', 584, 24, lib);
    window.__mc = { sx, lib };
    await Promise.all([sx.updateComplete, lib.updateComplete]);
    await new Promise((r) => setTimeout(r, 700));
  }, searchCfg, opts);

  const mcSearch = (fn) => p.evaluate((src) => {
    const sx = window.__mc.sx;
    const sr = sx.shadowRoot.querySelector('jb-search')?.shadowRoot;
    const R = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
    const layer = sr?.querySelector('.kb-popup-layer');
    const sheet = sr?.querySelector('.kb-popup-sheet');
    const kb = sheet?.querySelector('jb-keyboard');
    const keys = [...(kb?.shadowRoot?.querySelectorAll('button.k') ?? [])].map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    const clipped = keys.filter((r) => r.left < 0 || r.top < 0 || r.right > 1024 || r.bottom > 600).length;
    // is the sheet actually painted across the viewport (not clipped by the small card)?
    const painted = [[20, 560], [512, 560], [1000, 560], [512, 300]].map(([x, y]) => {
      let e = document.elementFromPoint(x, y);
      while (e?.shadowRoot) { const n = e.shadowRoot.elementFromPoint(x, y); if (!n || n === e) break; e = n; }
      return e ? `${e.tagName.toLowerCase()}.${typeof e.className === 'string' ? e.className.split(' ')[0] : ''}` : '';
    });
    return {
      host: R(sx), grid: sx.hasAttribute('data-grid-cell'),
      layer: !!layer, popOpen: layer ? layer.matches(':popover-open') : null,
      sheet: R(sheet), scrim: R(sr?.querySelector('.kb-popup-scrim')),
      keys: keys.length, minKeyW: keys.length ? Math.round(Math.min(...keys.map((r) => r.width))) : 0, minKeyH: keys.length ? Math.round(Math.min(...keys.map((r) => r.height))) : 0,
      clipped, painted,
      handle: R(kb?.shadowRoot?.querySelector('.kb-handle')),
      closeX: !!sheet?.querySelector('[aria-label="Close"], .close, .kb-popup-close'),
      query: sr?.querySelector('.q')?.getAttribute('data-query') ?? '',
      inlineKb: !!sr?.querySelector('.sx > jb-keyboard'),
      filters: R(sr?.querySelector('.filters')), kbd: (() => { const k = sr?.querySelector('jb-keyboard.kbd'); return k && getComputedStyle(k).display !== 'none' ? R(k) : null; })(), res: R(sr?.querySelector('section.res')),
      sxClass: sr?.querySelector('.sx')?.className ?? '',
      // Phase 2.7: results list inside .res and the result rows that are actually visible and tappable inside it
      resScroll: R(sr?.querySelector('.res .scroll')),
      visibleRows: (() => {
        const sc = sr?.querySelector('.res .scroll'); if (!sc) return 0;
        const sr0 = sc.getBoundingClientRect();
        const res = sr.querySelector('section.res').getBoundingClientRect();
        const cell = sx.getBoundingClientRect();
        let n = 0;
        for (const row of sc.querySelectorAll('.row, .tile, [data-uri], li, button')) {
          const b = row.getBoundingClientRect();
          if (b.width < 8 || b.height < 8) continue;
          const top = Math.max(b.top, sr0.top, res.top, cell.top), bot = Math.min(b.bottom, sr0.bottom, res.bottom, cell.bottom);
          if (bot - top < Math.min(b.height, 24)) continue;
          const x = b.left + b.width / 2, y = (top + bot) / 2;
          let hit = sr.elementFromPoint(x, y);
          while (hit?.shadowRoot) { const nx = hit.shadowRoot.elementFromPoint(x, y); if (!nx || nx === hit) break; hit = nx; }
          if (hit && (row === hit || row.contains(hit) || hit.contains(row))) { n++; if (n === 1) window.__firstRow = { x, y, text: row.textContent.trim().slice(0, 40) }; }
        }
        return n;
      })(),
    };
  }, String(fn));
  const mcPoint = (sel, where = 'search') => p.evaluate((sel, where) => {
    const card = where === 'search' ? window.__mc.sx : window.__mc.lib;
    let el = null;
    for (const root of [card.shadowRoot, ...[...card.shadowRoot.querySelectorAll('*')].map((e) => e.shadowRoot).filter(Boolean)]) {
      el = root.querySelector(sel); if (el) break;
      for (const sub of root.querySelectorAll('*')) { if (sub.shadowRoot) { el = sub.shadowRoot.querySelector(sel); if (el) break; } }
      if (el) break;
    }
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel, where);
  const popupKeyPoint = (key, where = 'search') => p.evaluate((key, where) => {
    const card = where === 'search' ? window.__mc.sx : window.__mc.lib;
    const view = card.shadowRoot.querySelector('jb-search') ?? card.shadowRoot.querySelector('jb-queue') ?? card.shadowRoot.querySelector('jb-browse');
    const kb = view?.shadowRoot?.querySelector('.kb-popup-sheet jb-keyboard');
    const b = key === 'hide' ? kb?.shadowRoot?.querySelector('.kb-handle') : kb?.shadowRoot?.querySelector(`button[data-key="${key}"]`);
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, key, where);

  // ---- P16: small 340x440 Search card, built-in on_screen + popup ----
  await buildMulti({ keyboard_display: 'popup' });
  const s0 = await mcSearch();
  check('P16 small 340x440 Search card (popup) starts closed with no inline keyboard',
    !s0.inlineKb && !s0.sheet && s0.host.w === 340 && s0.host.h === 440, J(s0));
  let pt = await mcPoint('.qbar');
  if (pt) await p.touchscreen.tap(pt.x, pt.y);
  await sleep(300);
  const s1 = await mcSearch();
  check('P17 tapping the small Search card search box opens the pop-up keyboard across the full 1024px viewport (top layer, not trapped in the card)',
    s1.layer && s1.popOpen === true && s1.sheet && s1.sheet.l === 0 && s1.sheet.w === 1024 && s1.sheet.b <= 600
      && s1.scrim && s1.scrim.w === 1024 && s1.scrim.h === 600
      && s1.painted.every((t) => /keyboard|kb-popup|button|^section\.kb$/.test(t)) && !s1.closeX,
    J(s1));
  check('P18 small Search card pop-up keyboard: all keys >= 48px, none clipped by the viewport',
    s1.keys >= 40 && s1.minKeyW >= 48 && s1.minKeyH >= 48 && s1.clipped === 0 && s1.handle && s1.handle.h >= 48, J(s1));

  if (SHOTS_DIR) await p.screenshot({ path: join(SHOTS_DIR, 'kb-popup-small-card.png') });

  // Type E, A (touch) and G (mouse) on the pop-up keys; they land in the small card's search box
  for (const [k, mode] of [['k-E', 'touch'], ['k-A', 'touch'], ['k-G', 'mouse']]) {
    const kp = await popupKeyPoint(k);
    if (!kp) throw new Error('missing popup key ' + k);
    if (mode === 'touch') await p.touchscreen.tap(kp.x, kp.y); else await p.mouse.click(kp.x, kp.y);
    await sleep(80);
  }
  await sleep(300);
  const s2 = await mcSearch();
  check('P19 tapping pop-up keys (touch and mouse) types into the small Search card search box', s2.query === 'EAG' && !!s2.sheet, J(s2));

  // Hide keyboard closes, keeps query
  let hp = await popupKeyPoint('hide');
  if (hp) await p.touchscreen.tap(hp.x, hp.y);
  await sleep(250);
  const s3 = await mcSearch();
  check('P20 Hide keyboard closes the small Search card pop-up and keeps the query', !s3.sheet && !s3.layer && s3.query === 'EAG', J(s3));

  // Reopen with mouse, close by scrim tap (top of the dashboard, outside the small card)
  pt = await mcPoint('.qbar');
  if (pt) await p.mouse.click(pt.x, pt.y);
  await sleep(250);
  const s4 = await mcSearch();
  await p.touchscreen.tap(700, 30);
  await sleep(250);
  const s5 = await mcSearch();
  check('P21 scrim tap closes the small Search card pop-up and keeps the query', !!s4.sheet && !s5.sheet && s5.query === 'EAG', J({ s4: s4.sheet, s5: s5.sheet, q: s5.query }));

  // Reopen, close with physical Escape
  pt = await mcPoint('.qbar');
  if (pt) await p.touchscreen.tap(pt.x, pt.y);
  await sleep(250);
  const s6 = await mcSearch();
  await p.keyboard.press('Escape');
  await sleep(250);
  const s7 = await mcSearch();
  check('P22 Escape closes the small Search card pop-up and keeps the query', !!s6.sheet && s6.popOpen === true && !s7.sheet && s7.query === 'EAG', J({ s6: s6.sheet, s7: s7.sheet, q: s7.query }));

  // ---- P23: small 340x440 Search card, built-in on_screen + always ----
  await buildMulti({ keyboard_display: 'always' });
  const a0 = await mcSearch();
  for (const k of ['k-E', 'k-A', 'k-G']) {
    const kp = await p.evaluate((k) => {
      const kb = window.__mc.sx.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('jb-keyboard.kbd');
      const b = kb?.shadowRoot?.querySelector(`button[data-key="${k}"]`);
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, k);
    if (kp && kp.y < 600) await p.touchscreen.tap(kp.x, kp.y);
    await sleep(100);
  }
  await sleep(1500);
  const a1 = await mcSearch();
  check('P23 small 340x440 Search card (always): category chips never overlap the keyboard after typing EAG',
    a1.query === 'EAG' && !!a1.filters && !!a1.kbd && a1.filters.b <= a1.kbd.t && a1.filters.h >= 44, J({ a0, a1 }));
  check('P23 small 340x440 Search card (always): results list stays readable (>= 120px) with a visible, tappable result row below the chips',
    !!a1.resScroll && a1.resScroll.h >= 120 && a1.resScroll.t >= a1.filters.b && (!a1.kbd || a1.resScroll.b <= a1.kbd.t) && a1.visibleRows >= 1, J({ res: a1.res, resScroll: a1.resScroll, visibleRows: a1.visibleRows, filters: a1.filters, kbd: a1.kbd }));
  if (SHOTS_DIR) await p.screenshot({ path: join(SHOTS_DIR, 'kb-narrow-search-always.png') });

  // Hide keyboard gives the results the full height
  const hideInline = await p.evaluate(() => {
    const kb = window.__mc.sx.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('jb-keyboard.kbd');
    const b = kb?.shadowRoot?.querySelector('.kb-handle');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, vis: r.top >= 0 && r.bottom <= 600 };
  });
  if (hideInline?.vis) await p.touchscreen.tap(hideInline.x, hideInline.y);
  else await p.evaluate(() => { const kb = window.__mc.sx.shadowRoot.querySelector('jb-search').shadowRoot.querySelector('jb-keyboard.kbd'); kb.shadowRoot.querySelector('.kb-handle').click(); });
  await sleep(400);
  const a2 = await mcSearch();
  check('P24 tapping Hide keyboard on the small Search card hides the keyboard and gives the results the full height',
    !a2.kbd && !!a2.res && a2.res.h > (a1.res?.h ?? 0) && a2.res.b >= a2.host.b - 24 && a2.query === 'EAG', J({ hideInline, a2 }));

  // ---- P25: standalone popup Keyboard card in a 1fr auto grid keeps height 0 while open ----
  await p.evaluate(async () => {
    const { hass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;background:var(--primary-background-color,#111);width:1024px;height:600px;overflow:hidden;';
    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-rows:1fr auto;gap:8px;width:1024px;height:600px;padding:8px;box-sizing:border-box;';
    const base = { type: 'custom:jukebox-card', entity: 'media_player.indoor', screensaver_minutes: 0 };
    const lib = document.createElement('jukebox-card'); lib.id = 'glib';
    lib.setConfig({ ...base, show_now_playing: false, show_speakers: false, show_library: true, show_search: true, show_queue: false, default_tab: 'browse', keyboard: 'card', keyboard_display: 'popup' });
    const kb = document.createElement('jukebox-card'); kb.id = 'gkb';
    kb.setConfig({ ...base, show_header: false, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false, show_keyboard: true, keyboard: 'on_screen', keyboard_display: 'popup', keyboard_show_search: true });
    lib.hass = hass; kb.hass = hass;
    const w1 = document.createElement('hui-card'); w1.style.cssText = 'display:block;min-height:0;overflow:hidden'; w1.appendChild(lib);
    const w2 = document.createElement('hui-card'); w2.style.cssText = 'display:block;overflow:hidden'; w2.appendChild(kb);
    grid.append(w1, w2); document.body.appendChild(grid);
    window.__g = { lib, kb };
    await Promise.all([lib.updateComplete, kb.updateComplete]);
    await new Promise((r) => setTimeout(r, 700));
  });
  const gInfo = () => p.evaluate(() => {
    const R = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), b: Math.round(r.bottom) }; };
    const { lib, kb } = window.__g;
    const sr = kb.shadowRoot;
    const layer = sr.querySelector('.kb-popup-layer');
    const sheet = sr.querySelector('.kb-popup-sheet');
    const keys = [...(sheet?.querySelector('jb-keyboard')?.shadowRoot?.querySelectorAll('button.k') ?? [])].map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    return {
      lib: R(lib), kb: R(kb), collapsed: kb.hasAttribute('data-kb-collapsed'), sheet: R(sheet),
      popOpen: layer ? layer.matches(':popover-open') : null,
      keys: keys.length, minKey: keys.length ? Math.round(Math.min(...keys.map((r) => Math.min(r.width, r.height)))) : 0,
      libQuery: lib.shadowRoot.querySelector('jb-search')?._query ?? '',
    };
  });
  const g0 = await gInfo();
  const gq = await p.evaluate(() => {
    const r = window.__g.lib.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('.qbar')?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (gq) await p.touchscreen.tap(gq.x, gq.y);
  await sleep(400);
  const g1 = await gInfo();
  check('P25 standalone popup Keyboard card in a 1fr auto grid: opening keeps its host height 0 and the card above unchanged',
    g0.kb.h === 0 && g1.kb.h === 0 && g1.collapsed && g1.lib.h === g0.lib.h, J({ g0, g1 }));
  check('P26 standalone popup Keyboard card sheet opens full 1024px width from the top layer while its host is height 0',
    !!g1.sheet && g1.sheet.l === 0 && g1.sheet.w === 1024 && g1.sheet.b <= 600 && g1.popOpen === true && g1.keys >= 40 && g1.minKey >= 48, J(g1));
  // key tap still reaches the linked Library search through the top layer
  const gk = await p.evaluate(() => {
    const b = window.__g.kb.shadowRoot.querySelector('.kb-popup-sheet jb-keyboard')?.shadowRoot?.querySelector('button[data-key="k-P"]');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (gk) await p.touchscreen.tap(gk.x, gk.y);
  await sleep(200);
  await p.keyboard.press('Escape');
  await sleep(300);
  const g2 = await gInfo();
  check('P27 standalone popup key types into the linked Library, Escape closes it, host stays height 0',
    g2.libQuery === 'P' && !g2.sheet && g2.kb.h === 0 && g2.lib.h === g0.lib.h, J(g2));

  await p.close();
} finally {
  await browser.close();
}

console.log(`\n${total - failures}/${total} phase2-keyboard-search e2e checks passed`);
process.exit(failures ? 1 : 0);
