// Re-order section tabs (tab_order): bottom tab order, start tab, touch / mouse / physical keyboard switching,
// single-tab bar hiding, and the editor's Section tabs check-and-drag list. 1024x600 only.
// Usage: node test/tab-order.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex, devRoot } from './serve.mjs';

const BASE = await devIndex();
const ROOT = await devRoot();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (!ok && info ? '  — ' + String(info).slice(0, 600) : '')); };
const J = JSON.stringify;
const SIZE = { width: 1024, height: 600 };
const ROOMS = [{ name: 'Test Speaker 1', entity: 'media_player.living_room' }, { name: 'Test Speaker 2', entity: 'media_player.garage' }];

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'],
});
const newPage = async () => {
  const p = await browser.newPage();
  await hermetic(p);
  await p.setViewport({ ...SIZE, deviceScaleFactor: 1, hasTouch: true });
  return p;
};

/** Mount a fresh card exactly like Home Assistant does: setConfig first, then hass, then attach. No Start tab unless cfg sets one. */
const mount = async (p, cfg, { hassFirst = false } = {}) => p.evaluate(async (cfg, hassFirst) => {
  const { hass } = await import('./mock-hass.js');
  document.body.innerHTML = '';
  const el = document.createElement('jukebox-card');
  el.style.cssText = 'display:block;width:1024px;height:600px';
  const c = { type: 'custom:jukebox-card', entity: 'media_player.test_group', screensaver_minutes: 0, font_base: '../custom_components/jukebox_kiosk/www/fonts', ...cfg };
  let err = null;
  try {
    if (hassFirst) { el.hass = hass; el.setConfig(c); document.body.appendChild(el); }
    else { el.setConfig(c); el.hass = hass; document.body.appendChild(el); }
  } catch (e) { return e.message; }
  window.__card = el;
  await el.updateComplete;
  await new Promise((r) => setTimeout(r, 700));
  return err;
}, cfg, hassFirst);

const state = (p) => p.evaluate(() => {
  const sr = window.__card.shadowRoot;
  const nav = sr.querySelector('nav.tabs');
  const btns = [...sr.querySelectorAll('nav.tabs .tab')];
  return {
    tab: window.__card._tab,
    hasNav: !!nav,
    tabs: btns.map((b) => b.dataset.tab),
    labels: btns.map((b) => b.querySelector('span')?.textContent?.trim()),
    lefts: btns.map((b) => Math.round(b.getBoundingClientRect().left)),
    active: btns.find((b) => b.classList.contains('active'))?.dataset.tab ?? null,
    visible: [...sr.querySelectorAll('main.np > .view:not([hidden])')].map((v) => v.dataset.view),
    spkOpen: !!sr.querySelector('jb-speakers')?.hasAttribute('open'),
  };
});
const sortedLeft = (s) => s.lefts.every((x, i) => i === 0 || x > s.lefts[i - 1]);
const tabCenter = (p, id) => p.evaluate((id) => {
  const r = window.__card.shadowRoot.querySelector('nav.tabs .tab[data-tab="' + id + '"]')?.getBoundingClientRect();
  return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
}, id);
const onTab = (s, id) => s.tab === id && (id === 'speakers' ? s.spkOpen || s.visible.includes('speakers') : s.visible.includes(id));

try {
  // ---------- 1. Order of the bottom tabs ----------
  {
    const p = await newPage();
    await p.goto(BASE + '?fresh=1&latency=20&legacy=0&kiosk=1');
    await p.waitForFunction('window.__ready === true');

    let err = await mount(p, { rooms: ROOMS });
    let s = await state(p);
    check('default order unchanged: now, speakers, browse, queue; opens on now', err === null && J(s.tabs) === J(['now', 'speakers', 'browse', 'queue']) && s.tab === 'now' && sortedLeft(s), J({ err, s }));

    err = await mount(p, { rooms: ROOMS, tab_order: ['queue', 'browse', 'now', 'speakers'] });
    s = await state(p);
    check('custom tab_order: bottom tabs left-to-right queue, browse, now, speakers', J(s.tabs) === J(['queue', 'browse', 'now', 'speakers']) && sortedLeft(s), J({ err, s }));

    err = await mount(p, { rooms: ROOMS, tab_order: ['queue', 'browse'], library_label: 'Music' });
    s = await state(p);
    check('partial tab_order: listed tabs first, rest in default order; custom Library tab name kept',
      J(s.tabs) === J(['queue', 'browse', 'now', 'speakers']) && s.labels[1] === 'Music' && sortedLeft(s), J({ err, s }));

    err = await mount(p, { rooms: ROOMS, library_layout: 'separate', tab_order: ['search', 'queue'] });
    s = await state(p);
    check('separate layout: Search moved to the front', J(s.tabs) === J(['search', 'queue', 'now', 'speakers', 'browse']) && sortedLeft(s), J({ err, s }));

    err = await mount(p, { rooms: ROOMS, show_keyboard: true, tab_order: ['keyboard', 'queue'] });
    s = await state(p);
    check('Keyboard on and moved to the front', J(s.tabs) === J(['keyboard', 'queue', 'now', 'speakers', 'browse']) && sortedLeft(s), J({ err, s }));

    err = await mount(p, { rooms: ROOMS, tab_order: ['queue', 'bogus', 'queue', 'speakers'], show_now_playing: false });
    s = await state(p);
    check('unknown and repeated entries ignored, turned-off tab left out', J(s.tabs) === J(['queue', 'speakers', 'browse']), J({ err, s }));

    err = await mount(p, { rooms: ROOMS, tab_order: 'queue' });
    check('tab_order that is not a list is rejected with a clear error', err === 'jukebox-card: tab_order must be a list of section tabs.', J(err));
    await p.close();
  }

  // ---------- 2. Start tab ----------
  for (const hassFirst of [false, true]) {
    const when = hassFirst ? 'hass before setConfig' : 'hass after setConfig';
    const p = await newPage();
    await p.goto(BASE + '?fresh=1&latency=20&legacy=0&kiosk=1');
    await p.waitForFunction('window.__ready === true');

    await mount(p, { rooms: ROOMS, tab_order: ['queue', 'browse', 'now'] }, { hassFirst });
    let s = await state(p);
    check(when + ': no Start tab, opens on the first tab in tab_order (queue)', onTab(s, 'queue'), J(s));

    await mount(p, { rooms: ROOMS, tab_order: ['browse', 'queue', 'now'] }, { hassFirst });
    s = await state(p);
    check(when + ': no Start tab, first in tab_order is Library, opens on Library', onTab(s, 'browse'), J(s));

    await mount(p, { rooms: ROOMS, tab_order: ['speakers', 'queue', 'now'] }, { hassFirst });
    s = await state(p);
    check(when + ': no Start tab, first in tab_order is Speakers / Zones, opens on Speakers / Zones', onTab(s, 'speakers'), J(s));

    await mount(p, { rooms: ROOMS, tab_order: ['queue', 'browse', 'now'], default_tab: 'browse' }, { hassFirst });
    s = await state(p);
    check(when + ': saved Start tab Library is respected over tab_order', onTab(s, 'browse'), J(s));

    await mount(p, { rooms: ROOMS, tab_order: ['queue', 'browse', 'now'], default_tab: 'now' }, { hassFirst });
    s = await state(p);
    check(when + ': saved Start tab Now Playing is respected even when it is not first', onTab(s, 'now'), J(s));

    await mount(p, { rooms: ROOMS, tab_order: ['browse', 'queue', 'now'], default_tab: 'speakers', show_speakers: false }, { hassFirst });
    s = await state(p);
    check(when + ': saved Start tab turned off, opens on the first enabled tab in tab_order (Library)', onTab(s, 'browse') && !s.tabs.includes('speakers'), J(s));

    await mount(p, { rooms: ROOMS, tab_order: ['keyboard', 'queue'], show_keyboard: true }, { hassFirst });
    s = await state(p);
    check(when + ': no Start tab, Keyboard first, opens on Keyboard', onTab(s, 'keyboard'), J(s));

    await mount(p, { rooms: ROOMS, library_layout: 'separate', tab_order: ['search', 'browse'] }, { hassFirst });
    s = await state(p);
    check(when + ': separate layout, no Start tab, Search first, opens on Search', onTab(s, 'search'), J(s));

    await mount(p, { rooms: ROOMS }, { hassFirst });
    s = await state(p);
    check(when + ': no tab_order and no Start tab still opens on Now Playing', onTab(s, 'now'), J(s));

    await mount(p, { rooms: ROOMS, show_now_playing: false }, { hassFirst });
    s = await state(p);
    check(when + ': Now Playing off, no Start tab, opens on Speakers / Zones as before', onTab(s, 'speakers'), J(s));
    await p.close();
  }

  // ---------- 3. Touch tap, mouse click, physical keyboard on reordered tabs ----------
  {
    const p = await newPage();
    await p.goto(BASE + '?fresh=1&latency=20&legacy=0&kiosk=1');
    await p.waitForFunction('window.__ready === true');
    const cfg = { rooms: ROOMS, library_layout: 'separate', show_keyboard: true, library_label: 'Music', tab_order: ['queue', 'keyboard', 'search', 'browse', 'speakers', 'now'] };
    await mount(p, cfg);
    let s = await state(p);
    check('switching setup: tabs queue, keyboard, search, browse (Music), speakers, now', J(s.tabs) === J(['queue', 'keyboard', 'search', 'browse', 'speakers', 'now']) && s.labels[3] === 'Music' && s.tab === 'queue', J(s));

    for (const id of ['keyboard', 'search', 'browse', 'speakers', 'now', 'queue']) {
      const c = await tabCenter(p, id);
      await p.touchscreen.tap(c.x, c.y);
      await sleep(450);
      s = await state(p);
      check('touch tap opens ' + id + ' in the reordered bar', onTab(s, id) && s.active === id, J(s));
    }
    // touch hold on a tab does nothing odd: still that tab, no pop-up stuck
    {
      const c = await tabCenter(p, 'browse');
      await p.touchscreen.touchStart(c.x, c.y); await sleep(900); await p.touchscreen.touchEnd();
      await sleep(450);
      s = await state(p);
      const sheet = await p.evaluate(() => !!window.__card.shadowRoot.querySelector('jb-hold-sheet')?.hasAttribute('open'));
      check('touch press and hold on the Library tab leaves Library open, no pop-up', onTab(s, 'browse') && !sheet, J({ s, sheet }));
    }
    // touch swipe across the bar does not change the tab by itself
    {
      const a = await tabCenter(p, 'browse'), b = await tabCenter(p, 'queue');
      await p.touchscreen.touchStart(a.x, a.y);
      for (let i = 1; i <= 8; i++) { await p.touchscreen.touchMove(a.x + (b.x - a.x) * i / 8, a.y); await sleep(20); }
      await p.touchscreen.touchEnd();
      await sleep(450);
      s = await state(p);
      check('touch swipe along the reordered bar keeps a valid tab open', s.tabs.includes(s.tab) && s.hasNav, J(s));
    }
    for (const id of ['now', 'speakers', 'browse', 'search', 'keyboard', 'queue']) {
      const c = await tabCenter(p, id);
      await p.mouse.click(c.x, c.y);
      await sleep(450);
      s = await state(p);
      check('mouse click opens ' + id + ' in the reordered bar', onTab(s, id) && s.active === id, J(s));
    }
    // physical keyboard: focus the active tab, arrows follow the visual order
    await p.evaluate(() => window.__card.shadowRoot.querySelector('nav.tabs .tab.active')?.focus());
    const seq = [];
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'End', 'Home']) {
      await p.keyboard.press(key); await sleep(350);
      s = await state(p); seq.push(key + ':' + s.tab);
    }
    check('physical keyboard arrows follow the reordered order (queue > keyboard > search > browse; End = now, Home = queue)',
      J(seq) === J(['ArrowRight:keyboard', 'ArrowRight:search', 'ArrowRight:browse', 'ArrowLeft:search', 'End:now', 'Home:queue']), J(seq));
    await p.keyboard.press('ArrowRight'); await sleep(350);
    const focused = await p.evaluate(() => window.__card.shadowRoot.activeElement?.dataset?.tab ?? null);
    s = await state(p);
    check('physical keyboard moves the focus ring with the selected tab', s.tab === 'keyboard' && focused === 'keyboard', J({ s, focused }));
    await p.keyboard.press('Enter'); await sleep(300);
    s = await state(p);
    check('physical keyboard Enter on the focused tab keeps Keyboard open', onTab(s, 'keyboard'), J(s));

    // typing on the Search tab with the physical keyboard still works when Search was moved
    {
      const c = await tabCenter(p, 'search');
      await p.mouse.click(c.x, c.y); await sleep(500);
      const qb = await p.evaluate(() => {
        const r = window.__card.shadowRoot.querySelector('.view[data-view="search"] jb-search')?.shadowRoot?.querySelector('.qbar')?.getBoundingClientRect();
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
      });
      if (qb) { await p.touchscreen.tap(qb.x, qb.y); await sleep(300); }
      await p.keyboard.type('jazz'); await sleep(700);
      const typed = await p.evaluate(() => window.__card.shadowRoot.querySelector('.view[data-view="search"] jb-search')?.shadowRoot?.querySelector('.qbar .q')?.dataset?.query ?? '');
      check('moved Search tab: touch on the search box then physical keyboard types JAZZ', typed === 'JAZZ', J({ qb, typed }));
    }
    await p.close();
  }

  // ---------- 4. Single-tab cards still hide the bottom bar ----------
  {
    const p = await newPage();
    await p.goto(BASE + '?fresh=1&latency=20&legacy=0&kiosk=1');
    await p.waitForFunction('window.__ready === true');
    await mount(p, { rooms: ROOMS, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, tab_order: ['now', 'queue'] });
    let s = await state(p);
    check('single-tab card (Queue only) with tab_order: bottom bar hidden, opens on Queue', !s.hasNav && s.tab === 'queue', J(s));
    await mount(p, { rooms: ROOMS, show_speakers: false, show_library: false, show_search: false, show_queue: false, tab_order: ['queue', 'now'] });
    s = await state(p);
    check('single-tab card (Now Playing only) with tab_order: bottom bar hidden, opens on Now Playing', !s.hasNav && s.tab === 'now', J(s));
    const err = await mount(p, { show_header: false, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false, tab_order: ['queue'] });
    check('all sections off with tab_order still rejected', err === 'jukebox-card: At least one section must be enabled.', J(err));
    await p.close();
  }

  // ---------- 5. Editor: draggable tab sections ----------
  {
    const p = await newPage();
    const openEd = async (cfg) => {
      await p.goto(ROOT + 'editor.html?fresh=1&cfg=' + encodeURIComponent(J(cfg)));
      await p.waitForFunction('window.__ready === true', { timeout: 8000 });
      await sleep(400);
    };
    const base = { type: 'custom:jukebox-card', entity: 'media_player.test_group', rooms: ROOMS };
    const list = () => p.evaluate(() => {
      const sr = window.__editor.shadowRoot;
      const items = [...sr.querySelectorAll('.tab-stack > .panel')].map((el) => ({
        v: el.dataset.section,
        on: !el.classList.contains('off'),
        sw: el.querySelector('ha-switch')?.checked,
        hasDrag: !!el.querySelector('.drag'),
      }));
      const start = sr.querySelector('.ed-root > ha-form [data-name=default_tab] select');
      return {
        fixedHdrDrag: !!sr.querySelector('.panel[data-section=header] .drag'),
        fixedSvDrag: !!sr.querySelector('.panel[data-section=screensaver] .drag'),
        items,
        start: start?.value,
        startOpts: [...(start?.options ?? [])].map((o) => o.value),
        startLabels: [...(start?.options ?? [])].map((o) => o.textContent),
        last: window.__changes.at(-1) ?? null,
      };
    });
    const dragTab = async (fromId, toId, how) => {
      const pts = await p.evaluate((a, b) => {
        const sr = window.__editor.shadowRoot;
        const h = sr.querySelector('.panel[data-section="' + a + '"] .drag');
        const t = sr.querySelector('.panel[data-section="' + b + '"]');
        h.scrollIntoView({ block: 'center' });
        const hr = h.getBoundingClientRect();
        const tr = t.getBoundingClientRect();
        return { x1: hr.left + hr.width / 2, y1: hr.top + hr.height / 2, x2: tr.left + tr.width / 2, y2: tr.top + 8 };
      }, fromId, toId);
      if (how === 'touch') {
        await p.evaluate(({ x1, y1, x2, y2 }, a) => {
          const h = window.__editor.shadowRoot.querySelector('.panel[data-section="' + a + '"] .drag');
          h.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: x1, clientY: y1, bubbles: true, composed: true }));
          window.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'touch', pointerId: 1, clientX: x2, clientY: y2, bubbles: true }));
          window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', pointerId: 1, clientX: x2, clientY: y2, bubbles: true }));
        }, pts, fromId);
      } else {
        await p.mouse.move(pts.x1, pts.y1);
        await p.mouse.down();
        await p.mouse.move(pts.x2, pts.y2, { steps: 6 });
        await p.mouse.up();
      }
      await sleep(300);
    };
    const flipSw = async (id, how) => {
      const c = await p.evaluate((id) => {
        const el = window.__editor.shadowRoot.querySelector('.panel[data-section="' + id + '"] ha-switch');
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, id);
      if (how === 'touch') await p.touchscreen.tap(c.x, c.y); else await p.mouse.click(c.x, c.y);
      await sleep(300);
    };

    await openEd(base);
    let l = await list();
    check('editor: Header and Screensaver are fixed (no drag handles); all 6 tabs have drag handles',
      !l.fixedHdrDrag && !l.fixedSvDrag && l.items.length === 6 && l.items.every((i) => i.hasDrag), J(l));
    check('editor: default tab sections are now, speakers, browse, search, queue on, keyboard off',
      J(l.items.map((i) => i.v)) === J(['now', 'speakers', 'browse', 'search', 'queue', 'keyboard']) && J(l.items.map((i) => i.on)) === J([true, true, true, true, true, false]), J(l.items));

    // drag Queue to the top with touch
    await dragTab('queue', 'now', 'touch');
    l = await list();
    check('editor: dragging Queue to the top (touch) saves tab_order queue, now, speakers, browse, search, keyboard',
      l.last && J(l.last.tab_order) === J(['queue', 'now', 'speakers', 'browse', 'search', 'keyboard']) && !('section_tabs' in l.last) && !('default_tab' in l.last), J(l));
    check('editor: Start tab choices follow the new order and show Queue', J(l.startOpts) === J(['queue', 'now', 'browse']) && l.start === 'queue', J(l));

    await flipSw('speakers', 'mouse');
    l = await list();
    check('editor: toggling Speakers off (mouse) saves show_speakers false and keeps the order',
      l.last?.show_speakers === false && J(l.last.tab_order) === J(['queue', 'now', 'speakers', 'browse', 'search', 'keyboard']) && !l.startOpts.includes('speakers'), J(l));

    await flipSw('keyboard', 'touch');
    l = await list();
    check('editor: toggling Keyboard on (touch) saves show_keyboard true', l.last?.show_keyboard === true, J(l));

    // keyboard: focus Library drag handle and press ArrowUp twice (past speakers and now)
    await p.evaluate(() => window.__editor.shadowRoot.querySelector('.panel[data-section="browse"] .drag')?.focus());
    await p.keyboard.press('ArrowUp'); await sleep(200);
    await p.keyboard.press('ArrowUp'); await sleep(300);
    l = await list();
    check('editor: physical keyboard ArrowUp moves Library up and saves the order', l.last && J(l.last.tab_order) === J(['queue', 'browse', 'now', 'speakers', 'search', 'keyboard']), J(l));

    if (l.last) {
      await openEd(l.last);
      l = await list();
      check('editor: reopening a saved order shows the same tab order and switches',
        J(l.items.map((i) => i.v)) === J(['queue', 'browse', 'now', 'speakers', 'search', 'keyboard']) && l.start === 'queue', J(l));
    }

    await openEd({ ...base, library_label: 'Music', show_queue: false });
    l = await list();
    check('editor: existing show_* config loads, custom Library tab name in Start tab, Queue off',
      l.startLabels.includes('Music') && l.items.find((i) => i.v === 'queue')?.on === false, J(l));
    await p.close();
  }
} finally {
  await browser.close();
}

console.log('\n' + (total - failures) + '/' + total + ' checks passed');
process.exit(failures ? 1 : 0);
