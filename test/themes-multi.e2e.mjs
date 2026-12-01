// Screens for more than one player and queue (SOW 30 Nov 2026, Themes part): the Play on row and list in the library
// item pop-up, and the row of player pills in the header. Mock only (ma=many: five players playing or paused at once).
// 1024x600 only, touch, mouse and keyboard; Chromium and WebKit (WebKit through Playwright: PW_DIR, default /tmp/pw;
// without it the WebKit run is reported as skipped). Every id is a placeholder; no rule names a player.
// Usage: node test/themes-multi.e2e.mjs
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { hermetic, svgFor } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const J = (x) => JSON.stringify(x);
const VP = { width: 1024, height: 600 };

// ---- engines: Chromium (puppeteer-core, like every other test) and WebKit (Playwright) ----
const PW_DIR = process.env.PW_DIR ?? '/tmp/pw';
let webkit = null;
if (existsSync(`${PW_DIR}/node_modules/playwright`)) ({ webkit } = createRequire(`${PW_DIR}/`)('playwright'));
async function chromium() {
  const b = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
  return { name: 'Chromium', close: () => b.close(), async page(q) {
    const p = await b.newPage(); await hermetic(p);
    await p.setViewport({ ...VP, deviceScaleFactor: 1, hasTouch: true });
    await p.goto(BASE + q); return p;
  } };
}
async function wk() {
  const b = await webkit.launch();
  return { name: 'WebKit', close: () => b.close(), async page(q) {
    const ctx = await b.newContext({ viewport: VP, hasTouch: true });
    const p = await ctx.newPage();
    await p.route('**/*', (r) => { const u = new URL(r.request().url()); return (u.hostname === '127.0.0.1' && !u.pathname.startsWith('/api/')) || u.protocol === 'data:'
      ? r.continue() : r.fulfill({ status: 200, contentType: 'image/svg+xml', body: svgFor(u.href) }); });
    await p.goto(BASE + q); p.close = () => ctx.close(); return p;
  } };
}

const ev = (p, s) => p.evaluate(s);
async function wait(p, s, ms = 5000) { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(p, s).catch(() => false)) return true; await sleep(60); } return false; }
const names = (p, k) => ev(p, `(__card.${k} ?? []).map((t) => t.name)`);

async function open(eng, q = '') {
  const p = await eng.page(`?fresh=1&latency=20&kiosk=1&legacy=0${q.includes('&tab=') ? '' : '&tab=now'}&ma=many${q}`);
  await wait(p, 'window.__ready === true', 8000);
  await wait(p, `__card.allowedTargets?.length > 0`, 6000);
  return p;
}

const ctr = (p, e) => ev(p, `(() => { let el; try { el = ${e}; } catch { el = null; } if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()`);
const plays = (p) => ev(p, `(window.__calls || []).filter((c) => c.domain === 'music_assistant' && c.service === 'play_media').length`);
const HS = `__card.shadowRoot.querySelector('jb-hold-sheet')`, SH = `${HS}.shadowRoot.querySelector('.sh')`;
const SV = `__card.shadowRoot.querySelector('jb-search').shadowRoot`;
const ROWS = encodeURIComponent(JSON.stringify({ library_view: 'rows' }));
/** the pop-up as shown: what comes after the item header, in order, and the Play on list */
const sheet = (p) => ev(p, `(() => { const s = ${SH}; if (!s) return null; const kids = [...s.children].filter((x) => !x.classList.contains('hd'));
  const po = s.querySelector('.po'), list = s.querySelector('.its.list'), cancel = s.querySelector('.it.cancel'), sr = s.getBoundingClientRect(), cr = cancel?.getBoundingClientRect();
  return { order: kids.map((x) => x.classList.contains('po') ? 'playon' : x.classList.contains('its') ? (x.classList.contains('list') ? 'list' : 'choices') : x.classList.contains('cancel') ? 'cancel' : x.className),
    po: po ? { text: po.innerText.replace(/\\s+/g, ' ').trim(), icon: !!po.querySelector('svg.i'), h: po.getBoundingClientRect().height, exp: po.getAttribute('aria-expanded') } : null,
    list: list ? [...list.querySelectorAll('.it')].map((b) => b.textContent.trim() + (b.getAttribute('aria-checked') === 'true' ? ' ✓' : '')) : null,
    minH: Math.min(...[...s.querySelectorAll('button')].map((b) => b.getBoundingClientRect().height)),
    cancel: !!cancel && cancel.textContent.trim() === 'Cancel', cancelShown: !!cr && cr.top >= sr.top - 1 && cr.bottom <= sr.bottom + 1,
    closeX: [...s.querySelectorAll('button')].filter((b) => b !== cancel && (b.dataset.action === 'close' || /^close$/i.test(b.getAttribute('aria-label') ?? ''))).length,
    noScroll: s.scrollHeight <= s.clientHeight + 1, maxH: getComputedStyle(s).maxHeight,
    // the title and the line under it, against HA's theme sizes (--ha-font-size-l / -m, read from the theme, 16 / 14 px by default)
    tFs: parseFloat(getComputedStyle(s.querySelector('.hd b')).fontSize), subFs: s.querySelector('.hd small') ? parseFloat(getComputedStyle(s.querySelector('.hd small')).fontSize) : null,
    haL: parseFloat(getComputedStyle(s).getPropertyValue('--ha-font-size-l')) || 16, haM: parseFloat(getComputedStyle(s).getPropertyValue('--ha-font-size-m')) || 14 }; })()`);
const readable = (s) => !!s && s.tFs >= s.haL - 0.1 && (s.subFs === null || s.subFs >= s.haM - 0.1);
/** tap or click the middle of a box from ctr(); nothing when it isn't there (so a missing control fails its check, not the run) */
async function press(p, r, how) { if (!r) return; if (how === 'touch') await p.touchscreen.tap(r.x, r.y); else await p.mouse.click(r.x, r.y); }
async function libSheet(p, how) {
  const BR = `${SV}.querySelector('jb-browse').shadowRoot`;
  const tr = await ctr(p, `[...${SV}.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Tracks')`);
  await p.mouse.click(tr.x, tr.y);
  await wait(p, `${BR}.querySelectorAll('.list .row[data-type="track"]').length > 0`, 8000);
  const r = await ctr(p, `${BR}.querySelector('.list .row[data-type="track"] .rt')`);
  if (how === 'touch') await p.touchscreen.tap(r.x, r.y);
  else if (how === 'hold') { await p.mouse.move(r.x, r.y); await p.mouse.down(); await sleep(650); await p.mouse.up(); }
  else await p.mouse.click(r.x, r.y);
  await wait(p, `!!${SH}?.querySelector('.po')`, 4000);
  await sleep(300);
}

async function run(eng) {
  const T = (n) => `${eng.name}: ${n}`;
  // ---------------- Play on in the library item pop-up ----------------
  for (const how of ['touch', 'mouse', 'hold']) {
    const p = await open(eng, `&tab=browse&cfg=${ROWS}`);
    await wait(p, `!!__card.selectedTarget`);
    await libSheet(p, how);
    const selName = await ev(p, `__card.allowedTargets.find((t) => t.id === __card.selectedTarget)?.name`);
    let s = await sheet(p);
    check(T(`PO1 (${how}) the library item pop-up's top choice is Play on: speaker icon, "Play on:", the selected player's Music Assistant name, a way into the list`),
      !!s && s.order[0] === 'playon' && s.po.icon && s.po.text === `Play on: ${selName}` && s.po.exp === 'false' && !/\(HA\)/.test(s.po.text), J(s));
    check(T(`PO2 (${how}) Play on and the item's 6 choices (7 rows) plus Cancel fit in the shared pop-up without scrolling, every button at least 48px`), !!s?.po && s.noScroll && s.minH >= 48 && s.cancel, J(s));
    check(T(`PO2b (${how}) at the 7 choices plus Cancel size the title and the line under it stay readable (at least HA's l and m text sizes)`), readable(s), J(s));
    if (how !== 'touch') { await p.close(); continue; }
    const po = await ctr(p, `${SH}.querySelector('.po')`);
    await press(p, po, 'touch'); await sleep(300);
    s = await sheet(p);
    const all = await names(p, 'allowedTargets');
    check(T('PO3 a tap on Play on opens the list inside the same pop-up: every player on the card\'s list by name, a check on the selected one, Cancel stays, no close X'),
      J(s.order) === J(['playon', 'list', 'cancel']) && J(s.list) === J(all.map((n) => n + (n === selName ? ' ✓' : ''))) && s.cancel && s.closeX === 0 && s.po.exp === 'true', J(s));
    check(T('PO4 the list keeps the shared maximum height and Cancel stays in view'), !!s?.list && s.cancelShown && s.minH >= 48, J(s));
    await ev(p, `window.__calls = []`);
    const pick = all.find((n) => n !== selName);
    const pr = await ctr(p, `[...${SH}.querySelectorAll('.its.list .it')].find((b) => b.textContent.trim() === ${J(pick)})`);
    await press(p, pr, 'touch'); await sleep(400);
    s = await sheet(p);
    // Randy 30 Nov 2026: a pick asks first (the shared confirm, see playon-confirm.e2e.mjs); until Play now nothing plays and nothing is selected
    const cf = await ev(p, `${HS}.shadowRoot.querySelector('.confirm')?.querySelector('#cf-q')?.textContent.trim() ?? null`);
    check(T('PO5 picking a player asks first (Play “<item>”?), the pop-up and its list wait hidden under it; nothing plays and the selected player stays until Play now'),
      !!s && J(s.order) === J(['playon', 'list', 'cancel']) && cf === `Play “${await ev(p, `${HS}.state?.item?.name`)}”?` && (await ev(p, `${SH}.querySelector('.po')?.textContent.replace(/\\s+/g, ' ').trim()`)) === `Play on: ${selName}`
        && (await ev(p, `getComputedStyle(${SH}).visibility`)) === 'hidden'
        && (await ev(p, `__card.allowedTargets.find((t) => t.id === __card.selectedTarget)?.name`)) === selName && (await plays(p)) === 0, J({ s, cf }));
    await press(p, await ctr(p, `${HS}.shadowRoot.querySelector('.confirm [data-action="cancel"]')`), 'mouse'); await sleep(300);
    const po2 = await ctr(p, `${SH}.querySelector('.po')`);
    await press(p, po2, 'mouse'); await sleep(300);
    s = await sheet(p);
    check(T('PO6 a click on Play on again goes back to the choices'), !!s && s.order[0] === 'playon' && s.order[1] === 'choices' && s.po.exp === 'false', J(s));
    await press(p, await ctr(p, `${SH}.querySelector('.po')`), 'mouse'); await sleep(300);
    const listUp = !!(await sheet(p))?.list;
    await p.keyboard.press('Escape'); await sleep(250);
    check(T('PO7 the keyboard closes the pop-up from the Play on list (Escape)'), listUp && !(await ev(p, `!!${HS}.state`)));
    await libSheet(p, 'mouse');
    await press(p, await ctr(p, `${SH}.querySelector('.po')`), 'mouse'); await sleep(300);
    const listUp2 = !!(await sheet(p))?.list;
    await press(p, await ctr(p, `${SH}.querySelector('.it.cancel')`), 'mouse'); await sleep(250);
    check(T('PO8 Cancel under the Play on list closes the pop-up'), listUp2 && !(await ev(p, `!!${HS}.state`)));
    await p.close();
  }
  // ---------------- the Play on row's height follows the HA theme, and never goes under the 48px touch target ----------------
  {
    const p = await open(eng, `&tab=browse&cfg=${ROWS}`);
    await wait(p, `!!__card.selectedTarget`);
    const poH = async (v) => { await ev(p, `(__card.style.setProperty('--ha-space-16', ${J(v)}), true)`); await libSheet(p, 'mouse'); await sleep(300);
      const r = await ev(p, `(() => { const s = ${SH}, po = s?.querySelector('.po'); if (!po) return null; return { h: po.getBoundingClientRect().height, s: parseFloat(getComputedStyle(s).getPropertyValue('--_hs-s')) || 1 }; })()`);
      await p.keyboard.press('Escape'); await sleep(300); return r; };
    const big = await poH('160px'), small = await poH('8px');
    check(T('PR1 the Play on row\'s height follows the theme\'s --ha-space-16 at the shared scale (no set pixel size), and with a small theme value stays at the 48px touch target'),
      !!big && Math.abs(big.h - Math.max(48, 160 * big.s)) <= 1.5 && big.h > 48.5 && !!small && small.h >= 48 - 0.5, J({ big, small }));
    await p.close();
  }
  // ---------------- a long Play on list: theme scrollbar, whole rows, no row cut ----------------
  {
    const p = await open(eng, `&tab=browse&cfg=${ROWS}`);
    await wait(p, `!!__card.selectedTarget`);
    await libSheet(p, 'touch');
    await press(p, await ctr(p, `${SH}.querySelector('.po')`), 'touch'); await sleep(400);
    const L = `${SH}?.querySelector('.its.list')`;
    // a mouse wheel over the list (Puppeteer takes an object, Playwright two numbers)
    const wheel = (dy) => (eng.name === 'WebKit' ? p.mouse.wheel(0, dy) : p.mouse.wheel({ deltaY: dy }));
    // rows inside the list's box: each is either wholly shown or wholly out of view (1 px slack)
    const look = () => ev(p, `(() => { const l = ${L}; if (!l) return null; const lr = l.getBoundingClientRect(), cs = getComputedStyle(l);
      const rows = [...l.querySelectorAll('.it')].map((b) => b.getBoundingClientRect());
      const shown = rows.filter((r) => r.bottom > lr.top + 1 && r.top < lr.bottom - 1);
      const cut = shown.filter((r) => r.top < lr.top - 1 || r.bottom > lr.bottom + 1).length;
      return { n: rows.length, shown: shown.length, cut, more: l.scrollHeight > l.clientHeight + 1, top: l.scrollTop, bar: cs.scrollbarWidth ?? '', snap: cs.scrollSnapType,
        minH: Math.min(...rows.map((r) => r.height)) }; })()`);
    const a = await look();
    const n = await ev(p, `__card.allowedTargets.length`);
    check(T('LS1 with 7 players the Play on list shows it has more: the rows that fit, then the theme\'s scrollbar and whole-row snapping (not a hidden scrollbar)'),
      !!a && n === 7 && a.n === 7 && a.more && a.shown < a.n && a.bar !== 'none' && /mandatory/.test(a.snap) && /y|block/.test(a.snap), J({ a, n }));
    check(T('LS2 no row of the Play on list is cut at the top or the bottom when it opens'), !!a && a.cut === 0 && a.shown >= 1, J(a));
    const r = await ctr(p, L);
    if (r) { await p.mouse.move(r.x, r.y); await wheel(40); }
    await sleep(900);
    const b = await look();
    check(T('LS3 after a small scroll the list rests on whole rows (no half row at the top or the bottom)'), !!b && b.top > 0 && b.cut === 0, J(b));
    if (r) await wheel(2000);
    await sleep(900);
    const c = await look();
    const s = await sheet(p);
    check(T('LS4 scrolled to the end, the last player shows whole; the pop-up keeps the shared maximum height, Cancel in view, rows at least 48px'),
      !!c && c.top > 0 && c.cut === 0 && !!s && s.cancelShown && s.minH >= 48 && c.minH >= 48 && s.maxH === (await ev(p, `getComputedStyle(${SH}).maxHeight`))
        && (await ev(p, `(() => { const l = ${L}; const last = [...l.querySelectorAll('.it')].at(-1).getBoundingClientRect(), lr = l.getBoundingClientRect(); return last.top >= lr.top - 1 && last.bottom <= lr.bottom + 1; })()`).catch(() => false)), J({ c, s }));
    await p.close();
  }
  // ---------------- a station tap opens the library item pop-up with Play on, the same as a hold ----------------
  {
    const BRR = `${SV}.querySelector('jb-browse').shadowRoot`;
    const acts = (p) => ev(p, `(() => { const s = ${SH}; if (!s) return null; return { po: !!s.querySelector('.po'), acts: [...s.querySelectorAll('.its .it')].map((b) => b.dataset.action),
      station: !!__card.shadowRoot.querySelector('jb-station')?.shadowRoot?.querySelector('.sheet') }; })()`);
    const tile = `${BRR}.querySelector('.grid.radio .tile, .list .row[data-type="radio"], .tile[data-type="radio"]')`;
    const lib = async (how) => {
      const p = await open(eng, `&tab=browse&lhome=0&radio=lib&stations=fake`);
      await wait(p, `!!__card.selectedTarget`); await sleep(200);
      await press(p, await ctr(p, `[...${SV}.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Radio')`), 'mouse');
      await wait(p, `!!${tile}`, 8000); await sleep(300);
      const r = await ctr(p, tile);
      if (r && how === 'hold') { await p.mouse.move(r.x, r.y); await p.mouse.down(); await sleep(650); await p.mouse.up(); } else await press(p, r, how);
      await sleep(500);
      const a = await acts(p), plays0 = await plays(p);
      await p.close(); return { ...a, plays: plays0 };
    };
    const held = await lib('hold');
    for (const how of ['touch', 'mouse']) {
      const t = await lib(how);
      check(T(`SP1 (${how}) a tap on a Library station opens the library item pop-up with Play on, the same choices as a hold, nothing plays`),
        !!t && !!held && t.po && held.po && J(t.acts) === J(held.acts) && !t.station && t.plays === 0, J({ t, held }));
    }
    const p = await open(eng, `&layout=separate&tab=search&radio=1&stations=fake`);
    await wait(p, `!!__card.selectedTarget`);
    await ev(p, `__card.shadowRoot.querySelector('jb-search').setQuery('mockingbird')`);
    const row = `[...${SV}.querySelectorAll('.row')].find((r) => r.dataset.group === 'radio')`;
    await wait(p, `!!${row}`, 6000); await ev(p, `${row}?.scrollIntoView({ block: 'center' })`); await sleep(300);
    await press(p, await ctr(p, `${row}?.querySelector('.rt')`), 'touch'); await sleep(500);
    const t = await acts(p);
    check(T('SP2 a tap on a Search station row opens the library item pop-up with Play on (Open, Play now), nothing plays, no station sheet yet'),
      !!t && t.po && J(t.acts) === J(['open', 'replace']) && !t.station && (await plays(p)) === 0, J(t));
    await press(p, await ctr(p, `${SH}?.querySelector('.it[data-action="open"]')`), 'mouse'); await sleep(500);
    const o = await acts(p);
    check(T('SP3 Open in that pop-up opens the station sheet'), !!t?.po && (await ev(p, `!!__card.shadowRoot.querySelector('jb-station')?.shadowRoot?.querySelector('.sheet')`)) && !o, J(o));
    await p.close();
  }
  {
    const p = await open(eng, '&tab=queue');
    const QV = `__card.shadowRoot.querySelector('jb-queue').shadowRoot`;
    await wait(p, `!!${QV}.querySelector('.qr .rt')`, 6000); await sleep(500);
    for (let i = 0; i < 3 && !(await ev(p, `!!${HS}.state`)); i++) {
      const r = await ctr(p, `[...${QV}.querySelectorAll('.qr .rt')][1]`);
      if (r) { await p.mouse.move(r.x, r.y); await p.mouse.down(); await sleep(750); await p.mouse.up(); await sleep(300); }
    }
    const s = await sheet(p);
    check(T('PO9 the Queue pop-up keeps the shared look with a readable title (at least HA\'s l and m text sizes), Cancel, no scrolling, no Play on row'), !!s && !s.po && s.cancel && s.noScroll && readable(s), J(s));
    await p.close();
  }
  // ---------------- the row of player pills in the header ----------------
  const TOP = `__card.shadowRoot.querySelector('.top')`;
  const row = (p) => ev(p, `(() => { const r = ${TOP}.querySelector('.pills'); if (!r) return null; const all = [...r.querySelectorAll('.pill')];
    const shown = all.filter((b) => getComputedStyle(b).display !== 'none');
    const app = __card.shadowRoot.querySelector('.app'), probe = document.createElement('i'); probe.style.color = 'var(--_active)'; app.appendChild(probe); const prim = getComputedStyle(probe).color; probe.remove();
    const sel = r.querySelector('.pill.sel');
    return { shown: shown.map((b) => b.classList.contains('pmore') ? 'More' : (b.classList.contains('sel') ? '*' : '') + (b.title || b.textContent.trim())),
      over: __card._pillsOver.map((id) => __card.allowedTargets.find((t) => t.id === id)?.name),
      tops: [...new Set(shown.map((b) => Math.round(b.getBoundingClientRect().top)))].length, minH: Math.min(...shown.map((b) => b.getBoundingClientRect().height)),
      minW: Math.min(...shown.map((b) => b.getBoundingClientRect().width)), topH: ${TOP}.getBoundingClientRect().height,
      selBg: sel ? getComputedStyle(sel).backgroundColor : null, prim, inside: shown.every((b) => b.getBoundingClientRect().right <= r.getBoundingClientRect().right + 1) }; })()`);
  const want = (p) => ev(p, `(() => { const s = __card.selectedTarget; return __card.allowedTargets.filter((t) => t.id === s || t.state === 'playing' || t.state === 'paused').map((t) => (t.id === s ? '*' : '') + t.name); })()`);
  const selName = (p) => ev(p, `__card.allowedTargets.find((t) => t.id === __card.selectedTarget)?.name`);
  const sel1 = (p) => ev(p, `({ tab: __card._tab, spk: !!__card.shadowRoot.querySelector('jb-speakers').open, sheet: !!${HS}.state })`);
  const crowd = (p) => ev(p, `(__ma.force('syncgroup_mock_outdoor', 'playing'), __ma.force('syncgroup_everywhere', 'paused'), true)`);
  for (const tab of ['now', 'browse', 'queue', 'speakers']) {
    const p = await open(eng, `&tab=${tab}`);
    await wait(p, `!!__card.selectedTarget && !!${TOP}.querySelector('.pills .pill.sel')`); await sleep(300);
    const r = await row(p), w = await want(p);
    check(T(`PL1 (${tab} tab) one row of pills replaces the single pill: the playing and paused players (on the row or under More), the selected one marked`),
      !!r && J([...r.shown.filter((x) => x !== 'More').map((x) => x.replace(/^\*\w+ on: (.*?) ·.*$/, '*$1')), ...r.over].sort()) === J([...w].sort())
        && (r.over.length ? r.shown.at(-1) === 'More' : !r.shown.includes('More')) && r.tops === 1 && !(await ev(p, `!!${TOP}.querySelector(':scope > .pill')`)), J({ r, w }));
    check(T(`PL2 (${tab} tab) the selected pill is in the theme's active color; every pill is a 48px touch target; the header keeps its height`),
      !!r && r.selBg === r.prim && r.minH >= 48 && r.minW >= 48 && r.topH <= 66 && r.inside, J(r));
    await p.close();
  }
  {
    const p = await open(eng, '&tab=now');
    await wait(p, `!!__card.selectedTarget`); await crowd(p);
    await wait(p, `__card.activeTargets.length === 7`); await sleep(400);
    let r = await row(p);
    const w = (await want(p)).map((x) => x.replace(/^\*/, ''));
    check(T('PL3 too many pills for one row: More appears, the row stays one line, the selected pill stays, and the rest are listed under More in order'),
      !!r && r.shown.at(-1) === 'More' && r.over.length > 0 && r.tops === 1 && r.inside && r.shown.some((x) => x.startsWith('*'))
        && J([...r.shown.slice(0, -1).map((x) => x.startsWith('*') ? (/^\*Playing on: (.*?) ·/.exec(x)?.[1] ?? x.slice(1)) : x), ...r.over].sort()) === J([...w].sort()), J({ r, w }));
    await press(p, await ctr(p, `${TOP}.querySelector('.pmore')`), 'touch'); await sleep(400);
    const s = await sheet(p);
    const rows = await ev(p, `[...${SH}?.querySelectorAll('.its .it') ?? []].map((b) => b.textContent.trim())`);
    check(T('PL4 More opens the shared pop-up (same look and maximum height): one row per player that did not fit, Cancel, no close X'),
      !!s && !!r && J(rows) === J(r.over) && s.cancel && s.closeX === 0 && readable(s) && s.minH >= 48 && s.maxH === (await ev(p, `getComputedStyle(${SH}).maxHeight`)), J({ s, rows, over: r?.over }));
    const pick = r?.over?.[0];
    const pr = await ctr(p, `[...${SH}.querySelectorAll('.its .it')].find((b) => b.textContent.trim() === ${J(pick)})`);
    await press(p, pr, 'touch'); await sleep(500);
    r = await row(p);
    check(T('PL5 picking a More row selects that player, closes More, and its pill shows on the row in the active color'),
      !!pick && (await selName(p)) === pick && !(await ev(p, `!!${HS}.state`)) && !!r && r.shown.some((x) => x.startsWith('*') && x.includes(pick)) && r.selBg === r.prim && r.tops === 1, J(r));
    await press(p, await ctr(p, `${TOP}.querySelector('.pmore')`), 'mouse'); await sleep(300);
    const moreUp = !!(await ev(p, `!!${HS}.state`));
    await p.keyboard.press('Escape'); await sleep(250);
    check(T('PL6 More closes with the keyboard (Escape) and the selection stays'), moreUp && !!pick && !(await ev(p, `!!${HS}.state`)) && (await selName(p)) === pick);
    await p.close();
  }
  {
    const p = await open(eng, '&tab=now');
    await wait(p, `!!__card.selectedTarget`); await sleep(300);
    const before = await selName(p);
    const other = await ctr(p, `${TOP}.querySelector('.pills .pill.other')`);
    const otherName = await ev(p, `${TOP}.querySelector('.pills .pill.other')?.title ?? null`);
    await press(p, other, 'touch'); await sleep(500);
    const ent = await ev(p, `__card._config.entity`);
    check(T('PL7 a tap on another pill selects that player (the card follows it) and stays on this tab'),
      !!otherName && (await selName(p)) === otherName && otherName !== before && ent === (await ev(p, `__card.allowedTargets.find((t) => t.name === ${J(otherName)})?.entity`)) && (await ev(p, `__card._tab`)) === 'now', J({ before, otherName, ent }));
    await ev(p, `(window.__sel = [], __card.addEventListener('jukebox-select-target', (e) => window.__sel.push(e.detail.id)), true)`);
    const selId = await ev(p, `__card.selectedTarget`);
    const sel = await ctr(p, `${TOP}.querySelector('.pills .pill.sel')`);
    await press(p, sel, 'mouse'); await sleep(300);
    const s1 = await sel1(p);
    await press(p, sel, 'touch'); await sleep(300);
    const s2 = await sel1(p);
    await press(p, await ctr(p, `__card.shadowRoot.querySelector('.tab[data-tab="speakers"]')`), 'touch'); await sleep(400);
    const bar = { tab: await ev(p, `__card._tab`), open: await ev(p, `!!__card.shadowRoot.querySelector('jb-speakers')?.open`) };
    check(T('PL8 a tap or click on the selected pill only selects it (jukebox-select-target with its id): nothing opens and the tab stays; Speakers / Zones is reached from the bottom bar'),
      !!sel && J(await ev(p, `window.__sel`)) === J([selId, selId]) && s1.tab === 'now' && s2.tab === 'now' && !s1.spk && !s2.spk && !s1.sheet && !s2.sheet && (await ev(p, `__card.selectedTarget`)) === selId
        && bar.tab === 'speakers' && bar.open, J({ s1, s2, bar, sel: await ev(p, `window.__sel`) }));
    // the bottom bar left Speakers / Zones open; go back to Now Playing for the next checks
    await ev(p, `__card.shadowRoot.querySelector('.tab[data-tab="now"]')?.click()`); await sleep(300);
    // the selected player stops: its pill stays; nothing playing: only the selected pill
    await ev(p, `(() => { for (const k of Object.keys(__ma.solo)) if (__ma.solo[k]) __ma.solo[k].state = 'idle'; for (const g of Object.keys(__ma.G)) __ma.force(g, 'idle'); return true; })()`);
    await wait(p, `__card.activeTargets.length === 0`, 6000); await sleep(400);
    const r = await row(p);
    check(T('PL9 with nothing playing, the row shows only the selected player\'s pill (a stopped selected player keeps its pill)'),
      !!r && !!otherName && r.shown.length === 1 && r.shown[0].startsWith('*') && r.shown[0].includes(otherName) && r.selBg === r.prim, J(r));
    await p.close();
  }
  // ---------------- group and single-speaker icons wherever a player is listed ----------------
  {
    // every listed player's icon (its svg path) by Music Assistant type: all groups one icon, all single speakers
    // another, and the two differ. Rows are [name, path d].
    const icons = (pg, rows) => ev(pg, `(() => { const ty = new Map(__card.allowedTargets.map((t) => [t.name, t.type]));
      const by = { group: new Set(), player: new Set() }, miss = [];
      for (const [n, d] of ${J(rows)}) { const k = ty.get(n); if (!k || !d) miss.push(n); else by[k].add(d); }
      return { group: by.group.size, player: by.player.size, differ: by.group.size === 1 && by.player.size === 1 && [...by.group][0] !== [...by.player][0], miss, n: ${rows.length} }; })()`);
    const ok = (r) => r.miss.length === 0 && r.n > 0 && r.differ;
    const d = (e) => `(${e})?.querySelector('svg path')?.getAttribute('d') ?? ''`;
    const p0 = await open(eng, '&tab=now');
    await wait(p0, `!!__card.selectedTarget`); await crowd(p0);
    await wait(p0, `__card.activeTargets.length === 7`); await sleep(400);
    const pillRows = await ev(p0, `[...${TOP}.querySelectorAll('.pills .pill:not(.pmore)')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => [b.title, ${d('b')}])`);
    await press(p0, await ctr(p0, `${TOP}.querySelector('.pmore')`), 'touch'); await sleep(400);
    const moreRows = await ev(p0, `[...(${SH}?.querySelectorAll('.its .it') ?? [])].map((b) => [b.textContent.trim(), ${d('b')}])`);
    const both = await icons(p0, [...pillRows, ...moreRows]);
    check(T('IC1 the header pills and the More list show a group icon for groups and a single-speaker icon for single speakers'), ok(both), J({ both, pillRows: pillRows.length, moreRows: moreRows.length }));
    await p0.close();
    const p = await open(eng, `&tab=browse&cfg=${ROWS}`);
    await wait(p, `!!__card.selectedTarget`);
    await libSheet(p, 'mouse');
    const sel = await ev(p, `(() => { const t = __card.allowedTargets.find((x) => x.id === __card.selectedTarget); return [t?.name, ${d(`${SH}?.querySelector('.po')`)}]; })()`);
    await press(p, await ctr(p, `${SH}.querySelector('.po')`), 'mouse'); await sleep(350);
    const listRows = await ev(p, `[...(${SH}?.querySelectorAll('.its.list button') ?? [])].map((b) => [b.textContent.trim(), ${d('b')}])`);
    const lr = await ev(p, `(() => { const ty = new Map(__card.allowedTargets.map((t) => [t.name, t.type])); return ${J(listRows)}.some(([n]) => ty.get(n) === 'group') && ${J(listRows)}.some(([n]) => ty.get(n) === 'player'); })()`);
    const all = await icons(p, [sel, ...listRows]);
    check(T('IC2 the Play on row and the Play on list show the same group and single-speaker icons (groups and single speakers both listed)'),
      lr && all.miss.length === 0 && all.differ, J({ all, sel, listRows: listRows.length }));
    const same = await ev(p, `(() => { const ty = new Map(__card.allowedTargets.map((t) => [t.name, t.type])); const a = {}, b = {};
      for (const [n, d] of ${J(pillRows.concat(moreRows))}) a[ty.get(n)] = d; for (const [n, d] of ${J([sel, ...listRows])}) b[ty.get(n)] = d;
      return !!a.group && a.group === b.group && !!a.player && a.player === b.player; })()`);
    check(T('IC3 one icon set everywhere: the pills, More, the Play on row and list use the same group icon and the same single-speaker icon'), same);
    await p.close();
  }
  {
    const p = await open(eng, '&tab=now');
    await wait(p, `!!__card.selectedTarget && !!${TOP}.querySelector('.pills .pill.sel')`);
    await ev(p, `(__card.style.setProperty('--primary-color', 'rgb(1, 2, 3)'), true)`); await sleep(200);
    const bg = await ev(p, `(() => { const e = ${TOP}.querySelector('.pills .pill.sel'); return e ? getComputedStyle(e).backgroundColor : null; })()`);
    check(T('PL10 the selected pill takes the theme\'s primary color (theme variables, nothing hard-coded)'), bg === 'rgb(1, 2, 3)', bg);
    await p.close();
  }
}

for (const make of [chromium, ...(webkit ? [wk] : [])]) {
  const eng = await make();
  try { await run(eng); } finally { await eng.close(); }
}
if (!webkit) console.log(`NOTE  WebKit skipped: Playwright not found in ${PW_DIR} (set PW_DIR)`);
console.log(`\n${total - failures}/${total} themes multi-player checks passed`);
process.exit(failures ? 1 : 0);
