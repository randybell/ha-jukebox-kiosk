// End-to-end checks for the jukebox-card Search tab against the mock hass (dev/index.html).
// Real pointer/mouse/touch input via Chrome DevTools Protocol (puppeteer-core + system Chrome).
// Usage: (starts its own dev server on a free port; JB_PORT / JB_URL override) node test/run.mjs
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const SHOTS = new URL('./shots/', import.meta.url).pathname;
mkdirSync(SHOTS + 'v032/', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
let failures = 0;
function check(name, ok, info = '') {
  results.push({ name, ok, info });
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'],
});

// Focus monitor injected before any page script: records every element that gains focus (deep, through shadow roots)
const FOCUS_MONITOR = () => {
  window.__focusLog = [];
  window.__focusViolations = [];
  const deepActive = () => { let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement; return a; };
  const isEditable = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  const sample = (why) => {
    const a = deepActive();
    const tag = a ? a.tagName : 'null';
    if (window.__focusLog[window.__focusLog.length - 1] !== tag) window.__focusLog.push(tag);
    if (isEditable(a)) window.__focusViolations.push({ why, tag, t: performance.now() });
  };
  document.addEventListener('focusin', () => sample('focusin'), true);
  setInterval(() => sample('poll'), 25);
  window.__deepActiveTag = () => { const a = deepActive(); return a ? a.tagName : 'null'; };
};

async function open(page, query = '', vp = { width: 1280, height: 800 }) {
  await page.setViewport({ deviceScaleFactor: 1, ...vp });
  await page.goto(`${BASE}?layout=separate&fresh=1${query.includes('tab=') ? '' : '&tab=search'}${query}`);
  await page.waitForFunction('window.__ready === true');
  await sleep(150);
}
const H = {
  sv: `__card.shadowRoot.querySelector('jb-search')`,
};
// rect of an element found by a JS expression returning an element
async function rectOf(page, expr) {
  return page.evaluate((expr) => {
    const el = eval(expr);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, hold: el.matches('.ra-b.hold') };
  }, expr);
}
// 0.7.10: search / artist Albums row buttons fire only after a 500 ms press-and-hold
async function holdAt(page, r, touch = false) {
  if (touch) { await page.touchscreen.touchStart(r.x, r.y); await sleep(650); await page.touchscreen.touchEnd(); }
  else { await page.mouse.move(r.x, r.y); await page.mouse.down(); await sleep(650); await page.mouse.up(); }
}
// first *visible* key with that id (digits exist twice: the wide num row and inline in narrow 123 mode)
const keyExpr = (id) => `[...${H.sv}.shadowRoot.querySelector('jb-keyboard').shadowRoot.querySelectorAll('[data-key="${id}"]')].find((k) => k.getBoundingClientRect().width > 0)`;
async function tapKey(page, id, holdMs = 30) {
  const r = await rectOf(page, keyExpr(id));
  if (!r || !r.w) throw new Error('key not visible: ' + id);
  await page.mouse.move(r.x, r.y);
  await page.mouse.down();
  await sleep(holdMs);
  await page.mouse.up();
}
const keyIdFor = (c) => (c === ' ' ? 'k-space' : `k-${c}`);
const state = (page) => page.evaluate((sv) => {
  const s = eval(sv);
  const res = s.shadowRoot.querySelector('.res');
  return {
    query: s.shadowRoot.querySelector('.q').dataset.query,
    shown: res.dataset.shownQuery,
    status: s.shadowRoot.querySelector('.qmeta').textContent.trim(),
    loading: s.shadowRoot.querySelector('.qmeta').dataset.loading === '1',
    rows: s.shadowRoot.querySelectorAll('.row, .ac, .al').length,
    menu: !!s.shadowRoot.querySelector('.menu'),
    sheet: !!s.shadowRoot.querySelector('.menu.sheet'),
    menuItems: [...s.shadowRoot.querySelectorAll('.menu .mi')].map((b) => b.dataset.action),
    stats: { ...s.engine.stats, slowMode: s.engine.slowMode },
    renders: window.__renders.map((r) => ({ q: r.query, seq: r.seq, cached: r.cached })),
    searchCalls: window.__calls.filter((c) => c.service === 'search').map((c) => ({ name: c.data.name, limit: c.data.limit, rr: c.returnResponse, ce: c.data.config_entry_id, mt: c.data.media_type })),
    playCalls: window.__calls.filter((c) => c.service === 'play_media').map((c) => ({ data: c.data, target: c.target })),
    focusViolations: window.__focusViolations.length,
    focusLog: window.__focusLog.slice(),
    editableCount: (function count(root) { let n = root.querySelectorAll('input,textarea,select,[contenteditable]').length; root.querySelectorAll('*').forEach((e) => { if (e.shadowRoot) n += count(e.shadowRoot); }); return n; })(document),
    recents: localStorage.getItem('jukebox-card:recents:v1'),
    recentsRow: !!__card.shadowRoot.querySelector('jb-search')?.shadowRoot.querySelector('.recents:not(:empty), .recents .chip'),
  };
}, H.sv);
const waitShown = (page, q, timeout = 4000) => page.waitForFunction((sv, q) => eval(sv).shadowRoot.querySelector('.res').dataset.shownQuery === q, { timeout }, H.sv, q);

const page = await browser.newPage();
await hermetic(page);
await page.evaluateOnNewDocument(FOCUS_MONITOR);
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

// ---------- 1. results update after every keystroke (on-screen keys) ----------
await open(page, '&latency=120');
const perKey = [];
let typed = '';
for (const c of 'MOCK') {
  await tapKey(page, keyIdFor(c));
  typed += c;
  const immediate = await state(page);
  await waitShown(page, typed);
  const s = await state(page);
  perKey.push({ typed, queryShownInBar: immediate.query, resultsFor: s.shown, items: s.rows, status: s.status });
}
let s = await state(page);
check('1a every keystroke fires a search (4 keys → 4 calls)', s.searchCalls.length === 4 && s.searchCalls.map((c) => c.name).join(',') === 'M,MO,MOC,MOCK', s.searchCalls.map((c) => c.name).join(','));
check('1b results re-render after every keystroke', perKey.every((p) => p.resultsFor === p.typed && p.items > 0), perKey.map((p) => `${p.typed}:${p.items}`).join(' '));
check('1c 1-character query uses limit 5, longer uses 8', s.searchCalls[0].limit === 5 && s.searchCalls.slice(1).every((c) => c.limit === 8), s.searchCalls.map((c) => c.limit).join(','));
check('1d search call shape: return_response + config_entry_id + media_type list', s.searchCalls.every((c) => c.rr && c.ce === '01MUSICASSISTANT0000000000' && Array.isArray(c.mt)), JSON.stringify(s.searchCalls[0]));
await tapKey(page, 'k-bksp');
await waitShown(page, 'MOC');
s = await state(page);
check('1e backspace re-renders from cache instantly (no new call)', s.searchCalls.length === 4 && s.renders.at(-1).cached === true && s.query === 'MOC', `calls=${s.searchCalls.length} last=${JSON.stringify(s.renders.at(-1))}`);
await tapKey(page, 'k-bksp', 900); // hold → clear
await sleep(100);
s = await state(page);
check('1f holding backspace clears the query', s.query === '' && s.shown === '', `query="${s.query}"`);
await tapKey(page, 'k-toggle-n'); await sleep(50);
await tapKey(page, 'k-1'); await tapKey(page, 'k-toggle-n'); await tapKey(page, 'k-A');
await sleep(80);
s = await state(page);
check('1g 123 toggle types digits then returns to letters', s.query === '1A', `query="${s.query}"`);
await tapKey(page, 'k-clear'); await sleep(50);

// ---------- 2. stale-drop: older (slower) replies never overwrite newer ones ----------
await open(page, '&latency=150&mode=inverse'); // M 750ms, MO 600, MOC 450, MOCK 300
for (const c of 'MOCK') { await tapKey(page, keyIdFor(c)); await sleep(40); }
const sawLoading = (await state(page)).loading;
await sleep(1200);
s = await state(page);
const seqs = s.renders.map((r) => r.seq);
check('2a out-of-order replies: final results are for the latest query', s.shown === 'MOCK', `renders=${s.renders.map((r) => r.q).join('→')}`);
check('2b rendered seq is strictly increasing (stale replies dropped)', seqs.every((v, i) => i === 0 || v > seqs[i - 1]) && s.stats.staleDropped >= 1, `seq=${seqs} staleDropped=${s.stats.staleDropped}`);
check('2c loading hairline shown while in flight, results kept (no blank flash)', sawLoading === true, `loading=${sawLoading}`);

// ---------- 3. adaptive in-flight limiting above 800 ms ----------
await open(page, '&latency=1000');
await tapKey(page, 'k-M');
await waitShown(page, 'M', 3000);
const before = (await state(page)).searchCalls.length;
for (const c of 'ADNE') { await tapKey(page, keyIdFor(c)); await sleep(70); }
await waitShown(page, 'MADNE', 5000);
s = await state(page);
const phase = s.searchCalls.slice(before).map((c) => c.name);
check('3a slow MA (>800ms): one in flight + latest pending only', phase.join(',') === 'MA,MADNE' && s.stats.coalesced >= 1, `calls after slow reply: ${phase.join(',')} coalesced=${s.stats.coalesced}`);
check('3b final results follow the last keystroke', s.shown === 'MADNE' && s.rows > 0, `shown=${s.shown} rows=${s.rows}`);

// ---------- 4. list rows: Play Next / Play Now / Remove + Start radio ----------
await open(page, '&latency=60');
for (const c of 'MOCK') await tapKey(page, keyIdFor(c));
await waitShown(page, 'MOCK');
await sleep(150);
const firstRow = `${H.sv}.shadowRoot.querySelector('.grp.tracks .row')`;
const trackUri = await page.evaluate((e) => eval(e).dataset.uri, firstRow);
const HSX = `__card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot`; // 0.7.10: the large press-and-hold sheet (card level)
const SVR = `${H.sv}.shadowRoot`;
const confirmOf = () => page.evaluate((r) => { const c = eval(r).querySelector('.confirm'); return c ? { kind: c.dataset.kind, text: c.textContent.replace(/\s+/g, ' ').trim(), role: c.getAttribute('role') } : null; }, SVR);
// bring a result into view (the results list scrolls under the black footer) before a real pointer tap
async function see(expr) { await page.evaluate((e) => eval(e)?.scrollIntoView({ block: 'center' }), expr); await sleep(120); }
async function clickEl0(expr) { await see(expr); const r = await rectOf(page, expr); if (!r || !r.w) throw new Error('not visible: ' + expr); if (r.hold) await holdAt(page, r); else await page.mouse.click(r.x, r.y); await sleep(150); }
// #85: rows have no inline buttons; a press-and-hold on a row opens its pop-up, and `act` is that pop-up's action
async function sheetAct(row, act) {
  await see(row); const r0 = await rectOf(page, `${row}.querySelector('.rt')`);
  await holdAt(page, r0); await sleep(250);
  await clickEl0(`${HSX}.querySelector('.it[data-action="${act}"]')`);
}
// layout: every result group is a list of rows; 4 distinct icons, 48 px targets, rows ≥ 56 px
const lay = await page.evaluate((r) => {
  const root = eval(r);
  const rows = [...root.querySelectorAll('.grp .row')];
  const tr = root.querySelector('.grp.tracks .row');
  return {
    groups: [...root.querySelectorAll('.grp')].map((g) => [g.classList[1], g.querySelectorAll('.list > .row').length]),
    tiles: root.querySelectorAll('.tile, .ac, .al, .hs').length,
    minRow: Math.min(...rows.map((x) => x.getBoundingClientRect().height)),
    icons: [...tr.querySelectorAll('.ra-b')].filter((b) => b.getBoundingClientRect().width).map((b) => ({ act: b.dataset.act, w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height, label: b.getAttribute('aria-label'), title: b.title, d: b.querySelector('path')?.getAttribute('d') })),
  };
}, SVR);
check('4a every result group renders as a list of rows (no tiles)', lay.tiles === 0 && lay.groups.length >= 3 && lay.groups.every(([, n]) => n > 0), JSON.stringify(lay.groups));
// #85: search rows carry no inline play or queue buttons; rows are still ≥ 56 px
check('4b track row: no inline play or queue buttons; rows ≥ 56 px', lay.icons.length === 0 && lay.minRow >= 56, `minRow=${lay.minRow} buttons=${lay.icons.length}`);
// row tap on a track: 0.7.13 (issue 78) it opens the same pop-up as a hold (it used to only highlight the row); nothing plays, no old menu
await see(firstRow);
let r = await rectOf(page, `${firstRow}.querySelector('.rt')`);
await page.mouse.click(r.x, r.y, { delay: 40 }); await sleep(250);
s = await state(page);
const sh4c = await page.evaluate((h) => !!eval(h).querySelector('.sh'), HSX);
check('4c tapping a track row opens the row pop-up (0.7.13, same as a hold): no play_media, no old menu', sh4c && s.playCalls.length === 0 && !s.menu, `sheet=${sh4c} plays=${s.playCalls.length} menu=${s.menu}`);
await page.keyboard.press('Escape'); await sleep(150);
// long-press does not play either
r = await rectOf(page, `${firstRow}.querySelector('.rt')`);
await page.mouse.move(r.x, r.y); await page.mouse.down(); await sleep(650); await page.mouse.up(); await sleep(80);
s = await state(page);
const sh4 = await page.evaluate((h) => !!eval(h).querySelector('.sh'), HSX);
check('4d long-press on a row does not play; (0.7.10) it opens the large row sheet', s.playCalls.length === 0 && sh4, `sheet=${sh4}`);
await page.keyboard.press('Escape'); await sleep(120);
await sheetAct(firstRow, 'add');
s = await state(page);
check('4e Add to queue adds at the end (enqueue add) right away; there is no Remove in search results', s.playCalls.length === 1 && s.playCalls[0].data.enqueue === 'add' && !(await page.evaluate((e) => !!eval(e).querySelector('.ra-b[data-act="remove"]'), firstRow)), JSON.stringify(s.playCalls.map((c) => c.data)));
await sheetAct(firstRow, 'replace');
let cf = await confirmOf();
s = await state(page);
check('4f Replace queue opens a confirmation and sends nothing yet', cf?.kind === 'replace' && cf.role === 'alertdialog' && /Replace the current queue\?/.test(cf.text) && /clears what's playing for everyone/.test(cf.text) && s.playCalls.length === 1, JSON.stringify(cf));
await page.screenshot({ path: SHOTS + 'v032/replace-confirm-1280x800.png' });
await clickEl0(`${SVR}.querySelector('.confirm [data-action="cancel"]')`);
s = await state(page);
check('4g Cancel closes the confirmation and sends nothing', !(await confirmOf()) && s.playCalls.length === 1, `plays=${s.playCalls.length}`);
await sheetAct(firstRow, 'replace');
await clickEl0(`${SVR}.querySelector('.confirm [data-action="confirm"]')`);
s = await state(page);
check('4h Replace → confirm sends enqueue replace', s.playCalls.length === 2 && s.playCalls[1].data.enqueue === 'replace' && !s.playCalls[1].data.radio_mode, JSON.stringify(s.playCalls[1]?.data));
await sheetAct(firstRow, 'radio');
cf = await confirmOf();
const beforeRadio = (await state(page)).playCalls.length;
check('4i Start radio opens a radio-worded confirmation, nothing sent yet', cf?.kind === 'radio' && /Start radio from/.test(cf.text) && /replaces the current queue for everyone/.test(cf.text) && beforeRadio === 2, JSON.stringify(cf));
await clickEl0(`${SVR}.querySelector('.confirm [data-action="cancel"]')`);
check('4j Start radio → Cancel sends nothing', (await state(page)).playCalls.length === 2);
await sheetAct(firstRow, 'radio');
await page.keyboard.press('Escape'); await sleep(80);
check('4k Escape closes the confirmation without sending', !(await confirmOf()) && (await state(page)).playCalls.length === 2 && (await state(page)).query === 'MOCK');
await sheetAct(firstRow, 'radio');
await clickEl0(`${SVR}.querySelector('.confirm [data-action="confirm"]')`);
s = await state(page);
// tap an artist row → detail view, never play_media
const artistRow = `${H.sv}.shadowRoot.querySelector('.grp.artists .row')`;
const artistUri = await page.evaluate((e) => eval(e).dataset.uri, artistRow);
const before4 = (await state(page)).playCalls.length;
await see(artistRow);
r = await rectOf(page, `${artistRow}.querySelector('.rt')`);
await page.mouse.click(r.x, r.y, { delay: 40 }); await sleep(400);
const DET = `${H.sv}.shadowRoot.querySelector('jb-detail')`;
const det4 = await page.evaluate((d) => { const el = eval(d); const x = el?.shadowRoot.querySelector('.detail'); return x ? { uri: x.dataset.uri, type: x.dataset.type, rows: x.querySelectorAll('.list.tracks .row').length } : null; }, DET);
check('4l Search: tap artist does not call play_media', (await state(page)).playCalls.length === before4, `plays ${before4} → ${(await state(page)).playCalls.length}`);
check('4m Search: tap artist opens its detail (top tracks)', det4 && det4.uri === artistUri && det4.type === 'artist' && det4.rows > 0, JSON.stringify(det4));
check('4m2 Search artist detail: track rows carry no inline play or queue buttons', await page.evaluate((d) => {
  const rows = [...eval(d).shadowRoot.querySelectorAll('.list.tracks .row')];
  return rows.length > 0 && rows.every((r) => r.querySelectorAll('.ra-b').length === 0);
}, DET));
await clickEl0(`${DET}.shadowRoot.querySelector('[data-action="back"]')`);
check('4n Back returns to the results', !(await page.evaluate((d) => !!eval(d), DET)) && (await state(page)).rows > 0);
// 0.7.9 #35: an artist search result has no Remove (Add to queue / Play Next / Play Now / Start radio)
const artistNoRemove = !(await page.evaluate((e) => !!eval(e)?.querySelector('.ra-b[data-act="remove"]'), artistRow));
s = await state(page);
const T = { entity_id: 'media_player.test_group' };
const expect = [
  { media_id: trackUri, media_type: 'track', enqueue: 'add' },
  { media_id: trackUri, media_type: 'track', enqueue: 'replace' },
  { media_id: trackUri, media_type: 'track', enqueue: 'replace', radio_mode: true },
];
const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
check('4o Add to queue / Play Now / radio payloads; no Remove on an artist result', artistNoRemove && s.playCalls.length === 3 && s.playCalls.every((c, i) => same(c.data, expect[i]) && same(c.target, T)) && !(await page.evaluate((d) => !!eval(d), DET)),
  '\n      ' + s.playCalls.map((c) => `music_assistant.play_media ${JSON.stringify(c.data)} target=${JSON.stringify(c.target)}`).join('\n      '));
check('4p (0.7.9 #57) no Recent searches: nothing saved after playing, no row', s.recents === null && !s.recentsRow, JSON.stringify({ stored: s.recents, row: s.recentsRow }));
writeFileSync(SHOTS + 'play-media-log.json', JSON.stringify(s.playCalls, null, 2));

// ---------- 5. hardware keyboard ----------
await page.keyboard.press('Escape'); await sleep(50);
await page.keyboard.type('eag', { delay: 60 });
await waitShown(page, 'EAG');
s = await state(page);
check('5a hardware letters append (uppercased) and search', s.query === 'EAG' && s.searchCalls.at(-1).name === 'EAG');
await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
const plays5 = (await state(page)).playCalls.length;
await page.keyboard.press('Enter'); await sleep(300);
s = await state(page);
const enterDet = await page.evaluate((d) => eval(d)?.shadowRoot.querySelector('.detail')?.dataset.type ?? null, `${H.sv}.shadowRoot.querySelector('jb-detail')`);
check('5b Ctrl shortcuts ignored; Enter opens the top result (no playback)', s.query === 'EAG' && s.playCalls.length === plays5 && enterDet === 'artist', `detail=${enterDet} plays=${s.playCalls.length - plays5}`);
await page.keyboard.press('Escape'); await sleep(150);
check('5e Escape in a detail goes back to the results (query kept)', (await state(page)).query === 'EAG' && !(await page.evaluate((d) => !!eval(d), `${H.sv}.shadowRoot.querySelector('jb-detail')`)));
await page.keyboard.press('Backspace'); await sleep(40);
check('5c hardware Backspace', (await state(page)).query === 'EA');
await page.keyboard.press('Escape'); await sleep(40);
check('5d hardware Escape clears', (await state(page)).query === '');

// ---------- 6. focus: never an input/textarea ----------
s = await state(page);
check('6a no input/textarea/contenteditable anywhere in the card', s.editableCount === 0, `editable=${s.editableCount}`);
check('6b document.activeElement was never an input/textarea (sampled every 25ms + focusin)', s.focusViolations === 0, `focus history: ${s.focusLog.join(' → ')}`);

// ---------- 7. touch at 1024x600: rows have no inline buttons, the title truncates, confirm works by touch ----------
await open(page, '&latency=60&recents=1', { width: 1024, height: 600, hasTouch: true, isMobile: true });
for (const c of 'MOCK') {
  const kr = await rectOf(page, keyExpr(keyIdFor(c)));
  await page.touchscreen.tap(kr.x, kr.y); await sleep(30);
}
await waitShown(page, 'MOCK');
await sleep(150);
await page.screenshot({ path: SHOTS + 'search-1024x600.png' });
await page.evaluate((sv) => { const row = eval(sv).shadowRoot.querySelector('.grp.tracks .row .rt b'); row.textContent = 'An exceptionally long touchscreen song title that must remain ellipsized beside the queue actions'; }, H.sv);
const ph = await page.evaluate((r) => {
  const root = eval(r);
  // 0.9.0: genre rows (Genres is a search filter again) have no row buttons, like the Library's genre rows
  return [...root.querySelectorAll('.grp:not(.genres) .row')].map((row) => {
    const rr = row.getBoundingClientRect();
    const t = row.querySelector('.rt b');
    return { h: rr.height, n: row.querySelectorAll('.ra-b').length, right: rr.right, vw: innerWidth, trunc: t.scrollWidth > t.clientWidth, tw: t.clientWidth };
  });
}, `${H.sv}.shadowRoot`);
check('7a 1024x600: every row has no inline buttons, stays inside the screen and is ≥ 56 px tall', ph.length > 0 && ph.every((x) => x.n === 0 && x.right <= x.vw && x.h >= 56), JSON.stringify(ph.slice(0, 3)));
check('7b 1024x600: long titles truncate', ph.some((x) => x.trunc) && ph.every((x) => x.tw > 60), ph.map((x) => x.tw).join(','));
await page.evaluate((e) => eval(e).scrollIntoView({ block: 'center' }), `${H.sv}.shadowRoot.querySelector('.grp.tracks .row')`); await sleep(150);
r = await rectOf(page, `${H.sv}.shadowRoot.querySelector('.grp.tracks .row .rt')`);
await holdAt(page, r, true); await sleep(250); // a touch hold opens the row's pop-up; its Play now asks first
r = await rectOf(page, `${HSX}.querySelector('.it[data-action="replace"]')`);
await page.touchscreen.tap(r.x, r.y); await sleep(250);
await page.screenshot({ path: SHOTS + 'replace-confirm-1024x600.png' });
s = await state(page);
const cf7 = await page.evaluate((r) => eval(r).querySelector('.confirm')?.dataset.kind, `${H.sv}.shadowRoot`);
r = await rectOf(page, `${H.sv}.shadowRoot.querySelector('.confirm [data-action="cancel"]')`);
check('7c touch: Replace shows the confirmation with ≥ 44 px buttons, nothing sent', cf7 === 'replace' && s.playCalls.length === 0 && r.h >= 44, `kind=${cf7} plays=${s.playCalls.length} h=${r.h}`);
await page.touchscreen.tap(r.x, r.y); await sleep(150);
s = await state(page);
check('7d touch input never focused an editable element; Cancel sent nothing', s.focusViolations === 0 && s.editableCount === 0 && s.playCalls.length === 0);
// ---------- 8. screenshots ----------
for (const [w, h] of [[1280, 800], [820, 1180]]) {
  await open(page, '&latency=60&recents=1', { width: w, height: h });
  for (const c of 'MOCK') await tapKey(page, keyIdFor(c));
  await waitShown(page, 'MOCK'); await sleep(250);
  await page.screenshot({ path: SHOTS + `search-${w}x${h}.png` });
}
await open(page, '&latency=60&recents=1', { width: 820, height: 1180 });
await page.screenshot({ path: SHOTS + 'empty-820x1180.png' });
r = await rectOf(page, `__card.shadowRoot.querySelector('[data-tab="now"]')`);
await page.mouse.click(r.x, r.y); await sleep(300);
await page.screenshot({ path: SHOTS + 'now-820x1180.png' });

// =================== Milestone 2: Now Playing / Queue / Browse / Screensaver ===================
const NP = `__card.shadowRoot.querySelector('jb-now').shadowRoot`;
const QV = `__card.shadowRoot.querySelector('jb-queue').shadowRoot`;
const BV = `__card.shadowRoot.querySelector('jb-browse').shadowRoot`;
const calls = (page, since = 0) => page.evaluate((n) => window.__calls.slice(n).map((c) => ({ d: c.domain, s: c.service, data: c.data, target: c.target, rr: c.returnResponse })), since);
const ncalls = (page) => page.evaluate(() => window.__calls.length);
const passive = new Set(['search', 'get_library', 'get_queue', 'get_queue_items']);
const actions = (cs) => cs.filter((c) => !passive.has(c.s));
async function clickEl(page, expr) { const r = await rectOf(page, expr); if (!r || !r.w) throw new Error('not visible: ' + expr); if (r.hold) await holdAt(page, r); else await page.mouse.click(r.x, r.y); await sleep(120); }
const EV = 'media_player.test_group';
const tgt = (c) => [c.target?.entity_id].flat().join(',');
// the Jukebox Kiosk WebSocket log (window.__ws): every message the card sent, oldest first
const nws = (page) => page.evaluate(() => window.__ws.length);
const wsSince = (page, n = 0) => page.evaluate((k) => structuredClone(window.__ws.slice(k)), n);

// ---------- 9. transport payloads ----------
await open(page, '&latency=20&tab=now');
let n0 = await ncalls(page);
await clickEl(page, `${NP}.querySelector('.tb.pp')`);           // playing → pause
await sleep(250);
await clickEl(page, `${NP}.querySelector('.tb.pp')`);           // (optimistic paused) → play
await clickEl(page, `${NP}.querySelector('.tb.pr')`);
await clickEl(page, `${NP}.querySelector('.tb.nx')`);
await clickEl(page, `${NP}.querySelector('.tb.sh')`);
for (let i = 0; i < 2; i++) { await clickEl(page, `${NP}.querySelector('.tb.rp')`); await sleep(150); }
let cs = actions(await calls(page, n0));
// play on the paused Test Group (a Music Assistant sync group) resumes the group's own queue
const tp = cs.map((c) => c.s === 'send_command' ? `${c.data.command}:${c.data.data?.queue_id}` : `${c.s}${c.data.shuffle !== undefined ? ':' + c.data.shuffle : ''}${c.data.repeat ? ':' + c.data.repeat : ''}`);
check('9a transport: pause, play (paused Test Group: player_queues/resume on its own queue), prev, next, shuffle_set, repeat_set off→all→off (no repeat-one step)', tp.join(',') === 'media_pause,player_queues/resume:syncgroup_test_group,media_previous_track,media_next_track,shuffle_set:true,repeat_set:all,repeat_set:off', tp.join(','));
check('9b every transport call targets media_player.test_group only (the resume names its queue, syncgroup_test_group)', cs.every((c) => c.s === 'send_command' ? c.data.data?.queue_id === 'syncgroup_test_group' : tgt(c) === EV), [...new Set(cs.map((c) => c.s === 'send_command' ? c.data.data?.queue_id : tgt(c)))].join(' | '));
s = await page.evaluate((np) => { const r = eval(np); return { sh: r.querySelector('.tb.sh').classList.contains('on'), dot: !!r.querySelector('.tb.sh .dot'), rp: r.querySelector('.tb.rp').classList.contains('on') }; }, NP);
check('9c shuffle on shows white + dot; repeat off is inactive', s.sh && s.dot && !s.rp, JSON.stringify(s));
// ---------- 9r. #139 repeat follows Music Assistant: off → all → one, a player on 'one' is shown as one ----------
{
  const REPEAT_D = 'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z';
  const REPEAT_ONE_D = 'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4zm-4-2V9h-1l-2 1v1h1.5v4H13z';
  const rpBtn = (pg) => pg.evaluate((np) => { const b = eval(np).querySelector('.tb.rp'), h = eval(np).querySelector('.tb.sh'); return { on: b.classList.contains('on'), pressed: b.getAttribute('aria-pressed'), label: b.getAttribute('aria-label'), title: b.title, d: b.querySelector('path')?.getAttribute('d'), sh: h.getAttribute('aria-label') }; }, NP);
  const reps = (cs) => cs.filter((c) => c.s === 'repeat_set');
  const pg = await browser.newPage();
  pg.on('pageerror', (e) => pageErrors.push(e.message));
  await hermetic(pg);
  await open(pg, '&latency=20&tab=now&repeat=one');
  let b = await rpBtn(pg);
  check('9r1 player on repeat one is shown as Repeat single track (on, repeat-one icon); shuffle labelled "Shuffle queue"',
    b.on && b.pressed === 'true' && b.label === 'Repeat single track' && b.title === 'Repeat single track' && b.d === REPEAT_ONE_D && b.sh === 'Shuffle queue', JSON.stringify(b));
  let r = reps(await calls(pg));
  await sleep(2000);
  r = reps(await calls(pg));
  check('9r2 a player on one is left as one: nothing is sent', r.length === 0, JSON.stringify(r));
  check('9r3 the player stays on one, still shown as on', (await pg.evaluate(() => window.__hass.states['media_player.test_group'].attributes.repeat)) === 'one' && (await rpBtn(pg)).on);
  let n1 = await ncalls(pg);
  await clickEl(pg, `${NP}.querySelector('.tb.rp')`); await sleep(150);
  await clickEl(pg, `${NP}.querySelector('.tb.rp')`); await sleep(150);
  check('9r4 taps from one cycle off → all', reps(await calls(pg, n1)).map((c) => c.data.repeat).join() === 'off,all');

  // MA keeps reporting one and many state updates arrive: still nothing sent
  await open(pg, '&latency=20&tab=now&repeat=one&stickyrepeat=1');
  for (let i = 0; i < 25; i++) { await pg.evaluate((i) => window.__setAttrs('media_player.test_group', { repeat: 'one', media_position: 10 + i, media_position_updated_at: new Date().toISOString() }), i); await sleep(120); }
  await pg.evaluate(() => window.__setAttrs('media_player.test_group', { repeat: 'all' })); await sleep(50);
  await pg.evaluate(() => window.__setAttrs('media_player.test_group', { repeat: 'one' })); await sleep(500);
  r = reps(await calls(pg));
  check('9r5 player stuck on one (25 updates, then all→one again) → nothing sent', r.length === 0, JSON.stringify(r.map((c) => c.data)));
  b = await rpBtn(pg);
  check('9r6 a stuck one is drawn as Repeat single track', b.on && b.label === 'Repeat single track' && b.d === REPEAT_ONE_D);

  // an old coerce_repeat_one: false in the config is ignored; one is still shown as one, a tap turns it off
  await open(pg, `&latency=20&tab=now&repeat=one&cfg=${encodeURIComponent(JSON.stringify({ coerce_repeat_one: false }))}`);
  await sleep(500);
  b = await rpBtn(pg);
  check('9r7 old coerce_repeat_one: false is ignored: nothing sent, shown as Repeat single track', reps(await calls(pg)).length === 0 && b.on && b.label === 'Repeat single track', JSON.stringify(b));
  await clickEl(pg, `${NP}.querySelector('.tb.rp')`); await sleep(150);
  check('9r8 a tap from one sends repeat_set off', reps(await calls(pg)).map((c) => c.data.repeat).join() === 'off');

  // queue-level only: shuffle / repeat go to the active target, never to member speakers; members on 'one' are not rewritten
  await open(pg, '&latency=20&tab=now&spk=dyn&admin=1&target=media_player.indoor');
  const active = await pg.evaluate(() => __card._config.entity);
  n1 = await ncalls(pg);
  await clickEl(pg, `${NP}.querySelector('.tb.sh')`); await sleep(150);
  await clickEl(pg, `${NP}.querySelector('.tb.rp')`); await sleep(150);
  await pg.evaluate(() => { for (const id of ['media_player.living_room', 'media_player.kitchen', 'media_player.garage', 'media_player.test_group']) window.__setAttrs(id, { repeat: 'one' }); });
  await sleep(300);
  await pg.evaluate(() => window.__setAttrs('media_player.indoor', { repeat: 'one' }));
  await sleep(500);
  cs = (await calls(pg, n1)).filter((c) => c.s === 'repeat_set' || c.s === 'shuffle_set');
  check('9r9 dynamic target Indoor: shuffle_set and repeat_set target only the active queue player (never members or other groups); a member on one is not rewritten',
    active === 'media_player.indoor' && cs.length === 2 && cs.every((c) => tgt(c) === 'media_player.indoor') && cs.map((c) => `${c.s}:${c.data.shuffle ?? c.data.repeat}`).join() === 'shuffle_set:true,repeat_set:all',
    `${active} ${JSON.stringify(cs.map((c) => [c.s, c.data, tgt(c)]))}`);
  await pg.close();
}
// seek: click at 50% of the seek bar
n0 = await ncalls(page);
r = await rectOf(page, `${NP}.querySelector('.ps')`);
await page.mouse.click(r.x - r.w / 2 + r.w * 0.5, r.y); await sleep(200);
cs = actions(await calls(page, n0));
const dur = await page.evaluate(() => __hass.states['media_player.test_group'].attributes.media_duration);
check('9d seek bar → media_seek at ~50% of duration', cs.length === 1 && cs[0].s === 'media_seek' && Math.abs(cs[0].data.seek_position - dur / 2) <= dur * 0.03 && tgt(cs[0]) === EV, JSON.stringify(cs.map((c) => c.data)));
// favorite with nothing set: the mock's current song (So What) starts as a favorite → first tap unfavorites, second favorites
{
  const pg = await browser.newPage(); await hermetic(pg);
  await open(pg, '&latency=20&tab=now&kcaps=' + encodeURIComponent('{"library_write":true}'));
  const w0 = await pg.evaluate(() => window.__ws.length), c0 = await ncalls(pg);
  await clickEl(pg, `${NP}.querySelector('.tb.fv')`); await sleep(400);
  await clickEl(pg, `${NP}.querySelector('.tb.fv')`); await sleep(300);
  const ws = await pg.evaluate((n) => window.__ws.slice(n).filter((m) => /favorite/.test(m.type)).map((m) => [m.type, m.entity_id]), w0);
  const cs = actions(await calls(pg, c0));
  check('9e heart (Jukebox Kiosk, no favorite button set): unfavorite_current, then favorite_current, both on the player; no button press',
    JSON.stringify(ws) === JSON.stringify([['unfavorite_current', EV], ['favorite_current', EV]]) && !cs.some((c) => c.d === 'button'), JSON.stringify({ ws, cs }));
  await pg.close();
}
{
  // core Music Assistant only: the player's own Music Assistant favorite button, found on its device
  const pg = await browser.newPage(); await hermetic(pg);
  await open(pg, '&latency=20&tab=now&kiosk=0');
  // the playing song is not a favorite yet (core Music Assistant can add, not remove)
  await pg.evaluate(() => { const Q = window.__queues['media_player.test_group']; Q.items[Q.index]._t.favorite = false; window.__setAttrs('media_player.test_group', {}); return __card.queue.refresh?.(); });
  await sleep(900);
  const c0 = await ncalls(pg);
  const vis = await pg.evaluate((np) => !!eval(np).querySelector('.tb.fv'), NP);
  if (vis) { await clickEl(pg, `${NP}.querySelector('.tb.fv')`); await sleep(300); }
  const cs = actions(await calls(pg, c0));
  check('9f heart (core Music Assistant only, nothing set): shown, and a tap presses the player\'s own favorite button (found on its device)',
    vis && cs.some((c) => c.d === 'button' && c.s === 'press' && tgt(c) === 'button.test_group_favorite_current_song'), JSON.stringify({ vis, cs, dbg: await pg.evaluate((np) => ({ fav: eval(np).getRootNode().host?.isFav?.(), h: eval(np).querySelector('.tb.fv')?.outerHTML.slice(0,200), cur: __card.queue.currentItem?.favorite, st: __card.shadowRoot.textContent.match(/(Can.t|Added|Removed)[^\n]{0,60}/)?.[0] }), NP) }));
  await pg.close();
}

// ---------- 10. volume: room slider + mute (Speakers / Zones tab; Now Playing has only Master Volume) ----------
n0 = await ncalls(page);
const SR = `__card.shadowRoot.querySelector('jb-speakers').shadowRoot`;
const row = (id) => `${SR}.querySelector('.vr[data-room="${id}"], .vr[data-main="${id}"]')`;
await clickEl(page, `__card.shadowRoot.querySelector('.tab[data-tab="speakers"]')`); // bottom bar; a pill tap only selects
await page.waitForFunction(`${SR}.querySelector('.vr[data-room], .vr[data-main]')`, { timeout: 4000 });
r = await rectOf(page, `${row('media_player.kitchen')}.querySelector('.vs')`);
const x0 = r.x - r.w / 2;
await page.mouse.move(x0 + r.w * 0.62, r.y); await page.mouse.down();
const steps = 30; const t0 = Date.now();
for (let i = 1; i <= steps; i++) { await page.mouse.move(x0 + r.w * (0.62 - 0.42 * i / steps), r.y); await sleep(25); }
const dragMs = Date.now() - t0;
const labelMid = await page.evaluate((e) => eval(e).querySelector('.vv').dataset.v, row('media_player.kitchen'));
await page.mouse.up(); await sleep(400);
cs = actions(await calls(page, n0));
const vols = cs.filter((c) => c.s === 'volume_set');
check('10a room slider calls volume_set on media_player.kitchen only', vols.length > 0 && vols.every((c) => tgt(c) === 'media_player.kitchen') && cs.every((c) => c.s === 'volume_set'), [...new Set(cs.map((c) => `${c.s}→${tgt(c)}`))].join(' | '));
check('10b throttled while dragging (≤ 1 call / 200 ms + final)', vols.length >= 2 && vols.length <= Math.ceil(dragMs / 200) + 2, `${vols.length} calls over ${dragMs} ms`);
const lastV = vols.at(-1)?.data.volume_level;
check('10c final value sent on release (~0.20)', Math.abs(lastV - 0.20) < 0.03, `last=${lastV}`);
const st10 = await page.evaluate(() => ({ k: __hass.states['media_player.kitchen'].attributes.volume_level, lr: __hass.states['media_player.living_room'].attributes.volume_level, g: __hass.states['media_player.garage'].attributes.volume_level, ev: __hass.states['media_player.test_group'].attributes.volume_level }));
check('10d other rooms + Test Group untouched; optimistic label followed the drag', st10.lr === 0.45 && st10.g === 0.30 && st10.ev === 0.55 && Number(labelMid) < 62, `${JSON.stringify(st10)} label-mid=${labelMid}`);
n0 = await ncalls(page);
await clickEl(page, `${row('media_player.garage')}.querySelector('.vm')`);
cs = actions(await calls(page, n0));
s = await page.evaluate((e) => eval(e).className, row('media_player.garage'));
check('10e tapping room icon → volume_mute(true) on media_player.garage only, row shows muted', cs.length === 1 && cs[0].s === 'volume_mute' && cs[0].data.is_volume_muted === true && tgt(cs[0]) === 'media_player.garage' && / muted /.test(s + ' '), `${JSON.stringify(cs)} class=${s}`);
n0 = await ncalls(page);
r = await rectOf(page, `${row(EV)}.querySelector('.vs')`);
/* #63: a drag, a tap no longer sets it */ await page.mouse.move(r.x - r.w / 2 + r.w * 0.8 - 30, r.y); await page.mouse.down(); await page.mouse.move(r.x - r.w / 2 + r.w * 0.8, r.y, { steps: 4 }); await page.mouse.up(); await sleep(300);
cs = actions(await calls(page, n0));
check('10f Test Group slider → volume_set on test_group', cs.length >= 1 && cs.every((c) => c.s === 'volume_set' && tgt(c) === EV) && Math.abs(cs.at(-1).data.volume_level - 0.8) < 0.03, JSON.stringify(cs.map((c) => [tgt(c), c.data.volume_level])));
check('10g no join/unjoin calls ever', !(await calls(page)).some((c) => /join/.test(c.s)));

// ---------- 11. queue ----------
await open(page, '&latency=20&tab=queue');
await page.waitForFunction((q) => eval(q).querySelectorAll('.qr.next').length > 3, {}, QV);
s = await page.evaluate((q) => { const r = eval(q); return { now: r.querySelector('.qr.now b')?.textContent, next: [...r.querySelectorAll('.qr.next')].map((e) => e.dataset.id), nextT: r.querySelector('.qr.next b')?.textContent }; }, QV);
const gq = (await wsSince(page)).find((m) => m.type === 'queue_items');
check('11a jukebox_kiosk/queue_items {entity_id: test_group}; now playing highlighted', gq && gq.entity_id === EV && s.now === 'So What' && s.nextT === 'Teardrop', `${JSON.stringify(gq)} now=${s.now} next=${s.nextT}`);
const [id1, id2, id3] = s.next;
const qcall = async (fn) => { const n = await ncalls(page); await fn(); await sleep(250); return actions(await calls(page, n)); };
// queue edits: the MA player_queues/* commands the card sent through jukebox_kiosk/ma
const qwcall = async (fn) => { const n = await nws(page); await fn(); await sleep(250); return (await wsSince(page, n)).filter((m) => m.type === 'ma' && /^player_queues\/(move_item|delete_item|play_index)$/.test(m.command)); };
const qrow = (id) => `${QV}.querySelector('.qr[data-id="${id}"]')`;
const QHS = `__card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot`;
async function qsheet(id, action) {
  await clickEl(page, `${qrow(id)}.querySelector('.rt')`); await sleep(200);
  await clickEl(page, `${QHS}.querySelector('.it[data-action="${action}"]')`);
}
let a1 = await qwcall(() => qsheet(id2, 'up'));
let a2 = await qwcall(() => qsheet(id2, 'down'));
let a3 = await qwcall(() => qsheet(id3, 'next'));
let a4 = await qwcall(() => qsheet(id3, 'remove'));
const qs = (a) => a.map((m) => `${m.command} ${JSON.stringify(m.args)}`).join(',');
const QID = await page.evaluate(() => window.__hass.states['media_player.test_group'].attributes.active_queue);
const mv11 = (a, id, shift) => a.length === 1 && a[0].command === 'player_queues/move_item' && a[0].args.queue_id === QID && a[0].args.queue_item_id === id && a[0].args.pos_shift === shift;
const rm11 = (a, id) => a.length === 1 && a[0].command === 'player_queues/delete_item' && a[0].args.queue_id === QID && a[0].args.item_id_or_index === id;
check('11b up / down / next / remove → move_item pos_shift -1 / +1 / next, delete_item, on the player\'s queue', mv11(a1, id2, -1) && mv11(a2, id2, 1)
  && a3.length === 1 && a3[0].command === 'player_queues/move_item' && a3[0].args.queue_item_id === id3 && rm11(a4, id3), [qs(a1), qs(a2), qs(a3), qs(a4)].join(' | '));
s = await page.evaluate((q) => [...eval(q).querySelectorAll('.qr.next')].map((e) => e.dataset.id), QV);
check('11c queue list reflects the moves (removed item gone)', !s.includes(id3) && s.length === 12, `${s.length} rows`);
await open(page, '&latency=20&tab=queue&admin=1');
await page.waitForFunction((q) => eval(q).querySelectorAll('.qr.next').length > 3, {}, QV);
const noRowBtns = await page.evaluate((q) => [...eval(q).querySelectorAll('.qr')].every((r) => r.querySelectorAll('.ra-b, .qa, .acts').length === 0), QV);
await clickEl(page, `${QV}.querySelector('.qr.next .rt')`); await sleep(200);
const queueLabels = await page.evaluate((h) => [...eval(h).querySelectorAll('.it')].map((b) => `${b.dataset.action}:${b.textContent.trim()}`), QHS);
check('11f Queue rows have no action buttons; the pop-up lists Play Now, Play Next, Move up, Move down, Remove, More Info, Cancel', noRowBtns && queueLabels.join() === 'play:Play Now,next:Play Next,up:Move up,down:Move down,remove:Remove,more:More Info,cancel:Cancel', JSON.stringify({ noRowBtns, queueLabels }));
await clickEl(page, `${QHS}.querySelector('.it.cancel')`);
await clickEl(page, `${QV}.querySelector('[data-action="queue-search"]')`);
await page.waitForFunction((q) => eval(q).querySelector('.qkbd')?.shadowRoot.querySelector('.kb'), {}, QV);
const qkey = (id) => `[...${QV}.querySelector('.qkbd').shadowRoot.querySelectorAll('[data-key="${id}"]')].find((b) => b.getBoundingClientRect().width > 0)`;
for (const c of 'PORC') await clickEl(page, qkey(`k-${c}`));
s = await page.evaluate((q) => ({ query: eval(q).querySelector('.qsq').dataset.query, rows: [...eval(q).querySelectorAll('.qr.sr')].map((r) => ({ id: r.dataset.id, title: r.querySelector('b')?.textContent, buttons: r.querySelectorAll('.ra-b, .qa, .acts').length })), kb: !!eval(q).querySelector('.qkbd') }), QV);
check('11g Queue search filters inline, keyboard stays open, matches have no row buttons', s.query === 'PORC' && s.rows.length === 1 && /Porcelain/.test(s.rows[0].title) && s.rows[0].buttons === 0 && s.kb, JSON.stringify(s));
const removedId = s.rows[0]?.id;
a4 = await qwcall(() => qsheet(removedId, 'remove'));
check('11h Remove in the Queue search pop-up removes that item', rm11(a4, removedId) && await page.evaluate((q) => eval(q).querySelectorAll('.qr.sr').length === 0 && !!eval(q).querySelector('[data-action="undo"]'), QV), qs(a4));
await clickEl(page, `${QV}.querySelector('[data-action="queue-search"]')`);
check('11i Queue search closes back to the complete queue', await page.evaluate((q) => !eval(q).querySelector('.qsx') && eval(q).querySelectorAll('.qr.next').length > 0, QV));
// An already-buffered item cannot be removed; search still renders its labeled, disabled Remove.
await open(page, '&latency=20&tab=queue&admin=1&qbuf=1');
await page.waitForFunction((q) => eval(q).querySelectorAll('.qr.next').length > 3, {}, QV);
await clickEl(page, `${QV}.querySelector('[data-action="queue-search"]')`);
await page.waitForFunction((q) => eval(q).querySelector('.qkbd')?.shadowRoot.querySelector('.kb'), {}, QV);
for (const c of 'TEAR') await clickEl(page, qkey(`k-${c}`));
s = await page.evaluate((q) => ({ query: eval(q).querySelector('.qsq').dataset.query, rows: [...eval(q).querySelectorAll('.qr.sr')].map((r) => ({ id: r.dataset.id, title: r.querySelector('b')?.textContent, buttons: r.querySelectorAll('.ra-b, .qa, .acts').length })) }), QV);
await clickEl(page, `${QV}.querySelector('.qr.sr .rt')`); await sleep(200);
const bufSheet = await page.evaluate((h) => { const b = eval(h).querySelector('.it[data-action="remove"]'); return { id: b?.dataset.action, label: b?.textContent.trim(), off: b?.getAttribute('aria-disabled') === 'true' }; }, QHS);
check('11j buffered search match has no row buttons; the pop-up lists Remove grayed', s.query === 'TEAR' && s.rows.length === 1 && s.rows[0].title === 'Teardrop' && s.rows[0].buttons === 0 && bufSheet.label === 'Remove' && bufSheet.off, JSON.stringify({ s, bufSheet }));
await clickEl(page, `${QHS}.querySelector('.it.cancel')`);
await open(page, '&latency=20&tab=queue&admin=1');
await page.waitForFunction((q) => eval(q).querySelectorAll('.qr.next').length > 3, {}, QV);
// 0.7.13: a tap on a Queue row opens the pop-up and sends nothing
const order0 = await page.evaluate((q) => ({ now: eval(q).querySelector('.qr.now')?.dataset.id, ids: [...eval(q).querySelectorAll('.qr.next')].map((r) => r.dataset.id) }), QV);
let a5 = [...await qwcall(() => clickEl(page, `${qrow(id1)}.querySelector('.rt')`))];
const sheetOpen = await page.evaluate((h) => !!eval(h).querySelector('.sh'), QHS);
check('11d tap a row opens the pop-up and sends no queue command', sheetOpen && a5.length === 0, qs(a5) + ' sheet=' + sheetOpen);
s = await page.evaluate((q) => ({ now: eval(q).querySelector('.qr.now')?.dataset.id, ids: [...eval(q).querySelectorAll('.qr.next')].map((r) => r.dataset.id) }), QV);
check('11e after the tap, the same item is still playing and the queue order is unchanged', s.now === order0.now && s.now !== id1 && JSON.stringify(s.ids) === JSON.stringify(order0.ids), JSON.stringify({ before: order0, after: s }));
await page.keyboard.press('Escape'); await sleep(200);
check('11e2 physical Esc closes the Queue pop-up and plays nothing', !(await page.evaluate((h) => !!eval(h).querySelector('.sh'), QHS)) && JSON.stringify(s.ids) === JSON.stringify(order0.ids));

// ---------- 12. browse ----------
await open(page, '&latency=20&tab=browse&lhome=0');
await page.waitForFunction((b) => eval(b).querySelectorAll('.tile').length > 0, {}, BV);
s = await page.evaluate((b) => ({ cats: [...eval(b).querySelectorAll('.cats [data-cat]')].map((e) => e.dataset.cat), badges: [...new Set([...eval(b).querySelectorAll('.tile .pv')].map((e) => e.textContent.trim()))] }), BV);
cs = await calls(page);
const gl = cs.filter((c) => c.s === 'get_library');
check('12a get_library calls: return_response + config_entry_id + media_type', gl.length > 0 && gl.every((c) => c.rr && c.data.config_entry_id === '01MUSICASSISTANT0000000000' && c.data.media_type && c.data.limit <= 500), JSON.stringify(gl[0]?.data));
check('12b empty Radio/Podcasts/Audiobooks hidden (default mock = no radio provider)', !s.cats.includes('radio') && !s.cats.includes('podcast') && !s.cats.includes('audiobook') && s.cats.includes('playlist'), s.cats.join(','));
check('12c provider badge from the URI scheme (library://)', s.badges.join(',') === 'Library', s.badges.join(','));
// 0.7.20: Library Tracks are checked as ROWS here; the harness's legacy default is tiles, so this page switches to rows for the Tracks steps and back for the playlist / album tiles
const setView = (v) => page.evaluate((x) => __card.setConfig({ ...__card._config, library_view: x }), v);
await setView('rows');
await clickEl(page, `${BV}.querySelector('[data-cat="track"]')`);
await page.waitForFunction((b) => eval(b).querySelectorAll('.list .row[data-type="track"]').length > 0, {}, BV);
check('12h1 Library songs: rows carry no inline play or queue buttons', await page.evaluate((b) => {
  const rows = [...eval(b).querySelectorAll('.list .row[data-type="track"]')];
  return rows.length > 0 && rows.every((r) => r.querySelectorAll('.ra-b').length === 0);
}, BV));
await setView('tiles');
await clickEl(page, `${BV}.querySelector('[data-cat="playlist"]')`);
const tile0 = `${BV}.querySelector('.tile')`;
const t0uri = await page.evaluate((e) => eval(e).dataset.uri, tile0);
const BD = `${BV}.querySelector('jb-detail')?.shadowRoot`;
let b1 = await qcall(async () => { const r = await rectOf(page, `${tile0} .ta, ${tile0}`); await page.mouse.click(r.x - r.w / 4, r.y - r.h / 4); await sleep(250); });
const bdet = await page.evaluate((d) => { const x = eval(d)?.querySelector('.detail'); return x ? { uri: x.dataset.uri, type: x.dataset.type, rows: x.querySelectorAll('.list.tracks .row').length } : null; }, BD);
check('12d Browse: tap a playlist tile does not call play_media', !b1.some((c) => c.s === 'play_media'), b1.map((c) => `${c.d}.${c.s}`).join(','));
check('12h2 Library playlist detail: track rows carry no inline play or queue buttons', await page.evaluate((d) => {
  const rows = [...eval(d)?.querySelectorAll('.list.tracks .row') ?? []];
  return rows.length > 0 && rows.every((r) => r.querySelectorAll('.ra-b').length === 0);
}, BD));
check('12i Browse: tap opens the playlist detail (jukebox_kiosk/item_tracks page 1)', bdet && bdet.uri === t0uri && bdet.type === 'playlist' && bdet.rows > 0 && (await wsSince(page)).some((m) => m.type === 'item_tracks' && m.page === 1 && m.uri === t0uri), JSON.stringify(bdet));
await clickEl(page, `${BD}.querySelector('[data-action="back"]')`);
check('12j Browse: Back returns to the grid', !(await page.evaluate((b) => !!eval(b).querySelector('jb-detail'), BV)) && (await page.evaluate((b) => eval(b).querySelectorAll('.tile').length, BV)) > 0);
r = await rectOf(page, tile0);
await page.mouse.move(r.x - r.w / 4, r.y - r.h / 4); await page.mouse.down(); await sleep(650); await page.mouse.up(); await sleep(100);
s = await page.evaluate((h) => [...eval(h).querySelectorAll('.it')].map((e) => e.dataset.action), HSX);
let b2 = await qcall(() => clickEl(page, `${HSX}.querySelector('.it[data-action="next"]')`));
check('12e long-press a playlist → menu 5 (0.7.12: Open, Add to queue, Play next, Play now, Shuffle, Start radio grayed when not possible; no Remove); Play next → enqueue next', s.join() === 'open,add,next,replace,shuffle,radio,cancel' && b2.length === 1 && b2[0].data.enqueue === 'next' && tgt(b2[0]) === EV, `${s.join(',')} ${JSON.stringify(b2[0]?.data)}`);
{
  const lp = async () => { const rr = await rectOf(page, tile0); await page.mouse.move(rr.x - rr.w / 4, rr.y - rr.h / 4); await page.mouse.down(); await sleep(650); await page.mouse.up(); await sleep(100); };
  const bconf = () => page.evaluate((b) => eval(b).querySelector('.confirm')?.dataset.kind ?? null, BV);
  await lp();
  let b3 = await qcall(() => clickEl(page, `${HSX}.querySelector('.it[data-action="replace"]')`));
  const k3 = await bconf();
  let b4 = await qcall(() => clickEl(page, `${BV}.querySelector('.confirm [data-action="cancel"]')`));
  check('12e2 Browse menu Replace queue… → confirmation, nothing sent; Cancel sends nothing', k3 === 'replace' && b3.length === 0 && b4.length === 0 && !(await bconf()), `${k3} ${b3.length} ${b4.length}`);
  await lp();
  await clickEl(page, `${HSX}.querySelector('.it[data-action="replace"]')`);
  let b5 = await qcall(() => clickEl(page, `${BV}.querySelector('.confirm [data-action="confirm"]')`));
  check('12e3 …confirm → play_media playlist enqueue replace (no radio_mode)', b5.length === 1 && b5[0].data.enqueue === 'replace' && b5[0].data.media_id === t0uri && !('radio_mode' in b5[0].data), JSON.stringify(b5[0]?.data));
}
await clickEl(page, `${BV}.querySelector('[data-cat="album"]')`); await sleep(300);
n0 = await nws(page);
// a real tap: the tile opens on pointer events, a scripted .click() does not reach it
{ const r = await page.evaluate((b) => { const t = [...eval(b).querySelectorAll('.tile')].find((t) => t.querySelector('b').textContent === 'Kind of Blue'); t.scrollIntoView({ block: 'nearest' }); const q = t.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; }, BV); await page.mouse.click(r.x, r.y); }
await page.waitForFunction((d) => eval(d)?.querySelectorAll('.list.tracks .row').length > 0, { timeout: 4000 }, BD);
await sleep(200);
const at = (await wsSince(page, n0)).find((m) => m.type === 'item_tracks');
s = await page.evaluate((d) => [...eval(d).querySelectorAll('.row b')].map((e) => e.textContent), BD);
check('12f album drill-down → jukebox_kiosk/item_tracks {uri} and lists tracks', at && /^library:\/\/album\//.test(at.uri) && s.includes('So What') && s.length === 4, `${JSON.stringify(at)} tracks=${s.join()}`);
const dr = `${BD}.querySelector('.da [data-action="radio"]')`;
if (!await page.evaluate((d) => !!eval(d)?.getBoundingClientRect().width, dr)) {
  await clickEl(page, `${BD}.querySelector('.da [data-action="more"]')`);
  await clickEl(page, `${BD}.querySelector('.menu .mi[data-action="radio"]')`);
} else await clickEl(page, dr);
let b3 = [];
const cf12 = await page.evaluate((d) => eval(d).querySelector('.confirm')?.dataset.kind, BD);
let b3b = await qcall(() => clickEl(page, `${BD}.querySelector('.confirm [data-action="confirm"]')`));
check('12g detail Start radio → confirmation, then play_media enqueue replace + radio_mode true (boolean)', b3.length === 0 && cf12 === 'radio' && b3b.length === 1 && b3b[0].data.radio_mode === true && b3b[0].data.enqueue === 'replace' && b3b[0].data.media_type === 'album' && tgt(b3b[0]) === EV, JSON.stringify(b3b[0]?.data));
let b4 = await qcall(() => clickEl(page, `${BD}.querySelector('.list.tracks .row .rt')`));
const sel12 = await page.evaluate((d, h) => ({ menu: !!eval(d).querySelector('.menu'), sheet: !!eval(h).querySelector('.sh'), held: eval(d).querySelector('.list.tracks .row').classList.contains('held') }), BD, HSX);
check('12h tap a track row in the detail → opens the pop-up (jb-hold-sheet), no old menu, nothing played', b4.length === 0 && !sel12.menu && sel12.sheet && sel12.held, `${JSON.stringify(sel12)} calls=${b4.length}`);
await page.keyboard.press('Escape'); await sleep(400);
const after12h = await page.evaluate((d, h) => ({ sheet: !!eval(h).querySelector('.sh'), held: eval(d).querySelector('.list.tracks .row').classList.contains('held') }), BD, HSX);
check('12h Esc closes the pop-up and clears the row highlight', !after12h.sheet && !after12h.held, JSON.stringify(after12h));
await clickEl(page, `${BD}.querySelector('.list.tracks .row .rt')`); await sleep(250);
b4 = await qcall(() => clickEl(page, `${HSX}.querySelector('.it[data-action="next"]')`));
check('12k detail row pop-up Play next → play_media track enqueue next', b4.length === 1 && b4[0].data.media_type === 'track' && b4[0].data.enqueue === 'next' && tgt(b4[0]) === EV, JSON.stringify(b4[0]?.data));

// ---------- 13. real sample + radio hidden in Search ----------
await open(page, '&latency=20&real=1');
for (const c of 'EAGLES') await tapKey(page, keyIdFor(c));
await waitShown(page, 'EAGLES'); await sleep(200);
s = await page.evaluate((sv) => { const r = eval(sv).shadowRoot; return { badges: [...new Set([...r.querySelectorAll('.pv')].map((e) => e.textContent.trim()))], chips: [...r.querySelectorAll('[data-type], .fc:not(.src)')].map((e) => (e.dataset.type || e.textContent).trim().toLowerCase()), groups: [...r.querySelectorAll('.grp')].map((g) => g.className) }; }, H.sv);
check('13a real=1 "eagles" export parses; Library + Apple Music badges from URI scheme', s.badges.includes('Library') && s.badges.includes('Apple Music'), s.badges.join(','));
check('13b empty Radio / Audiobooks / Podcasts hidden in Search', !s.chips.some((c) => /radio|podcast|audiobook/.test(c)) && !s.groups.some((g) => /radio|podcast|audiobook/.test(g)), `${s.chips.join(',')} | ${s.groups.join(',')}`);

// ---------- 14. screensaver ----------
await open(page, '&latency=20&tab=now&saver=0.02');
await page.waitForFunction(() => !!__card.shadowRoot.querySelector('.saver'), { timeout: 5000 }).catch(() => {});
s = await page.evaluate(() => ({ on: !!__card.shadowRoot.querySelector('.saver'), clock: __card.shadowRoot.querySelector('.saver .sv-clock, .saver .sv-drift')?.textContent.trim().slice(0, 12) }));
n0 = await ncalls(page);
await page.mouse.click(640, 420); await sleep(600);
const after = await page.evaluate(() => ({ on: !!__card.shadowRoot.querySelector('.saver') }));
cs = actions(await calls(page, n0));
check('14a screensaver appears after idle minutes (full-screen art + clock)', s.on && /\d:\d\d/.test(s.clock || ''), JSON.stringify(s));
check('14b tap wakes it and the tap is swallowed (no service calls)', !after.on && cs.length === 0, `${JSON.stringify(after)} calls=${cs.map((c) => c.s)}`);

// ---------- 15. no Now Playing backdrop (art is a background on the screensaver only) + large-screen scale ----------
// 0.8.3 (#96): the `backdrop` option is gone. Whatever is saved under it (a real old value, a junk value, a non-string) is ignored quietly.
const planeState = () => page.evaluate(() => {
  const r = __card.shadowRoot, np = r.querySelector('main.np');
  const b = getComputedStyle(np, '::before'), a = getComputedStyle(np, '::after');
  const now = r.querySelector('jb-now').shadowRoot; const ti = now.querySelector('.ti');
  const probe = document.createElement('span'); probe.style.color = 'var(--primary-text-color, #212121)'; document.body.appendChild(probe); const text = getComputedStyle(probe).color; probe.remove();
  return { before: b.content, after: a.content, npBg: getComputedStyle(np).backgroundColor, canvas: !!r.querySelector('canvas.bdl'), inline: np.getAttribute('style') || '', npClass: np.className,
    host: Object.keys(__card.dataset).filter((k) => /backdrop/i.test(k)), appClass: r.querySelector('ha-card').className, title: getComputedStyle(ti).color, text };
});
for (const q of ['&tab=now', '&tab=now&backdrop=full', '&tab=now&backdrop=light', '&tab=now&backdrop=auto', '&tab=now&backdrop=plain', '&tab=now&backdrop=static', '&tab=now&backdrop=off', '&tab=now&backdrop=blurry']) {
  await open(page, q); await sleep(300);
  s = await planeState();
  check(`15a ${q}: Now Playing is the plain theme card surface (no art backdrop, no shade, no fill, no canvas, no data-backdrop, theme text colour)`,
    s.before === 'none' && s.after === 'none' && s.npBg === 'rgba(0, 0, 0, 0)' && !s.canvas && s.inline === '' && s.npClass === 'np' && s.host.length === 0 && !/bd-|solid/.test(s.appClass) && s.title === s.text, JSON.stringify(s));
}
// a saved backdrop of any kind loads with no error, no warning and no console noise
{ const noisy = [];
  const onC = (m) => { if (['error', 'warning', 'warn'].includes(m.type())) noisy.push(m.text()); };
  page.on('console', onC);
  for (const v of ['full', 'light', 'auto', 'plain', 'static', 'off', 'blurry', '', 7, null, true, { a: 1 }, ['full']]) {
    s = await page.evaluate((val) => { try { document.createElement('jukebox-card').setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group', config_entry_id: 'x', backdrop: val }); return 'ok'; } catch (e) { return e.message; } }, v);
    check(`15b a saved backdrop of ${JSON.stringify(v)} is ignored quietly (setConfig does not throw)`, s === 'ok', s);
  }
  await sleep(200); page.off('console', onC);
  check('15c no console error or warning from any saved backdrop value', noisy.length === 0, noisy.join(' | ').slice(0, 200));
}
await open(page, '&tab=now&saver=0.02');
await page.waitForFunction(() => !!__card.shadowRoot.querySelector('.saver .sv-bg'), { timeout: 5000 }).catch(() => {});
s = await page.evaluate(() => { const bg = __card.shadowRoot.querySelector('.sv-bg'); return { bg: bg ? getComputedStyle(bg).backgroundImage.slice(0, 40) : null }; });
check('15d the screensaver is unchanged (still shows the album art as its background)', /url/.test(s.bg ?? ''), JSON.stringify(s));
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
await open(page, '&tab=now&saver=0.02');
await page.waitForFunction(() => !!__card.shadowRoot.querySelector('.saver .sv-drift'), { timeout: 5000 }).catch(() => {});
s = await page.evaluate(() => { const r = __card.shadowRoot; const d = r.querySelector('.sv-drift'), bg = r.querySelector('.sv-bg'); return { drift: d && getComputedStyle(d).animationName, timing: d && getComputedStyle(d).animationTimingFunction, kb: bg ? getComputedStyle(bg).animationName : 'n/a' }; });
check('15e prefers-reduced-motion: screensaver drift + Ken Burns off (discrete hop every 60s only)', s.drift === 'hop' && /steps|step-end/.test(s.timing) && (s.kb === 'none' || s.kb === 'n/a'), JSON.stringify(s));
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
// 1920x1080: zoomed up, fits the screen exactly, popover menus still anchor to their button
await open(page, '&tab=search', { width: 1920, height: 1080 });
for (const c of 'EAGLES') await tapKey(page, keyIdFor(c));
await sleep(700);
s = await page.evaluate(() => { const a = __card.shadowRoot.querySelector('ha-card').getBoundingClientRect(); return { scale: __card.dataset.scale, h: a.height, w: a.width, bottom: a.bottom }; });
check('15j 1920x1080 → scale 1.35, card exactly fills the viewport', s.scale === '1.35' && Math.abs(s.h - 1080) < 2 && Math.abs(s.w - 1920) < 2, JSON.stringify(s));
await see(firstRow);
r = await rectOf(page, `${firstRow}.querySelector('.rt')`);
await holdAt(page, r); await sleep(250); // the row's pop-up (its Play now asks first)
r = await rectOf(page, `${HSX}.querySelector('.it[data-action="replace"]')`);
await page.mouse.click(r.x, r.y); await sleep(250);
const mr = await rectOf(page, `${H.sv}.shadowRoot.querySelector('.confirm')`);
const mb = await rectOf(page, `${H.sv}.shadowRoot.querySelector('.confirm [data-action="confirm"]')`);
check('15k 1920x1080: a zoomed pop-up action is hit by a real click; the confirmation is centred and on screen', r.w >= 60 && mr && Math.abs(mr.x - 960) < 4 && mr.y - mr.h / 2 > 0 && mr.y + mr.h / 2 < 1080 && Math.abs(mr.y - 540) < 60 && mb.h >= 60 && (await state(page)).playCalls.length === 0, `btn ${JSON.stringify(r)} confirm ${JSON.stringify(mr)}`);
await page.keyboard.press('Escape');

// =================== 0.3.1: live API shapes (queue window, player art, radio) ===================
{
  const pg = await browser.newPage();
  await hermetic(pg, { dead: ['rockantenne'] });
  pg.on('pageerror', (e) => pageErrors.push('[16] ' + e.message));
  const BR = `__card.shadowRoot.querySelector('jb-browse')`;
  const pcalls = (since = 0) => calls(pg, since);
  const pq = async (fn) => { const n = await ncalls(pg); await fn(); await sleep(300); return actions(await pcalls(n)); };
  const BDs = `${BR}.shadowRoot.querySelector('jb-detail')?.shadowRoot`;
  let n, cs;
  const detail = (it, type) => pg.evaluate((b, it, type) => eval(b).openDetail(it, type), BR, it, type);
  // 16j: queue_items limit_after clamped to 1..1000
  await open(pg, '&latency=20&tab=browse&lhome=0');
  const gq = (await pg.evaluate(() => structuredClone(window.__ws))).filter((m) => m.type === 'queue_items');
  const lim = await pg.evaluate(async () => { const q = __card.queue; q.limitAfter = 5000; await q.refresh(); q.limitAfter = 0.2; await q.refresh(); return window.__ws.filter((m) => m.type === 'queue_items').slice(-2).map((m) => m.limit_after); });
  check('16j jukebox_kiosk/queue_items {entity_id, limit_before:1, limit_after 1..1000}', gq.length > 0 && gq.every((m) => m.entity_id === EV && m.limit_before === 1 && m.limit_after >= 1 && m.limit_after <= 1000) && lim.join() === '1000,1', `${JSON.stringify(gq[0])} clamp=${lim}`);

  // 16k-o: player art never uses the absolute entity_picture
  const artState = () => pg.evaluate(() => {
    const r = __card.shadowRoot; const np = r.querySelector('jb-now').shadowRoot;
    const sv = r.querySelector('.saver');
    return { now: np.querySelector('.art img, img')?.getAttribute('src') ?? '',
      svbg: sv?.querySelector('.sv-bg')?.getAttribute('style') ?? '', svimg: sv?.querySelector('.sv-np img')?.getAttribute('src') ?? '',
      abs: __hass.states['media_player.test_group'].attributes.entity_picture };
  });
  pg.__img.length = 0;
  await open(pg, '&latency=20&tab=now'); await sleep(400);
  let a = await artState();
  check('16k Now Playing art = relative entity_picture_local (/api/media_player_proxy/), not the absolute entity_picture', a.now.startsWith('/api/media_player_proxy/media_player.test_group?') && /^http:\/\/192\.168\./.test(a.abs), JSON.stringify(a));
  await open(pg, '&latency=20&tab=now&saver=0.02');
  await pg.waitForFunction(() => !!__card.shadowRoot.querySelector('.saver .sv-bg'), { timeout: 5000 }).catch(() => {});
  a = await artState();
  check('16n screensaver background uses the proxy path (0.7.8: no thumbnail, the art is the background)', /url\("\/api\/media_player_proxy\//.test(a.svbg) && !a.svimg, JSON.stringify({ svbg: a.svbg.slice(0, 80), svimg: a.svimg }));
  await open(pg, '&latency=20&tab=now&noart=1'); await sleep(700);
  a = await artState();
  const cur = await pg.evaluate(() => __card.queue.currentItem?.media_image ?? '');
  check('16o no entity_picture_local → current queue item image (https/data), never the absolute URL', a.now && a.now === cur && !/^http:/.test(a.now), `${a.now.slice(0, 50)} vs ${cur.slice(0, 50)}`);
  check('16p no request ever goes to the absolute LAN entity_picture host', !pg.__img.some((u) => u.includes('192.168.')), pg.__img.filter((u) => u.includes('192.168.')).join(','));

  // 16q-w: radio
  // 0.6.1: Radio never lists a keyword search; an empty library shows a hint with a Search shortcut
  await open(pg, '&latency=20&tab=browse&lhome=0&radio=1');
  await pg.waitForFunction((b) => !!eval(b).shadowRoot.querySelector('[data-cat="radio"]'), { timeout: 4000 }, BR).catch(() => {});
  n = await ncalls(pg);
  await clickEl(pg, `${BR}.shadowRoot.querySelector('[data-cat="radio"]')`); await sleep(700);
  cs = await pcalls(n);
  let g = await pg.evaluate((b) => { const r = eval(b).shadowRoot; return { tiles: r.querySelectorAll('.tile').length, hint: !!r.querySelector('.empty[data-empty="stations"]'), btn: !!r.querySelector('[data-act="search-stations"]'), note: !!r.querySelector('.note.src') }; }, BR);
  let libCalls = cs.filter((c) => c.s === 'get_library' && c.data.media_type === 'radio'), srch = cs.filter((c) => c.s === 'search');
  check('16q Browse > Radio still shown when only search has stations (probe)', !!(await pg.evaluate((b) => eval(b).shadowRoot.querySelector('[data-cat="radio"]'), BR)));
  check('16r empty library radio → "No stations yet" hint + Search shortcut, no music_assistant.search, no junk grid', g.tiles === 0 && g.hint && g.btn && !g.note && srch.length === 0
    && libCalls[0]?.data.order_by === 'play_count_desc' && libCalls.some((c) => c.data.favorite === true), `${JSON.stringify(g)} ${libCalls.map((c) => c.data.order_by + (c.data.favorite ? '+fav' : ''))} search=${srch.length}`);
  await clickEl(pg, `${BR}.shadowRoot.querySelector('[data-act="search-stations"]')`); await sleep(300);
  check('16r2 "Search stations" opens the Search tab', await pg.evaluate(() => __card.shadowRoot.querySelector('.tab.active')?.dataset.tab === 'search'));
  // favourites first, then the other library stations (a provider may sync followed stations into the library without favorite)
  await open(pg, '&latency=20&tab=browse&lhome=0&radio=lib&radiofav=3');
  await pg.waitForFunction((b) => !!eval(b).shadowRoot.querySelector('[data-cat="radio"]'), { timeout: 4000 }, BR).catch(() => {});
  await clickEl(pg, `${BR}.shadowRoot.querySelector('[data-cat="radio"]')`); await sleep(700);
  g = await pg.evaluate((b) => { const r = eval(b).shadowRoot; const names = (s) => [...r.querySelectorAll(`.grid[data-src="${s}"] .tile b`)].map((x) => x.textContent);
    return { secs: [...r.querySelectorAll('.sec')].map((x) => x.dataset.sec), fav: names('favorites'), more: names('library') }; }, BR);
  check('16r3 My stations: Favorites section first (3), then More stations without repeats', g.secs.join() === 'favorites,more' && g.fav.length === 3 && g.more.length > 0 && !g.more.some((x) => g.fav.includes(x)), JSON.stringify({ secs: g.secs, fav: g.fav, more: g.more.length }));
  await clickEl(pg, `${BR}.shadowRoot.querySelector('[data-cat="favorites"]')`); await sleep(500);
  g = await pg.evaluate((b) => ({ secs: eval(b).shadowRoot.querySelectorAll('.sec').length, tiles: eval(b).shadowRoot.querySelectorAll('.tile').length }), BR);
  check('16r4 Favorites chip on → favourites only', g.secs === 0 && g.tiles === 3, JSON.stringify(g));
  // radio_favorites_only (v0.7, default false): My stations lists favourites only
  await open(pg, '&latency=20&tab=browse&lhome=0&radio=lib&radiofav=3&cfg=' + encodeURIComponent(JSON.stringify({ radio_favorites_only: true })));
  await pg.waitForFunction((b) => !!eval(b).shadowRoot.querySelector('[data-cat="radio"]'), { timeout: 4000 }, BR).catch(() => {});
  await clickEl(pg, `${BR}.shadowRoot.querySelector('[data-cat="radio"]')`); await sleep(700);
  g = await pg.evaluate((b) => { const r = eval(b).shadowRoot; return { secs: [...r.querySelectorAll('.sec')].map((x) => x.dataset.sec), tiles: r.querySelectorAll('.tile').length }; }, BR);
  check('16r5 radio_favorites_only: My stations = the 3 favourites, no "More stations"', !g.secs.includes('more') && g.tiles === 3, JSON.stringify(g));
  // the station tile checks below run on library stations
  await open(pg, '&latency=20&tab=browse&lhome=0&radio=lib');
  await pg.waitForFunction((b) => !!eval(b).shadowRoot.querySelector('[data-cat="radio"]'), { timeout: 4000 }, BR).catch(() => {});
  await clickEl(pg, `${BR}.shadowRoot.querySelector('[data-cat="radio"]')`); await sleep(700);
  g = await pg.evaluate((b) => { const r = eval(b).shadowRoot; return { tiles: [...r.querySelectorAll('.tile')].map((t) => ({ name: t.querySelector('b').textContent, pv: t.querySelector('.pv')?.textContent.trim(), img: t.querySelector('img')?.getAttribute('src') ?? '', uri: t.dataset.uri })) }; }, BR);
  check('16s station names trimmed (leading tabs/spaces), badged "Radio"', g.tiles.every((t) => t.name === t.name.trim() && !/\t/.test(t.name) && t.pv === 'Radio') && g.tiles.some((t) => t.name === 'Arrow Classic Rock') && g.tiles.some((t) => t.name === 'ROCKANTENNE Alternative (mp3)'), g.tiles.map((t) => JSON.stringify(t.name)).join(','));
  const hr = g.tiles.find((t) => t.name === 'Hard Rock Radio FM');
  await sleep(500);
  const deadHidden = await pg.evaluate((b) => { const im = [...eval(b).shadowRoot.querySelectorAll('.tile')].find((t) => t.querySelector('b').textContent.startsWith('ROCKANTENNE'))?.querySelector('img'); return !im || getComputedStyle(im).display === 'none'; }, BR);
  const deadImg = await pg.evaluate((b) => [...eval(b).shadowRoot.querySelectorAll('.tile')].find((t) => t.querySelector('b').textContent.startsWith('ROCKANTENNE'))?.querySelector('img')?.src.slice(0, 26), BR);
  check('16t null station image → theme-coloured placeholder, no fixed-colour picture (0.8.1); a dead logo (404) is hidden so the placeholder shows', hr && hr.img === '' && deadHidden, `${hr?.img.slice(0, 30)} dead=${deadImg} hidden=${deadHidden}`);
  const st = g.tiles.find((t) => t.name === 'Arrow Classic Rock');
  const stEl = `[...${BR}.shadowRoot.querySelectorAll('.tile')].find((x) => x.dataset.uri === '${st?.uri}')`;
  // 0.9.0 (#109): the tile sat on the list's bottom edge at 1280x800, so the tap could land 1px under the list; bring it into view first
  await pg.evaluate((e) => eval(e).scrollIntoView({ block: 'center' }), stEl); await sleep(250);
  let pr = await pq(async () => { const r = await rectOf(pg, stEl); await pg.mouse.click(r.x - r.w / 4, r.y - r.h / 4); });
  await sleep(300);
  // SOW 30 Nov 2026: the tap opens the station's pop-up (the same as a hold, with Play on); Open there opens the station sheet
  const HSO = `__card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot.querySelector('.it[data-action="open"]')`;
  const popUp = await pg.evaluate((o) => !!eval(o) && !!__card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot.querySelector('.po'), HSO);
  pr = pr.concat(await pq(async () => { await clickEl(pg, HSO); await sleep(300); }));
  const ST = `__card.shadowRoot.querySelector('jb-station').shadowRoot`;
  const stSheet = await pg.evaluate((s, b) => { const r = eval(s); return { name: r.querySelector('.nm')?.textContent, acts: [...r.querySelectorAll('[data-action]')].map((e) => e.dataset.action), menu: !!eval(b).shadowRoot.querySelector('.menu') }; }, ST, BR);
  check('16zc tap a station → its pop-up (Play on, Open), Open → station sheet (name, Play, Close; no heart without the library class), nothing played', popUp && pr.length === 0 && stSheet.name === 'Arrow Classic Rock' && stSheet.acts.join() === 'close,play' && !stSheet.menu, `${JSON.stringify(stSheet)} calls=${pr.length}`);
  // 0.7.9 #37: the queue has songs → the station confirm first; Replace plays it
  pr = await pq(async () => { await clickEl(pg, `${ST}.querySelector('[data-action="play"]')`); await sleep(250); await clickEl(pg, `__card.shadowRoot.querySelector('jb-station-confirm').shadowRoot.querySelector('[data-action="confirm"]')`); });
  check('16u station Play (0.7.9: confirm → Replace) → play_media {library://radio/<id>, media_type radio, enqueue replace} on test_group, no radio_mode', pr.length === 1 && pr[0].s === 'play_media' && tgt(pr[0]) === EV && /^library:\/\/radio\/\w+$/.test(pr[0].data.media_id) && pr[0].data.media_type === 'radio' && pr[0].data.enqueue === 'replace' && !('radio_mode' in pr[0].data), JSON.stringify(pr));
  await pg.evaluate(() => { __card.shadowRoot.querySelector('[data-tab="now"]').click(); }); await sleep(500);
  a = await artState();
  check('16v Now Playing shows the station (title trimmed) with its art', /Arrow Classic Rock/.test(await pg.evaluate(() => __card.shadowRoot.querySelector('jb-now').shadowRoot.textContent)) && !!a.now, a.now.slice(0, 40));
  await pg.evaluate(() => { __card.shadowRoot.querySelector('[data-tab="browse"]').click(); }); await sleep(300);
  await pg.evaluate((e) => eval(e).scrollIntoView({ block: 'center' }), `${BR}.shadowRoot.querySelector('.tile')`); await sleep(250); // the 16zc tap scrolled the list
  let r0 = await rectOf(pg, `${BR}.shadowRoot.querySelector('.tile')`);
  await pg.mouse.move(r0.x - r0.w / 4, r0.y - r0.h / 4); await pg.mouse.down(); await sleep(650); await pg.mouse.up(); await sleep(150);
  let mi = await pg.evaluate((h) => [...eval(h).querySelectorAll('.it')].map((e) => e.dataset.action), HSX);
  check('16w station menu (0.7.10 menu 5): Open + Play now only, no next/remove/Start radio', mi.join() === 'open,replace,cancel', mi.join(','));
  await pg.keyboard.press('Escape');
  await open(pg, '&latency=20&tab=browse&lhome=0&radio=lib');
  await pg.waitForFunction((b) => !!eval(b).shadowRoot.querySelector('[data-cat="radio"]'), { timeout: 4000 }, BR).catch(() => {});
  n = await ncalls(pg);
  await clickEl(pg, `${BR}.shadowRoot.querySelector('[data-cat="radio"]')`); await sleep(600);
  cs = (await pcalls(n)).filter((c) => c.s === 'get_library');
  g = await pg.evaluate((b) => ({ src: eval(b).shadowRoot.querySelector('.grid')?.dataset.src, first: eval(b).shadowRoot.querySelector('.tile b')?.textContent }), BR);
  check('16x stations in the library: get_library radio, Popular (play_count_desc) first, no search fallback', g.src === 'library' && cs[0]?.data.order_by === 'play_count_desc' && g.first === 'Radio Paradise - Main Mix', `${JSON.stringify(g)} ${cs.map((c) => c.data.order_by)}`);
  await clickEl(pg, `${BR}.shadowRoot.querySelector('[data-cat="album"]')`); await sleep(300);
  cs = (await pcalls(n)).filter((c) => c.s === 'get_library' && c.data.media_type === 'album');
  check('16y non-radio categories never get the radio-only sort', cs.length > 0 && cs.every((c) => c.data.order_by !== 'play_count_desc'), cs.map((c) => c.data.order_by).join());

  // Search: radio group
  await open(pg, '&latency=20&radio=1');
  for (const c of 'ROCK') await tapKey(pg, keyIdFor(c));
  await waitShown(pg, 'ROCK'); await sleep(300);
  g = await pg.evaluate((sv) => { const r = eval(sv).shadowRoot; const grp = [...r.querySelectorAll('.grp')].find((x) => /radio/.test(x.className)); return { names: grp ? [...grp.querySelectorAll('b')].map((b) => b.textContent) : [], pv: grp ? [...new Set([...grp.querySelectorAll('.pv')].map((p) => p.textContent.trim()))] : [] }; }, H.sv);
  check('16z Search radio results trimmed + badged Radio', g.names.length > 0 && g.names.every((x) => x === x.trim() && !/\t/.test(x)) && g.pv.join() === 'Radio', JSON.stringify(g));

  // Durations stay visible in rows (moved into the subtitle line)
  await open(pg, '&latency=20&tab=browse&lhome=0', { width: 1024, height: 600, isMobile: true, hasTouch: true });
  await detail({ media_type: 'album', uri: 'library://album/1448', name: 'Hotel California' }, 'album'); await sleep(400);
  const ph = await pg.evaluate((b) => { const r = eval(b).querySelector('.detail .row'); const du = [...r.querySelectorAll('.du, .du2')].find((e) => getComputedStyle(e).display !== 'none'), pv = r.querySelector('.pv'); return { du: du && getComputedStyle(du).display !== 'none' && du.getBoundingClientRect().width > 0 ? du.textContent.trim() : '', pv: pv ? getComputedStyle(pv).display : 'none', over: r.scrollWidth - r.clientWidth }; }, BDs);
  check('16za 1024x600: track rows keep the duration under the title, no overflow', ph.du === '6:31' && ph.over <= 1, JSON.stringify(ph));

  // public-repo hygiene: fixtures are scrubbed
  const fxText = ['ma-search-sample.json', 'ma-search-sample-radio.json', 'ma-library-radio-sample.json'].map((f) => readFileSync(new URL(`../dev/fixtures/${f}`, import.meta.url), 'utf8')).join('\n');
  check('16zb fixtures: provider instance ids scrubbed to --XXXXXXXX, no user_id / real context ids', /apple_music--XXXXXXXX/.test(fxText) && !/apple_music--(?!XXXXXXXX)[A-Za-z0-9]+/.test(fxText) && !/"user_id": "[0-9a-f]{32}"/.test(fxText) && (fxText.match(/\b01[0-9A-HJKMNP-TV-Z]{24}\b/g) || []).every((id) => /^01(MOCK|MASSQUEUE)/.test(id)));
  await pg.close();
}

// =================== 0.3.2: tap never plays — detail views, action sheets, back stack ===================
{
  const pg = await browser.newPage();
  await hermetic(pg);
  await pg.evaluateOnNewDocument(FOCUS_MONITOR);
  await pg.bringToFront();
  pg.on('pageerror', (e) => pageErrors.push('[17] ' + e.message));
  const V32 = SHOTS + 'v032/';
  mkdirSync(V32, { recursive: true });
  const SV = H.sv;
  const SD = `${SV}.shadowRoot.querySelector('jb-detail')?.shadowRoot`;
  const all = (since = 0) => calls(pg, since);
  const plays = (cs) => cs.filter((c) => c.s === 'play_media');
  const act = async (fn, wait = 300) => { const n = await ncalls(pg); await fn(); await sleep(wait); return actions(await all(n)); };
  const det = () => pg.evaluate((d) => { const r = eval(d); const x = r?.querySelector('.detail'); if (!x) return null;
    return { type: x.dataset.type, uri: x.dataset.uri, src: x.dataset.src, loading: x.hasAttribute('data-loading'), title: x.querySelector('h2')?.textContent.trim(),
      trail: r.querySelector('.trail')?.textContent.trim() ?? '', note: r.querySelector('.note.src')?.textContent.trim() ?? '', err: r.querySelector('.note.err')?.textContent.trim() ?? '',
      tracks: [...x.querySelectorAll('.list.tracks .row b')].map((b) => b.textContent), albums: [...x.querySelectorAll('.list.albums .row b')].map((b) => b.textContent),
      byline: x.querySelector('h3 em')?.textContent ?? '', menu: [...r.querySelectorAll('.menu .mi')].map((m) => m.dataset.action), sheet: !!r.querySelector('.menu.sheet'), confirm: r.querySelector('.confirm')?.dataset.kind ?? null }; }, SD);
  const waitDet = (pred = 'true') => pg.waitForFunction((d, p) => { const x = eval(d)?.querySelector('.detail'); return !!x && !x.hasAttribute('data-loading') && eval(p); }, { timeout: 5000 }, SD, pred).catch(() => {});
  const typeQ = async (q) => { for (const c of q) await tapKey(pg, keyIdFor(c)); await waitShown(pg, q); await sleep(150); };
  const tapEl = async (expr, touch = false) => { await pg.evaluate((e) => eval(e)?.scrollIntoView({ block: 'nearest' }), expr); await sleep(60); const r = await rectOf(pg, expr); if (!r || !r.w) throw new Error('not visible: ' + expr); if (r.hold) await holdAt(pg, r, touch); else if (touch) await pg.touchscreen.tap(r.x, r.y); else await pg.mouse.click(r.x, r.y, { delay: 40 }); await sleep(200); };
  const searchRow = (g, name) => `[...${SV}.shadowRoot.querySelectorAll('.grp.${g} .row')].find((e) => e.querySelector('b')?.textContent === ${JSON.stringify(name)})`;
  const searchTile = (g, name) => `${searchRow(g, name)}?.querySelector('.rt')`; // the row body (not its icons)
  // #85: rows have no inline buttons; a press-and-hold on the row opens its pop-up, whose actions are the same
  const viaSheet = async (row, a, touch = false) => { await pg.evaluate((e) => eval(e)?.scrollIntoView({ block: 'center' }), row); await sleep(150); const r = await rectOf(pg, `${row}.querySelector('.rt')`); await holdAt(pg, r, touch); await sleep(250); await tapEl(`${HSX}.querySelector('.it[data-action="${a}"]')`, touch); };
  const confirmKind = (root) => pg.evaluate((r) => eval(r)?.querySelector('.confirm')?.dataset.kind ?? null, root);
  const SVR = `${SV}.shadowRoot`;
  const detBtn = (a) => `${SD}.querySelector('.da [data-action="${a}"]')`;
  const albumRow = (name) => `[...${SD}.querySelectorAll('.list.albums .row')].find((t) => t.querySelector('b').textContent === ${JSON.stringify(name)})`;
  const albumTile = (name) => `${albumRow(name)}?.querySelector('.rt')`;

  // 17a-f: the reported bug — search "chicago", tap the artist
  await open(pg, '&latency=40');
  await typeQ('CHICAGO');
  const artistUri = await pg.evaluate((e) => eval(e).dataset.uri, searchRow('artists', 'Chicago'));
  let cs = await act(() => tapEl(searchTile('artists', 'Chicago')), 500);
  await waitDet();
  let d = await det();
  check('17a "chicago": tap artist does not call play_media', plays(cs).length === 0, cs.map((c) => `${c.d}.${c.s}`).join(','));
  check('17b "chicago": tap opens the artist detail in place (Back + trail, keyboard tucked away)', d?.type === 'artist' && d.uri === artistUri && d.title === 'Chicago' && /Search “CHICAGO”/.test(d.trail)
    && (await pg.evaluate((sv) => eval(sv).shadowRoot.querySelector('.sx').classList.contains('kb-hidden'), SV)), JSON.stringify(d));
  check('17c artist: top tracks via jukebox_kiosk/item_tracks {uri}', d.src === 'kiosk' && d.tracks.includes('25 or 6 to 4') && d.tracks.includes('If You Leave Me Now')
    && (await pg.evaluate(() => structuredClone(window.__ws))).some((m) => m.type === 'item_tracks' && m.uri === artistUri), d.tracks.join(','));
  // JAD-27: the albums come from jukebox_kiosk/item_albums (MA's artist_albums): a library artist's library albums, newest first
  // then by name (no years in this mock data); the Apple Music-only "Chicago 17" is not a library album, so MA leaves it out too
  check('17d artist: albums from jukebox_kiosk/item_albums {uri}: that artist\'s library albums only (no "Chicago" musical / CSO), each once',
    d.albums.join() === 'Chicago Transit Authority,Chicago X' && (await pg.evaluate(() => structuredClone(window.__ws))).some((m) => m.type === 'item_albums' && m.uri === artistUri), d.albums.join(','));
  await pg.screenshot({ path: V32 + 'search-artist-detail-1280x800.png' });
  // scroll the artist detail, open an album, Back → artist restored at the same scroll position, no refetch
  await pg.evaluate((dd) => { const s = eval(dd).querySelector('.scroll'); s.scrollTop = 120; s.dispatchEvent(new Event('scroll')); }, SD);
  await pg.evaluate((e) => eval(e).scrollIntoView({ block: 'nearest' }), albumRow('Chicago Transit Authority')); await sleep(150);
  const scrolled = await pg.evaluate((dd) => eval(dd).querySelector('.scroll').scrollTop, SD);
  cs = await act(() => tapEl(albumTile('Chicago Transit Authority')), 400);
  await waitDet('eval(d).querySelector(".detail").dataset.type === "album"');
  d = await det();
  check('17e album row in the artist → album detail (jukebox_kiosk/item_tracks), never plays; trail shows the artist', plays(cs).length === 0 && d.type === 'album' && d.title === 'Chicago Transit Authority' && d.tracks.join() === '25 or 6 to 4,Beginnings,Questions 67 and 68'
    && /Chicago$/.test(d.trail) && (await pg.evaluate(() => structuredClone(window.__ws))).some((m) => m.type === 'item_tracks' && m.uri === d.uri), `${JSON.stringify(d)} ${cs.map((c) => c.s)}`);
  cs = await act(() => tapEl(`${SD}.querySelector('[data-action="back"]')`), 250);
  d = await det();
  const back = await pg.evaluate((dd) => eval(dd).querySelector('.scroll').scrollTop, SD);
  check('17f Back → artist detail again, scroll position restored, cached (no new calls)', d.type === 'artist' && d.albums.length === 2 && scrolled > 0 && Math.abs(back - scrolled) <= 1 && cs.length === 0, `scroll ${scrolled} → ${back}, calls=${cs.map((c) => c.s)}`);

  // 17g-l: detail header Play / Shuffle (replace the queue → confirm) / Add to queue / Start radio, and the track-row icons
  const confirm = async (yes = true) => tapEl(`${SD}.querySelector('.confirm [data-action="${yes ? 'confirm' : 'cancel'}"]')`);
  cs = await act(() => tapEl(detBtn('shuffle')), 300);
  const kSh = (await det()).confirm;
  const cs2 = await act(() => confirm(), 400);
  check('17g Shuffle → confirmation first (nothing sent), then shuffle_set {shuffle: true} on test_group + play_media artist enqueue replace', cs.length === 0 && kSh === 'shuffle' && cs2.length === 2 && cs2[0].s === 'shuffle_set' && cs2[0].data.shuffle === true && tgt(cs2[0]) === EV
    && cs2[1].s === 'play_media' && cs2[1].data.media_id === artistUri && cs2[1].data.media_type === 'artist' && cs2[1].data.enqueue === 'replace' && tgt(cs2[1]) === EV, `pre=${cs.map((c) => c.s)} ${kSh} ` + cs2.map((c) => `${c.s} ${JSON.stringify(c.data)}`).join(' | '));
  cs = await act(async () => { await tapEl(detBtn('play')); await confirm(); }, 400);
  check('17h Play (player shuffle on) → confirm → shuffle_set false first, then play_media enqueue replace — plays in order', cs.length === 2 && cs[0].s === 'shuffle_set' && cs[0].data.shuffle === false && cs[1].s === 'play_media' && cs[1].data.enqueue === 'replace', cs.map((c) => `${c.s} ${JSON.stringify(c.data)}`).join(' | '));
  cs = await act(async () => { await tapEl(detBtn('play')); await confirm(); }, 400);
  check('17i Play (shuffle already off) → only play_media', cs.length === 1 && cs[0].s === 'play_media' && cs[0].data.enqueue === 'replace', cs.map((c) => c.s).join());
  cs = await act(() => tapEl(detBtn('add')), 400);
  check('17j Add to queue → play_media enqueue add at once (no confirmation needed)', cs.length === 1 && cs[0].s === 'play_media' && cs[0].data.enqueue === 'add' && cs[0].data.media_type === 'artist' && !(await det()).confirm, JSON.stringify(cs[0]?.data));
  cs = await act(async () => { await tapEl(detBtn('radio')); }, 200);
  const kR = (await det()).confirm;
  await pg.screenshot({ path: V32 + 'radio-confirm-1280x800.png' });
  const cs3 = await act(() => confirm(), 400);
  check('17j2 header Start radio (artist) → radio confirmation, then play_media artist radio_mode true + enqueue replace', cs.length === 0 && kR === 'radio' && cs3.length === 1 && cs3[0].data.radio_mode === true && cs3[0].data.enqueue === 'replace' && cs3[0].data.media_type === 'artist', JSON.stringify(cs3[0]?.data));
  const row0 = `${SD}.querySelector('.list.tracks .row')`;
  const row0uri = await pg.evaluate((e) => eval(e).dataset.uri, row0);
  cs = await act(() => tapEl(`${row0}.querySelector('.rt')`));
  d = await det();
  const sheet0 = await pg.evaluate((h) => !!eval(h).querySelector('.sh'), HSX);
  const held0 = await pg.evaluate((e) => eval(e).classList.contains('held'), row0);
  check('17k detail track row tap → opens the pop-up (no old menu, no call)', cs.length === 0 && d.menu.length === 0 && sheet0 && held0, JSON.stringify({ calls: cs.map((c) => c.s), menu: d.menu, sheet0, held0 }));
  await pg.keyboard.press('Escape'); await sleep(400);
  const after17k = await pg.evaluate((h, e) => ({ sheet: !!eval(h).querySelector('.sh'), held: eval(e).classList.contains('held') }), HSX, row0);
  check('17k2 physical Esc closes the pop-up and clears the row highlight', !after17k.sheet && !after17k.held, JSON.stringify(after17k));
  const seen = [];
  for (const a of ['next']) { cs = await act(() => viaSheet(row0, a)); seen.push(plays(cs).map((c) => `${c.data.media_type}:${c.data.enqueue}:${c.data.media_id === row0uri}`).join()); }
  cs = await act(() => viaSheet(row0, 'replace'));
  const kRep = (await det()).confirm; seen.push(`pre:${cs.length}`);
  await pg.screenshot({ path: V32 + 'detail-replace-confirm-1280x800.png' });
  cs = await act(() => confirm()); seen.push(plays(cs).map((c) => `${c.data.media_type}:${c.data.enqueue}:${!!c.data.radio_mode}`).join());
  cs = await act(() => viaSheet(row0, 'radio')); seen.push(`pre:${cs.length}`);
  cs = await act(() => confirm()); seen.push(plays(cs).map((c) => `${c.data.media_type}:${c.data.enqueue}:${!!c.data.radio_mode}`).join());
  check('17l detail track pop-up → Play Next at once; Play Now + radio only after confirm', kRep === 'replace' && seen.join('|') === 'track:next:true|pre:0|track:replace:false|pre:0|track:replace:true', seen.join('|'));
  cs = await act(async () => { await tapEl(detBtn('play')); await confirm(false); });
  check('17l2 header Play → Cancel sends nothing', cs.length === 0 && !(await det()).confirm, cs.map((c) => c.s).join());
  // album row icons in an artist: queue the album without opening it
  cs = await act(() => viaSheet(albumRow('Chicago X'), 'next'));
  check('17l3 artist album row pop-up Play next → play_media album enqueue next, stays on the artist', plays(cs).length === 1 && plays(cs)[0].data.media_type === 'album' && plays(cs)[0].data.enqueue === 'next' && (await det()).type === 'artist', JSON.stringify(plays(cs)[0]?.data));
  await pg.screenshot({ path: V32 + 'artist-detail-rows-1280x800.png' });

  // 17m: back to the results restores their scroll; a playlist row opens its detail
  await tapEl(`${SD}.querySelector('[data-action="back"]')`);
  await pg.evaluate((sv) => { const s = eval(sv).shadowRoot.querySelector('.res .scroll'); s.scrollTop = s.scrollHeight; }, SV);
  const resTop = await pg.evaluate((sv) => eval(sv).shadowRoot.querySelector('.res .scroll').scrollTop, SV);
  cs = await act(() => tapEl(searchTile('playlists', 'Chicago Blues Classics')), 400);
  await waitDet();
  d = await det();
  check('17m tap a playlist → playlist detail (jukebox_kiosk/item_tracks page 1), no play', plays(cs).length === 0 && d.type === 'playlist' && (await pg.evaluate(() => structuredClone(window.__ws))).some((m) => m.type === 'item_tracks' && m.uri === d.uri && (m.page ?? 1) === 1), `${JSON.stringify(d)} ${cs.map((c) => c.s)}`);
  await tapEl(`${SD}.querySelector('[data-action="back"]')`);
  const resBack = await pg.evaluate((sv) => ({ top: eval(sv).shadowRoot.querySelector('.res .scroll')?.scrollTop, kb: eval(sv).shadowRoot.querySelector('.sx').classList.contains('kb-hidden') }), SV);
  check('17n Back to the results: scroll position + keyboard restored', resTop > 0 && Math.abs(resBack.top - resTop) <= 1 && !resBack.kb, `${resTop} → ${JSON.stringify(resBack)}`);
  // typing while a detail is open starts a new search
  await tapEl(searchTile('artists', 'Chicago')); await waitDet();
  await pg.keyboard.press('S'); await sleep(250);
  check('17o typing (hardware) while a detail is open → new search, detail closed', (await state(pg)).query === 'CHICAGOS' && !(await det()), (await state(pg)).query);
  check('17p no input was ever focused during the detail flows', (await state(pg)).focusViolations === 0 && (await state(pg)).editableCount === 0);

  // 17q: double tap on a row icon → one play_media (in-flight guard)
  await open(pg, '&latency=400&playlat=400');
  await typeQ('CHICAGO');
  await tapEl(searchTile('albums', 'Chicago X')); await waitDet();
  cs = await act(async () => { const rw = await rectOf(pg, `${SD}.querySelector('.list.tracks .row .rt')`); await holdAt(pg, rw); await sleep(250); const r = await rectOf(pg, `${HSX}.querySelector('.it[data-action="next"]')`); await pg.mouse.click(r.x, r.y); await sleep(60); await pg.mouse.click(r.x, r.y); }, 900);
  check('17q double tap on Play Next (slow MA) → a single play_media', plays(cs).length === 1, plays(cs).map((c) => c.data.enqueue).join());

  // 17r: stale race — slow album, Back, other album: the slow reply must not land in the wrong view
  await open(pg, '&latency=40&mqslow=transit');
  await typeQ('CHICAGO');
  await tapEl(searchTile('artists', 'Chicago')); await waitDet();
  await tapEl(albumTile('Chicago Transit Authority'));
  await tapEl(`${SD}.querySelector('[data-action="back"]')`);
  await tapEl(albumTile('Chicago X'));
  await sleep(1300);
  d = await det();
  check('17r stale race: slow album reply ignored after Back → other album shows only its own tracks', d.title === 'Chicago X' && d.tracks.includes('If You Leave Me Now') && !d.tracks.includes('25 or 6 to 4'), JSON.stringify(d.tracks));
  await tapEl(`${SD}.querySelector('[data-action="back"]')`);
  d = await det();
  check('17s …and the artist view underneath is intact', d.type === 'artist' && d.albums.length === 2);

  // 17t-v: without the Jukebox Kiosk integration (core Music Assistant only; an admin, so the card finds the entry)
  await open(pg, '&latency=40&kiosk=0&admin=1');
  await typeQ('CHICAGO');
  let n17 = await ncalls(pg); await tapEl(searchTile('albums', 'Chicago X')); await sleep(400); await waitDet(); cs = await all(n17);
  d = await det();
  check('17t no integration: album detail via labelled search fallback (artist filter)', d.src === 'search' && /Jukebox Kiosk integration is not set up/.test(d.note) && /search/.test(d.byline) && d.tracks.join() === 'If You Leave Me Now,Another Rainy Day in New York City'
    && cs.some((c) => c.s === 'search' && c.data.artist === 'Chicago'), `${JSON.stringify(d)} ${JSON.stringify(cs.filter((c) => c.s === 'search').map((c) => c.data))}`);
  await tapEl(`${SD}.querySelector('[data-action="back"]')`);
  await tapEl(searchTile('artists', 'Chicago')); await waitDet();
  d = await det();
  check('17u no integration: artist detail still has tracks (labelled search) + albums', d.src === 'search' && d.note && d.tracks.length >= 5 && d.albums.length === 3, JSON.stringify(d));
  await tapEl(`${SD}.querySelector('[data-action="back"]')`);
  await tapEl(searchTile('playlists', 'Chicago Blues Classics')); await waitDet();
  d = await det();
  cs = await act(async () => { await tapEl(detBtn('play')); await confirm(); }, 400);
  const pRadio = await pg.evaluate((b) => !!eval(b).querySelector('.da [data-action="radio"]'), SD);
  check('17v2 playlist detail has no Start radio (seed support not confirmed)', !pRadio);
  check('17v no integration: playlist detail explains why tracks are missing, Play still works', d.type === 'playlist' && /Jukebox Kiosk integration/.test(d.note) && d.tracks.length === 0 && plays(cs).length === 1 && plays(cs)[0].data.media_type === 'playlist', JSON.stringify(d));

  // 17w-x: the integration's track list fails
  await open(pg, '&latency=40&kfail=item_tracks');
  await typeQ('CHICAGO');
  await tapEl(searchTile('albums', 'Chicago X')); await waitDet();
  d = await det();
  check('17w track-list error on an album → labelled search fallback', d.src === 'search' && /couldn.t list/.test(d.note) && d.tracks.length === 2, JSON.stringify(d));
  await open(pg, '&latency=40&kfail=item_tracks');
  await typeQ('CHICAGO');
  await tapEl(searchTile('playlists', 'Chicago Blues Classics')); await waitDet();
  d = await det();
  const hasRetry = await pg.evaluate((dd) => !!eval(dd).querySelector('.note.err [data-action="retry"]'), SD);
  check('17x track-list error on a playlist → error note with Retry (no silent empty list)', !!d.err && hasRetry, d.err);

  // 17y: radio + podcasts in Search
  await open(pg, '&latency=40&radio=1&pods=1');
  await typeQ('CHICAGO');
  const stRow = searchRow('radio', 'WXRT Chicago 93.1 FM');
  // SOW 30 Nov 2026: the tap opens the station's pop-up (the same as a hold, with Play on); Open there opens the station sheet
  const HSO17 = `__card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot.querySelector('.it[data-action="open"]')`;
  cs = await act(async () => { await tapEl(searchTile('radio', 'WXRT Chicago 93.1 FM')); await sleep(300); await tapEl(HSO17); await sleep(300); });
  let menu = await pg.evaluate((sv) => [...eval(sv).shadowRoot.querySelectorAll('.menu .mi')].map((m) => m.dataset.action), SV);
  const radioIcons = await pg.evaluate((sv) => Object.fromEntries([...eval(sv).shadowRoot.querySelectorAll('.grp')].map((g) => [g.classList[1], [...g.querySelectorAll('.row')].map((r) => [...r.querySelectorAll('.ra-b:not(.ra-more)')].map((b) => b.dataset.act).join('+'))])), SV);
  const stName = await pg.evaluate(() => __card.shadowRoot.querySelector('jb-station').shadowRoot.querySelector('.nm')?.textContent.trim() ?? '');
  check('17y Search: tap a station row → its pop-up, Open → nothing played, no old menu; the station sheet opens (name trimmed of tabs)', plays(cs).length === 0 && menu.length === 0 && stName === 'WXRT Chicago 93.1 FM', JSON.stringify({ menu, stName }));
  await tapEl(`__card.shadowRoot.querySelector('jb-station').shadowRoot.querySelector('[data-action="close"]')`);
  check('17y2 no search row (radio, podcasts, playlists, artists, albums, tracks) has inline play or queue buttons (#85)',
    Object.values(radioIcons).every((g) => g.length && g.every((x) => x === '')), JSON.stringify(radioIcons));
  const geo35b = await pg.evaluate((sv) => eval(sv).shadowRoot.querySelectorAll('.row .ra-b, .row .ra-more').length, SV);
  check('17y3 search rows: no buttons at the end of any row', geo35b === 0, String(geo35b));
  // 0.7.9 #37: the queue has songs, so the station asks first ("This will replace your queue"); Replace plays it
  cs = await act(async () => { await tapEl(`${stRow}.querySelector('.rt')`); await sleep(300); await tapEl(HSO17); await sleep(300); await tapEl(`__card.shadowRoot.querySelector('jb-station').shadowRoot.querySelector('[data-action="play"]')`); }); // the row opens its pop-up, Open the station sheet; its Play asks first
  const stAsk = plays(cs).length === 0 && await pg.evaluate(() => !!__card.shadowRoot.querySelector('jb-station-confirm').shadowRoot.querySelector('.confirm[data-kind=station]'));
  check('17z0 station Play asks first when the queue has songs, nothing played yet', stAsk);
  cs = await act(() => tapEl(`__card.shadowRoot.querySelector('jb-station-confirm').shadowRoot.querySelector('[data-action="confirm"]')`));
  check('17z station Play → Replace → play_media radio enqueue replace (no radio_mode)', plays(cs).length === 1 && plays(cs)[0].data.media_type === 'radio' && plays(cs)[0].data.enqueue === 'replace' && !('radio_mode' in plays(cs)[0].data)
    && !(await pg.evaluate((sv) => !!eval(sv).shadowRoot.querySelector('.confirm'), SV)), JSON.stringify(plays(cs)[0]?.data));
  // Remove is hidden on radio rows
  const hasRemove = await pg.evaluate((r) => !!eval(r)?.querySelector('[data-act="remove"]'), stRow);
  check('17z2 station Remove control hidden on radio rows', !hasRemove);
  cs = await act(() => tapEl(searchTile('podcasts', 'Chicago Stories')), 400); await waitDet();
  d = await det();
  check('17za podcast → episodes detail via jukebox_kiosk/item_tracks, no play', plays(cs).length === 0 && d.type === 'podcast' && d.tracks.length === 4 && (await pg.evaluate(() => structuredClone(window.__ws))).some((m) => m.type === 'item_tracks' && /podcast/.test(m.uri)), JSON.stringify(d));
  const epIcons = await pg.evaluate((dd) => [...eval(dd).querySelectorAll('.list.tracks .row')].map((r) => [...r.querySelectorAll('.ra-b:not(.ra-more)')].map((b) => b.dataset.act).join('+')), SD);
  const podRadio = await pg.evaluate((dd) => !!eval(dd).querySelector('.da [data-action="radio"]'), SD);
  check('17za2 podcast detail: episodes have no inline buttons, header has no Start radio', epIcons.length === 4 && epIcons.every((x) => x === '') && !podRadio, JSON.stringify(epIcons));
  cs = await act(async () => { await viaSheet(`${SD}.querySelector('.list.tracks .row')`, 'replace'); await confirm(); });
  check('17zb episode Replace → confirm → play_media with the episode uri and no media_type (MA infers it)', plays(cs).length === 1 && /podcast_episode/.test(plays(cs)[0].data.media_id) && !('media_type' in plays(cs)[0].data), JSON.stringify(plays(cs)[0]?.data));

  // 17zc-ze: 1024x600, touch
  await open(pg, '&latency=40', { width: 1024, height: 600, isMobile: true, hasTouch: true });
  for (const c of 'CHICAGO') { const kr = await rectOf(pg, keyExpr(keyIdFor(c))); await pg.touchscreen.tap(kr.x, kr.y); await sleep(30); }
  await waitShown(pg, 'CHICAGO'); await sleep(150);
  await pg.screenshot({ path: V32 + 'search-list-1024x600.png' });
  cs = await act(() => tapEl(searchTile('artists', 'Chicago'), true), 500); await waitDet();
  d = await det();
  const fit = await pg.evaluate((dd) => { const r = eval(dd); const btns = [...r.querySelectorAll('.da button, .nav .back')].map((b) => b.getBoundingClientRect());
    return { minH: Math.min(...btns.map((b) => b.height)), inside: btns.every((b) => b.left >= 0 && b.right <= innerWidth + 0.5), over: r.querySelector('.scroll').scrollWidth - r.querySelector('.scroll').clientWidth }; }, SD);
  check('17zc 1024x600 touch: artist tap opens the detail, no play; buttons ≥ 40px tall and on screen, no sideways scroll', plays(cs).length === 0 && d.type === 'artist' && fit.minH >= 40 && fit.inside && fit.over <= 1, JSON.stringify(fit));
  await pg.screenshot({ path: V32 + 'search-artist-detail-1024x600.png' });
  const phRows = await pg.evaluate((dd) => [...eval(dd).querySelectorAll('.detail .row')].map((row) => ({ n: row.querySelectorAll('.ra-b').length, right: row.getBoundingClientRect().right, h: row.getBoundingClientRect().height })), SD);
  check('17zd 1024x600 detail rows: no inline buttons, inside the screen; rows ≥ 56 px', phRows.length > 5 && phRows.every((x) => x.n === 0 && x.right <= 1024.5 && x.h >= 56), JSON.stringify(phRows.slice(0, 2)));
  cs = await act(async () => { await tapEl(`${SD}.querySelector('.list.tracks .row .rt')`, true); }, 400);
  const sheetZd = await pg.evaluate((h) => !!eval(h).querySelector('.sh'), HSX);
  const csZd = await act(async () => { await tapEl(`${HSX}.querySelector('.it[data-action="radio"]')`, true); }, 300);
  d = await det();
  await pg.screenshot({ path: V32 + 'radio-confirm-1024x600.png' });
  check('17zd2 1024x600 touch: track row tap opens the pop-up; Start radio → confirmation, nothing sent', cs.length === 0 && csZd.length === 0 && sheetZd && d.confirm === 'radio' && d.menu.length === 0, JSON.stringify({ cs: cs.map((c) => c.s), csZd: csZd.map((c) => c.s), c: d.confirm, sheetZd }));
  cs = await act(() => tapEl(`${SD}.querySelector('.confirm [data-action="cancel"]')`, true));
  check('17zd3 1024x600 touch: Cancel sends nothing', cs.length === 0 && !(await det()).confirm);
  await tapEl(`${SD}.querySelector('[data-action="back"]')`, true);
  await viaSheet(searchRow('tracks', '25 or 6 to 4'), 'replace', true);
  await pg.screenshot({ path: V32 + 'replace-confirm-1024x600.png' });
  await tapEl(`${SVR}.querySelector('.confirm [data-action="cancel"]')`, true);
  // Browse: album detail at 1024x600 and 1280
  for (const vp of [{ width: 1024, height: 600, isMobile: true, hasTouch: true }, { width: 1280, height: 800 }]) {
    await open(pg, '&latency=40&tab=browse&lhome=0', vp);
    await pg.waitForFunction((b) => eval(b).querySelectorAll('.tile').length > 0, {}, BV);
    await tapEl(`${BV}.querySelector('[data-cat="album"]')`, vp.hasTouch);
    await sleep(300);
    cs = await act(() => tapEl(`[...${BV}.querySelectorAll('.tile')].find((t) => t.querySelector('b').textContent === 'Kind of Blue')`, vp.hasTouch), 500);
    const bd = await pg.evaluate((b) => eval(b).querySelector('jb-detail')?.shadowRoot.querySelectorAll('.list.tracks .row').length ?? 0, BV);
    if (vp.width === 1024) check('17ze Browse 1024x600: tap album → detail with tracks, no play', plays(cs).length === 0 && bd === 4, `rows=${bd}`);
    await pg.screenshot({ path: V32 + `browse-album-detail-${vp.width}x${vp.height}.png` });
    await viaSheet(`${BV}.querySelector('jb-detail').shadowRoot.querySelector('.list.tracks .row')`, 'replace', vp.hasTouch);
    await pg.screenshot({ path: V32 + `browse-detail-replace-confirm-${vp.width}x${vp.height}.png` });
    await tapEl(`${BV}.querySelector('jb-detail').shadowRoot.querySelector('.confirm [data-action="cancel"]')`, vp.hasTouch);
  }
  // Search list screenshot at 1280; Start radio from a search-row pop-up still goes behind the confirmation
  await open(pg, '&latency=40');
  await typeQ('CHICAGO');
  await pg.screenshot({ path: V32 + 'search-list-1280x800.png' });
  await open(pg, '&latency=40', { width: 1024, height: 600, isMobile: true, hasTouch: true });
  for (const c of 'CHICAGO') { const kr = await rectOf(pg, keyExpr(keyIdFor(c))); await pg.touchscreen.tap(kr.x, kr.y); await sleep(30); }
  await waitShown(pg, 'CHICAGO'); await sleep(150);
  const tr = searchRow('tracks', '25 or 6 to 4');
  const narrow = await pg.evaluate((e) => eval(e).querySelectorAll('.ra-b').length, tr);
  await pg.screenshot({ path: V32 + 'search-list-1024x600-touch.png' });
  cs = await act(() => viaSheet(tr, 'radio', true));
  const nKind = await confirmKind(SVR);
  const cs5 = await act(() => tapEl(`${SVR}.querySelector('.confirm [data-action="confirm"]')`, true));
  check('17zg 1024x600: a search row has no inline buttons; its pop-up Start radio → confirmation → radio_mode + replace', narrow === 0 && plays(cs).length === 0 && nKind === 'radio'
    && plays(cs5).length === 1 && plays(cs5)[0].data.radio_mode === true && plays(cs5)[0].data.enqueue === 'replace', `${narrow} kind=${nKind} ${JSON.stringify(plays(cs5)[0]?.data)}`);
  // every play_media this run used a valid HA media_type (the mock rejects anything else)
  const bad = (await all()).filter((c) => c.s === 'play_media' && !['artist', 'album', 'audiobook', 'folder', 'playlist', 'podcast', 'track', 'radio', undefined].includes(c.data.media_type));
  check('17zf play_media media_type always valid (or omitted)', bad.length === 0, JSON.stringify(bad));
  await pg.close();
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
await browser.close();
writeFileSync(SHOTS + 'results.json', JSON.stringify({ at: new Date().toString(), perKey, results }, null, 2));
console.log(`\n${results.length - failures}/${results.length} checks passed`);
process.exit(failures ? 1 : 0);
