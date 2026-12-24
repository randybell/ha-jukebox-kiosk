// Rename section tabs (tab_labels): custom names on the bottom tabs (with and without tab_order), touch tap / hold / swipe,
// mouse click and physical keyboard on renamed tabs, long names on one line with …, the old library_label, the editor's
// Section names group and its effect on Section tabs / Start tab, and the Library breadcrumb and Now Playing / Queue hints.
// 1024x600 only. Usage: node test/tab-labels.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex, devRoot } from './serve.mjs';

const BASE = await devIndex();
const ROOT = await devRoot();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (!ok && info ? '  — ' + String(info).slice(0, 700) : '')); };
const J = JSON.stringify;
const SIZE = { width: 1024, height: 600 };
const ROOMS = [{ name: 'Test Speaker 1', entity: 'media_player.living_room' }, { name: 'Test Speaker 2', entity: 'media_player.garage' }];
const IDS = ['now', 'speakers', 'browse', 'search', 'queue', 'keyboard'];
const NAMES = { now: 'Playing', speakers: 'Rooms', browse: 'Music', search: 'Find', queue: 'Up Next', keyboard: 'Keys' };
const LONG = 'A Very Long Custom Section Name That Cannot Fit In One Tab';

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
const openCard = async (p, extra = '') => {
  await p.goto(BASE + '?fresh=1&latency=20&legacy=0&kiosk=1' + extra);
  await p.waitForFunction('window.__ready === true');
};
const mount = async (p, cfg) => p.evaluate(async (cfg) => {
  const { hass } = await import('./mock-hass.js');
  document.body.innerHTML = '';
  const el = document.createElement('jukebox-card');
  el.style.cssText = 'display:block;width:1024px;height:600px';
  const c = { type: 'custom:jukebox-card', entity: 'media_player.test_group', screensaver_minutes: 0, font_base: '../custom_components/jukebox_kiosk/www/fonts', ...cfg };
  let err = null;
  try { el.setConfig(c); el.hass = hass; document.body.appendChild(el); } catch (e) { return e.message; }
  window.__card = el;
  await el.updateComplete;
  await new Promise((r) => setTimeout(r, 700));
  return err;
}, cfg);

const state = (p) => p.evaluate(() => {
  const sr = window.__card.shadowRoot;
  const nav = sr.querySelector('nav.tabs');
  const btns = [...sr.querySelectorAll('nav.tabs .tab')];
  const nr = nav?.getBoundingClientRect();
  return {
    tab: window.__card._tab,
    hasNav: !!nav,
    tabs: btns.map((b) => b.dataset.tab),
    labels: btns.map((b) => b.querySelector('span')?.textContent?.trim()),
    lefts: btns.map((b) => Math.round(b.getBoundingClientRect().left)),
    active: btns.find((b) => b.classList.contains('active'))?.dataset.tab ?? null,
    visible: [...sr.querySelectorAll('main.np > .view:not([hidden])')].map((v) => v.dataset.view),
    spkOpen: !!sr.querySelector('jb-speakers')?.hasAttribute('open'),
    navH: nr ? Math.round(nr.height * 10) / 10 : null,
    navOverflow: nav ? nav.scrollWidth - nav.clientWidth : null,
    docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    spans: btns.map((b) => {
      const sp = b.querySelector('span'); const cs = getComputedStyle(sp); const r = sp.getBoundingClientRect();
      const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
      return { id: b.dataset.tab, ws: cs.whiteSpace, to: cs.textOverflow, ov: cs.overflow, cut: sp.scrollWidth > sp.clientWidth + 1,
        oneLine: r.height <= lh * 1.5, inside: r.left >= b.getBoundingClientRect().left - 0.5 && r.right <= b.getBoundingClientRect().right + 0.5,
        btnH: Math.round(b.getBoundingClientRect().height * 10) / 10 };
    }),
  };
});
const sortedLeft = (s) => s.lefts.every((x, i) => i === 0 || x > s.lefts[i - 1]);
const tabCenter = (p, id) => p.evaluate((id) => {
  const r = window.__card.shadowRoot.querySelector('nav.tabs .tab[data-tab="' + id + '"]')?.getBoundingClientRect();
  return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
}, id);
const onTab = (s, id) => s.tab === id && (id === 'speakers' ? s.spkOpen || s.visible.includes('speakers') : s.visible.includes(id));
const sheetOpen = (p) => p.evaluate(() => !!window.__card.shadowRoot.querySelector('jb-hold-sheet')?.hasAttribute('open'));

try {
  // ---------- 1. Custom names on the bottom tabs ----------
  {
    const p = await newPage();
    await openCard(p);
    await mount(p, { rooms: ROOMS, library_layout: 'separate', show_keyboard: true });
    let s = await state(p);
    check('default names unchanged: Now Playing, Speakers / Zones, Library, Search, Queue, Keyboard; none cut off',
      J(s.labels) === J(['Now Playing', 'Speakers / Zones', 'Library', 'Search', 'Queue', 'Keyboard']) && s.spans.every((x) => !x.cut && x.oneLine), J(s));

    await mount(p, { rooms: ROOMS, library_layout: 'separate', show_keyboard: true, tab_labels: NAMES });
    s = await state(p);
    check('custom names on all 6 tabs', J(s.tabs) === J(IDS) && J(s.labels) === J(IDS.map((id) => NAMES[id])) && sortedLeft(s), J(s));

    await mount(p, { rooms: ROOMS, library_layout: 'separate', show_keyboard: true, tab_labels: NAMES, tab_order: ['keyboard', 'queue', 'search', 'browse', 'speakers', 'now'] });
    s = await state(p);
    check('custom names with custom tab_order: keyboard, queue, search, browse, speakers, now',
      J(s.tabs) === J(['keyboard', 'queue', 'search', 'browse', 'speakers', 'now']) && J(s.labels) === J(['Keys', 'Up Next', 'Find', 'Music', 'Rooms', 'Playing']) && sortedLeft(s), J(s));

    await mount(p, { rooms: ROOMS, library_layout: 'separate', show_keyboard: true, tab_labels: { now: '  ', queue: 'Up Next' } });
    s = await state(p);
    check('blank custom name keeps the default; only the named tab changes', J(s.labels) === J(['Now Playing', 'Speakers / Zones', 'Library', 'Search', 'Up Next', 'Keyboard']), J(s));

    await mount(p, { rooms: ROOMS, library_label: 'Tunes', tab_labels: { queue: 'Up Next' } });
    s = await state(p);
    check('old library_label still names the Library tab next to new names', s.labels[s.tabs.indexOf('browse')] === 'Tunes' && s.labels[s.tabs.indexOf('queue')] === 'Up Next', J(s));
    await mount(p, { rooms: ROOMS, library_label: 'Tunes', tab_labels: { browse: 'Music' } });
    s = await state(p);
    check('new Library name wins over the old library_label', s.labels[s.tabs.indexOf('browse')] === 'Music', J(s));

    for (const bad of [[], 'x', null]) {
      const err = await mount(p, { rooms: ROOMS, tab_labels: bad });
      check('tab_labels ' + J(bad) + ' is rejected with a clear error', err === 'jukebox-card: tab_labels must be a set of section tab names.', J(err));
    }
    await p.close();
  }

  // ---------- 2. Touch tap, hold, swipe, mouse click, physical keyboard on renamed tabs ----------
  {
    const p = await newPage();
    await openCard(p);
    const cfg = { rooms: ROOMS, library_layout: 'separate', show_keyboard: true, tab_labels: NAMES, tab_order: ['queue', 'keyboard', 'search', 'browse', 'speakers', 'now'] };
    await mount(p, cfg);
    let s = await state(p);
    check('switching setup: renamed tabs in order queue, keyboard, search, browse, speakers, now',
      J(s.labels) === J(['Up Next', 'Keys', 'Find', 'Music', 'Rooms', 'Playing']) && s.tab === 'queue', J(s));

    for (const id of ['keyboard', 'search', 'browse', 'speakers', 'now', 'queue']) {
      const c = await tabCenter(p, id);
      await p.touchscreen.tap(c.x, c.y); await sleep(450);
      s = await state(p);
      check('touch tap opens renamed tab ' + id + ' (' + NAMES[id] + ')', onTab(s, id) && s.active === id, J(s));
    }
    for (const id of ['browse', 'now', 'keyboard']) {
      const c = await tabCenter(p, id);
      await p.touchscreen.touchStart(c.x, c.y); await sleep(900); await p.touchscreen.touchEnd(); await sleep(450);
      s = await state(p);
      check('touch press and hold on renamed tab ' + id + ' (' + NAMES[id] + ') opens it, no pop-up stuck', onTab(s, id) && !(await sheetOpen(p)), J(s));
    }
    {
      const before = (await state(p)).tab;
      const a = await tabCenter(p, 'now'), b = await tabCenter(p, 'queue');
      await p.touchscreen.touchStart(a.x, a.y);
      for (let i = 1; i <= 8; i++) { await p.touchscreen.touchMove(a.x + (b.x - a.x) * i / 8, a.y); await sleep(20); }
      await p.touchscreen.touchEnd(); await sleep(450);
      s = await state(p);
      check('touch swipe along the renamed bar keeps a valid tab open and the names', s.tabs.includes(s.tab) && s.hasNav && J(s.labels) === J(['Up Next', 'Keys', 'Find', 'Music', 'Rooms', 'Playing']), J({ before, s }));
    }
    for (const id of ['now', 'speakers', 'browse', 'search', 'keyboard', 'queue']) {
      const c = await tabCenter(p, id);
      await p.mouse.click(c.x, c.y); await sleep(450);
      s = await state(p);
      check('mouse click opens renamed tab ' + id + ' (' + NAMES[id] + ')', onTab(s, id) && s.active === id, J(s));
    }
    await p.evaluate(() => window.__card.shadowRoot.querySelector('nav.tabs .tab.active')?.focus());
    const seq = [];
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'End', 'Home']) {
      await p.keyboard.press(key); await sleep(350);
      s = await state(p); seq.push(key + ':' + s.tab);
    }
    check('physical keyboard arrows follow the reordered renamed tabs (queue > keyboard > search > browse; End = now, Home = queue)',
      J(seq) === J(['ArrowRight:keyboard', 'ArrowRight:search', 'ArrowRight:browse', 'ArrowLeft:search', 'End:now', 'Home:queue']), J(seq));
    const focused = await p.evaluate(() => window.__card.shadowRoot.activeElement?.dataset?.tab ?? null);
    check('physical keyboard moves the focus ring with the renamed tab', focused === 'queue', J({ focused }));
    await p.keyboard.press('ArrowRight'); await sleep(350);
    await p.keyboard.press('Enter'); await sleep(350);
    s = await state(p);
    check('physical keyboard Enter on a renamed tab keeps it open', onTab(s, 'keyboard') && s.labels[1] === 'Keys', J(s));
    await p.close();
  }

  // ---------- 3. Long custom names ----------
  {
    const p = await newPage();
    await openCard(p);
    await mount(p, { rooms: ROOMS, library_layout: 'separate', show_keyboard: true });
    const d = await state(p);
    await mount(p, { rooms: ROOMS, library_layout: 'separate', show_keyboard: true, tab_labels: { now: LONG, speakers: LONG, browse: LONG, search: LONG, queue: LONG, keyboard: LONG } });
    let s = await state(p);
    check('long names: full text kept in the tab', s.labels.every((l) => l === LONG), J(s.labels));
    check('long names: one line, ending in … (no wrap)', s.spans.every((x) => x.ws === 'nowrap' && x.to === 'ellipsis' && x.cut && x.oneLine && x.inside), J(s.spans));
    check('long names: tab bar and tab buttons keep the default height', s.navH === d.navH && J(s.spans.map((x) => x.btnH)) === J(d.spans.map((x) => x.btnH)), J({ d: [d.navH, d.spans.map((x) => x.btnH)], s: [s.navH, s.spans.map((x) => x.btnH)] }));
    check('long names: no sideways overflow of the tab bar or page', s.navOverflow <= 0 && s.docOverflow <= 0, J({ nav: s.navOverflow, doc: s.docOverflow }));
    const c = await tabCenter(p, 'queue');
    await p.touchscreen.tap(c.x, c.y); await sleep(450);
    s = await state(p);
    check('long names: touch tap still opens the tab', onTab(s, 'queue'), J(s));
    const m = await tabCenter(p, 'browse');
    await p.mouse.click(m.x, m.y); await sleep(450);
    s = await state(p);
    check('long names: mouse click still opens the tab', onTab(s, 'browse'), J(s));

    await mount(p, { rooms: ROOMS, tab_labels: { speakers: LONG } });
    s = await state(p);
    check('one long name with 4 tabs: only that name is cut, all one line, no overflow',
      s.spans.find((x) => x.id === 'speakers')?.cut && s.spans.filter((x) => x.id !== 'speakers').every((x) => !x.cut) && s.spans.every((x) => x.oneLine) && s.navOverflow <= 0, J(s));
    await p.close();
  }

  // ---------- 4. Library breadcrumb and Now Playing / Queue hints ----------
  {
    const p = await newPage();
    await openCard(p, '&idle=1');
    const hintNow = () => p.evaluate(() => window.__card.shadowRoot.querySelector('jb-now')?.shadowRoot?.querySelector('.sub')?.textContent?.trim() ?? null);
    const hintQueue = () => p.evaluate(() => window.__card.shadowRoot.querySelector('jb-queue')?.shadowRoot?.querySelector('.empty span')?.textContent?.trim() ?? null);
    const crumb = () => p.evaluate(() => window.__card.shadowRoot.querySelector('jb-browse')?.shadowRoot?.querySelector('[data-act="home"]')?.textContent?.trim() ?? null);
    const goTab = async (id) => { const c = await tabCenter(p, id); if (c) { await p.touchscreen.tap(c.x, c.y); await sleep(700); } };
    const openCat = async () => {
      await goTab('browse');
      const c = await p.evaluate(() => {
        const r = window.__card.shadowRoot.querySelector('jb-browse')?.shadowRoot?.querySelector('.lt[data-tile="playlist"]')?.getBoundingClientRect();
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
      });
      if (c) { await p.touchscreen.tap(c.x, c.y); await sleep(900); }
    };

    await mount(p, { rooms: ROOMS, default_tab: 'now' });
    check('default hint on idle Now Playing (one Library tab)', (await hintNow()) === 'Pick something in Library.', J(await hintNow()));
    await goTab('queue');
    check('default hint on empty Queue (one Library tab)', (await hintQueue()) === 'Add music from Library.', J(await hintQueue()));

    await mount(p, { rooms: ROOMS, default_tab: 'now', tab_labels: { browse: 'Music', search: 'Find' } });
    check('custom Library name in the idle Now Playing hint (one Library tab)', (await hintNow()) === 'Pick something in Music.', J(await hintNow()));
    await goTab('queue');
    check('custom Library name in the empty Queue hint (one Library tab)', (await hintQueue()) === 'Add music from Music.', J(await hintQueue()));
    await mount(p, { rooms: ROOMS, default_tab: 'browse', library_layout: 'separate', library_home: true, tab_labels: { browse: 'Music', search: 'Find' } });
    await openCat();
    check('custom Library name in the Library breadcrumb', (await crumb()) === 'Music', J(await crumb()));

    await mount(p, { rooms: ROOMS, default_tab: 'now', library_label: 'Tunes' });
    check('old library_label in the idle Now Playing hint', (await hintNow()) === 'Pick something in Tunes.', J(await hintNow()));
    await mount(p, { rooms: ROOMS, default_tab: 'browse', library_layout: 'separate', library_home: true, library_label: 'Tunes' });
    await openCat();
    check('old library_label in the Library breadcrumb', (await crumb()) === 'Tunes', J(await crumb()));

    await mount(p, { rooms: ROOMS, default_tab: 'now', library_layout: 'separate' });
    check('default hint on idle Now Playing (separate tabs)', (await hintNow()) === 'Pick something in Search or Library.', J(await hintNow()));
    await goTab('queue');
    check('default hint on empty Queue (separate tabs)', (await hintQueue()) === 'Add music from Search or Library.', J(await hintQueue()));

    await mount(p, { rooms: ROOMS, default_tab: 'now', library_layout: 'separate', tab_labels: { browse: 'Music', search: 'Find' } });
    check('custom Search and Library names in the idle Now Playing hint (separate tabs)', (await hintNow()) === 'Pick something in Find or Music.', J(await hintNow()));
    await goTab('queue');
    check('custom Search and Library names in the empty Queue hint (separate tabs)', (await hintQueue()) === 'Add music from Find or Music.', J(await hintQueue()));
    await p.close();
  }

  // ---------- 5. Editor: Section names ----------
  {
    const p = await newPage();
    const openEd = async (cfg) => {
      await p.goto(ROOT + 'editor.html?fresh=1&cfg=' + encodeURIComponent(J(cfg)));
      await p.waitForFunction('window.__ready === true', { timeout: 8000 });
      await sleep(500);
    };
    const base = { type: 'custom:jukebox-card', entity: 'media_player.test_group', rooms: ROOMS, library_layout: 'separate', show_keyboard: true };
    const ed = () => p.evaluate(() => {
      const f = window.__editor.shadowRoot.querySelector('ha-form');
      const sec = f.querySelector('details[data-section=sections]');
      const sn = sec?.querySelector('details[data-section=section_names]');
      const fields = [...(sn?.querySelectorAll('.f[data-name]') ?? [])].map((e) => ({ n: e.dataset.name, label: e.querySelector('span')?.textContent, v: e.querySelector('input')?.value }));
      const row = f.querySelector('[data-name=section_tabs]');
      const start = f.querySelector('[data-name=default_tab] select');
      return {
        secNames: [...(sec?.children ?? [])].filter((e) => e.matches('[data-name], details')).map((e) => e.dataset.name ?? e.dataset.section),
        snTitle: sn?.querySelector('summary')?.textContent ?? null, snOpen: sn ? sn.open : null,
        fields,
        libHasOld: !!f.querySelector('details[data-section=library] [data-name=library_label]'),
        list: [...(row?.querySelectorAll('.mi') ?? [])].map((li) => li.dataset.value + ':' + li.querySelector('span')?.textContent),
        startOpts: [...(start?.options ?? [])].map((o) => o.value + ':' + o.textContent),
        last: window.__changes.at(-1) ?? null,
      };
    });
    const center = (sel) => p.evaluate((sel) => { const r = window.__editor.shadowRoot.querySelector('ha-form').querySelector(sel)?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; }, sel);
    const openNames = async (how) => {
      const sel = 'details[data-section=section_names] > summary';
      await p.evaluate((sel) => window.__editor.shadowRoot.querySelector('ha-form').querySelector(sel)?.scrollIntoView({ block: 'center' }), sel);
      await sleep(150);
      const c = await center(sel);
      if (how === 'touch') await p.touchscreen.tap(c.x, c.y); else await p.mouse.click(c.x, c.y);
      await sleep(300);
    };
    const typeName = async (id, text) => {
      const sel = '[data-name=tab_label_' + id + '] input';
      await p.evaluate((sel) => window.__editor.shadowRoot.querySelector('ha-form').querySelector(sel)?.scrollIntoView({ block: 'center' }), sel);
      await sleep(150);
      const c = await center(sel);
      await p.mouse.click(c.x, c.y);
      await p.keyboard.down('Control'); await p.keyboard.press('a'); await p.keyboard.up('Control');
      if (text) await p.keyboard.type(text); else await p.keyboard.press('Backspace');
      await p.keyboard.press('Tab');
      await sleep(400);
    };

    await openEd(base);
    let e = await ed();
    check('editor: Sections shows Header, Section tabs (in this order), then Section names', J(e.secNames) === J(['show_header', 'section_tabs', 'section_names']) && e.snTitle === 'Section names', J(e));
    check('editor: Section names starts collapsed', e.snOpen === false, J(e));
    await openNames('touch');
    e = await ed();
    check('editor: touch tap on Section names opens it with six boxes, default-name labels, all blank',
      e.snOpen === true && J(e.fields.map((f) => f.n)) === J(IDS.map((id) => 'tab_label_' + id))
      && J(e.fields.map((f) => f.label)) === J(['Now Playing (empty = Now Playing)', 'Speakers / Zones (empty = Speakers / Zones)', 'Library (empty = Library)', 'Search (empty = Search)', 'Queue (empty = Queue)', 'Keyboard (empty = Keyboard)'])
      && e.fields.every((f) => f.v === ''), J(e));
    check('editor: the old Library tab name field is gone from Library', e.libHasOld === false, J(e));
    await openNames('mouse');
    e = await ed();
    check('editor: mouse click on Section names closes it again', e.snOpen === false, J(e));
    await p.evaluate(() => window.__editor.shadowRoot.querySelector('ha-form').querySelector('details[data-section=section_names] > summary')?.focus());
    await p.keyboard.press('Enter'); await sleep(300);
    e = await ed();
    check('editor: physical keyboard Enter on Section names opens it', e.snOpen === true, J(e));

    await typeName('queue', 'Up Next');
    e = await ed();
    check('editor: typing a Queue name saves tab_labels.queue', J(e.last?.tab_labels) === J({ queue: 'Up Next' }) && !IDS.some((id) => ('tab_label_' + id) in (e.last ?? {})), J(e.last));
    check('editor: Section tabs (in this order) and Start tab show the new Queue name right away',
      e.list.includes('queue:Up Next') && e.startOpts.includes('queue:Up Next'), J({ list: e.list, start: e.startOpts }));

    for (const id of IDS.filter((x) => x !== 'queue')) await typeName(id, NAMES[id]);
    e = await ed();
    check('editor: naming all six saves all six in tab_labels', J(e.last?.tab_labels) === J(NAMES), J(e.last));
    check('editor: all six custom names in Section tabs and Start tab',
      J(e.list) === J(IDS.map((id) => id + ':' + NAMES[id])) && IDS.filter((id) => id !== 'speakers').every((id) => e.startOpts.includes(id + ':' + NAMES[id])) && !e.startOpts.some((o) => o.startsWith('speakers:')) /* Speakers / Zones is not offered by this editor harness, which gives the editor no hass */, J({ list: e.list, start: e.startOpts }));
    const savedAll = e.last;

    {
      const sel = '[data-name=tab_label_now] input';
      const c = await center(sel);
      await p.touchscreen.tap(c.x, c.y);
      await p.keyboard.down('Control'); await p.keyboard.press('a'); await p.keyboard.up('Control');
      await p.keyboard.type('On Air'); await p.keyboard.press('Tab'); await sleep(400);
      e = await ed();
      check('editor: touch tap into a name box then typing saves the new name', e.last?.tab_labels?.now === 'On Air' && e.list.includes('now:On Air'), J(e.last));
    }

    if (savedAll) {
      await openEd(savedAll);
      e = await ed();
      check('editor: reopening saved names shows them in the boxes, Section tabs and Start tab',
        J(e.fields.map((f) => f.v)) === J(IDS.map((id) => NAMES[id])) && J(e.list) === J(IDS.map((id) => id + ':' + NAMES[id])), J(e));
      await openNames('touch');
      for (const id of IDS) await typeName(id, '');
      e = await ed();
      check('editor: clearing every name removes tab_labels and restores default names',
        e.last && !('tab_labels' in e.last) && J(e.list) === J(['now:Now Playing', 'speakers:Speakers / Zones', 'browse:Library', 'search:Search', 'queue:Queue', 'keyboard:Keyboard']), J(e));
    }

    await openEd({ ...base, library_label: 'Tunes' });
    e = await ed();
    check('editor: old library_label shows in the Library name box and in Section tabs', e.fields.find((f) => f.n === 'tab_label_browse')?.v === 'Tunes' && e.list.includes('browse:Tunes') && e.startOpts.includes('browse:Tunes'), J(e));
    await openNames('mouse');
    await typeName('browse', '');
    e = await ed();
    check('editor: clearing the Library name on an old card removes library_label and restores Library',
      e.last && !('library_label' in e.last) && !('tab_labels' in e.last) && e.list.includes('browse:Library'), J(e.last));

    await openEd({ ...base, library_label: 'Tunes' });
    await openNames('mouse');
    await typeName('queue', 'Up Next');
    e = await ed();
    check('editor: editing another name on an old card keeps its Library name', e.last && e.list.includes('browse:Tunes') && (e.last.tab_labels?.browse === 'Tunes' || e.last.library_label === 'Tunes'), J(e.last));
    await p.close();
  }

  // ---------- 6. Editor: spaces while typing Section names (every keystroke round-trips config-changed -> setConfig, like HA) ----------
  {
    const p = await newPage();
    const openEd = async (cfg) => {
      await p.goto(ROOT + 'editor.html?fresh=1&cfg=' + encodeURIComponent(J(cfg)));
      await p.waitForFunction('window.__ready === true', { timeout: 8000 });
      await sleep(500);
      const sel = 'details[data-section=section_names] > summary';
      await p.evaluate((sel) => window.__editor.shadowRoot.querySelector('ha-form').querySelector(sel)?.scrollIntoView({ block: 'center' }), sel);
      await sleep(150);
      const c = await p.evaluate((sel) => { const r = window.__editor.shadowRoot.querySelector('ha-form').querySelector(sel).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
      await p.mouse.click(c.x, c.y);
      await sleep(300);
    };
    const base = { type: 'custom:jukebox-card', entity: 'media_player.test_group', rooms: ROOMS, library_layout: 'separate', show_keyboard: true };
    const boxSel = (id) => '[data-name=tab_label_' + id + '] input';
    const center = (sel) => p.evaluate((sel) => { const r = window.__editor.shadowRoot.querySelector('ha-form').querySelector(sel)?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; }, sel);
    const ed = () => p.evaluate(() => {
      const f = window.__editor.shadowRoot.querySelector('ha-form');
      const row = f.querySelector('[data-name=section_tabs]');
      const start = f.querySelector('[data-name=default_tab] select');
      return {
        boxes: Object.fromEntries([...f.querySelectorAll('details[data-section=section_names] .f[data-name]')].map((e) => [e.dataset.name.replace('tab_label_', ''), e.querySelector('input')?.value])),
        list: [...(row?.querySelectorAll('.mi') ?? [])].map((li) => li.dataset.value + ':' + li.querySelector('span')?.textContent),
        startOpts: [...(start?.options ?? [])].map((o) => o.value + ':' + o.textContent),
        last: window.__changes.at(-1) ?? null,
        changes: window.__changes.length,
      };
    });
    // click into the box, select all, then type one character at a time and record what the box shows after each keystroke
    const typeKeys = async (id, text, how = 'mouse') => {
      const sel = boxSel(id);
      await p.evaluate((sel) => window.__editor.shadowRoot.querySelector('ha-form').querySelector(sel)?.scrollIntoView({ block: 'center' }), sel);
      await sleep(150);
      const c = await center(sel);
      if (how === 'touch') await p.touchscreen.tap(c.x, c.y); else await p.mouse.click(c.x, c.y);
      await sleep(150);
      await p.keyboard.down('Control'); await p.keyboard.press('a'); await p.keyboard.up('Control');
      const seen = [];
      for (const ch of text) {
        await p.keyboard.type(ch);
        await sleep(120);
        seen.push((await ed()).boxes[id]);
      }
      await sleep(300);
      return seen;
    };
    const cardLabels = async (cfg) => {
      const q = await newPage();
      await openCard(q);
      await mount(q, cfg);
      const s = await state(q);
      await q.close();
      return s.labels;
    };

    await openEd(base);
    let seen = await typeKeys('browse', 'My Music');
    let e = await ed();
    check('spaces: mouse click + keyboard typing "My Music" in the Library box keeps every space', J(seen) === J(['M', 'My', 'My ', 'My M', 'My Mu', 'My Mus', 'My Musi', 'My Music']) && e.boxes.browse === 'My Music', J(seen));
    check('spaces: each keystroke reached the saved config (round-trip on every keystroke)', e.changes >= 8, String(e.changes));
    check('spaces: saved Library name is "My Music"', e.last?.tab_labels?.browse === 'My Music', J(e.last));
    check('spaces: Section tabs list and Start tab show "My Music"', e.list.includes('browse:My Music') && e.startOpts.includes('browse:My Music'), J({ list: e.list, start: e.startOpts }));
    let labels = await cardLabels({ ...base, ...e.last });
    check('spaces: bottom tab bar shows "My Music"', labels.includes('My Music'), J(labels));

    seen = await typeKeys('queue', 'Up Next', 'touch');
    e = await ed();
    check('spaces: touch tap + keyboard typing "Up Next" in the Queue box keeps the space', seen.at(-1) === 'Up Next' && seen[2] === 'Up ' && e.boxes.queue === 'Up Next' && e.last?.tab_labels?.queue === 'Up Next', J(seen));
    check('spaces: Section tabs list and Start tab show "Up Next"', e.list.includes('queue:Up Next') && e.startOpts.includes('queue:Up Next'), J({ list: e.list, start: e.startOpts }));

    seen = await typeKeys('speakers', 'Room Speakers');
    e = await ed();
    check('spaces: typing "Room Speakers" in the Speakers / Zones box keeps the space', seen.at(-1) === 'Room Speakers' && seen[4] === 'Room ' && e.last?.tab_labels?.speakers === 'Room Speakers' && e.list.includes('speakers:Room Speakers'), J({ seen, list: e.list }));
    labels = await cardLabels({ ...base, ...e.last });
    check('spaces: bottom tab bar shows "My Music", "Up Next" and "Room Speakers"', ['My Music', 'Up Next', 'Room Speakers'].every((n) => labels.includes(n)), J(labels));

    // reopen the saved card: names with spaces come back in the boxes
    await openEd({ ...base, ...e.last });
    e = await ed();
    check('spaces: reopening the saved card shows the names with spaces in the boxes', e.boxes.browse === 'My Music' && e.boxes.queue === 'Up Next' && e.boxes.speakers === 'Room Speakers', J(e.boxes));

    // clearing restores the default name
    const sel = boxSel('browse');
    const c = await center(sel);
    await p.mouse.click(c.x, c.y);
    await p.keyboard.down('Control'); await p.keyboard.press('a'); await p.keyboard.up('Control');
    await p.keyboard.press('Backspace');
    await sleep(400);
    e = await ed();
    check('spaces: clearing the Library box restores "Library" and keeps the other names', e.boxes.browse === '' && !('browse' in (e.last?.tab_labels ?? {})) && e.list.includes('browse:Library') && e.list.includes('queue:Up Next'), J({ boxes: e.boxes, last: e.last, list: e.list }));
    labels = await cardLabels({ ...base, ...e.last });
    check('spaces: bottom tab bar shows "Library" again after clearing', labels.includes('Library') && !labels.includes('My Music'), J(labels));
    await p.close();
  }
} finally {
  await browser.close();
}

console.log('\n' + (total - failures) + '/' + total + ' checks passed');
process.exit(failures ? 1 : 0);
