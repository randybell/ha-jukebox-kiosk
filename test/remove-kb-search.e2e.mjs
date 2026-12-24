// Removed "Show search box above keyboard" (keyboard_show_search): the Keyboard card, the pop-up Keyboard card and a
// Keyboard tab never show a search box above the keys, even when an old config still has keyboard_show_search: true.
// The editor no longer offers the option, and an old config loads without an error.
// Library, Search and Queue keep their own search boxes next to a Keyboard card (keyboard: 'card'); those boxes work with
// touch (tap, hold, swipe), mouse and the physical keyboard. 1024x600 with the real HA default dark theme.
// Usage: node test/remove-kb-search.e2e.mjs
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const THEME = [readFileSync(new URL('../dev/themes/ha-default-dark.css', import.meta.url), 'utf8'), readFileSync(new URL('../dev/themes/ha-card.css', import.meta.url), 'utf8')].join('\n');
const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 500) : ''}`); };
const J = JSON.stringify;

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const errors = [];
try {
  const p = await browser.newPage();
  await hermetic(p);
  p.on('pageerror', (e) => errors.push(String(e.message ?? e)));
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1&ma=many`);
  await p.waitForFunction('window.__ready === true');
  await p.addStyleTag({ content: THEME });

  const KB_ONLY = { show_header: false, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false, show_keyboard: true };

  // cards: [{ id, cfg, area }] laid out on a 1024x600 grid
  const layout = (cards, cols, rows) => p.evaluate(async (cards, cols, rows) => {
    const { hass, onHass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;padding:0;background:var(--primary-background-color,#111);width:1024px;height:600px;overflow:hidden;';
    const grid = document.createElement('div');
    grid.style.cssText = `display:grid;grid-template-columns:${cols};grid-template-rows:${rows};gap:8px;padding:8px;width:1024px;height:600px;box-sizing:border-box;`;
    document.body.appendChild(grid);
    window.__c = {};
    const all = [];
    for (const c of cards) {
      const wrap = document.createElement('div');
      wrap.style.cssText = `width:100%;height:100%;overflow:hidden;${c.area ? 'grid-area:' + c.area + ';' : ''}`;
      const el = document.createElement('jukebox-card');
      let err = '';
      try { el.setConfig({ type: 'custom:jukebox-card', screensaver_minutes: 0, ...c.cfg }); } catch (e) { err = String(e.message ?? e); }
      el.hass = hass;
      wrap.appendChild(el); grid.appendChild(wrap);
      window.__c[c.id] = el; el.__err = err; all.push(el);
    }
    onHass((h) => { for (const el of all) el.hass = h; });
    await Promise.all(all.map((el) => el.updateComplete));
    await new Promise((r) => setTimeout(r, 700));
    return Object.fromEntries(all.map((el, i) => [cards[i].id, el.__err]));
  }, cards, cols, rows);

  const kbInfo = (id) => p.evaluate((id) => {
    const card = window.__c[id];
    const sr = card.shadowRoot;
    const deep = (root, sel) => { const f = root.querySelector(sel); if (f) return f; for (const n of root.querySelectorAll('*')) if (n.shadowRoot) { const g = deep(n.shadowRoot, sel); if (g) return g; } return null; };
    const kb = sr.querySelector('.kb-popup-sheet jb-keyboard') ?? sr.querySelector('.kb-stage jb-keyboard');
    const keys = [...(kb?.shadowRoot?.querySelectorAll('button.k') ?? [])].map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    const host = card.getBoundingClientRect();
    return {
      sbar: !!deep(sr, '.kb-sbar, .kb-sq, .kb-sq-x'),
      searchRole: [...sr.querySelectorAll('*')].some((n) => n.shadowRoot && [...n.shadowRoot.querySelectorAll('[role="searchbox"]')].length) || !!sr.querySelector('[role="searchbox"]'),
      keys: keys.length,
      minKey: keys.length ? Math.round(Math.min(...keys.map((r) => r.height))) : 0,
      clipped: keys.some((r) => r.bottom > host.bottom + 1 || r.top < host.top - 1 || r.right > host.right + 1 || r.left < host.left - 1),
      warn: !!sr.querySelector('hui-warning'),
      popup: sr.querySelector('[data-kb-popup]')?.getAttribute('data-kb-popup') ?? null,
    };
  }, id);

  const center = (fn, arg) => p.evaluate(fn, arg);
  const tap = async (pt, via = 'touch') => { if (!pt) throw new Error('missing point'); if (via === 'mouse') await p.mouse.click(pt.x, pt.y); else await p.touchscreen.tap(pt.x, pt.y); await sleep(150); };
  const kbKey = (id, keyId) => p.evaluate((id, keyId) => {
    const sr = window.__c[id].shadowRoot;
    const kb = sr.querySelector('.kb-popup-sheet jb-keyboard') ?? sr.querySelector('jb-keyboard');
    const r = kb?.shadowRoot?.querySelector(`button[data-key="${keyId}"]`)?.getBoundingClientRect();
    return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }, id, keyId);

  // ---------- 1. Legacy config loads without error ----------
  const legacyErr = await p.evaluate(() => {
    const out = {};
    for (const [k, extra] of Object.entries({ bool: true, str: 'yes' })) {
      try {
        const el = document.createElement('jukebox-card');
        el.setConfig({ type: 'custom:jukebox-card', ...{ show_header: false, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false, show_keyboard: true }, keyboard_show_search: extra });
        out[k] = 'ok';
      } catch (e) { out[k] = String(e.message ?? e); }
    }
    return out;
  });
  check('R1 an old config with keyboard_show_search (true or any value) loads without an error', legacyErr.bool === 'ok' && legacyErr.str === 'ok', J(legacyErr));

  // ---------- 2. Standalone Keyboard card, always ----------
  let errs = await layout([{ id: 'kb', cfg: { ...KB_ONLY, keyboard_display: 'always', keyboard_show_search: true } }], '1fr', '1fr');
  let k = await kbInfo('kb');
  check('R2 standalone Keyboard card (always) with old keyboard_show_search: true shows no search box above the keys', !errs.kb && !k.sbar && !k.searchRole && !k.warn, J({ errs, k }));
  check('R3 standalone Keyboard card (always) keys are shown, >= 48px and not clipped at 1024x600', k.keys > 20 && k.minKey >= 48 && !k.clipped, J(k));

  // ---------- 3. Standalone Keyboard card, popup ----------
  errs = await layout([
    { id: 'lib', cfg: { entity: 'media_player.test_group', show_now_playing: false, show_speakers: false, show_queue: false, keyboard: 'card', keyboard_display: 'popup' } },
    { id: 'kb', cfg: { ...KB_ONLY, keyboard_display: 'popup', keyboard_show_search: true } },
  ], '1fr', '1fr auto');
  const libBox = () => p.evaluate(() => { const r = window.__c.lib.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('.qbar')?.getBoundingClientRect(); return r && r.height ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; });
  await tap(await libBox());
  await sleep(300);
  k = await kbInfo('kb');
  check('R4 standalone pop-up Keyboard card with old keyboard_show_search: true opens with no search box above the keys', k.popup === 'open' && !k.sbar && k.keys > 20 && k.minKey >= 48, J(k));
  await p.keyboard.press('Escape'); await sleep(200);

  // ---------- 4. Multi-tab card with a Keyboard tab ----------
  errs = await layout([{ id: 'mt', cfg: { entity: 'media_player.test_group', show_keyboard: true, default_tab: 'keyboard', keyboard: 'card', keyboard_show_search: true } }], '1fr', '1fr');
  k = await kbInfo('mt');
  const mtTab = await p.evaluate(() => window.__c.mt.shadowRoot.querySelector('.view[data-view="keyboard"]')?.hidden === false);
  check('R5 multi-tab card showing its Keyboard tab with old keyboard_show_search: true has no search box above the keys', !errs.mt && mtTab && !k.sbar && k.keys > 20, J({ errs, k, mtTab }));

  // ---------- 5. Library, Search and Queue keep their own search boxes next to a Keyboard card ----------
  const content = (extra) => ({ entity: 'media_player.test_group', show_header: false, show_now_playing: false, show_speakers: false, keyboard: 'card', ...extra });
  const boxes = () => p.evaluate(() => {
    const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const { lib, search, queue } = window.__c;
    const lq = lib.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('.qbar');
    const sq = search.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('.qbar');
    const qv = queue.shadowRoot.querySelector('jb-queue');
    return {
      lib: vis(lq), libQ: lib.shadowRoot.querySelector('jb-search')?._query ?? null,
      search: vis(sq), searchQ: search.shadowRoot.querySelector('jb-search')?._query ?? null,
      queueOpen: !!qv?._search, queue: vis(qv?.shadowRoot?.querySelector('.qsq')), queueQ: qv?._q ?? null,
      kbSbar: !!window.__c.kb.shadowRoot.querySelector('.kb-sbar, .kb-sq'),
    };
  });
  const boxAt = (id, sel) => p.evaluate((id, sel) => {
    const host = id === 'queue' ? window.__c[id].shadowRoot.querySelector('jb-queue') : window.__c[id].shadowRoot.querySelector('jb-search');
    const r = host?.shadowRoot?.querySelector(sel)?.getBoundingClientRect();
    return r && r.height ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }, id, sel);

  for (const disp of ['always', 'popup']) {
    errs = await layout([
      { id: 'lib', cfg: content({ show_queue: false, default_tab: 'browse' }), area: '1 / 1' },
      { id: 'search', cfg: content({ show_library: false, show_queue: false, library_layout: 'separate', default_tab: 'search' }), area: '1 / 2' },
      { id: 'queue', cfg: content({ show_library: false, show_search: false }), area: '2 / 1 / 3 / 3' },
      { id: 'kb', cfg: { ...KB_ONLY, keyboard_display: disp, keyboard_show_search: true }, area: '3 / 1 / 4 / 3' },
    ], '1fr 1fr', '200px 170px 190px');
    let b = await boxes();
    check(`R6 (${disp}) Library and Search cards keep their own search box; Keyboard card (old keyboard_show_search: true) shows none`,
      !errs.lib && !errs.search && !errs.queue && !errs.kb && b.lib && b.search && !b.kbSbar, J({ errs, b }));

    // Library: touch tap on its box, then touch + mouse keys on the Keyboard card
    await tap(await boxAt('lib', '.qbar'));
    if (disp === 'popup') { k = await kbInfo('kb'); check('R7 (popup) tapping the Library search box opens the pop-up Keyboard card without a search box', k.popup === 'open' && !k.sbar, J(k)); }
    await tap(await kbKey('kb', 'k-J'));
    await tap(await kbKey('kb', 'k-A'), 'mouse');
    b = await boxes();
    check(`R8 (${disp}) Keyboard card keys (touch and mouse) type into the Library search box`, b.libQ === 'JA' && b.lib, J(b));
    // hold on the Library box does nothing harmful and keeps the box
    const lb = await boxAt('lib', '.qbar');
    if (lb) { await p.touchscreen.touchStart(lb.x, lb.y); await sleep(800); await p.touchscreen.touchEnd(); await sleep(300); }
    b = await boxes();
    check(`R9 (${disp}) a touch hold on the Library search box keeps it visible with its text`, b.lib && b.libQ === 'JA', J(b));

    // Search card (separate layout)
    // in pop-up mode the open pop-up's backdrop covers the dashboard: a tap there only closes the pop-up
    const popupOpen = () => p.evaluate(() => window.__c.kb.shadowRoot.querySelector('[data-kb-popup]')?.getAttribute('data-kb-popup') === 'open');
    if (disp === 'popup' && await popupOpen()) { await tap(await boxAt('search', '.qbar'), 'mouse'); await sleep(200); }
    await tap(await boxAt('search', '.qbar'), 'mouse');
    await tap(await kbKey('kb', 'k-B'));
    await p.keyboard.press('KeyE');
    await sleep(300);
    b = await boxes();
    check(`R10 (${disp}) Keyboard card key and physical key type into the Search card's own search box`, b.searchQ === 'BE' && b.search && b.libQ === 'JA', J(b));

    // Queue
    const qb = await p.evaluate(() => { const r = window.__c.queue.shadowRoot.querySelector('jb-queue')?.shadowRoot?.querySelector('button[data-action="queue-search"]')?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; });
    if (disp === 'popup' && await popupOpen()) { await tap(qb); await sleep(200); }
    await tap(qb);
    await sleep(200);
    await tap(await kbKey('kb', 'k-Q'), 'mouse');
    await sleep(200);
    b = await boxes();
    check(`R11 (${disp}) Queue keeps its own search box when Queue search is opened, and the Keyboard card types into it`, b.queueOpen && b.queue && b.queueQ === 'Q', J(b));
    // swipe across the queue results keeps the box
    const qr = await p.evaluate(() => { const r = window.__c.queue.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom - 30 }; });
    await p.touchscreen.touchStart(qr.x, qr.y); await p.touchscreen.touchMove(qr.x, qr.y - 40); await p.touchscreen.touchEnd(); await sleep(300);
    b = await boxes();
    check(`R12 (${disp}) a touch swipe on the Queue keeps its search box visible`, b.queue && b.queueQ === 'Q', J(b));
    if (disp === 'popup') await p.keyboard.press('Escape');
  }

  // ---------- 6. Editor ----------
  const ed = await p.evaluate(async () => {
    const e = document.createElement('jukebox-card-editor');
    e.hass = (await import('./mock-hass.js')).hass;
    e.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group', show_keyboard: true, keyboard_show_search: true });
    document.body.innerHTML = '';
    document.body.appendChild(e);
    await e.updateComplete;
    await new Promise((r) => setTimeout(r, 300));
    const names = [];
    const walk = (list) => { for (const f of list ?? []) { names.push(f.name); walk(f.schema); } };
    const form = e.shadowRoot?.querySelector('ha-form');
    walk(form?.schema ?? e.constructor?.getConfigElement ? [] : []);
    return { names, text: e.shadowRoot?.textContent ?? '', html: e.shadowRoot?.innerHTML ?? '' };
  });
  const edSrc = readFileSync(new URL('../src/editor.ts', import.meta.url), 'utf8');
  check('R13 the editor source has no "Show search box above keyboard" option', !edSrc.includes('Show search box above keyboard') && !/name: 'keyboard_show_search'/.test(edSrc) && !ed.text.includes('Show search box above keyboard'));

  check('R14 no page errors', errors.length === 0, errors);
  await p.close();
} finally {
  await browser.close();
}
console.log(`\n${total - failures}/${total} remove-kb-search e2e checks passed`);
process.exit(failures ? 1 : 0);
