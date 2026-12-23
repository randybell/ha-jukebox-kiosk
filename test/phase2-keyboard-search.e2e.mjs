// Phase 2.5 E2E: keyboard_display ('always' vs 'popup') on all built-in keyboard surfaces (combined Library,
// Queue search, separate Library filter), standalone popup Keyboard card with show_header unset/true,
// keyboard_show_search live-synced Search box above Keyboard card, and library_show_search: false.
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
    queueQ: window.__split.cQueue.shadowRoot.querySelector('jb-queue')?.shadowRoot?.querySelector('.qsq')?.getAttribute('data-query') ?? '',
    kbQ: window.__split.cKb.shadowRoot.querySelector('.kb-sq')?.getAttribute('data-query') ?? '',
    libQ: window.__split.cLib.shadowRoot.querySelector('jb-search')._query,
  }));
  check('P15 switching to Queue search updates Keyboard search box live and leaves Library untouched',
    syncedQueue.queueQ === 'B' && syncedQueue.kbQ === 'B' && syncedQueue.libQ === '', J(syncedQueue));

  await p.close();
} finally {
  await browser.close();
}

console.log(`\n${total - failures}/${total} phase2-keyboard-search e2e checks passed`);
process.exit(failures ? 1 : 0);
