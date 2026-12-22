// Phase 2: e2e tests for Header section, standalone 1-row Header card, unclipped More pop-up,
// default dashboard sync, and Header / Now Playing toggles (Music Source, Autoplay, Master volume).
// Tested at 1024x600 and 1280x800 with real HA default dark theme, touch, mouse, and keyboard.
// Usage: node test/phase2-header.e2e.mjs
import puppeteer from 'puppeteer-core';
import { mkdirSync, readFileSync } from 'node:fs';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const SHOTS = process.env.SHOTS_DIR || '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const THEME_DIR = new URL('../dev/themes/', import.meta.url);
const HA_DARK_CSS = [
  readFileSync(new URL('ha-default-dark.css', THEME_DIR), 'utf8'),
  readFileSync(new URL('ha-card.css', THEME_DIR), 'utf8'),
  'html { --wa-shadow-l: var(--ha-box-shadow-l); }',
].join('\n');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => {
  total++;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 600) : ''}`);
};
const J = JSON.stringify;

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'],
});

const ONLY_HDR = {
  show_header: true,
  show_now_playing: false,
  show_speakers: false,
  show_library: false,
  show_search: false,
  show_queue: false,
};
const ONLY_NP_NO_HDR = {
  show_header: false,
  show_now_playing: true,
  show_speakers: false,
  show_library: false,
  show_search: false,
  show_queue: false,
  default_tab: 'now',
  sync_player_across_dashboard: true,
};
const ONLY_KB = {
  show_now_playing: false,
  show_speakers: false,
  show_library: false,
  show_search: false,
  show_queue: false,
  show_keyboard: true,
  keyboard: 'card',
};
const LIB_NO_HDR = {
  show_header: false,
  show_now_playing: false,
  show_speakers: true,
  show_library: true,
  show_search: true,
  show_queue: true,
  keyboard: 'card',
  default_tab: 'browse',
  sync_player_across_dashboard: true,
};

try {
  const p = await browser.newPage();
  // realistic generic speaker names in place of the mock's "Zone A-D" (public-card naming rule)
  await p.setRequestInterception(true);
  p.on('request', async (req) => {
    if (/mock-ma\.js/.test(req.url())) {
      const t = await (await fetch(req.url())).text();
      const body = t.replace("name: 'Indoor'", "name: 'Living Room'").replace("'Zone A'", "'Dining Room'").replace("'Zone B'", "'Office'").replace("'Zone C'", "'Patio'").replace("'Zone D'", "'Bedroom'");
      return req.respond({ status: 200, contentType: 'application/javascript', body });
    }
  });
  await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  const kcaps = encodeURIComponent(JSON.stringify({ autoplay: true }));
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1&ma=many&kcaps=${kcaps}`);
  await p.waitForFunction('window.__ready === true');
  await p.addStyleTag({ content: HA_DARK_CSS });

  // 1. All 7 sections off throws error
  {
    const err = await p.evaluate(() => {
      const el = document.createElement('jukebox-card');
      try {
        el.setConfig({
          type: 'custom:jukebox-card',
          entity: 'media_player.indoor',
          show_header: false,
          show_now_playing: false,
          show_speakers: false,
          show_library: false,
          show_search: false,
          show_queue: false,
          show_keyboard: false,
        });
        return '';
      } catch (e) { return String(e?.message || e); }
    });
    check('V1 all 7 sections off throws At least one section must be enabled.',
      err.includes('At least one section must be enabled.'), err);
  }

  // Helper to mount a full HA Sections split layout with 1-row full-width Header card on top
  const mountSplit = (opts = {}) => p.evaluate(async (opts, ONLY_HDR, ONLY_NP_NO_HDR, ONLY_KB, LIB_NO_HDR) => {
    const { hass } = await import('./mock-hass.js');
    window.__svcCalls = [];
    if (!window.__origCallService) window.__origCallService = hass.callService.bind(hass);
    hass.callService = (domain, service, data, target, ...rest) => {
      window.__svcCalls.push({ domain, service, data, target });
      if (domain === 'media_player' && service === 'volume_set' && target?.entity_id && hass.states[target.entity_id]) {
        hass.states[target.entity_id] = {
          ...hass.states[target.entity_id],
          attributes: { ...hass.states[target.entity_id].attributes, volume_level: data.volume_level },
        };
      }
      if (domain === 'media_player' && service === 'volume_mute' && target?.entity_id && hass.states[target.entity_id]) {
        hass.states[target.entity_id] = {
          ...hass.states[target.entity_id],
          attributes: { ...hass.states[target.entity_id].attributes, is_volume_muted: data.is_volume_muted },
        };
      }
      return window.__origCallService(domain, service, data, target, ...rest);
    };
    window.__hass = hass;
    if (!opts.keepTarget) { try { localStorage.removeItem('jukebox-card:target:v1'); } catch {} }

    const vw = opts.width ?? 1024;
    const pad = 8;
    const gap = 8;
    const fullW = vw - 2 * pad;
    const leftW = Math.round((fullW - gap) * 0.44);
    const rightW = fullW - gap - leftW;

    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;background:var(--primary-background-color);color:var(--primary-text-color);';
    const root = document.createElement('div');
    root.style.cssText = `display:flex;flex-direction:column;gap:${gap}px;padding:${pad}px;box-sizing:border-box;width:${vw}px;`;
    document.body.appendChild(root);

    const makeSection = (parent, cols, width) => {
      const s = document.createElement('hui-grid-section');
      const sr = s.attachShadow({ mode: 'open' });
      sr.innerHTML = `<style>:host{display:block}.container{--row-height:56px;--row-gap:8px;--column-gap:8px;grid-template-columns:repeat(${cols},minmax(0,1fr));row-gap:var(--row-gap);column-gap:var(--column-gap);grid-auto-rows:auto;display:grid;position:relative}.card{border-radius:12px;grid-row:span var(--row-size,1);grid-column:span min(var(--column-size,1),${cols});position:relative}.card.fit-rows{height:calc((var(--row-size,1) * (var(--row-height) + var(--row-gap))) - var(--row-gap))}.card:has(>*){display:block}</style><div class="container"></div>`;
      s.style.cssText = `display:block;width:${width}px;flex:none;`;
      parent.appendChild(s);
      return s;
    };
    const addCell = (sec, id, rows, cols, child) => {
      const c = document.createElement('div');
      c.className = 'card' + (rows ? ' fit-rows' : '');
      c.id = `cell-${id}`;
      if (rows) c.style.setProperty('--row-size', String(rows));
      c.style.setProperty('--column-size', String(cols));
      const hui = document.createElement('hui-card');
      hui.style.display = 'block';
      hui.appendChild(child);
      c.appendChild(hui);
      sec.shadowRoot.querySelector('.container').appendChild(c);
      return c;
    };
    const mk = (id, cfg) => {
      const el = document.createElement('jukebox-card');
      el.id = id;
      el.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.indoor', screensaver_minutes: 0, ...cfg });
      el.hass = hass;
      return el;
    };

    const topSec = makeSection(root, 12, fullW);
    const hdr = mk('hdr', { ...ONLY_HDR, ...(opts.hdrCfg ?? {}) });
    addCell(topSec, 'hdr', opts.hdrAuto ? 0 : 1, 12, hdr);

    const bodyRow = document.createElement('div');
    bodyRow.style.cssText = `display:flex;gap:${gap}px;align-items:flex-start;`;
    root.appendChild(bodyRow);

    const leftSec = makeSection(bodyRow, 12, leftW);
    const rightSec = makeSection(bodyRow, 12, rightW);

    const np = mk('np', { ...ONLY_NP_NO_HDR, ...(opts.npCfg ?? {}) });
    const kb = mk('kb', ONLY_KB);
    const lib = mk('lib', { ...LIB_NO_HDR, ...(opts.libCfg ?? {}) });

    addCell(leftSec, 'np', 4, 12, np);
    addCell(leftSec, 'kb', 4, 12, kb);
    addCell(rightSec, 'lib', 8, 12, lib);

    window.__cards = { hdr, np, kb, lib };
  }, opts, ONLY_HDR, ONLY_NP_NO_HDR, ONLY_KB, LIB_NO_HDR);

  // 2. Full split layout at 1024x600 with Header toggles ON and Now Playing toggles OFF
  await mountSplit({
    width: 1024,
    hdrCfg: { header_show_source: true, header_show_autoplay: true, header_show_volume: true },
    npCfg: { now_playing_show_source: false, now_playing_show_autoplay: false, now_playing_show_volume: false },
  });
  await sleep(750);

  const layout1024 = await p.evaluate(() => {
    const { hdr, np, kb, lib } = window.__cards;
    const hdrApp = hdr.shadowRoot.querySelector('ha-card.app');
    const hdrTop = hdr.shadowRoot.querySelector('header.top');
    const hdrRect = hdr.getBoundingClientRect();
    const hdrCellRect = hdr.closest('.card').getBoundingClientRect();
    const npRect = np.getBoundingClientRect();
    const kbRect = kb.getBoundingClientRect();
    const libRect = lib.getBoundingClientRect();

    const children = [...hdrTop.children].filter((el) => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0);
    const rects = children.map((el) => {
      const r = el.getBoundingClientRect();
      return { cls: el.className, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) };
    });
    let overlapX = false;
    for (let i = 1; i < rects.length; i++) {
      if (rects[i].left < rects[i - 1].right - 0.5) overlapX = true;
    }
    const hdrOverflowX = hdrTop.scrollWidth > hdrTop.clientWidth + 1;
    const hdrOverflowY = hdrApp.scrollHeight > hdrApp.clientHeight + 1;

    const touchEls = [...hdrTop.querySelectorAll('button:not([data-over]):not(.pmore:not([data-on]))')];
    const minTouch = Math.min(...touchEls.map((b) => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height)));

    const npHeader = np.shadowRoot.querySelector('header.top');
    const npMain = np.shadowRoot.querySelector('main.np');
    const jbNow = np.shadowRoot.querySelector('jb-now');
    const npProv = jbNow?.shadowRoot?.querySelector('.pv.big');
    const npAp = jbNow?.shadowRoot?.querySelector('.apb');
    const npVol = jbNow?.shadowRoot?.querySelector('.volw');
    const npNoVolClass = jbNow?.shadowRoot?.querySelector('.info.no-vol');

    const kbHeader = kb.shadowRoot.querySelector('header.top');
    const libHeader = lib.shadowRoot.querySelector('header.top');
    const libMain = lib.shadowRoot.querySelector('main.np');

    return {
      hdrHasMain: !!hdr.shadowRoot.querySelector('main.np'),
      hdrHasTabs: !!hdr.shadowRoot.querySelector('nav.tabs'),
      hdrH: Math.round(hdrRect.height),
      hdrCellH: Math.round(hdrCellRect.height),
      hdrNoOverlapBelow: hdrRect.bottom <= npRect.top + 0.5 && hdrRect.bottom <= libRect.top + 0.5,
      npNoOverlapKb: npRect.bottom <= kbRect.top + 0.5,
      overlapX,
      hdrOverflowX,
      hdrOverflowY,
      minTouch: Math.round(minTouch),
      hasSrc: !!hdrTop.querySelector('[data-header-source]'),
      srcText: hdrTop.querySelector('[data-header-source]')?.textContent?.trim() || '',
      hasAp: !!hdrTop.querySelector('[data-header-autoplay]'),
      apText: hdrTop.querySelector('[data-header-autoplay]')?.textContent?.trim() || '',
      hasVol: !!hdrTop.querySelector('[data-header-volume]'),
      volText: hdrTop.querySelector('.hvv')?.dataset?.v || '',
      hasClock: !!hdrTop.querySelector('.clock'),
      npHeaderGone: !npHeader,
      npMainStartsAtTop: Math.abs(npMain.getBoundingClientRect().top - npRect.top) <= 2,
      npProvGone: !npProv,
      npApGone: !npAp,
      npVolGone: !npVol,
      npNoVolClass: !!npNoVolClass,
      kbHeaderGone: !kbHeader,
      libHeaderGone: !libHeader,
      libMainStartsAtTop: Math.abs(libMain.getBoundingClientRect().top - libRect.top) <= 2,
      rects,
    };
  });

  check('H1 standalone Header renders no main.np and no nav.tabs', !layout1024.hdrHasMain && !layout1024.hdrHasTabs);
  check('H2 standalone Header fits 1-row fixed grid cell (56px) with 0 overflow/overlap',
    layout1024.hdrH === 56 && layout1024.hdrCellH === 56 && !layout1024.hdrOverflowY && !layout1024.hdrOverflowX && layout1024.hdrNoOverlapBelow,
    J({ hdrH: layout1024.hdrH, hdrCellH: layout1024.hdrCellH, hdrOverflowY: layout1024.hdrOverflowY, hdrOverflowX: layout1024.hdrOverflowX }));
  check('H3 Header controls (brand, pills, source, autoplay, volume, clock) render cleanly with 0 collision at 1024px',
    !layout1024.overlapX && layout1024.hasSrc && layout1024.hasAp && layout1024.hasVol && layout1024.hasClock,
    J({ hasSrc: layout1024.hasSrc, hasAp: layout1024.hasAp, hasVol: layout1024.hasVol, rects: layout1024.rects }));
  check('H4 all visible Header touch targets >= 48px', layout1024.minTouch >= 48, String(layout1024.minTouch));
  check('H5 show_header: false removes header with 0px gap on Now Playing and Library',
    layout1024.npHeaderGone && layout1024.npMainStartsAtTop && layout1024.libHeaderGone && layout1024.libMainStartsAtTop);
  check('H6 Now Playing toggles off remove Music Source, Autoplay, and Volume panel cleanly',
    layout1024.npProvGone && layout1024.npApGone && layout1024.npVolGone && layout1024.npNoVolClass);
  check('H7 existing standalone Keyboard card stays headerless', layout1024.kbHeaderGone);

  // Phase 2.4: fresh initial load (before any click): More stays on the single Header row and the selected pill is one line
  const freshCheck = () => p.evaluate(() => {
    const { hdr } = window.__cards;
    const sr = hdr.shadowRoot;
    const hr = hdr.getBoundingClientRect();
    const top = sr.querySelector('header.top');
    const sel = sr.querySelector('.pills .pill.sel');
    const pn = sel?.querySelector('.pn');
    const more = sr.querySelector('.pills .pmore');
    const mr = more?.getBoundingClientRect();
    const pr = sel?.getBoundingClientRect();
    const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= window.innerWidth + 0.5; };
    const src = top.querySelector('[data-header-source]'), ap = top.querySelector('[data-header-autoplay]'), vol = top.querySelector('[data-header-volume]'), clock = top.querySelector('.clock');
    const row = [sel, more, src, ap, vol, clock].filter((el) => vis(el)).map((el) => el.getBoundingClientRect()).sort((a, b) => a.left - b.left);
    let overlap = false;
    for (let i = 1; i < row.length; i++) if (row[i].left < row[i - 1].right - 0.5) overlap = true;
    const mids = row.map((r) => (r.top + r.bottom) / 2);
    const b = sel?.querySelector('b');
    return {
      selText: sel?.textContent?.replace(/\s+/g, ' ').trim(),
      name: pn?.textContent?.trim(),
      moreOn: !!more?.hasAttribute('data-on'),
      moreInCard: !!mr && mr.width > 0 && mr.top >= hr.top - 1 && mr.bottom <= hr.bottom + 1 && mr.left >= hr.left - 1 && mr.right <= hr.right + 1 && mr.height >= 48 && mr.width >= 48,
      moreRect: mr && [Math.round(mr.top), Math.round(mr.bottom), Math.round(mr.width), Math.round(mr.height)],
      hdrRect: [Math.round(hr.top), Math.round(hr.bottom)],
      selOneLine: !!sel && sel.scrollHeight <= sel.clientHeight + 1 && pr.bottom <= hr.bottom + 1 && pr.top >= hr.top - 1,
      countWrapped: !!b && getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().top >= pn.getBoundingClientRect().bottom - 1,
      nameFull: !!pn && pn.scrollWidth <= pn.clientWidth + 1,
      src: vis(src), ap: vis(ap), vol: vis(vol), clock: vis(clock),
      oneRow: Math.max(...mids) - Math.min(...mids) <= 2,
      overlap,
      overflowX: top.scrollWidth > top.clientWidth + 1,
    };
  });
  const freshOk = (f) => f.moreOn && f.moreInCard && f.selOneLine && !f.countWrapped && f.nameFull && f.src && f.ap && f.vol && f.clock && f.oneRow && !f.overlap && !f.overflowX;
  const openCloseMore = () => p.evaluate(async () => {
    const sr = window.__cards.hdr.shadowRoot;
    sr.querySelector('.pills .pmore')?.click();
    await new Promise((r) => setTimeout(r, 300));
    const sheet = sr.querySelector('jb-hold-sheet[overlay]');
    const wasOpen = !!sheet?.hasAttribute('open');
    sheet?.shadowRoot?.querySelector('.it.cancel')?.click();
    await new Promise((r) => setTimeout(r, 500));
    return wasOpen && !sheet?.hasAttribute('open');
  });
  const freshGroup = await freshCheck();
  check('F1 fresh load, group selected: More visible inside the 56px Header; selected pill one line, name not cut; Source, Autoplay, volume, clock on one row',
    /Living Room/.test(freshGroup.selText || '') && freshOk(freshGroup), J(freshGroup));
  if (SHOTS) {
    await p.screenshot({ path: `${SHOTS}/full-header-split-layout.png` });
    console.log(`SHOT  ${SHOTS}/full-header-split-layout.png (fresh load)`);
  }
  const closedG = await openCloseMore();
  const afterMoreGroup = await freshCheck();
  check('F2 group selected, after opening and closing More: More still inside the Header, selected pill one line, name not cut',
    closedG && freshOk(afterMoreGroup), J({ closedG, ...afterMoreGroup }));

  // fresh load with a single speaker selected: remember Dining Room, then reload the page and mount again (no clicks)
  await p.evaluate(async () => {
    const sr = window.__cards.hdr.shadowRoot;
    sr.querySelector('.pills .pmore')?.click();
    await new Promise((r) => setTimeout(r, 300));
    const sheet = sr.querySelector('jb-hold-sheet[overlay]');
    [...(sheet?.shadowRoot?.querySelectorAll('.it[data-action="target"]') ?? [])].find((x) => x.textContent.trim().startsWith('Dining Room'))?.click();
    await new Promise((r) => setTimeout(r, 600));
  });
  const savedTarget = await p.evaluate(() => { try { return localStorage.getItem('jukebox-card:target:v1'); } catch { return null; } });
  await p.reload();
  await p.waitForFunction('window.__ready === true');
  await p.addStyleTag({ content: HA_DARK_CSS });
  // fresh=1 clears the remembered speaker on load: put the pick back before the cards are mounted
  await p.evaluate((v) => { try { if (v) localStorage.setItem('jukebox-card:target:v1', v); } catch {} }, savedTarget);
  await mountSplit({
    width: 1024,
    keepTarget: true,
    hdrCfg: { header_show_source: true, header_show_autoplay: true, header_show_volume: true },
    npCfg: { now_playing_show_source: false, now_playing_show_autoplay: false, now_playing_show_volume: false },
  });
  await sleep(1500);
  const freshSingle = await freshCheck();
  check('F3 fresh load, single speaker selected: More visible inside the 56px Header; selected pill one line, name not cut; Source, Autoplay, volume, clock on one row',
    freshSingle.name === 'Dining Room' && freshOk(freshSingle), J(freshSingle));
  const closedS = await openCloseMore();
  const afterMoreSingle = await freshCheck();
  check('F4 single speaker selected, after opening and closing More: More still inside the Header, selected pill one line, name not cut',
    closedS && freshOk(afterMoreSingle), J({ closedS, ...afterMoreSingle }));
  // a player renamed after the Header is laid out (no resize): More must stay on the row
  const renamed = await p.evaluate(async () => {
    const sr = window.__cards.hdr.shadowRoot;
    const pn = sr.querySelector('.pills .pill.sel .pn');
    const before = pn.textContent;
    pn.firstChild.nodeValue = 'Living Room Lounge';
    await new Promise((r) => setTimeout(r, 400));
    return before;
  });
  const afterRename = await freshCheck();
  check('F5 selected name changed after layout without a resize: More stays inside the Header',
    afterRename.moreInCard && afterRename.selOneLine, J({ renamed, ...afterRename }));

  // Phase 2.3: with Source + Autoplay + Master volume all on, select "Living Room" and check its name is never cut off
  const pickFromMore = (want) => p.evaluate(async (want) => {
    const { hdr } = window.__cards;
    const sr = hdr.shadowRoot;
    const direct = [...sr.querySelectorAll('.pills .pill[data-target]')].find((b) => !b.hasAttribute('data-over') && b.querySelector('.pn')?.textContent?.trim() === want);
    if (direct) direct.click();
    else {
      sr.querySelector('.pmore')?.click();
      await new Promise((r) => setTimeout(r, 250));
      const sheet = sr.querySelector('jb-hold-sheet[overlay]');
      [...(sheet?.shadowRoot?.querySelectorAll('.it[data-action="target"]') ?? [])].find((x) => x.textContent.trim().startsWith(want))?.click();
    }
    await new Promise((r) => setTimeout(r, 900));
    return sr.querySelector('.pills .pill.sel .pn')?.textContent?.trim();
  }, want);
  const nameChecks = {};
  for (const want of ['Living Room', 'Dining Room']) {
    const got = await pickFromMore(want);
    nameChecks[want] = await p.evaluate((got) => {
      const { hdr } = window.__cards;
      const sr = hdr.shadowRoot;
      const top = sr.querySelector('header.top');
      const sel = sr.querySelector('.pills .pill.sel');
      const pn = sel?.querySelector('.pn');
      const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= window.innerWidth + 0.5; };
      const more = sr.querySelector('.pills .pmore');
      const kids = [...top.children].filter((el) => vis(el));
      const rects = kids.map((el) => el.getBoundingClientRect());
      let overlap = false;
      for (let i = 1; i < rects.length; i++) if (rects[i].left < rects[i - 1].right - 0.5) overlap = true;
      const tops = rects.map((r) => (r.top + r.bottom) / 2);
      const oneRow = Math.max(...tops) - Math.min(...tops) <= 2;
      const touch = [...top.querySelectorAll('button:not([data-over])'), sr.querySelector('.hdr-vol .hvm'), sr.querySelector('.hdr-vol .hvs')].filter((el) => vis(el));
      const minTouch = Math.min(...touch.map((b) => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height)));
      const count = sel?.querySelector('b');
      const countShown = !!count && count.getBoundingClientRect().top < sel.getBoundingClientRect().bottom - 4 && count.getBoundingClientRect().bottom <= sel.getBoundingClientRect().bottom + 1;
      return {
        got,
        name: pn?.textContent?.trim(),
        nameFull: !!pn && pn.scrollWidth <= pn.clientWidth + 1,
        sw: pn?.scrollWidth, cw: pn?.clientWidth,
        selW: Math.round(sel?.getBoundingClientRect().width * 10) / 10,
        countShown,
        more: vis(more) && more.hasAttribute('data-on'),
        src: vis(top.querySelector('[data-header-source]')),
        ap: vis(top.querySelector('[data-header-autoplay]')),
        vol: vis(top.querySelector('[data-header-volume]')),
        clock: vis(top.querySelector('.clock')),
        oneRow, overlap,
        overflowX: top.scrollWidth > top.clientWidth + 1,
        minTouch: Math.round(minTouch),
      };
    }, got);
    const n = nameChecks[want];
    check(`N ${want}: selected speaker name fully readable at 1024x600 with Source + Autoplay + Master volume on`,
      n.name === want && n.nameFull, J(n));
    check(`N ${want}: More, Source, Autoplay, Master volume and Clock visible on one row, >= 48px touch, 0 overlap/overflow`,
      n.more && n.src && n.ap && n.vol && n.clock && n.oneRow && !n.overlap && !n.overflowX && n.minTouch >= 48, J(n));
  }

  // 3. Tap More on 1-row Header card -> pop-up must be fully visible, unclipped, Cancel at bottom, and switch speaker
  {
    const moreInfo = await p.evaluate(async () => {
      const { hdr } = window.__cards;
      const pillsRow = hdr.shadowRoot.querySelector('.pills');
      const moreBtn = hdr.shadowRoot.querySelector('.pmore');
      const pR = pillsRow?.getBoundingClientRect();
      const mR = moreBtn?.getBoundingClientRect();
      const visible = !!moreBtn && moreBtn.hasAttribute('data-on')
        && !!pR && !!mR && mR.width >= 48 && mR.height >= 48
        && mR.top >= pR.top - 1 && mR.bottom <= pR.bottom + 1 && mR.right <= pR.right + 1;
      if (!visible) return { visible: false, pR, mR };
      moreBtn.click();
      await new Promise((r) => setTimeout(r, 150));
      const sheetHost = hdr.shadowRoot.querySelector('jb-hold-sheet[overlay]');
      const sh = sheetHost?.shadowRoot?.querySelector('.sh');
      const cancel = sheetHost?.shadowRoot?.querySelector('.it.cancel');
      const targets = [...(sheetHost?.shadowRoot?.querySelectorAll('.it[data-action="target"]') ?? [])];
      const shR = sh?.getBoundingClientRect();
      const cR = cancel?.getBoundingClientRect();
      const allBtns = [...(sheetHost?.shadowRoot?.querySelectorAll('.sh .it') ?? [])];
      const cancelIsLast = allBtns.length > 0 && allBtns[allBtns.length - 1] === cancel;
      return {
        visible: true,
        open: sheetHost?.hasAttribute('open'),
        shH: shR ? Math.round(shR.height) : 0,
        inViewport: !!shR && shR.top >= 0 && shR.bottom <= window.innerHeight && shR.left >= 0 && shR.right <= window.innerWidth,
        tallerThanCard: !!shR && shR.height > hdr.getBoundingClientRect().height + 40,
        cancelVisible: !!cR && cR.height >= 48 && cR.bottom <= window.innerHeight,
        cancelIsLast,
        targetCount: targets.length,
      };
    });
    check('M1 More button is visible on 1-row Header card when pills overflow', moreInfo.visible, J(moreInfo));
    check('M2 More pop-up opens unclipped over viewport with Cancel at bottom',
      moreInfo.open && moreInfo.inViewport && moreInfo.tallerThanCard && moreInfo.cancelVisible && moreInfo.cancelIsLast,
      J(moreInfo));

    if (SHOTS && moreInfo.open) {
      await p.screenshot({ path: `${SHOTS}/header-more-popup.png` });
      console.log(`SHOT  ${SHOTS}/header-more-popup.png`);
    }

    // Pick a player from More -> switches Header card AND synced Now Playing & Library cards!
    const picked = await p.evaluate(async () => {
      const { hdr, np, lib } = window.__cards;
      const before = { hdr: hdr.selectedTarget, np: np.selectedTarget, lib: lib.selectedTarget };
      const sheetHost = hdr.shadowRoot.querySelector('jb-hold-sheet[overlay]');
      const btn = sheetHost?.shadowRoot?.querySelector('.it[data-action="target"]');
      btn?.click();
      await new Promise((r) => setTimeout(r, 150));
      const after = { hdr: hdr.selectedTarget, np: np.selectedTarget, lib: lib.selectedTarget };
      const stillOpen = sheetHost?.hasAttribute('open');
      return { before, after, stillOpen };
    });
    check('M3 picking a player from More closes pop-up and syncs Header -> Now Playing & Library',
      !picked.stillOpen && picked.after.hdr !== picked.before.hdr &&
      picked.after.np === picked.after.hdr && picked.after.lib === picked.after.hdr,
      J(picked));

    // Reverse sync: switching speaker on Now Playing updates standalone Header card!
    const revSync = await p.evaluate(async () => {
      const { hdr, np } = window.__cards;
      const prev = hdr.selectedTarget;
      const other = np.allowedTargets.find((t) => t.id !== prev);
      if (!other) return { ok: false };
      np.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: other.id }, bubbles: true, composed: true }));
      await new Promise((r) => setTimeout(r, 150));
      return { ok: hdr.selectedTarget === other.id, prev, next: other.id, hdrNow: hdr.selectedTarget };
    });
    check('M4 switching speaker on synced card updates standalone Header card active pill', revSync.ok, J(revSync));
  }

  // 4. Header volume drag, mute, MA offline, guest_access: none, and idle source hiding
  {
    const volTest = await p.evaluate(async () => {
      const { hdr } = window.__cards;
      window.__svcCalls = [];
      const muteBtn = hdr.shadowRoot.querySelector('.hdr-vol .hvm');
      muteBtn.click();
      await new Promise((r) => setTimeout(r, 80));
      const muteCall = window.__svcCalls.find((c) => c.service === 'volume_mute');
      const mutedLabel = hdr.shadowRoot.querySelector('.hdr-vol .hvv')?.dataset?.v;
      muteBtn.click();
      await new Promise((r) => setTimeout(r, 80));
      const slider = hdr.shadowRoot.querySelector('.hdr-vol .hvs');
      slider.dispatchEvent(new CustomEvent('jb-change', { detail: { value: 0.72 }, bubbles: true, composed: true }));
      await new Promise((r) => setTimeout(r, 80));
      const volCall = window.__svcCalls.find((c) => c.service === 'volume_set');
      const volLabel = hdr.shadowRoot.querySelector('.hdr-vol .hvv')?.dataset?.v;
      return { muteCall, mutedLabel, volCall, volLabel };
    });
    check('C1 Header mute toggles volume_mute and shows dash readout',
      volTest.muteCall?.data?.is_volume_muted === true && volTest.mutedLabel === '–', J(volTest));
    check('C2 Header volume slider sends volume_set and updates percentage readout',
      Math.abs((volTest.volCall?.data?.volume_level ?? 0) - 0.72) < 0.01 && volTest.volLabel === '72%', J(volTest));

    // MA offline disables Header volume
    const maOff = await p.evaluate(async () => {
      const { hdr } = window.__cards;
      window.__maOffline(true);
      await new Promise((r) => setTimeout(r, 120));
      const volBox = hdr.shadowRoot.querySelector('.hdr-vol');
      const btnDis = hdr.shadowRoot.querySelector('.hdr-vol .hvm')?.disabled;
      const sliderDis = hdr.shadowRoot.querySelector('.hdr-vol .hvs')?.disabled;
      const hasClass = volBox?.classList.contains('ma-off');
      window.__maOffline(false);
      await new Promise((r) => setTimeout(r, 150));
      return { btnDis, sliderDis, hasClass };
    });
    check('C3 Header volume greys out and disables when Music Assistant is offline',
      maOff.btnDis === true && maOff.sliderDis === true && maOff.hasClass === true, J(maOff));

    // Guest access 'none' disables Header volume
    const guestDis = await p.evaluate(async () => {
      const { hdr } = window.__cards;
      const origUser = window.__hass.user;
      window.__hass.user = { id: 'guest', name: 'Guest', is_admin: false };
      hdr.setConfig({
        type: 'custom:jukebox-card', entity: 'media_player.indoor', screensaver_minutes: 0,
        show_header: true, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false,
        header_show_volume: true, guest_access: 'none', grouping: 'admins',
      });
      hdr.hass = { ...window.__hass };
      await hdr.updateComplete;
      const btnDis = hdr.shadowRoot.querySelector('.hdr-vol .hvm')?.disabled;
      const sliderDis = hdr.shadowRoot.querySelector('.hdr-vol .hvs')?.disabled;
      window.__hass.user = origUser;
      return { btnDis, sliderDis };
    });
    check('C4 Header volume obeys guest_access: none (disabled for non-admin)',
      guestDis.btnDis === true && guestDis.sliderDis === true, J(guestDis));

    // Source badge hides when idle
    const idleSrc = await p.evaluate(async () => {
      const { hdr } = window.__cards;
      hdr.setConfig({
        type: 'custom:jukebox-card', entity: 'media_player.indoor', screensaver_minutes: 0,
        show_header: true, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false,
        header_show_source: true,
      });
      const eid = hdr._config.entity;
      const orig = window.__hass.states[eid];
      window.__hass.states[eid] = { ...orig, state: 'idle', attributes: { ...orig.attributes, media_title: '' } };
      hdr.hass = { ...window.__hass };
      await hdr.updateComplete;
      const srcEl = hdr.shadowRoot.querySelector('[data-header-source]');
      window.__hass.states[eid] = orig;
      return { hiddenWhenIdle: !srcEl };
    });
    check('C5 Header Music Source badge hides automatically when idle', idleSrc.hiddenWhenIdle);
  }

  // 5. Standalone Header auto-height (rows: auto) & 1280x800 viewport + Now Playing defaults ON
  await p.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1, hasTouch: true });
  await mountSplit({
    width: 1280,
    hdrAuto: true,
    hdrCfg: { header_show_source: true, header_show_autoplay: true, header_show_volume: true },
    npCfg: { now_playing_show_source: true, now_playing_show_autoplay: true, now_playing_show_volume: true },
  });
  await sleep(650);
  const wide1280 = await p.evaluate(() => {
    const { hdr, np } = window.__cards;
    const hdrR = hdr.getBoundingClientRect();
    const hdrTop = hdr.shadowRoot.querySelector('header.top');
    const jbNow = np.shadowRoot.querySelector('jb-now');
    return {
      autoAttr: hdr.hasAttribute('data-header-auto'),
      hdrH: Math.round(hdrR.height),
      hdrOverflowX: hdrTop.scrollWidth > hdrTop.clientWidth + 1,
      npHasProv: !!jbNow?.shadowRoot?.querySelector('.pv.big'),
      npHasAp: !!jbNow?.shadowRoot?.querySelector('.apb'),
      npHasVol: !!jbNow?.shadowRoot?.querySelector('.volw'),
    };
  });
  check('W1 standalone Header card in rows: auto hugs tightly (~56-64px) with 0 overflow at 1280x800',
    wide1280.autoAttr && wide1280.hdrH >= 48 && wide1280.hdrH <= 68 && !wide1280.hdrOverflowX, J(wide1280));
  check('W2 Now Playing defaults keep Music Source, Autoplay, and Master volume visible',
    wide1280.npHasProv && wide1280.npHasAp && wide1280.npHasVol, J(wide1280));

  // 6. Header defaults OFF when unset
  {
    const defOff = await p.evaluate(async () => {
      const { hdr } = window.__cards;
      hdr.setConfig({
        type: 'custom:jukebox-card', entity: 'media_player.indoor', screensaver_minutes: 0,
        show_header: true, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false,
      });
      hdr.hass = window.__hass;
      await hdr.updateComplete;
      return {
        src: !!hdr.shadowRoot.querySelector('[data-header-source]'),
        ap: !!hdr.shadowRoot.querySelector('[data-header-autoplay]'),
        vol: !!hdr.shadowRoot.querySelector('[data-header-volume]'),
      };
    });
    check('D1 Header toggles default OFF when unset', !defOff.src && !defOff.ap && !defOff.vol, J(defOff));
  }

  // 7. Explicit sync_player_across_dashboard: false on standalone Header card disables sync
  {
    const noSync = await p.evaluate(async () => {
      const { hdr, np } = window.__cards;
      hdr.setConfig({
        type: 'custom:jukebox-card', entity: 'media_player.indoor', screensaver_minutes: 0,
        show_header: true, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false,
        sync_player_across_dashboard: false,
      });
      hdr.hass = window.__hass;
      await hdr.updateComplete;
      const beforeNp = np.selectedTarget;
      const other = hdr.allowedTargets.find((t) => t.id !== beforeNp);
      if (!other) return { ok: false };
      hdr.dispatchEvent(new CustomEvent('jukebox-select-target', { detail: { id: other.id }, bubbles: true, composed: true }));
      await new Promise((r) => setTimeout(r, 120));
      return { ok: hdr.selectedTarget === other.id && np.selectedTarget === beforeNp, hdr: hdr.selectedTarget, np: np.selectedTarget, beforeNp };
    });
    check('S1 standalone Header card with sync_player_across_dashboard: false does not broadcast', noSync.ok, J(noSync));
  }

  console.log(`\n${total - failures}/${total} phase2-header e2e checks passed`);
  process.exit(failures ? 1 : 0);
} finally {
  await browser.close();
}
