// Phase 1.8: every Jukebox card mode stays inside its Home Assistant Sections grid cell when rows are set,
// so stacked cards never overlap. Reproduces a Sections dashboard with Now Playing (rows: 4) stacked above a
// standalone Keyboard card (rows: 8) on the left and a Speakers + Library + Queue + Search card (rows: 8) on the right.
// Also checks rows: auto, masonry, panel, explicit height:, and dynamic row changes.
// Touch, mouse and physical keyboard at 1024x600.
// Usage: node test/grid-height.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 600) : ''}`); };
const J = JSON.stringify;

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'],
});

const NP = { show_speakers: false, show_library: false, show_search: false, show_queue: false, default_tab: 'now' };
const KB = { show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false, show_keyboard: true, keyboard: 'card' };
const LIB = { show_now_playing: false, show_speakers: true, show_library: true, show_search: true, show_queue: true, keyboard: 'card', default_tab: 'browse' };

try {
  const p = await browser.newPage();
  await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1`);
  await p.waitForFunction('window.__ready === true');

  // Build the Sections layout. wrap: 'light' = hui-card in light DOM (as HA), 'shadow' = wrapper with a shadow root,
  // 'edit' = hui-card-edit-mode shadow wrapper (height 100%) around a light hui-card, as in HA edit mode.
  const build = (opts) => p.evaluate(async (opts, NP, KB, LIB) => {
    const { hass, onHass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;background:var(--primary-background-color,#111);';
    const view = document.createElement('div');
    view.style.cssText = 'display:flex;gap:16px;padding:8px;align-items:flex-start;box-sizing:border-box;width:1024px;';
    document.body.appendChild(view);
    const section = (cols, width) => {
      const s = document.createElement('hui-grid-section');
      const sr = s.attachShadow({ mode: 'open' });
      sr.innerHTML = `<style>:host{display:block}.container{--row-height:56px;--row-gap:8px;--column-gap:8px;grid-template-columns:repeat(${cols},minmax(0,1fr));row-gap:var(--row-gap);column-gap:var(--column-gap);grid-auto-rows:auto;display:grid;position:relative}.card{border-radius:12px;grid-row:span var(--row-size,1);grid-column:span min(var(--column-size,1),${cols});position:relative}.card.fit-rows{height:calc((var(--row-size,1) * (var(--row-height) + var(--row-gap))) - var(--row-gap))}.card:has(>*){display:block}</style><div class="container"></div>`;
      s.style.cssText = `display:block;width:${width}px;flex:none;`;
      view.appendChild(s);
      return s;
    };
    const mk = (id, cfg) => {
      const el = document.createElement('jukebox-card');
      el.id = id;
      el.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group', screensaver_minutes: 0, ...cfg });
      el.hass = hass;
      return el;
    };
    const cell = (sec, id, rows, cols, child, wrap) => {
      const c = document.createElement('div');
      c.className = 'card' + (rows ? ' fit-rows' : '');
      c.id = `cell-${id}`;
      if (rows) c.style.setProperty('--row-size', String(rows));
      c.style.setProperty('--column-size', String(cols));
      let inner;
      if (wrap === 'light') { inner = document.createElement('hui-card'); inner.style.display = 'block'; inner.appendChild(child); }
      else if (wrap === 'shadow') {
        inner = document.createElement('hui-card-shadow');
        inner.attachShadow({ mode: 'open' }).innerHTML = '<slot></slot>';
        inner.style.display = 'block'; inner.appendChild(child);
      } else if (wrap === 'edit') {
        const hui = document.createElement('hui-card'); hui.style.display = 'block'; hui.appendChild(child);
        inner = document.createElement('hui-card-edit-mode');
        inner.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{display:block;height:100%}.card-wrapper{height:100%;position:relative}</style><div class="card-wrapper"><slot></slot></div>';
        inner.style.display = 'block'; inner.appendChild(hui);
      } else inner = child;
      c.appendChild(inner);
      sec.shadowRoot.querySelector('.container').appendChild(c);
      return c;
    };
    const cards = {};
    if (opts.layout === 'sections') {
      const s1 = section(12, 400), s2 = section(24, 592);
      cards.now = mk('now', NP);
      cards.kb = mk('kb', KB);
      cards.lib = mk('lib', LIB);
      cell(s1, 'now', opts.nowRows ?? 4, 12, cards.now, opts.wrap);
      cell(s1, 'kb', 8, 24, cards.kb, opts.wrap);
      cell(s2, 'lib', 8, 24, cards.lib, opts.wrap);
    } else if (opts.layout === 'auto') {
      // Sections cells with rows: auto (no fixed height) and masonry-style auto-height wrappers
      const s1 = section(12, 1000);
      cards.kb = mk('kb', KB);
      cards.lib = mk('lib', LIB);
      cell(s1, 'kb', 0, 12, cards.kb, 'light');
      cell(s1, 'lib', 0, 12, cards.lib, 'light');
    } else if (opts.layout === 'masonry') {
      const col = document.createElement('div');
      col.style.cssText = 'width:1008px;margin:8px;display:flex;flex-direction:column;gap:8px;';
      document.body.appendChild(col);
      cards.now = mk('now', NP);
      cards.kb = mk('kb', KB);
      for (const [id, el] of [['now', cards.now], ['kb', cards.kb]]) {
        const hui = document.createElement('hui-card'); hui.style.display = 'block'; hui.id = `cell-${id}`; hui.appendChild(el); col.appendChild(hui);
      }
    } else if (opts.layout === 'height') {
      const col = document.createElement('div');
      col.style.cssText = 'width:1008px;margin:8px;display:flex;flex-direction:column;gap:8px;';
      document.body.appendChild(col);
      cards.now = mk('now', { ...NP, height: '360px' });
      cards.lib = mk('lib', { ...LIB, height: '360px' });
      for (const [id, el] of [['now', cards.now], ['lib', cards.lib]]) {
        const hui = document.createElement('hui-card'); hui.style.display = 'block'; hui.id = `cell-${id}`; hui.appendChild(el); col.appendChild(hui);
      }
    }
    window.__gh = cards;
    onHass((h) => { for (const c of Object.values(cards)) c.hass = h; });
    await Promise.all(Object.values(cards).map((c) => c.updateComplete));
    await new Promise((r) => setTimeout(r, 1200));
  }, opts, NP, KB, LIB);

  const measure = () => p.evaluate(() => {
    const R = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { t: +r.top.toFixed(1), b: +r.bottom.toFixed(1), h: +r.height.toFixed(1) }; };
    const root = (id) => { for (const s of document.querySelectorAll('hui-grid-section')) { const c = s.shadowRoot.getElementById(`cell-${id}`); if (c) return c; } return document.getElementById(`cell-${id}`); };
    const out = { vh: window.innerHeight };
    for (const [id, el] of Object.entries(window.__gh)) {
      const app = el.shadowRoot.querySelector('.app');
      // content that paints outside the card's own box
      const host = el.getBoundingClientRect();
      let bleed = 0;
      for (const n of el.shadowRoot.querySelectorAll('*')) {
        const r = n.getBoundingClientRect();
        if (r.height > 0 && r.width > 0 && getComputedStyle(n).position !== 'fixed') bleed = Math.max(bleed, r.bottom - host.bottom);
      }
      out[id] = { card: R(el), app: R(app), cell: R(root(id)), fitH: el.dataset.fitH ?? null, auto: el.hasAttribute('data-kb-auto'), bleed: +Math.max(0, bleed).toFixed(1) };
    }
    return out;
  });

  const near = (a, b, tol = 1) => a != null && b != null && Math.abs(a - b) <= tol;

  // ---------- 1. Sections with fixed rows, three wrapper kinds ----------
  let shotDone = false;
  for (const wrap of ['light', 'shadow', 'edit']) {
    await build({ layout: 'sections', wrap });
    const m = await measure();
    const tag = `G1 ${wrap}`;
    check(`${tag}: grid cells are 248 / 504 / 504 px`, near(m.now.cell.h, 248) && near(m.kb.cell.h, 504) && near(m.lib.cell.h, 504), J(m));
    check(`${tag}: Now Playing (rows: 4) is exactly its cell height 248px`, near(m.now.card.h, m.now.cell.h) && near(m.now.app.h, m.now.cell.h), J(m.now));
    check(`${tag}: standalone Keyboard (rows: 8) is exactly its cell height 504px`, near(m.kb.card.h, m.kb.cell.h) && !m.kb.auto, J(m.kb));
    check(`${tag}: Speakers/Library/Queue/Search (rows: 8) is exactly its cell height 504px`, near(m.lib.card.h, m.lib.cell.h), J(m.lib));
    check(`${tag}: no card runs past the bottom of its grid cell`,
      m.now.card.b <= m.now.cell.b + 0.5 && m.kb.card.b <= m.kb.cell.b + 0.5 && m.lib.card.b <= m.lib.cell.b + 0.5, J(m));
    check(`${tag}: zero overlap between Now Playing and the Keyboard stacked below it`, m.now.card.b <= m.kb.card.t + 0.5, J({ nowB: m.now.card.b, kbT: m.kb.card.t }));
    check(`${tag}: nothing inside a card paints below the card`, m.now.bleed <= 0.5 && m.kb.bleed <= 0.5 && m.lib.bleed <= 0.5, J(m));
    console.log(`MEASURE ${wrap}: now h=${m.now.card.h} bottom=${m.now.card.b} | kb top=${m.kb.card.t} h=${m.kb.card.h} | lib h=${m.lib.card.h} | overlap=${Math.max(0, m.now.card.b - m.kb.card.t)}`);

    if (wrap === 'light') {
      // keyboard routing: tap the Library search box on the right, then type on the standalone Keyboard (touch + mouse)
      const qbar = await p.evaluate(() => {
        const q = window.__gh.lib.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('.qbar');
        if (!q) return null;
        const r = q.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      if (qbar) await p.touchscreen.tap(qbar.x, qbar.y);
      await sleep(150);
      const key = (id) => p.evaluate((id) => {
        const b = window.__gh.kb.shadowRoot.querySelector('jb-keyboard')?.shadowRoot?.querySelector(`button[data-key="${id}"]`);
        if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, vis: r.bottom <= window.innerHeight };
      }, id);
      for (const [k, via] of [['k-J', 'touch'], ['k-A', 'touch'], ['k-Z', 'mouse'], ['k-Z', 'mouse']]) {
        const pt = await key(k);
        if (!pt) break;
        if (via === 'mouse') await p.mouse.click(pt.x, pt.y); else await p.touchscreen.tap(pt.x, pt.y);
        await sleep(60);
      }
      await sleep(150);
      const typed = await p.evaluate(() => window.__gh.lib.shadowRoot.querySelector('jb-search')?._query ?? null);
      check('G2 standalone Keyboard in its Sections cell still types JAZZ into the Library card beside it (touch + mouse)', typed === 'JAZZ', J({ qbar, typed }));
      if (qbar) await p.mouse.click(qbar.x, qbar.y);
      await p.keyboard.press('KeyQ');
      await sleep(100);
      const typed2 = await p.evaluate(() => window.__gh.lib.shadowRoot.querySelector('jb-search')?._query ?? null);
      check('G2b physical keyboard adds to the Library search (JAZZQ)', typed2 === 'JAZZQ', typed2);

      // dynamic resize: change Now Playing rows 4 -> 6 and the Library cell 8 -> 6, as HA's Layout editor does
      await p.evaluate(async () => {
        window.__gh.now.getRootNode().getElementById('cell-now').style.setProperty('--row-size', '6');
        const libCell = window.__gh.lib.getRootNode().getElementById('cell-lib');
        libCell.style.setProperty('--row-size', '6');
        await new Promise((r) => setTimeout(r, 700));
      });
      const r6 = await measure();
      check('G3 changing Now Playing to rows: 6 refits it to 376px right away', near(r6.now.cell.h, 376) && near(r6.now.card.h, 376), J(r6.now));
      check('G3b changing the Library card to rows: 6 refits it to 376px right away', near(r6.lib.cell.h, 376) && near(r6.lib.card.h, 376), J(r6.lib));
      check('G3c still no overlap after resizing', r6.now.card.b <= r6.kb.card.t + 0.5, J({ nowB: r6.now.card.b, kbT: r6.kb.card.t }));
      // Now Playing at rows 4 and 6: every control is reachable inside the card (visible, or reached by scrolling the
      // Now Playing area, which scrolls on a narrow card) and none paints outside the card onto the card below
      const usable = (rows) => p.evaluate(async (rows) => {
        window.__gh.now.getRootNode().getElementById('cell-now').style.setProperty('--row-size', String(rows));
        await new Promise((r) => setTimeout(r, 700));
        const el = window.__gh.now, host = el.getBoundingClientRect();
        const nw = el.shadowRoot.querySelector('jb-now')?.shadowRoot?.querySelector('.nw');
        const btns = [...(el.shadowRoot.querySelector('jb-now')?.shadowRoot?.querySelectorAll('button') ?? [])]
          .filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
        const before = nw?.scrollTop ?? 0;
        let unreachable = 0, outside = 0;
        for (const b of btns) {
          let r = b.getBoundingClientRect();
          if (nw && (r.bottom > host.bottom + 0.5 || r.top < host.top - 0.5)) {
            b.scrollIntoView({ block: 'nearest' });
            r = b.getBoundingClientRect();
          }
          if (r.bottom > host.bottom + 0.5 || r.top < host.top - 0.5) unreachable++;
        }
        if (nw) nw.scrollTop = before;
        // nothing of the Now Playing card paints into the Keyboard card below
        const kbTop = window.__gh.kb.getBoundingClientRect().top;
        for (const n of el.shadowRoot.querySelectorAll('*')) { const r = n.getBoundingClientRect(); if (r.height > 0 && r.bottom > kbTop + 0.5) outside++; }
        return { rows, h: +host.height.toFixed(1), buttons: btns.length, unreachable, outside, scrolls: nw ? nw.scrollHeight > nw.clientHeight + 1 : false };
      }, rows);
      const u4 = await usable(4), u6 = await usable(6);
      check('G4 Now Playing at rows: 4 (248px): controls reachable inside the card, nothing paints onto the Keyboard below', near(u4.h, 248) && u4.buttons > 0 && u4.unreachable === 0 && u4.outside === 0, J(u4));
      check('G4b Now Playing at rows: 6 (376px): controls reachable inside the card, nothing paints onto the Keyboard below', near(u6.h, 376) && u6.buttons > 0 && u6.unreachable === 0 && u6.outside === 0, J(u6));
      console.log(`MEASURE usable: ${J(u4)} ${J(u6)}`);
    }
  }

  // ---------- 1b. a short cell (rows: 2 = 120px) is used exactly, not raised to the old 160px minimum ----------
  await build({ layout: 'sections', wrap: 'light', nowRows: 2 });
  const s2 = await measure();
  check('G9 Now Playing at rows: 2 stays exactly 120px (no 160px minimum overflow)', near(s2.now.cell.h, 120) && near(s2.now.card.h, 120) && s2.now.card.b <= s2.kb.card.t + 0.5, J(s2.now));

  // ---------- 2. Sections rows: auto ----------
  await build({ layout: 'auto' });
  const a = await measure();
  check('G5 Sections rows: auto: standalone Keyboard still hugs its keys (auto height)', a.kb.auto && a.kb.card.h < 420 && a.kb.card.h > 150, J(a.kb));
  check('G5b Sections rows: auto: Library card falls back to the usual viewport fit (full viewport height here, since it sits low on the page)', !a.lib.auto && a.lib.card.h >= 320 && near(a.lib.card.h, a.vh, 1), J(a.lib));

  // ---------- 3. Masonry ----------
  await build({ layout: 'masonry' });
  const ms = await measure();
  check('G6 masonry: standalone Keyboard hugs its keys', ms.kb.auto && ms.kb.card.h < 420 && ms.kb.card.h > 150, J(ms.kb));
  check('G6b masonry: Now Playing gets a sensible viewport height (not collapsed)', !ms.now.auto && ms.now.card.h >= 320 && ms.now.card.h <= ms.vh, J(ms.now));

  // ---------- 4. explicit height ----------
  await build({ layout: 'height' });
  const hc = await measure();
  check('G7 height: 360px keeps Now Playing and Library at 360px', near(hc.now.app.h, 360) && near(hc.lib.app.h, 360), J(hc));

  // ---------- 6. Phase 1.9: built-in on-screen keyboard keys stay at least 48px tall in short Sections cells ----------
  // Library card with keyboard: on_screen on the right, stacked Now Playing (rows: 4) + standalone Keyboard (rows: 8) on the left.
  const buildKb = (rows, lib) => p.evaluate(async (rows, lib, NP, KB) => {
    const { hass, onHass } = await import('./mock-hass.js');
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;background:var(--primary-background-color,#111);';
    const view = document.createElement('div');
    view.style.cssText = 'display:flex;gap:16px;padding:8px;align-items:flex-start;box-sizing:border-box;width:1024px;';
    document.body.appendChild(view);
    const section = (cols, width) => {
      const s = document.createElement('hui-grid-section');
      const sr = s.attachShadow({ mode: 'open' });
      sr.innerHTML = `<style>:host{display:block}.container{--row-height:56px;--row-gap:8px;--column-gap:8px;grid-template-columns:repeat(${cols},minmax(0,1fr));row-gap:var(--row-gap);column-gap:var(--column-gap);grid-auto-rows:auto;display:grid;position:relative}.card{border-radius:12px;grid-row:span var(--row-size,1);grid-column:span min(var(--column-size,1),${cols});position:relative}.card.fit-rows{height:calc((var(--row-size,1) * (var(--row-height) + var(--row-gap))) - var(--row-gap))}.card:has(>*){display:block}</style><div class="container"></div>`;
      s.style.cssText = `display:block;width:${width}px;flex:none;`;
      view.appendChild(s);
      return s;
    };
    const mk = (id, cfg) => { const el = document.createElement('jukebox-card'); el.id = id; el.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group', screensaver_minutes: 0, ...cfg }); el.hass = hass; return el; };
    const cell = (sec, id, rows, cols, child) => {
      const c = document.createElement('div'); c.className = 'card fit-rows'; c.id = `cell-${id}`;
      c.style.setProperty('--row-size', String(rows)); c.style.setProperty('--column-size', String(cols));
      const inner = document.createElement('hui-card'); inner.style.display = 'block'; inner.appendChild(child); c.appendChild(inner);
      sec.shadowRoot.querySelector('.container').appendChild(c);
    };
    const s1 = section(12, 400), s2 = section(24, 592);
    const cards = { now: mk('now', NP), kb: mk('kb', KB), lib: mk('lib', lib) };
    cell(s1, 'now', 4, 12, cards.now); cell(s1, 'kb', 8, 24, cards.kb); cell(s2, 'lib', rows, 24, cards.lib);
    window.__gh = cards;
    onHass((h) => { for (const c of Object.values(cards)) c.hass = h; });
    await new Promise((r) => setTimeout(r, 1500));
  }, rows, lib, NP, KB);

  const kbKeys = (surface) => p.evaluate(async (surface) => {
    const el = window.__gh.lib;
    const tabs = [...el.shadowRoot.querySelectorAll('.tab')];
    if (surface === 'queue') {
      tabs.find((t) => t.dataset.tab === 'queue')?.click();
      await new Promise((r) => setTimeout(r, 700));
      el.shadowRoot.querySelector('jb-queue')?.shadowRoot?.querySelector('.qsearch')?.click();
      await new Promise((r) => setTimeout(r, 700));
    } else if (surface === 'filter') {
      el.shadowRoot.querySelector('jb-browse')?.shadowRoot?.querySelector('[data-act="filter"]')?.click();
      await new Promise((r) => setTimeout(r, 700));
    }
    const keys = [];
    const walk = (root) => { for (const n of root.querySelectorAll('*')) { if (n.shadowRoot) walk(n.shadowRoot); if (n.tagName === 'JB-KEYBOARD') for (const k of n.shadowRoot.querySelectorAll('.k')) { const r = k.getBoundingClientRect(); if (r.height > 0 && r.width > 0) keys.push(k); } } };
    walk(el.shadowRoot);
    const host = el.getBoundingClientRect();
    const np = el.shadowRoot.querySelector('.np').getBoundingClientRect();
    const cellOf = (id) => { for (const s of document.querySelectorAll('hui-grid-section')) { const c = s.shadowRoot.getElementById(`cell-${id}`); if (c) return c.getBoundingClientRect(); } return null; };
    const cell = cellOf('lib');
    let bleed = 0;
    for (const n of el.shadowRoot.querySelectorAll('*')) { const r = n.getBoundingClientRect(); if (r.height > 0 && r.width > 0 && getComputedStyle(n).position !== 'fixed') bleed = Math.max(bleed, r.bottom - host.bottom); }
    // Queue search: on open, before any scrolling, the keyboard sits right under the search box and keys are on screen
    let q = null;
    if (surface === 'queue') {
      const qs = el.shadowRoot.querySelector('jb-queue').shadowRoot;
      const kb = qs.querySelector('jb-keyboard.qkbd').getBoundingClientRect();
      const box = qs.querySelector('.qsq').getBoundingClientRect();
      const kr = keys.map((k) => k.getBoundingClientRect());
      q = { kbTop: +(kb.top - host.top).toFixed(1), searchBottom: +(box.bottom - host.top).toFixed(1), gap: +(kb.top - box.bottom).toFixed(1),
        visible: kr.filter((r) => r.bottom > np.top && r.top < np.bottom).length,
        fullVisible: kr.filter((r) => r.top >= np.top - 0.5 && r.bottom <= np.bottom + 0.5).length,
        scrollTop: qs.querySelector('.qx').scrollTop };
    }
    // every key can be brought fully into the visible middle of the card and tapped there
    let unreachable = 0;
    for (const k of keys) {
      k.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const r = k.getBoundingClientRect();
      if (r.top < np.top - 0.5 || r.bottom > np.bottom + 0.5) unreachable++;
    }
    const heights = keys.map((k) => k.getBoundingClientRect().height);
    const now = window.__gh.now.getBoundingClientRect(), kb = window.__gh.kb.getBoundingClientRect();
    return {
      nkeys: keys.length, minKey: heights.length ? +Math.min(...heights).toFixed(1) : null,
      cardH: +host.height.toFixed(1), cellH: +cell.height.toFixed(1), overCell: +(host.bottom - cell.bottom).toFixed(1),
      bleed: +Math.max(0, bleed).toFixed(1), unreachable,
      leftOverlap: +Math.max(0, now.bottom - kb.top).toFixed(1), q,
    };
  }, surface);

  const LIBKB = { show_now_playing: false, show_speakers: true, show_library: true, show_search: true, show_queue: true, keyboard: 'on_screen', default_tab: 'browse' };
  for (const rows of [4, 6, 8, 10]) {
    for (const [surface, lib, name] of [
      ['library', LIBKB, 'Library search keyboard'],
      ['library', { ...LIBKB, show_library: false, default_tab: 'search' }, 'Search tab keyboard'],
      ['filter', { ...LIBKB, show_search: false }, 'Library filter keyboard'],
      ['queue', LIBKB, 'Queue search keyboard'],
    ]) {
      await buildKb(rows, lib);
      const m = await kbKeys(surface);
      const tag = `G9 rows: ${rows} ${name}`;
      check(`${tag}: keyboard shown`, m.nkeys > 0, J(m));
      check(`${tag}: every key at least 48px tall (min ${m.minKey})`, m.minKey != null && m.minKey >= 47.9, J(m));
      check(`${tag}: card stays exactly inside its ${m.cellH}px grid cell`, near(m.cardH, m.cellH) && m.overCell <= 0.5 && m.bleed <= 0.5, J(m));
      check(`${tag}: every key can be scrolled fully into view inside the card`, m.unreachable === 0, J(m));
      check(`${tag}: stacked Now Playing and Keyboard on the left still do not overlap`, m.leftOverlap <= 0.5, J(m));
      if (surface === 'queue') {
        check(`${tag}: on open, keyboard sits right under the search box (gap ${m.q?.gap}px, keyboard top ${m.q?.kbTop}px)`, m.q && m.q.scrollTop === 0 && m.q.gap >= -0.5 && m.q.gap <= 48, J(m));
        if (rows >= 6) check(`${tag}: on open, keys are visible inside the card without scrolling (${m.q?.fullVisible} full, ${m.q?.visible} any)`, m.q && m.q.visible > 0, J(m));
        console.log(`MEASURE Queue rows ${rows}: keyboard top ${m.q?.kbTop}px, search box bottom ${m.q?.searchBottom}px, gap ${m.q?.gap}px, keys visible on open ${m.q?.fullVisible} full / ${m.q?.visible} any of ${m.nkeys}, min key ${m.minKey}px, card ${m.cardH}/${m.cellH}px, overflow ${Math.max(0, m.overCell)}px, bleed ${m.bleed}px`);
      }
      if (surface === 'library' && lib.show_library !== false) console.log(`MEASURE rows ${rows}: min key ${m.minKey}px, card ${m.cardH}/${m.cellH}px, overflow ${Math.max(0, m.overCell)}px, bleed ${m.bleed}px`);
    }
  }

  // ---------- 5. panel / full-screen dev page ----------
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1`);
  await p.waitForFunction('window.__ready === true');
  await sleep(900);
  const panel = await p.evaluate(() => { const c = window.__card, r = c.getBoundingClientRect(); return { h: +r.height.toFixed(1), b: +r.bottom.toFixed(1), vh: window.innerHeight, fitH: c.dataset.fitH ?? null }; });
  check('G8 full-screen dev page: single card still fills the viewport height', panel.h >= 320 && near(panel.b, panel.vh, 2), J(panel));
} catch (e) {
  failures++; console.log('ERROR', e?.stack ?? e);
} finally {
  await browser.close();
}
console.log(`\n${total - failures}/${total} grid-height e2e checks passed`);
process.exit(failures ? 1 : 0);
