// v0.7 Discover & Search e2e: search categories (podcasts, audiobooks; 0.7.11: genres and the genre page removed), radio "Stations by…" and the
// Discover rows, on the kiosk backend (dev/mock-kiosk.js + dev/mock-v07.js). Every flag is off by default; placeholder data only.
// Usage: (starts its own dev server on a free port; JB_PORT / JB_URL override) node test/v070.e2e.mjs
import puppeteer from 'puppeteer-core';
import { hermetic } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0, total = 0;
const pageErrors = [];
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });

const SV = `__card.shadowRoot.querySelector('jb-search').shadowRoot`;
const SD = `${SV}.querySelector('jb-detail')?.shadowRoot`;
const BR = `__card.shadowRoot.querySelector('jb-browse').shadowRoot`;
const BD = `${BR}.querySelector('jb-detail')?.shadowRoot`;
const ALL = { search_categories: ['tracks', 'artists', 'albums', 'playlists', 'radio', 'podcasts', 'audiobooks', 'genres'], radio_browse: true, discover: true };

async function open(query = '', cfg = {}, vp = { width: 1280, height: 800 }) {
  const page = await browser.newPage();
  await hermetic(page);
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.setViewport({ deviceScaleFactor: 1, ...vp });
  await page.goto(`${BASE}?layout=separate&fresh=1&latency=30&kiosk=1&pods=1&radio=1${query}&cfg=${encodeURIComponent(J(cfg))}`);
  await page.waitForFunction('window.__ready === true');
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('jukebox-card:rb:')).forEach((k) => localStorage.removeItem(k)));
  await sleep(200);
  return page;
}
async function tap(page, expr) {
  const r = await page.evaluate((expr) => { const el = eval(expr); if (!el) return null; el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width }; }, expr);
  if (!r || !r.w) throw new Error('no element to tap: ' + expr);
  await page.mouse.click(r.x, r.y);
  await sleep(80);
}
async function hold(page, expr, ms = 700) {
  const r = await page.evaluate((expr) => { const el = eval(expr); if (!el) return null; el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width }; }, expr);
  if (!r || !r.w) throw new Error('no element to hold: ' + expr);
  await page.mouse.move(r.x, r.y);
  await page.mouse.down();
  await sleep(ms);
  await page.mouse.up();
  await sleep(80);
}
const wait = (page, fn, timeout = 5000) => page.waitForFunction(fn, { timeout, polling: 40 }).then(() => true, () => false);
const ev = (page, expr) => page.evaluate((e) => eval(e), expr);
const maOf = (page, cmd) => page.evaluate((cmd) => window.__ws.filter((m) => m.type === 'ma' && m.command === cmd).map((m) => ({ ...m.args })), cmd);
const plays = (page) => page.evaluate(() => window.__calls.filter((c) => c.service === 'play_media').length);
const typeQ = async (page, q) => { await page.keyboard.type(q, { delay: 40 }); await sleep(400); };

// ---------------- 1. flags off: nothing new ----------------
{
  const p = await open('&tab=browse&lhome=0');
  await wait(p, `${BR}.querySelectorAll('.tile').length > 0`);
  const cats = await ev(p, `[...${BR}.querySelectorAll('.cats .fc')].map((b) => b.dataset.cat)`);
  check('F1 defaults: no Discover chip, no Stations-by row, no v0.7 MA reads', !cats.includes('discover') && !(await ev(p, `!!${BR}.querySelector('.modes')`))
    && (await maOf(p, 'music/recommendations')).length === 0 && (await maOf(p, 'music/browse')).length === 0, J(cats));
  await tap(p, `${BR}.querySelector('.cats .fc[data-cat="radio"]')`);
  check('F2 defaults: Radio has no mode chips', !(await ev(p, `!!${BR}.querySelector('.modes')`)));
  await p.close();
}
// ---------------- 2. search categories ----------------
{
  const p = await open('&tab=search', ALL);
  await typeQ(p, 'r');
  await wait(p, `${SV}.querySelectorAll('.cats .fc').length > 0`);
  const chips = await ev(p, `[...${SV}.querySelectorAll('.cats .fc')].map((b) => b.dataset.cat)`);
  check('S1 chips: All + the configured categories in order (0.9.0: Genres is a filter again, like MA)', J(chips) === J(['all', ...ALL.search_categories]), J(chips));
  await typeQ(p, 'ock'); await sleep(600);
  check('S2 0.9.0: genres configured + a backend that has them: MA music/search media_types [genre] (library only), genre rows shown',
    (await maOf(p, 'music/search')).some((a) => J(a.media_types) === J(['genre'])) && (await wait(p, `!!${SV}.querySelector('.row[data-group="genres"]')`)));
  await p.close();
}
// ---------------- 3. podcasts & audiobooks categories; genres need the flag + backend ----------------
{
  const p = await open('&tab=search', { search_categories: ['tracks', 'podcasts', 'audiobooks'] });
  await typeQ(p, 'mock');
  await wait(p, `${SV}.querySelector('.row[data-group="podcasts"]')`);
  const groups = await ev(p, `[...new Set([...${SV}.querySelectorAll('.row')].map((r) => r.dataset.group))]`);
  check('S4 podcasts + audiobooks found; nothing outside the configured categories', groups.every((x) => ['tracks', 'podcasts', 'audiobooks'].includes(x)) && groups.includes('audiobooks'), J(groups));
  check('S5 no genre search when genres is not listed', (await maOf(p, 'music/search')).every((a) => J(a.media_types) !== J(['genre'])));
  await p.close();
  const q = await open('&tab=search&kcaps=' + encodeURIComponent(J({ genres: false })), ALL);
  await typeQ(q, 'ro');
  await sleep(300);
  check('S6 backend without genres: no Genres chip, no genre search', !(await ev(q, `!!${SV}.querySelector('.cats .fc[data-cat="genres"]')`)) && (await maOf(q, 'music/search')).every((a) => J(a.media_types) !== J(['genre'])));
  await q.close();
}
// ---------------- 4. radio "Stations by…" ----------------
{
  const p = await open('&tab=browse&lhome=0', { radio_browse: ['popular', 'country', 'tag'], radio_country: 'de' });
  await wait(p, `${BR}.querySelector('.cats .fc[data-cat="radio"]')`);
  await tap(p, `${BR}.querySelector('.cats .fc[data-cat="radio"]')`);
  await wait(p, `${BR}.querySelector('.modes')`);
  const modes = await ev(p, `[...${BR}.querySelectorAll('.modes .fc')].map((b) => b.dataset.rmode)`);
  check('R1 mode chips: My stations + configured modes in order', J(modes) === J(['library', 'popular', 'country', 'tag']), J(modes));
  await tap(p, `${BR}.querySelector('.modes .fc[data-rmode="popular"]')`);
  await wait(p, `${BR}.querySelectorAll('.grid.radio .tile').length > 0`);
  const b1 = await maOf(p, 'music/browse');
  check('R2 Popular → music/browse radiobrowser://popularity/popular, stations as tiles, no Favorites/sort', b1.at(-1)?.path === 'radiobrowser://popularity/popular'
    && (await ev(p, `${BR}.querySelectorAll('.grid.radio .tile').length`)) === 24 && !(await ev(p, `!!${BR}.querySelector('.fc.sort')`)), J(b1));
  const names = await ev(p, `[...${BR}.querySelectorAll('.grid.radio .tile b')].map((b) => b.textContent)`);
  check('R3 station names trimmed, ".." never shown', names.every((n) => n === n.trim() && n !== '..'));
  const n0 = await plays(p);
  await tap(p, `${BR}.querySelector('.grid.radio .tile')`);
  // SOW 30 Nov 2026: a station tap opens the same pop-up as a hold (with Play on); its Open opens the station sheet (details, heart, Play); never plays
  const HSS = `__card.shadowRoot.querySelector('jb-hold-sheet').shadowRoot`;
  await wait(p, `!!${HSS}.querySelector('.it[data-action="open"]')`, 1500);
  const pop = await ev(p, `!!${HSS}.querySelector('.po') && !!${HSS}.querySelector('.it[data-action="open"]')`);
  await tap(p, `${HSS}.querySelector('.it[data-action="open"]')`);
  const STS = `__card.shadowRoot.querySelector('jb-station').shadowRoot`;
  await wait(p, `!!${STS}.querySelector('.sheet [data-action="play"]')`, 1500);
  check('R4 tapping a station opens its pop-up (Play on, Open), Open opens the station sheet (Play, no queue actions), nothing plays yet',
    pop && (await plays(p)) === n0 && !(await ev(p, `!!${BR}.querySelector('.menu')`)) && (await ev(p, `!!${STS}.querySelector('.sheet [data-action="play"]') && !${STS}.querySelector('[data-action="next"],[data-action="add"]')`)));
  await tap(p, `${STS}.querySelector('[data-action="close"]')`);
  await wait(p, `!${STS}.querySelector('.sheet')`, 1500);
  await tap(p, `${BR}.querySelector('.modes .fc[data-rmode="country"]')`);
  await wait(p, `/Stations in/.test(${BR}.querySelector('.rbt')?.textContent ?? '')`);
  const b2 = await maOf(p, 'music/browse');
  check('R5 Country opens the default (radio_country de) straight away', b2.at(-1)?.path === 'radiobrowser://category/country/de' && /Germany/.test(await ev(p, `${BR}.querySelector('.rbt').textContent`)), J(b2.at(-1)));
  await tap(p, `${BR}.querySelector('[data-action="rb-change"]')`);
  await wait(p, `${BR}.querySelectorAll('.row.fold').length > 5`);
  check('R6 Change → the country list (folders, no "..")', (await maOf(p, 'music/browse')).at(-1)?.path === 'radiobrowser://category/country'
    && !(await ev(p, `[...${BR}.querySelectorAll('.row.fold b')].some((b) => b.textContent === '..')`)));
  await tap(p, `${BR}.querySelector('.row.fold[data-path$="/jp"]')`);
  await wait(p, `/Japan/.test(${BR}.querySelector('.rbt')?.textContent ?? '') && ${BR}.querySelectorAll('.grid.radio .tile').length > 0`);
  check('R7 picking a country lists its stations', (await maOf(p, 'music/browse')).at(-1)?.path === 'radiobrowser://category/country/jp');
  await tap(p, `${BR}.querySelector('.modes .fc[data-rmode="tag"]')`);
  await wait(p, `${BR}.querySelectorAll('.tagc .fc').length > 5`);
  await tap(p, `${BR}.querySelector('.tagc .fc[data-path$="/jazz"]')`);
  await wait(p, `/jazz/.test(${BR}.querySelector('.rbt')?.textContent ?? '') && ${BR}.querySelectorAll('.grid.radio .tile').length > 0`);
  check('R8 Tag: chips → stations for the tag', (await maOf(p, 'music/browse')).at(-1)?.path === 'radiobrowser://category/tag/jazz');
  const nb = (await maOf(p, 'music/browse')).length;
  await tap(p, `${BR}.querySelector('.modes .fc[data-rmode="popular"]')`);
  await wait(p, `${BR}.querySelectorAll('.grid.radio .tile').length === 24`);
  check('R9 listings are cached (24 h): Popular again makes no MA call', (await maOf(p, 'music/browse')).length === nb, `${nb} → ${(await maOf(p, 'music/browse')).length}`);
  check('R10 cache in localStorage under jukebox-card:rb:v1:', await ev(p, `Object.keys(localStorage).some((k) => k === 'jukebox-card:rb:v1:radiobrowser--demo0004://popularity/popular')`));
  await tap(p, `${BR}.querySelector('.modes .fc[data-rmode="library"]')`);
  await wait(p, `${BR}.querySelector('.fc.sort')`);
  check('R11 My stations returns to the library list with Favorites + sort', await ev(p, `!!${BR}.querySelector('.fc[data-cat="favorites"]')`));
  await p.close();
}
{
  const p = await open('&tab=browse&lhome=0&rbfail=1', { radio_browse: true });
  await tap(p, `${BR}.querySelector('.cats .fc[data-cat="radio"]')`);
  await tap(p, `${BR}.querySelector('.modes .fc[data-rmode="popular"]')`);
  await wait(p, `${BR}.querySelector('.rberr')`);
  check('R12 Radio Browser down, no cached copy → error + Retry', await ev(p, `!!${BR}.querySelector('[data-action="rb-retry"]')`));
  await p.close();
  const q = await open('&tab=browse&lhome=0', { radio_browse: true });
  await q.evaluate(() => localStorage.setItem('jukebox-card:rb:v1:radiobrowser--demo0004://popularity/popular', JSON.stringify({ t: 1, d: { folders: [], stations: [{ media_type: 'radio', uri: 'radiobrowser://radio/00000000-0000-0000-0000-000000000001', name: 'Saved Placeholder FM' }] } })));
  await q.goto(q.url().replace('&tab=browse&lhome=0', '&tab=browse&lhome=0&rbfail=1').replace('fresh=1', 'fresh=0'));
  await q.waitForFunction('window.__ready === true');
  await tap(q, `${BR}.querySelector('.cats .fc[data-cat="radio"]')`);
  await tap(q, `${BR}.querySelector('.modes .fc[data-rmode="popular"]')`);
  await wait(q, `${BR}.querySelector('.grid.radio .tile')`);
  check('R13 refresh fails → the stale saved list is shown (+ toast)', /Saved Placeholder FM/.test(await ev(q, `${BR}.querySelector('.grid.radio').textContent`))
    && /saved list/.test(await ev(q, `${BR}.textContent`) ?? ''));
  await q.close();
  const g = await open('&tab=browse&lhome=0&kcaps=' + encodeURIComponent(J({ radio_browse: false })), { radio_browse: true });
  await tap(g, `${BR}.querySelector('.cats .fc[data-cat="radio"]')`);
  check('R14 backend without radio_browse: no mode chips', !(await ev(g, `!!${BR}.querySelector('.modes')`)));
  await g.close();
}
// ---------------- 5. Discover ----------------
{
  const p = await open('&tab=browse&lhome=0', { discover: true });
  await wait(p, `${BR}.querySelector('.drow')`);
  const cats = await ev(p, `[...${BR}.querySelectorAll('.cats .fc')].map((b) => b.dataset.cat)`);
  check('D1 Discover is the first chip and selected by default', cats[0] === 'discover' && (await ev(p, `${BR}.querySelector('.cats .fc.on')?.dataset.cat`)) === 'discover', J(cats));
  await wait(p, `${BR}.querySelector('.drow[data-loaded] .row')`);
  const rows = await ev(p, `[...${BR}.querySelectorAll('.drow')].map((r) => r.dataset.row)`);
  check('D2 default rows in order (library rows, missing ones skipped)', J(rows) === J(['in_progress', 'recently_played', 'recently_added_albums', 'favorite_playlists', 'favorite_radio', 'random_albums', 'most_played_tracks']), J(rows));
  const its = await maOf(p, 'music/recommendations/items');
  check('D3 rows load lazily: not every row fetched at once at 800 px tall', its.length >= 1 && its.length < rows.length && its.every((a) => a.provider === 'recommendations'), J(its));
  await ev(p, `${BR}.querySelector('.scroll').scrollTo({ top: 99999 })`);
  await wait(p, `window.__ws.filter((m) => m.command === 'music/recommendations/items').length >= 7`);
  check('D4 scrolling loads the remaining rows', (await maOf(p, 'music/recommendations/items')).length === 7);
  check('D5 one music/recommendations call (rows cached)', (await maOf(p, 'music/recommendations')).length === 1);
  const rp = await ev(p, `[...${BR}.querySelectorAll('.drow[data-row="in_progress"] .rp')].map((x) => x.getAttribute('aria-valuenow'))`);
  check('D6 Continue listening shows resume progress', rp.length >= 2 && rp.includes('35') && rp.includes('67'), J(rp));
  const n0 = await plays(p);
  await ev(p, `${BR}.querySelector('.scroll').scrollTo({ top: 0 })`); await sleep(100);
  await tap(p, `${BR}.querySelector('.drow[data-row="recently_added_albums"] .row')`);
  await wait(p, `${BD}?.querySelector('h2')`);
  { const tr0 = await ev(p, `${BR}.querySelector('jb-detail').trail?.[0]`); check('D7 album row opens the detail, never plays', (await plays(p)) === n0 && tr0 === 'Library · Discover', J({ tr0, n0, n: await plays(p) })); }
  await p.close();
}
{
  const p = await open('&tab=browse&lhome=0', { discover: true, library_views: { discover: 'tiles' } });
  await wait(p, `${BR}.querySelector('.drow')`);
  await wait(p, `${BR}.querySelector('.drow[data-loaded] .tile')`);
  const tRows = await ev(p, `[...${BR}.querySelectorAll('.drow')].map((r) => r.dataset.row)`);
  const tIts = await maOf(p, 'music/recommendations/items');
  check('D4t tiles: rows load lazily at 800 px tall', tIts.length >= 1 && tIts.length < tRows.length, J(tIts));
  await ev(p, `${BR}.querySelector('.scroll').scrollTo({ top: 99999 })`);
  await wait(p, `window.__ws.filter((m) => m.command === 'music/recommendations/items').length >= 7`);
  check('D4t tiles: scrolling loads the remaining rows', (await maOf(p, 'music/recommendations/items')).length === 7);
  const tRp = await ev(p, `[...${BR}.querySelectorAll('.drow[data-row="in_progress"] .rp')].map((x) => x.getAttribute('aria-valuenow'))`);
  check('D6t tiles: Continue listening shows resume progress', tRp.length >= 2 && tRp.includes('35') && tRp.includes('67'), J(tRp));
  const tN0 = await plays(p);
  await ev(p, `${BR}.querySelector('.scroll').scrollTo({ top: 0 })`); await sleep(100);
  await tap(p, `${BR}.querySelector('.drow[data-row="recently_added_albums"] .tile')`);
  await wait(p, `${BD}?.querySelector('h2')`);
  { const tr0 = await ev(p, `${BR}.querySelector('jb-detail').trail?.[0]`); check('D7t tiles: album tile opens the detail, never plays', (await plays(p)) === tN0 && tr0 === 'Library · Discover', J({ tr0, n0: tN0, n: await plays(p) })); }
  await p.close();
}
{
  const p = await open('&tab=browse&lhome=0', { discover: ['favorite_radio', 'mock_stream--XXXXXXXX:stations_for_you', 'never_played_tracks', 'no_such_row'] });
  await wait(p, `${BR}.querySelectorAll('.drow[data-loaded]').length >= 2`, 6000);
  await sleep(300);
  const rows = await ev(p, `[...${BR}.querySelectorAll('.drow')].map((r) => r.dataset.row)`);
  check('D8 custom list: provider:id rows, empty rows hidden, unknown rows skipped', J(rows) === J(['favorite_radio', 'stations_for_you']), J(rows));
  await p.close();
  const q = await open('&tab=browse&lhome=0&recfail=1', { discover: true });
  await wait(q, `/Discover unavailable/.test(${BR}.textContent)`);
  check('D9 recommendations fail → message + Retry', await ev(q, `!!${BR}.querySelector('[data-action="disc-retry"]')`));
  await q.close();
  const e = await open('&tab=browse&lhome=0&v07=empty', { discover: true });
  await ev(e, `${BR}.querySelector('.scroll').scrollTo({ top: 99999 })`);
  await wait(e, `/Nothing to discover yet/.test(${BR}.textContent)`, 6000);
  check('D10 every row empty → "Nothing to discover yet"', /Nothing to discover yet/.test(await ev(e, `${BR}.textContent`)));
  await e.close();
  const k = await open('&tab=browse&lhome=0&kcaps=' + encodeURIComponent(J({ discover: false })), { discover: true });
  await wait(k, `${BR}.querySelectorAll('.tile').length > 0`);
  check('D11 backend without discover: chip hidden, library category shown', !(await ev(k, `!!${BR}.querySelector('.fc[data-cat="discover"]')`)) && (await maOf(k, 'music/recommendations')).length === 0);
  await k.close();
}
// ---------------- 6. Autoplay ("don't stop the music"): the Queue always shows the switch when MA supports it ----------------
{
  const QV = `__card.shadowRoot.querySelector('jb-queue').shadowRoot`;
  const NV = `__card.shadowRoot.querySelector('jb-now').shadowRoot`;
  const AP = encodeURIComponent(J({ autoplay: true }));
  // nothing set: the pill is there as soon as the server supports it (no editor switch since 0.7.9 #58)
  const a = await open('&tab=queue&kcaps=' + AP);
  await wait(a, `${QV}.querySelectorAll('.qr').length > 0`);
  check('AP1 nothing set + server supports autoplay: the Autoplay pill shows', await wait(a, `!!${QV}.querySelector('.ap')`));
  await a.close();
  // server without autoplay: hidden
  const b = await open('&tab=queue');
  await wait(b, `${QV}.querySelectorAll('.qr').length > 0`);
  check('AP2 server lacks autoplay: hidden', !(await ev(b, `!!${QV}.querySelector('.ap')`)));
  await b.close();
  // server supports it: pill off -> tap -> on, set_autoplay sent for the card's entity; Now Playing shows the indicator
  const c = await open('&tab=queue&kcaps=' + AP);
  const shown = await wait(c, `${QV}.querySelector('.ap')`);
  check('AP3 pill shown, off, aria-pressed=false', shown && (await ev(c, `${QV}.querySelector('.ap').getAttribute('aria-pressed')`)) === 'false');
  await tap(c, `${QV}.querySelector('.ap')`);
  await wait(c, `${QV}.querySelector('.ap.on')`);
  const sent = await c.evaluate(() => window.__ws.filter((m) => m.type === 'set_autoplay').map((m) => ({ e: m.entity_id, on: m.enabled })));
  check('AP4 tap → jukebox_kiosk/set_autoplay {enabled: true}, pill on, no raw ma command',
    sent.length === 1 && sent[0].on === true && /^media_player\./.test(sent[0].e) && (await maOf(c, 'player_queues/autoplay')).length === 0, J(sent));
  await tap(c, `__card.shadowRoot.querySelector('.tab[data-tab="now"]')`);
  const ind = await wait(c, `${NV}.querySelector('.apb[data-state="on"]')`) && !/Autoplay/.test(await ev(c, `${NV}.querySelector('.upn')?.textContent ?? ''`));
  const ap = await ev(c, `(() => { const b = ${NV}.querySelector('.apb');
    return { has: !!b, state: b?.getAttribute('data-state'), tag: b?.tagName, action: b?.getAttribute('data-action'),
      tb: !!${NV}.querySelector('.tb[aria-label*="Autoplay"]'),
      upn: ${NV}.querySelector('.upn')?.textContent?.replace(/\s+/g, ' ') }; })()`);
  check('AP5 Now Playing: spot A read-only Autoplay status pill (same state as the Queue pill), Up next no longer says Autoplay, no 7th transport button',
    ind && ap.has && ap.state === 'on' && ap.tag === 'SPAN' && !ap.action && !ap.tb, J(ap));

  await c.close();
  // Autoplay style picker (feature autoplay_mode): a hold on the pill opens the sheet, playlist chooser, saves via set_autoplay_mode
  const noMode = await open('&tab=queue&kcaps=' + AP);
  await wait(noMode, `${QV}.querySelector('.ap')`);
  check('AP6 server without autoplay_mode: no style-picker hold (no aria-haspopup), no leftover chevron',
    (await ev(noMode, `${QV}.querySelector('.ap').getAttribute('aria-haspopup')`)) !== 'dialog'
    && !(await ev(noMode, `!!${QV}.querySelector('[data-action="autoplay-mode"]')`)));
  await noMode.close();
  const APM = encodeURIComponent(J({ autoplay: true, autoplay_mode: true }));
  const d = await open('&tab=queue&kcaps=' + APM);
  await wait(d, `${QV}.querySelector('[data-action="autoplay"]')`);
  await hold(d, `${QV}.querySelector('[data-action="autoplay"]')`);
  await wait(d, `${QV}.querySelectorAll('.aps .apo').length > 0`);
  const modes = await ev(d, `[...${QV}.querySelectorAll('.aps .apo')].map((b) => [b.dataset.mode, b.getAttribute('aria-checked'), b.querySelector('b').textContent])`);
  const cancel = await ev(d, `(() => { const b = ${QV}.querySelector('[data-action="ap-close"]'); return b && { text: b.textContent.replace(/\s+/g, ' ').trim(), inSheet: !!b.closest('.aps'), back: !!${QV}.querySelector('[data-action="ap-back"]') }; })()`);
  check('AP7 sheet lists Automatic / Similar music / My library / A playlist, current (MA default → auto) checked, no write yet',
    J(modes.map((m) => m[2])) === J(['Automatic', 'Similar music', 'My library', 'A playlist']) && modes[0][1] === 'true'
    && /default/.test(await ev(d, `${QV}.querySelector('.aps-note').textContent`))
    && (await d.evaluate(() => window.__ws.filter((m) => m.type === 'set_autoplay_mode').length)) === 0, J(modes));
  check('AP7b modes view: bottom Cancel row (data-action ap-close), no Back row',
    cancel && cancel.inSheet && /Cancel/.test(cancel.text) && !cancel.back, J(cancel));
  await tap(d, `${QV}.querySelector('.aps .apo[data-mode="library"]')`);
  await wait(d, `!${QV}.querySelector('.aps')`);
  let sm = await d.evaluate(() => window.__ws.filter((m) => m.type === 'set_autoplay_mode').map((m) => ({ e: m.entity_id, mode: m.mode, pl: m.playlist ?? null })));
  check('AP8 My library → set_autoplay_mode {mode: library}, sheet closes, toast', sm.length === 1 && sm[0].mode === 'library' && sm[0].pl === null
    && /^media_player\./.test(sm[0].e) && /My library/.test(await ev(d, `${QV}.querySelector('.toast')?.textContent ?? ''`)), J(sm));
  await hold(d, `${QV}.querySelector('[data-action="autoplay"]')`);
  await wait(d, `${QV}.querySelector('.aps .apo[data-mode="library"][aria-checked="true"]')`);
  await tap(d, `${QV}.querySelector('.aps .apo[data-mode="playlist"]')`);
  const chooser = await wait(d, `${QV}.querySelectorAll('.aps .apo[data-playlist]').length === 5`);
  const back = await ev(d, `(() => { const b = ${QV}.querySelector('[data-action="ap-back"]'); return b && { text: b.textContent.replace(/\s+/g, ' ').trim(), inSheet: !!b.closest('.aps'), cancel: !!${QV}.querySelector('[data-action="ap-close"]') }; })()`);
  check('AP9 A playlist → chooser of library playlists, nothing saved yet', chooser && (await ev(d, `${QV}.querySelector('#aps-t').textContent`)) === 'Choose a playlist'
    && (await d.evaluate(() => window.__ws.filter((m) => m.type === 'set_autoplay_mode').length)) === 1);
  check('AP9b playlist view: bottom Back row (data-action ap-back), no Cancel row',
    back && back.inSheet && /Back/.test(back.text) && !back.cancel, J(back));
  await tap(d, `${QV}.querySelectorAll('.aps .apo[data-playlist]')[2]`);
  await wait(d, `!${QV}.querySelector('.aps')`);
  sm = await d.evaluate(() => window.__ws.filter((m) => m.type === 'set_autoplay_mode').map((m) => ({ mode: m.mode, pl: m.playlist ?? null })));
  await hold(d, `${QV}.querySelector('[data-action="autoplay"]')`);
  await wait(d, `${QV}.querySelector('.aps .apo[data-mode="playlist"][aria-checked="true"]')`);
  check('AP10 playlist picked → {mode: playlist, playlist: uri}; reopening shows it checked with its name',
    sm.length === 2 && sm[1].mode === 'playlist' && sm[1].pl === 'library://playlist/903'
    && (await ev(d, `${QV}.querySelector('.aps .apo[data-mode="playlist"] small').textContent`)) === 'Rainy Day Jazz', J(sm));
  await d.keyboard.press('Escape');
  await tap(d, `${QV}.querySelector('.scrim')`).catch(() => undefined);
  check('AP11 scrim / Escape closes the sheet', await wait(d, `!${QV}.querySelector('.aps')`));
  await d.close();
  // no provider for similar tracks: Similar music is hidden; long-press on the pill opens the sheet without toggling
  const e = await open('&tab=queue&apsimilar=0&kcaps=' + APM, {}, { width: 1024, height: 600, isMobile: true, hasTouch: true });
  await wait(e, `${QV}.querySelector('.ap')`);
  const r = await e.evaluate((x) => { const b = eval(x).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, `${QV}.querySelector('.ap')`);
  await e.mouse.move(r.x, r.y); await e.mouse.down(); await sleep(700); await e.mouse.up(); await sleep(150);
  await wait(e, `${QV}.querySelectorAll('.aps .apo').length > 0`);
  const m2 = await ev(e, `[...${QV}.querySelectorAll('.aps .apo')].map((b) => b.dataset.mode)`);
  const sheet = await ev(e, `(() => { const b = ${QV}.querySelector('.aps'); if (!b) return null; const r = b.getBoundingClientRect(); return { h: Math.round(r.height), visible: r.height > 0 && getComputedStyle(b).display !== 'none' }; })()`);
  check('AP12 long-press opens the Autoplay sheet, Similar music hidden when MA cannot do it, pill not toggled',
    J(m2) === J(['auto', 'library', 'playlist']) && (await e.evaluate(() => window.__ws.filter((m) => m.type === 'set_autoplay').length)) === 0 && !!sheet?.visible, J([m2, sheet]));
  await e.close();
}
// ---------------- 7. Library home prototype, flag library_home ----------------
{
  const p = await open('&tab=browse', { library_home: false });
  await wait(p, `${BR}.querySelectorAll('.tile').length > 0`);
  check('LH1 library_home: false: tab says Library (0.7.2), chip row, no tile grid', (await ev(p, `__card.shadowRoot.querySelector('.tab[data-tab="browse"] span').textContent`)) === 'Library'
    && !(await ev(p, `!!${BR}.querySelector('.home')`)) && (await ev(p, `${BR}.querySelectorAll('.cats .fc').length`)) > 0);
  await p.close();
  {
    // 0.7.1 default: no library_home in the config → "Library" + the tile grid, and no "Browse" anywhere in the card's visible text
    const d = await open('&tab=browse');
    await wait(d, `${BR}.querySelectorAll('.lt').length > 0`);
    const navs = await ev(d, `[...__card.shadowRoot.querySelectorAll('.tab span')].map((s) => s.textContent.trim())`);
    const txt = await ev(d, `(() => { const out = []; const walk = (r) => { for (const el of r.querySelectorAll('*')) { if (el.shadowRoot) walk(el.shadowRoot); } out.push(r.textContent ?? ''); for (const el of r.querySelectorAll('[aria-label],[title]')) out.push((el.getAttribute('aria-label') ?? '') + ' ' + (el.getAttribute('title') ?? '')); }; walk(__card.shadowRoot); return out.join(' '); })()`);
    check('LH1d default (unset): tab "Library" with the home tiles, never "Browse" in the nav, labels or text', navs.includes('Library') && !navs.includes('Browse') && !/\bBrowse\b(?! by)/.test(txt), J(navs));
    await d.close();
  }
  const LH = { library_home: true };
  const q = await open('&tab=browse', LH);
  await wait(q, `${BR}.querySelectorAll('.lt').length > 0`);
  const tiles = await ev(q, `[...${BR}.querySelectorAll('.lt')].map((b) => b.dataset.tile)`);
  check('LH2 on: tab "Library", grid of Playlists/Artists/Albums/Radio/Search, no chip row', (await ev(q, `__card.shadowRoot.querySelector('.tab[data-tab="browse"] span').textContent`)) === 'Library'
    && J(tiles) === J(['playlist', 'artist', 'album', 'radio', 'search']) && !(await ev(q, `!!${BR}.querySelector('.cats .fc[data-cat]')`)), J(tiles));
  const sz = await ev(q, `(() => { const b = ${BR}.querySelector('.lt').getBoundingClientRect(); return [b.width, b.height]; })()`);
  check('LH3 tiles are big touch targets (≥ 160 px tall)', sz[0] >= 200 && sz[1] >= 160, J(sz));
  await tap(q, `${BR}.querySelector('.lt[data-tile="album"]')`);
  await wait(q, `${BR}.querySelectorAll('.tile').length > 0`);
  check('LH4 a tile opens its list with a back button and its title', (await ev(q, `${BR}.querySelector('.lt-title')?.textContent`)) === 'Albums'
    && (await ev(q, `!!${BR}.querySelector('[data-act="home"]')`)) && !(await ev(q, `!!${BR}.querySelector('.home')`)));
  await tap(q, `${BR}.querySelector('[data-act="home"]')`);
  check('LH5 back returns to the grid', await wait(q, `!!${BR}.querySelector('.home')`));
  await tap(q, `${BR}.querySelector('.lt[data-tile="artist"]')`);
  await wait(q, `!!${BR}.querySelector('[data-act="home"]')`);
  await tap(q, `__card.shadowRoot.querySelector('.tab[data-tab="browse"]')`);
  check('LH6 tapping the Library tab again goes back to the grid', await wait(q, `!!${BR}.querySelector('.home')`));
  await tap(q, `${BR}.querySelector('.lt[data-tile="radio"]')`);
  const empty = await wait(q, `/No stations yet/.test(${BR}.querySelector('.empty')?.textContent ?? '')`);
  check('LH7 Radio tile opens My stations (empty library → the favourites hint, no search fallback)', empty && (await maOf(q, 'music/search')).length === 0);
  await tap(q, `${BR}.querySelector('[data-act="home"]')`);
  await tap(q, `${BR}.querySelector('.lt[data-tile="search"]')`);
  check('LH8 Search tile opens the Search tab with the keyboard up', (await wait(q, `__card.shadowRoot.querySelector('.tab.active')?.dataset.tab === 'search'`))
    && !(await ev(q, `${SV}.querySelector('.sx').classList.contains('kb-hidden')`)));
  await q.close();
  const r = await open('&tab=browse', { ...LH, library_label: 'Music', search_categories: ALL.search_categories, discover: true,
    library_tiles: ['discover', { tile: 'playlist', label: 'Mixes' }, 'genre', 'podcast', 'search'] });
  await wait(r, `${BR}.querySelectorAll('.lt').length > 0`);
  const t2 = await ev(r, `[...${BR}.querySelectorAll('.lt')].map((b) => b.dataset.tile + ':' + b.querySelector('.ltl').textContent)`);
  check('LH9 configured order, custom labels, custom tab name; Discover is a tile, not a takeover; no Genres tile (0.7.11)', J(t2) === J(['discover:Discover', 'playlist:Mixes', 'podcast:Podcasts', 'search:Search']) /* 0.7.11: a configured 'genre' tile is ignored */
    && (await ev(r, `__card.shadowRoot.querySelector('.tab[data-tab="browse"] span').textContent`)) === 'Music', J(t2));
  await tap(r, `${BR}.querySelector('.lt[data-tile="discover"]')`);
  check('LH10 Discover tile opens the Discover rows', await wait(r, `${BR}.querySelectorAll('.drow, [data-row]').length > 0`));
  // 0.7.11: LH11 (the Genres tile) removed with the genre page
  await r.close();
  const g = await open('&tab=browse&nolib=1', { ...LH, library_tiles: ['playlist', 'artist', 'album', 'radio', 'track', 'search'] });
  await wait(g, `${BR}.querySelectorAll('.lt').length > 0 && [...${BR}.querySelectorAll('.lt')].length < 3`, 4000);
  const gt = await ev(g, `[...${BR}.querySelectorAll('.lt')].map((b) => b.dataset.tile)`);
  check('LH12 guest without library reads: only the Search tile', J(gt) === J(['search']), J(gt));
  await g.close();
}
check('no page errors', pageErrors.length === 0, J(pageErrors.slice(0, 3)));
await browser.close();
console.log(`\n${total - failures}/${total} v0.7 checks passed`);
process.exit(failures ? 1 : 0);
