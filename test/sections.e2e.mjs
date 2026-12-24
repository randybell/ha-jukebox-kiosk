// Phase 1.1: section on/off switches, single-section bottom bar hiding, all-off error, default_tab fallback,
// cross-section button gating, and visual editor Sections switches across 5 card sizes.
// Usage: node test/sections.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + String(info).slice(0, 500) : ''}`); };
const J = JSON.stringify;

const SIZES = [
  { name: '1024x600', width: 1024, height: 600 },
  { name: 'small 500x420', width: 500, height: 420 },
  { name: 'wide 1280x500', width: 1280, height: 500 },
  { name: 'tall 600x900', width: 600, height: 900 },
  { name: 'full screen 1280x800', width: 1280, height: 800 },
];

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'],
});

const open = async (size, cfg = {}, extra = '') => {
  const p = await browser.newPage();
  await hermetic(p);
  await p.setViewport({ width: size.width, height: size.height, deviceScaleFactor: 1, hasTouch: true });
  await p.goto(`${BASE}?fresh=1&latency=20&legacy=0&kiosk=1${extra}&cfg=${encodeURIComponent(J(cfg))}`);
  await p.waitForFunction('window.__ready === true');
  await sleep(450);
  return p;
};

const cardState = (p) => p.evaluate(() => {
  const sr = window.__card.shadowRoot;
  const app = sr.querySelector('.app');
  const top = sr.querySelector('header.top');
  const main = sr.querySelector('main.np');
  const nav = sr.querySelector('nav.tabs');
  const tabs = [...sr.querySelectorAll('nav.tabs .tab')].map((b) => b.dataset.tab);
  const views = [...sr.querySelectorAll('main.np > .view')].map((v) => v.dataset.view);
  const visibleViews = [...sr.querySelectorAll('main.np > .view:not([hidden])')].map((v) => v.dataset.view);
  const spkEl = sr.querySelector('jb-speakers');
  const spkOpen = !!spkEl?.hasAttribute('open');
  const nowEl = sr.querySelector('jb-now');
  const nowSpkBtn = !!nowEl?.shadowRoot?.querySelector('button[data-action="speakers"]');
  const nowUpnBtn = nowEl?.shadowRoot?.querySelector('.upn')?.tagName ?? null;
  const appR = app?.getBoundingClientRect();
  const topR = top?.getBoundingClientRect();
  const mainR = main?.getBoundingClientRect();
  const navR = nav?.getBoundingClientRect();
  return {
    tab: window.__card._tab,
    hasNav: !!nav,
    navH: navR ? Math.round(navR.height) : 0,
    tabs,
    views,
    visibleViews,
    hasSpkEl: !!spkEl,
    spkOpen,
    nowSpkBtn,
    nowUpnBtn,
    bottomGap: appR && mainR ? Math.round(appR.bottom - mainR.bottom) : -1,
    mainFillsApp: appR && topR && mainR ? Math.abs((mainR.height + topR.height) - appR.height) <= 2 : false,
  };
});

try {
  // 1. Across all 5 sizes: default unchanged, partial sections, single-section bar hiding
  for (const size of SIZES) {
    // Default config unchanged
    const pDef = await open(size, {});
    const sDef = await cardState(pDef);
    check(`${size.name} default: 4 tabs (now, speakers, browse, queue) & nav visible`,
      sDef.hasNav && sDef.navH > 20 && J(sDef.tabs) === J(['now', 'speakers', 'browse', 'queue']) && sDef.tab === 'now', J(sDef));
    await pDef.close();

    // Turn off Now Playing + Queue -> opens on first enabled (speakers), off views not in DOM
    const p2 = await open(size, { show_now_playing: false, show_queue: false });
    const s2 = await cardState(p2);
    check(`${size.name} 2 sections off (now, queue): removed from DOM & tabs, opens on speakers`,
      s2.hasNav && J(s2.tabs) === J(['speakers', 'browse']) && !s2.views.includes('now') && !s2.views.includes('queue') && s2.tab === 'speakers' && s2.spkOpen, J(s2));
    await p2.close();

    // Single-section: Queue only -> nav hidden, fills full height with zero gap
    const pQ = await open(size, { show_now_playing: false, show_speakers: false, show_library: false, show_search: false });
    const sQ = await cardState(pQ);
    check(`${size.name} single section (Queue only): nav hidden, only queue in DOM, zero bottom gap`,
      !sQ.hasNav && sQ.tab === 'queue' && J(sQ.views) === J(['queue']) && !sQ.hasSpkEl && sQ.bottomGap <= 1 && sQ.mainFillsApp, J(sQ));
    await pQ.close();
  }

  // 2. All four single-section variants at 1024x600
  const S0 = SIZES[0];
  for (const [label, cfg, expectTab, expectView, expectSpk] of [
    ['Now Playing only', { show_speakers: false, show_library: false, show_search: false, show_queue: false }, 'now', ['now'], false],
    ['Library only', { show_now_playing: false, show_speakers: false, show_search: false, show_queue: false }, 'browse', ['browse'], false],
    ['Speakers only', { show_now_playing: false, show_library: false, show_search: false, show_queue: false }, 'speakers', [], true],
  ]) {
    const p = await open(S0, cfg);
    const s = await cardState(p);
    check(`1024x600 ${label}: nav hidden, opens on ${expectTab}, zero bottom gap`,
      !s.hasNav && s.tab === expectTab && J(s.views) === J(expectView) && s.hasSpkEl === expectSpk && (!expectSpk || s.spkOpen) && s.bottomGap <= 1 && s.mainFillsApp, J(s));
    await p.close();
  }

  // 3. Separate layout with show_search: false
  {
    const p = await open(S0, { library_layout: 'separate', show_search: false, default_tab: 'search' });
    const s = await cardState(p);
    check('separate layout with show_search: false removes search tab & falls back from default_tab: search',
      !s.tabs.includes('search') && !s.views.includes('search') && s.tab === 'now', J(s));
    await p.close();
  }

  // 4. All-off throws error in setConfig
  {
    const p = await open(S0, {});
    const err = await p.evaluate(() => {
      const el = document.createElement('jukebox-card');
      try {
        el.setConfig({
          type: 'custom:jukebox-card',
          entity: 'media_player.test_speaker_1',
          show_header: false,
          show_now_playing: false,
          show_speakers: false,
          show_library: false,
          show_search: false,
          show_queue: false,
        });
        return null;
      } catch (e) {
        return e.message;
      }
    });
    check('all sections off throws At least one section must be enabled.', err === 'jukebox-card: At least one section must be enabled.', J(err));

    // Phase 1.5: Search is its own section in the combined layout too: only Search on is a valid Search-only card
    const combSearchOnly = await p.evaluate(async () => {
      const { hass } = await import('./mock-hass.js');
      document.body.innerHTML = '';
      const el = document.createElement('jukebox-card');
      let err = null;
      try {
        el.setConfig({
          type: 'custom:jukebox-card',
          entity: 'media_player.test_group',
          show_now_playing: false,
          show_speakers: false,
          show_library: false,
          show_queue: false,
          screensaver_minutes: 0,
        });
      } catch (e) { err = e.message; }
      el.hass = hass;
      document.body.appendChild(el);
      await el.updateComplete;
      await new Promise((r) => setTimeout(r, 300));
      const sr = el.shadowRoot;
      const sv = sr.querySelector('.view[data-view="search"] jb-search');
      return {
        err, tab: el._tab,
        views: [...sr.querySelectorAll('main.np > .view')].map((v) => v.dataset.view),
        nav: !!sr.querySelector('nav.tabs'),
        searchBox: !!sv?.shadowRoot?.querySelector('.qbar'),
        combined: !!sv?.hasAttribute('combined'),
      };
    });
    check('combined layout with only Search on (Search omitted = on) is a valid Search-only card: Search view, no bottom bar',
      combSearchOnly.err === null && combSearchOnly.tab === 'search' && J(combSearchOnly.views) === J(['search']) && !combSearchOnly.nav && combSearchOnly.searchBox && !combSearchOnly.combined, J(combSearchOnly));
    await p.close();
  }

  // 5. Cross-section action gating when Speakers, Queue, or Library are off
  {
    const p = await open(S0, { show_speakers: false, show_queue: false, show_library: false });
    const s = await cardState(p);
    check('Now Playing only: Speakers button hidden on Now Playing', !s.nowSpkBtn, J(s));
    check('Now Playing only: Up next is not a clickable button when Queue is off', s.nowUpnBtn !== 'BUTTON', J(s));
    const afterEvents = await p.evaluate(async () => {
      const card = window.__card;
      card.dispatchEvent(new CustomEvent('jukebox-speakers', { detail: { open: true }, bubbles: true, composed: true }));
      card.dispatchEvent(new CustomEvent('jukebox-nav', { detail: { tab: 'queue' }, bubbles: true, composed: true }));
      card.dispatchEvent(new CustomEvent('jukebox-open', { detail: { item: { uri: 'library://artist/1', name: 'Test Artist' }, type: 'artist' }, bubbles: true, composed: true }));
      await card.updateComplete;
      return { tab: card._tab, visible: [...card.shadowRoot.querySelectorAll('main.np > .view:not([hidden])')].map((v) => v.dataset.view) };
    });
    check('cross-section events targeting off tabs stay on now (never blank)', afterEvents.tab === 'now' && J(afterEvents.visible) === J(['now']), J(afterEvents));
    await p.close();
  }

  // 6. Visual editor Sections switches and dynamic Start tab options
  {
    const p = await open(S0, {});
    const edRes = await p.evaluate(() => {
      const EdCtor = customElements.get('jukebox-card-editor');
      const ed = new EdCtor();
      const base = {
        type: 'custom:jukebox-card',
        entity: 'media_player.test_speaker_1',
        rooms: [{ name: 'Test Speaker 2', entity: 'media_player.test_speaker_2' }],
      };
      ed.setConfig(base);
      const fd = ed.formData();
      const cfgOff = ed.toConfig({ ...fd, section_tabs: fd.section_tabs.filter((x) => x !== 'now' && x !== 'speakers') });
      return { fd: { now: fd.section_tabs.includes('now'), spk: fd.section_tabs.includes('speakers'), lib: fd.section_tabs.includes('browse'), search: fd.section_tabs.includes('search'), queue: fd.section_tabs.includes('queue') }, cfgOff };
    });
    check('visual editor exposes Sections switches and persists off flags cleanly',
      edRes.fd.now === true && edRes.fd.spk === true && edRes.cfgOff.show_now_playing === false && edRes.cfgOff.show_speakers === false && !('show_library' in edRes.cfgOff), J(edRes));
    await p.close();
  }

  // 6. Phase 1.5: the Search switch in the default (combined) Library layout, touch + mouse
  {
    const S0 = SIZES[0];
    const libState = (p) => p.evaluate(() => {
      const sr = window.__card.shadowRoot;
      const v = sr.querySelector('main.np > .view[data-view="browse"]');
      const child = v?.firstElementChild;
      return {
        tabs: [...sr.querySelectorAll('nav.tabs .tab')].map((b) => b.dataset.tab),
        child: child?.localName ?? null,
        combined: !!child?.hasAttribute('combined'),
        searchBox: !!child?.shadowRoot?.querySelector('.qbar'),
        keyboard: !!child?.shadowRoot?.querySelector('jb-keyboard'),
      };
    });
    let p = await open(S0, {});
    let s = await libState(p);
    check('combined layout default: Library tab is the combined Library + Search (search box and keyboard)',
      s.child === 'jb-search' && s.combined && s.searchBox && s.keyboard && !s.tabs.includes('search'), J(s));
    await p.close();

    p = await open(S0, { show_search: false });
    s = await libState(p);
    check('combined layout with show_search: false: Library is browse-only, no search box, no search keyboard',
      s.child === 'jb-browse' && !s.searchBox && !s.keyboard && J(s.tabs) === J(['now', 'speakers', 'browse', 'queue']), J(s));
    await p.close();

    p = await open(S0, { show_search: false, show_now_playing: false, show_speakers: false, show_queue: false });
    s = await libState(p);
    const nav = await p.evaluate(() => !!window.__card.shadowRoot.querySelector('nav.tabs'));
    check('combined layout, Library only with show_search: false: browse-only Library, no search box, no bottom bar',
      s.child === 'jb-browse' && !s.searchBox && !nav, J({ ...s, nav }));
    await p.close();

    // Search-only card in the separate layout, opened by touch on nothing: renders Search, bottom bar hidden
    p = await open(S0, { library_layout: 'separate', show_now_playing: false, show_speakers: false, show_library: false, show_queue: false, show_search: true });
    const sep = await p.evaluate(() => {
      const sr = window.__card.shadowRoot;
      return { tab: window.__card._tab, views: [...sr.querySelectorAll('main.np > .view')].map((v) => v.dataset.view), nav: !!sr.querySelector('nav.tabs'),
        searchBox: !!sr.querySelector('jb-search')?.shadowRoot?.querySelector('.qbar') };
    });
    check('separate layout, Search only: Search view, no bottom bar', sep.tab === 'search' && J(sep.views) === J(['search']) && !sep.nav && sep.searchBox, J(sep));
    await p.close();

    p = await open(S0, { show_now_playing: false, show_speakers: false, show_library: false, show_queue: false, show_search: true, default_tab: 'search' });
    const comb = await p.evaluate(() => {
      const sr = window.__card.shadowRoot;
      return { tab: window.__card._tab, views: [...sr.querySelectorAll('main.np > .view')].map((v) => v.dataset.view), nav: !!sr.querySelector('nav.tabs'),
        searchBox: !!sr.querySelector('jb-search')?.shadowRoot?.querySelector('.qbar') };
    });
    check('combined layout, Search only with default_tab: search: opens on the Search view', comb.tab === 'search' && J(comb.views) === J(['search']) && !comb.nav && comb.searchBox, J(comb));
    // tap the search box (touch) and type with the physical keyboard
    const qb = await p.evaluate(() => {
      const r = window.__card.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('.qbar')?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    });
    if (qb) await p.touchscreen.tap(qb.x, qb.y);
    await p.keyboard.type('jazz');
    await sleep(600);
    const typed = await p.evaluate(() => window.__card.shadowRoot.querySelector('jb-search')?.shadowRoot?.querySelector('.qbar .q')?.dataset?.query ?? '');
    check('combined layout, Search only: touch on the search box then physical keyboard types JAZZ', typed === 'JAZZ', J(typed));
    await p.close();
  }
} finally {
  await browser.close();
}

console.log(`
${total - failures}/${total} checks passed`);
process.exit(failures ? 1 : 0);
