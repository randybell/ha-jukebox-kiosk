// Library Shuffle: detail page headers and confirmation keep the old Shuffle wording, the item menu in Library, Search and artist pages
// has no Shuffle On row, Shuffle still turns on with no active queue, and the item pop-up keeps its pinned Cancel and whole rows.
// 1024x600 only; touch tap, hold and swipe, mouse, and physical keyboard. Mock only.
// Usage: node test/library-shuffle-on.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + info : ''}`); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
const ev = (p, s) => p.evaluate(s);
async function wait(p, s, ms = 5000) {
  const t = Date.now();
  while (Date.now() - t < ms) { if (await ev(p, s).catch(() => false)) return true; await sleep(50); }
  return false;
}
const SEP = '&layout=separate&radio=lib&cfg=' + encodeURIComponent(J({ library_home: true }));
const BR = `__card.shadowRoot.querySelector('jb-browse').shadowRoot`;
const SV = `__card.shadowRoot.querySelector('jb-search').shadowRoot`;
const HR = `__card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot`;
const detail = (root) => `[...${root}.querySelectorAll('jb-detail')].filter((d) => d.checkVisibility()).pop().shadowRoot`;
const CF = `__deep('.confirm')`;
const menu = (id) => `${HR}.querySelector('[data-action="${id}"]')`;

async function open(q = SEP) {
  const p = await browser.newPage(); await hermetic(p);
  await p.setViewport({ width: 1024, height: 600, deviceScaleFactor: 1, hasTouch: true });
  await p.evaluateOnNewDocument(() => {
    window.__all = (sel) => {
      const out = [];
      const walk = (root) => { for (const el of root.querySelectorAll('*')) { if (el.matches(sel) && el.checkVisibility({ visibilityProperty: true })) out.push(el); if (el.shadowRoot) walk(el.shadowRoot); } };
      walk(document); return out;
    };
    window.__deep = (sel) => window.__all(sel).pop() ?? null;
  });
  await p.goto(`${BASE}?fresh=1&legacy=0&latency=20&tab=browse${q}`);
  await wait(p, 'window.__ready === true', 8000);
  await wait(p, '__card.queue.snap.at > 0');
  await sleep(300);
  return p;
}
async function act(p, e, how = 'touch') {
  const ok = await wait(p, `(() => { try { const el = ${e}; if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; } catch { return false; } })()`);
  if (!ok) throw new Error('element not ready: ' + e);
  const c = await ev(p, `(() => { const el = ${e}; el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (how === 'touch') await p.touchscreen.tap(c.x, c.y);
  else if (how === 'mouse') await p.mouse.click(c.x, c.y);
  else if (how === 'touchhold') { const t = await p.touchscreen.touchStart(c.x, c.y); await sleep(700); await t.end(); }
  else if (how === 'mousehold') { await p.mouse.move(c.x, c.y); await p.mouse.down(); await sleep(700); await p.mouse.up(); }
  else if (how === 'Enter' || how === 'Space') { await ev(p, `${e}.focus()`); await p.keyboard.press(how); }
  await sleep(300);
}
async function swipe(p, x, y, dx, dy) {
  const t = await p.touchscreen.touchStart(x, y);
  for (let i = 1; i <= 6; i++) { await t.move(x + dx * i / 6, y + dy * i / 6); await sleep(20); }
  await t.end(); await sleep(300);
}
const calls = (p) => ev(p, `(window.__calls || []).filter((c) => c.service === 'shuffle_set' || c.service === 'play_media').map((c) => ({ s: c.service, data: c.data, e: c.target?.entity_id }))`);
const clear = (p) => ev(p, 'window.__calls = []');
const sheet = (p) => ev(p, `(() => { const s = ${HR}.querySelector('.sh'); if (!s) return null;
  const r = s.getBoundingClientRect(), bs = [...s.querySelectorAll('button')], pm = ${HR}.querySelector('.pmh');
  return { labels: [...s.querySelectorAll('.it')].map((b) => b.textContent.trim()), po: s.querySelector('.po')?.textContent.replace(/\\s+/g, ' ').trim() ?? '',
    icon: !!s.querySelector('[data-action="shuffle"] svg path') && s.querySelector('[data-action="shuffle"] svg path').getAttribute('d'),
    h: r.height, max: pm?.offsetHeight ?? 0, inside: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
    scroll: s.scrollHeight - s.clientHeight, overflow: getComputedStyle(s).overflowY,
    minH: Math.min(...bs.map((b) => b.getBoundingClientRect().height)), minW: Math.min(...bs.map((b) => b.getBoundingClientRect().width)),
    allInside: bs.every((b) => { const q = b.getBoundingClientRect(); return q.top >= r.top - 1 && q.bottom <= r.bottom + 1 && q.left >= r.left - 1 && q.right <= r.right + 1; }),
    last: bs[bs.length - 1]?.textContent.trim() }; })()`);
const confirm = (p) => ev(p, `(() => { const c = ${CF}; if (!c) return null; const r = c.getBoundingClientRect(), bs = [...c.querySelectorAll('button')];
  return { kind: c.dataset.kind, q: c.querySelector('#cf-q').textContent.trim(), body: c.querySelector('#cf-b').textContent.trim(), btns: bs.map((b) => b.textContent.trim()),
    inside: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, minH: Math.min(...bs.map((b) => b.getBoundingClientRect().height)) }; })()`);

async function category(p, type, how = 'touch') {
  if (await ev(p, `!!${BR}.querySelector('[data-act="home"]') && ${BR}.querySelector('[data-act="home"]').checkVisibility()`)) await act(p, `${BR}.querySelector('[data-act="home"]')`, how);
  await act(p, `${BR}.querySelector('.lt[data-tile="${type}"]')`, how);
  await wait(p, `__all('[data-type="${type}"][data-uri]').length > 0`);
  await sleep(150);
  return `__all('[data-type="${type}"][data-uri]').find((el) => el.getRootNode() === ${BR})`;
}
async function itemOf(p, e) {
  return ev(p, `(() => { const el = ${e}; const uri = el.dataset.uri; return { uri, name: el.querySelector('.rt b, b')?.textContent.trim() ?? '' }; })()`);
}
function sentOk(cs, item, type, entity, expected = 'shuffle_set,play_media') {
  return cs.map((c) => c.s).join(',') === expected && cs.every((c) => c.e === entity && (c.s !== 'shuffle_set' || c.data.shuffle === true))
    && cs.filter((c) => c.s === 'play_media').every((c) => c.data.enqueue === 'replace' && c.data.media_id === item.uri && c.data.media_type === type);
}
const SHUFFLE_D = 'M10.59 9.17 5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z';
async function pinned(p) {
  return p.evaluate(() => {
    const root = __card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot;
    const s = root.querySelector('.sh'); if (!s) return null;
    const l = s.querySelector('.its'), c = s.querySelector('.it.cancel'), h = s.querySelector('.hd');
    const r = s.getBoundingClientRect(), lr = l.getBoundingClientRect(), cr = c.getBoundingClientRect(), hr = h.getBoundingClientRect();
    const within = (a, b) => a.top >= b.top - 1 && a.bottom <= b.bottom + 1 && a.left >= b.left - 1 && a.right <= b.right + 1;
    const hit = root.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
    const rows = [...l.querySelectorAll('.it')];
    const last = rows[rows.length - 1];
    const visible = (id) => { const e = l.querySelector('[data-action="' + id + '"]'); return !!e && within(e.getBoundingClientRect(), lr); };
    return {
      cancel: within(cr, r) && !!hit && c.contains(hit) && cr.top >= lr.bottom - 1,
      cancelTop: cr.top, header: within(hr, r), headerTop: hr.top,
      sheetTop: s.scrollTop, top: l.scrollTop, overflow: l.scrollHeight - l.clientHeight,
      playNow: visible('replace'), radio: visible('radio'), shuffle: visible('shuffle'),
      lastVisible: !!last && within(last.getBoundingClientRect(), lr),
      gap: cr.top - lr.bottom,
      x: lr.left + lr.width / 2, y: lr.top + lr.height / 2,
    };
  });
}
async function wholeRows(p) {
  return p.evaluate(() => {
    const root = __card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot;
    const s = root.querySelector('.sh'); if (!s) return null;
    const l = s.querySelector('.its'), c = s.querySelector('.it.cancel');
    const lr = l.getBoundingClientRect(), cr = c.getBoundingClientRect(), sr = s.getBoundingClientRect();
    const cs = getComputedStyle(l);
    const rows = [...l.querySelectorAll('.it')].map((e) => {
      const q = e.getBoundingClientRect();
      const inside = q.top >= lr.top - 0.5 && q.bottom <= lr.bottom + 0.5;
      const outside = q.bottom <= lr.top + 0.5 || q.top >= lr.bottom - 0.5;
      return { t: e.textContent.trim(), state: inside ? 'whole' : outside ? 'out' : 'cut' };
    });
    const hit = root.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
    return {
      rows, cut: rows.filter((r) => r.state === 'cut').map((r) => r.t), whole: rows.filter((r) => r.state === 'whole').map((r) => r.t),
      top: l.scrollTop, overflow: l.scrollHeight - l.clientHeight, maxH: l.style.maxHeight,
      sbw: cs.scrollbarWidth, oy: cs.overflowY, barSpace: l.offsetWidth - l.clientWidth,
      cancel: cr.top >= sr.top - 1 && cr.bottom <= sr.bottom + 1 && cr.top >= lr.bottom - 1 && !!hit && c.contains(hit) && sr.bottom <= innerHeight + 1,
      cancelTop: cr.top, sheetTop: s.scrollTop,
      x: lr.left + lr.width / 2, y: lr.top + lr.height / 2,
    };
  });
}
async function resetList(p) {
  await p.evaluate(() => { const l = __card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot.querySelector('.sh .its'); if (l) l.scrollTop = 0; });
  await sleep(150);
}
async function checkMenu(p, tag, entityName) {
  const s = await sheet(p);
  check(tag + ': no Shuffle On row: Open, Add to queue, Play next, Play now, Start radio, Cancel at the bottom',
    !!s && J(s.labels) === J(['Open', 'Add to queue', 'Play next', 'Play now', 'Start radio', 'Cancel']) && s.last === 'Cancel' && !s.icon, J(s));
  const start = await pinned(p);
  check(tag + ': Cancel and the header are fully visible when the menu opens, without scrolling',
    !!start && start.cancel && start.header && start.sheetTop === 0 && start.top === 0, J(start));
  const before = (await calls(p)).length;
  if (start && start.overflow > 1) {
    await p.mouse.move(start.x, start.y);
    await p.mouse.wheel({ deltaY: 400 });
    await wait(p, HR + '.querySelector(".sh .its").scrollTop > 0', 2000);
    await sleep(150);
  }
  const end = await pinned(p);
  check(tag + ': menu keeps the shared popup height, scrolling the actions reveals Play now and Start radio, Cancel stays pinned, touch targets ≥ 48px',
    !!s && s.inside && s.max > 0 && s.h <= s.max + 1 && !!end && end.playNow && end.radio && !end.shuffle && end.cancel && end.header
    && Math.abs(end.cancelTop - start.cancelTop) < 1 && end.sheetTop === 0 && (await calls(p)).length === before
    && s.minH >= 47.9 && s.minW >= 47.9, J({ s, start, end }));
  await resetList(p);
  if (entityName) check(tag + ': menu shows Play on: ' + entityName, !!s && s.po.includes('Play on:') && s.po.includes(entityName), J(s));
}
async function checkConfirm(p, tag, name) {
  const c = await confirm(p), cs = await calls(p);
  check(`${tag}: confirmation asks Shuffle “${name}” now? and sends nothing yet`,
    !!c && c.kind === 'shuffle' && c.q === `Shuffle “${name}” now?` && c.body === 'This replaces the current queue for everyone.'
    && J(c.btns) === J(['Cancel', 'Shuffle']) && c.inside && c.minH >= 47.9 && cs.length === 0, J({ c, cs }));
}
async function done(p) { await wait(p, `(window.__calls || []).some((c) => c.service === 'play_media')`); await sleep(350); }
const E = 'media_player.test_group';

try {
  // ---- separate Library: detail pages and tile menus ----
  for (const [type, how] of [['playlist', 'touch'], ['album', 'mouse'], ['artist', 'Enter']]) {
    const p = await open();
    let itemEl = await category(p, type, how === 'Enter' ? 'mouse' : how);
    let item = await itemOf(p, itemEl);

    // swipe across the item: no menu, no playback
    await clear(p);
    const c0 = await ev(p, `(() => { const r = ${itemEl}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await swipe(p, c0.x, c0.y, 0, -120);
    check(`${type}: swiping an item opens no menu and plays nothing`, !(await sheet(p)) && (await calls(p)).length === 0);
    await ev(p, `(() => { for (const el of __all('.scroll, .bx')) el.scrollTop = 0; })()`);

    itemEl = await categoryIfNeeded(p, type);
    await act(p, itemEl, how === 'Enter' ? 'mouse' : how);
    const D = detail(BR);
    await wait(p, `(() => { try { return !!${D}.querySelector('.da [data-action="shuffle"]'); } catch { return false; } })()`);
    const head = await ev(p, `(() => { const b = ${D}.querySelector('.da [data-action="shuffle"]'), r = b.getBoundingClientRect(); return { text: b.textContent.trim(), aria: b.getAttribute('aria-label'), h: r.height, w: r.width, inside: r.left >= 0 && r.right <= innerWidth, clip: b.scrollWidth > b.clientWidth + 1 }; })()`);
    check(`${type} detail: header button reads Shuffle and fits`, head.text === 'Shuffle' && head.aria === 'Shuffle' && head.h >= 47.9 && head.inside && !head.clip, J(head));
    await clear(p);
    await act(p, `${D}.querySelector('.da [data-action="shuffle"]')`, how);
    await checkConfirm(p, `${type} detail (${how})`, item.name);
    if (how === 'Enter') await act(p, CF + '.querySelector("[data-action=cancel]")', 'Enter'); else await act(p, `${CF}.querySelector('[data-action="cancel"]')`, how);
    await sleep(250);
    check(`${type} detail: cancel closes the confirmation and plays nothing`, !(await confirm(p)) && (await calls(p)).length === 0);
    await act(p, `${D}.querySelector('.da [data-action="shuffle"]')`, how === 'Enter' ? 'Space' : how);
    await act(p, `${CF}.querySelector('[data-action="confirm"]')`, how);
    await done(p);
    let cs = await calls(p);
    check(`${type} detail: existing queue → shuffle_set, then play_media replace`, sentOk(cs, item, type, E) && await ev(p, `__hass.states['${E}'].attributes.shuffle === true`), J(cs));

    // detail rows: tracks and an artist's albums have no shuffle row
    if (type === 'artist') {
      const alb = `${D}.querySelector('[data-type="album"][data-uri]')`;
      await wait(p, `!!${alb}`);
      await act(p, alb, 'touchhold');
      await checkMenu(p, 'artist page album', 'Test Group');
      await clear(p);
      await act(p, menu('cancel'), 'touch');
      check('artist page album menu: Cancel closes the menu and plays nothing', !(await sheet(p)) && (await calls(p)).length === 0, J({ open: !!(await sheet(p)), cs: await calls(p) }));
    }
    const tr = `${D}.querySelector('[data-type="track"][data-uri]')`;
    if (await wait(p, `(() => { try { return !!${tr}; } catch { return false; } })()`, 2000)) {
      await act(p, tr, 'touchhold');
      const s = await sheet(p);
      check(`${type} detail track: no shuffle row, Cancel at the bottom`, !!s && !s.labels.some((l) => /shuffle/i.test(l)) && s.last === 'Cancel', J(s));
      await p.keyboard.press('Escape'); await sleep(200);
    } else check(`${type} detail track available`, false);

    await act(p, `${D}.querySelector('[data-action="back"]')`, 'mouse');
    itemEl = await categoryIfNeeded(p, type);
    item = await itemOf(p, itemEl);
    await act(p, itemEl, how === 'mouse' ? 'mousehold' : 'touchhold');
    await checkMenu(p, `Library ${type}`, 'Test Group');
    await clear(p);
    await act(p, menu('cancel'), how);
    check(`Library ${type} menu (${how}): Cancel closes the menu and plays nothing`, !(await sheet(p)) && (await calls(p)).length === 0);
    await p.close();
  }

  // ---- single tracks and radio stations ----
  {
    const p = await open();
    for (const type of ['radio', 'track']) {
      if (type === 'radio') {
        const el = await category(p, 'radio');
        for (const how of ['touchhold', 'touch']) {
          await act(p, el, how);
          const s = await sheet(p);
          check(`Library radio (${how}): no shuffle row, Cancel at the bottom`, !!s && !s.labels.some((l) => /shuffle/i.test(l)) && s.last === 'Cancel', J(s));
          await p.keyboard.press('Escape'); await sleep(200);
        }
      }
    }
    await p.close();
    const t = await open('&cfg=' + encodeURIComponent(J({ library_view: 'rows' })));
    await act(t, `${SV}.querySelector('[data-lcat="track"]')`, 'mouse');
    const row = `__all('.row[data-type="track"]')[0]`;
    for (const how of ['touch', 'touchhold', 'mousehold']) {
      await act(t, row, how);
      const s = await sheet(t);
      check(`Library track (${how}): no shuffle row, Cancel at the bottom`, !!s && !s.labels.some((l) => /shuffle/i.test(l)) && s.last === 'Cancel', J(s));
      await t.keyboard.press('Escape'); await sleep(200);
    }
    await t.close();
  }

  // ---- Search results ----
  {
    const p = await open('&layout=separate&radio=1&stations=fake');
    await act(p, `__card.shadowRoot.querySelector('.tab[data-tab="search"]')`, 'mouse');
    await act(p, `${SV}.querySelector('.qbar')`, 'mouse');
    await p.keyboard.type('mockingbird', { delay: 30 });
    for (const [type, cat] of [['playlist', 'Playlists'], ['album', 'Albums'], ['artist', 'Artists'], ['track', 'Tracks'], ['radio', 'Radio']]) {
      const b = `[...${SV}.querySelectorAll('button')].find((x) => x.checkVisibility() && x.textContent.trim().toLowerCase() === '${cat.toLowerCase()}')`;
      if (await wait(p, `!!${b}`, 2000)) await act(p, b, 'mouse');
      const row = `[...${SV}.querySelectorAll(':is(.row, .tile)[data-type="${type}"]')].find((x) => x.checkVisibility())`;
      const found = await wait(p, `!!${row}`, 2500);
      check(`Search ${type}: result available`, found);
      if (!found) continue;
      await act(p, row, 'touchhold');
      if (['playlist', 'album', 'artist'].includes(type)) {
        await checkMenu(p, `Search ${type}`, 'Test Group');
        await clear(p);
        await act(p, menu('cancel'), 'mouse');
        check(`Search ${type} menu: Cancel closes the menu and plays nothing`, !(await sheet(p)) && (await calls(p)).length === 0);
      } else {
        const s = await sheet(p);
        check(`Search ${type}: no shuffle row, Cancel at the bottom`, !!s && !s.labels.some((l) => /shuffle/i.test(l)) && s.last === 'Cancel', J(s));
        await p.keyboard.press('Escape'); await sleep(200);
      }
    }
    await p.close();
  }

  // ---- another selected speaker: the menu's Play on speaker gets the commands ----
  {
    const p = await open(SEP + '&ma=many');
    await act(p, `__card.shadowRoot.querySelector('.pill[data-target="syncgroup_mock_indoor"]')`, 'touch');
    await wait(p, `__card._config.entity === 'media_player.indoor'`);
    const el = await category(p, 'playlist');
    const it = await itemOf(p, el);
    await act(p, el, 'touchhold');
    await checkMenu(p, 'Library playlist on another speaker', 'Indoor');
    await act(p, menu('cancel'), 'touch');
    await act(p, el, 'touch');
    await wait(p, `(() => { try { return !!${detail(BR)}.querySelector('.da [data-action="shuffle"]'); } catch { return false; } })()`);
    await clear(p);
    await act(p, `${detail(BR)}.querySelector('.da [data-action="shuffle"]')`, 'touch');
    await checkConfirm(p, 'another speaker', it.name);
    await act(p, `${CF}.querySelector('[data-action="confirm"]')`, 'touch');
    // starting another speaker may ask the existing start question first
    await sleep(300);
    const guard = await ev(p, `(() => { const c = __deep('.confirm'); return c ? { kind: c.dataset.kind, text: c.textContent.replace(/\\s+/g, ' ').trim() } : null; })()`);
    if (guard) {
      console.log('start question:', J(guard));
      await act(p, `__deep('.confirm').querySelector('[data-action="confirm"]')`, 'touch');
    }
    await done(p);
    const cs = await calls(p);
    check('another speaker: every Shuffle command goes to the selected speaker', cs.length >= 2 && cs[0].s === 'shuffle_set' && cs.some((c) => c.s === 'play_media' && c.data.enqueue === 'replace') && cs.every((c) => c.e === 'media_player.indoor'), J(cs));
    await p.close();
  }

  // ---- no active queue: Home Assistant ignores shuffle_set until play_media creates a queue ----
  for (const [view, from] of [['', 'detail'], ['&ha=sections', 'menu']]) {
    const p = await open(SEP + view);
    const el = await category(p, 'playlist');
    const it = await itemOf(p, el);
    await ev(p, `(() => {
      window.__sim = { active: false };
      const q = __card.queue;
      window.__setActiveSource('syncgroup_test_group', 'spotify_connect');
      return 1;
    })()`);
    await sleep(300);
    // wrap the service calls of every hass object the views use, as Home Assistant behaves with no active queue
    await ev(p, `(() => {
      const seen = new WeakSet();
      window.__wrap = () => {
        const hs = [__card.hass, __card.queue.hass, ...__all('jb-browse, jb-search, jb-detail').map((x) => x.hass)];
        for (const h of hs) {
          if (!h || seen.has(h)) continue;
          seen.add(h);
          const orig = h.callService;
          h.callService = async (d, s, data, t, ...rest) => {
            if (d === 'media_player' && s === 'shuffle_set' && !window.__sim.active) {
              window.__calls.push({ domain: d, service: s, data: { ...data }, target: t });
              return {};
            }
            const r = await orig.call(h, d, s, data, t, ...rest);
            if (d === 'music_assistant' && s === 'play_media') {
              window.__sim.active = true;
              window.__setActiveSource('syncgroup_test_group', undefined);
            }
            return r;
          };
        }
      };
      window.__wrap();
      return 1;
    })()`);
    if (from === 'detail') {
      await act(p, el, 'touch');
      await act(p, `${detail(BR)}.querySelector('.da [data-action="shuffle"]')`, 'touch');
    } else {
      await act(p, el, 'touchhold');
      await checkMenu(p, `Library playlist${view}`, 'Test Group');
      await act(p, menu('cancel'), 'touch');
      await act(p, el, 'touch');
      await wait(p, `(() => { try { return !!${detail(BR)}.querySelector('.da [data-action="shuffle"]'); } catch { return false; } })()`);
      await act(p, `${detail(BR)}.querySelector('.da [data-action="shuffle"]')`, 'touch');
    }
    await clear(p);
    await ev(p, 'window.__wrap(), 1');
    await act(p, `${CF}.querySelector('[data-action="confirm"]')`, 'touch');
    await done(p);
    const cs = await calls(p);
    check(`no active queue${view} (${from}): shuffle_set is sent again after play_media and Shuffle turns on`,
      sentOk(cs, it, 'playlist', E, 'shuffle_set,play_media,shuffle_set') && await ev(p, `__hass.states['${E}'].attributes.shuffle === true`), J(cs));
    await p.close();
  }

  // ---- pinned Cancel, default view: every choice fits, Cancel is fully visible at the bottom and stays put ----
  for (const type of ['playlist', 'album', 'artist']) {
    const p = await open(SEP + '&ma=many');
    const el = await category(p, type);
    for (const how of ['touch', 'mouse', 'keyboard']) {
      await act(p, el, how === 'mouse' ? 'mousehold' : 'touchhold');
      await clear(p);
      const a = await pinned(p);
      if (how === 'touch') await swipe(p, a.x, a.y + 80, 0, -160);
      else if (how === 'mouse') { await p.mouse.move(a.x, a.y); await p.mouse.wheel({ deltaY: 400 }); }
      else for (let i = 0; i < 4; i++) { await p.keyboard.press('ArrowDown'); await sleep(120); }
      await sleep(300);
      const b = await pinned(p), s = await sheet(p);
      check(type + ' menu (' + how + '): every choice is visible, Cancel is fully visible at the bottom and stays put, nothing played',
        !!a && a.cancel && a.header && a.top === 0 && a.overflow <= 1 && !!s && s.allInside && !!b && b.cancel && b.header
        && Math.abs(a.cancelTop - b.cancelTop) < 1 && b.sheetTop === 0 && (await calls(p)).length === 0, J({ a, b, s }));
      await act(p, menu('cancel'), how === 'keyboard' ? 'Enter' : how);
      check(type + ' menu (' + how + '): the pinned Cancel closes the menu and plays nothing', !(await sheet(p)) && (await calls(p)).length === 0);
    }
    // Play on speaker list
    await act(p, el, 'touchhold');
    await act(p, menu('play-on'), 'touch');
    const a = await pinned(p);
    await p.mouse.move(a.x, a.y); await p.mouse.wheel({ deltaY: 600 }); await sleep(400);
    const b = await pinned(p);
    check(type + ' menu: expanded Play on list scrolls and Cancel stays pinned',
      !!a && a.cancel && a.header && !!b && b.top > 0 && b.cancel && b.lastVisible && Math.abs(a.cancelTop - b.cancelTop) < 1, J({ a, b }));
    await act(p, menu('cancel'), 'touch');
    check(type + ' menu: Cancel closes the expanded Play on list', !(await sheet(p)));
    await p.close();
  }

  // ---- pinned Cancel, sections view at 1024x600: the choices scroll; touch swipe, mouse wheel and keyboard scroll them, Cancel stays put ----
  for (const type of ['playlist', 'album', 'artist']) {
    const p = await open(SEP + '&ma=many&ha=sections');
    const el = await category(p, type);
    for (const how of ['touch', 'mouse', 'keyboard']) {
      await act(p, el, how === 'mouse' ? 'mousehold' : 'touchhold');
      await clear(p);
      const a = await pinned(p);
      if (how === 'touch') await swipe(p, a.x, a.y + 40, 0, -100);
      else if (how === 'mouse') { await p.mouse.move(a.x, a.y); await p.mouse.wheel({ deltaY: 400 }); }
      else {
        // Tab reaches the scrollable action list; arrow keys scroll it
        await p.evaluate(() => {
          let f = document.activeElement;
          while (f && f.shadowRoot && f.shadowRoot.activeElement) f = f.shadowRoot.activeElement;
          if (f && f.blur) f.blur();
        });
        let reached = false;
        for (let i = 0; i < 40 && !reached; i++) {
          await p.keyboard.press('Tab');
          reached = await p.evaluate(() => {
            const root = __card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot;
            return root.activeElement === root.querySelector('.sh .its');
          });
        }
        check('sections ' + type + ' menu (keyboard): Tab focuses the scrollable action list', reached);
        for (let i = 0; i < 4; i++) { await p.keyboard.press('ArrowDown'); await sleep(120); }
      }
      await sleep(300);
      const b = await pinned(p);
      check('sections ' + type + ' menu (' + how + '): Cancel starts fully visible; scrolling reveals Start radio while Cancel stays pinned',
        !!a && a.cancel && a.header && a.top === 0 && a.overflow > 1 && !!b && b.top > 0 && b.playNow && b.radio && b.cancel && b.header
        && Math.abs(a.cancelTop - b.cancelTop) < 1 && b.sheetTop === 0 && (await calls(p)).length === 0, J({ a, b }));
      await act(p, menu('cancel'), how === 'keyboard' ? 'Enter' : how);
      check('sections ' + type + ' menu (' + how + '): the pinned Cancel closes the menu and plays nothing', !(await sheet(p)) && (await calls(p)).length === 0);
    }
    await p.close();
  }
  // ---- whole rows: the scrolling choices never show a cut row, and a scrollbar shows there is more ----
  for (const [w, h, view] of [[1024, 600, ''], [1024, 600, '&ha=sections']]) {
    for (const type of ['playlist', 'album', 'artist']) {
      const p = await open(SEP + '&ma=many' + view);
      await p.setViewport({ width: w, height: h, deviceScaleFactor: 1, hasTouch: true });
      await sleep(400);
      const el = await category(p, type);
      await act(p, el, 'touchhold');
      const tag = `${w}x${h}${view ? ' sections' : ''} ${type} menu`;
      const a = await wholeRows(p);
      const scrolls = !!view;
      check(tag + (scrolls ? ': opened, every visible choice is a whole row (none cut), the list scrolls, Cancel pinned and fully visible'
        : ': opened, every choice is a whole row (none cut), nothing to scroll, Cancel pinned and fully visible'),
        !!a && a.top === 0 && a.cut.length === 0 && a.whole.length >= 1 && (scrolls ? a.whole.length < a.rows.length && a.overflow > 1 : a.whole.length === a.rows.length && a.overflow <= 1) && a.cancel && a.sheetTop === 0, J(a));
      check(tag + ': the scrolling choices ask for the theme scrollbar (not hidden)',
        !!a && a.sbw !== 'none' && a.oy === 'auto', J(a && { sbw: a.sbw, oy: a.oy, barSpace: a.barSpace }));
      // touch swipe up scrolls the choices
      await swipe(p, a.x, Math.min(a.y + 30, h - 1), 0, -Math.min(60, a.y - 10));
      await sleep(400);
      const sw = await wholeRows(p);
      check(tag + ': after a touch swipe no visible choice is cut and Cancel stays pinned',
        !!sw && sw.cut.length === 0 && sw.cancel && Math.abs(sw.cancelTop - a.cancelTop) < 1 && (scrolls || sw.top === 0), J(sw));
      // mouse wheel to the bottom
      await p.mouse.move(a.x, a.y); await p.mouse.wheel({ deltaY: 800 }); await sleep(500);
      const b = await wholeRows(p);
      check(tag + ': after the mouse wheel, every visible choice is a whole row, Start radio fully shown, Cancel stays pinned',
        !!b && (scrolls ? b.top > 0 && Math.abs(b.top - b.overflow) <= 1 : b.top === 0) && b.cut.length === 0 && b.whole.includes('Start radio') && b.cancel && Math.abs(b.cancelTop - a.cancelTop) < 1, J(b));
      await resetList(p);
      // keyboard: Tab to the scrollable list, arrow keys to the bottom
      await p.evaluate(() => {
        let f = document.activeElement;
        while (f && f.shadowRoot && f.shadowRoot.activeElement) f = f.shadowRoot.activeElement;
        if (f && f.blur) f.blur();
      });
      let reached = false;
      for (let i = 0; i < 40 && !reached; i++) {
        await p.keyboard.press('Tab');
        reached = await p.evaluate(() => {
          const root = __card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot;
          return root.activeElement === root.querySelector('.sh .its');
        });
      }
      for (let i = 0; i < 8; i++) { await p.keyboard.press('ArrowDown'); await sleep(120); }
      await sleep(400);
      const k = await wholeRows(p);
      check(tag + ': after keyboard arrows, Start radio is fully shown, every visible choice is a whole row, Cancel stays pinned',
        (!scrolls || reached) && !!k && (scrolls ? k.top > 0 : k.top === 0) && k.cut.length === 0 && k.whole.includes('Start radio') && k.cancel && Math.abs(k.cancelTop - a.cancelTop) < 1, J({ reached, k }));
      await act(p, menu('cancel'), 'touch');
      check(tag + ': the pinned Cancel closes the menu', !(await sheet(p)));
      // expanded Play on list keeps whole rows and the pinned Cancel
      await act(p, el, 'touchhold');
      await act(p, menu('play-on'), 'touch');
      const pa = await wholeRows(p);
      await p.mouse.move(pa.x, pa.y); await p.mouse.wheel({ deltaY: 800 }); await sleep(500);
      const pb = await wholeRows(p);
      check(tag + ': expanded Play on list shows whole rows only, at the top and scrolled down, Cancel stays pinned',
        !!pa && pa.cut.length === 0 && !!pb && pb.cut.length === 0 && pa.cancel && pb.cancel && Math.abs(pa.cancelTop - pb.cancelTop) < 1, J({ pa, pb }));
      await p.close();
    }
  }
  // shorter menus: nothing to scroll, no whole-row cut applied, no extra gap
  {
    const p = await open('&cfg=' + encodeURIComponent(J({ library_view: 'rows' })));
    await act(p, SV + '.querySelector("[data-lcat=track]")', 'mouse');
    await act(p, "__all('.row[data-type=track]')[0]", 'touch');
    const a = await wholeRows(p);
    check('single track menu: every row whole, nothing to scroll, no whole-row cut applied',
      !!a && a.cut.length === 0 && a.whole.length === a.rows.length && a.overflow <= 1 && a.maxH === '' && a.cancel, J(a));
    await p.close();
  }

  // shorter menus size to their content
  {
    const p = await open('&cfg=' + encodeURIComponent(J({ library_view: 'rows' })));
    await act(p, SV + '.querySelector("[data-lcat=track]")', 'mouse');
    await act(p, "__all('.row[data-type=track]')[0]", 'touch');
    const a = await pinned(p), s = await sheet(p);
    const margin = await p.evaluate(() => parseFloat(getComputedStyle(__card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot.querySelector('.sh .cancel')).marginTop));
    check('single track menu: sizes to its content, every row visible, no extra gap above Cancel',
      !!a && !!s && a.cancel && s.allInside && a.overflow <= 1 && Math.abs(a.gap - margin) <= 1, J({ a, s, margin }));
    await p.close();
  }

  // ---- narrow card at 1024x600: the header label and the menu still fit ----
  {
    const p = await open(SEP);
    await ev(p, `__card.style.width = '420px', __card.style.display = 'block', 1`);
    await sleep(400);
    const el = await category(p, 'album');
    await act(p, el, 'touchhold');
    await checkMenu(p, 'narrow Library album');
    await p.keyboard.press('Escape'); await sleep(200);
    await act(p, el, 'touch');
    const h = await ev(p, `(() => { const d = ${detail(BR)}, b = d.querySelector('.da [data-action="shuffle"]'); const c = __card.getBoundingClientRect(); return [...d.querySelectorAll('.da button')].map((x) => { const r = x.getBoundingClientRect(); return { t: x.textContent.trim(), inside: r.left >= c.left - 1 && r.right <= c.right + 1, clip: x.scrollWidth > x.clientWidth + 1 }; }); })()`);
    check('narrow detail: Shuffle and the other header buttons fit', h.some((x) => x.t === 'Shuffle') && h.every((x) => x.inside && !x.clip), J(h));
    await p.close();
  }
} catch (e) {
  check('test ran to the end', false, String(e?.stack ?? e));
} finally {
  await browser.close();
}

async function categoryIfNeeded(p, type) {
  const e = `__all('[data-type="${type}"][data-uri]').find((el) => el.getRootNode() === ${BR})`;
  if (await wait(p, `!!${e}`, 1500)) return e;
  return category(p, type);
}

console.log(`\nlibrary-shuffle-on: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
