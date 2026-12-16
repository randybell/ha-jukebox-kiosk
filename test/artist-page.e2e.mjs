// JAD-27 artist page (approved SOW): with the Jukebox Kiosk integration the artist page lists the artist's own tracks
// (jukebox_kiosk/item_tracks) and albums (jukebox_kiosk/item_albums), both asked for at once with the artist's exact uri, and
// never calls music_assistant.search (not for albums, not for tracks, not on empty or error). No "found by searching" note,
// no "matched by search" label. A library artist with no library albums gets its linked service's albums (server side,
// played by the mock). Both lists failing: "Couldn't load this artist. Check Music Assistant." with Retry; one failing: the
// other list plus an error with Retry for the failed one. An older integration without the artist_albums capability: a clean
// error, no name search. "Filter by" (Library) and "Search in" (Search) keep using the same artist loader.
// 1024x600 only, touch, mouse and keyboard; Chromium (puppeteer-core) and WebKit (Playwright: PW_DIR, default /tmp/pw;
// without it the WebKit run is reported as skipped). Mock data only (dev/mock-hass.js artistfx=1): generic names.
// Usage: node test/artist-page.e2e.mjs
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { hermetic, svgFor } from './intercept.mjs';
import { devIndex } from './serve.mjs';

const BASE = await devIndex();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let failures = 0, total = 0;
const pageErrors = [];
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const VP = { width: 1024, height: 600 };

const PW_DIR = process.env.PW_DIR ?? '/tmp/pw';
let webkit = null;
if (existsSync(`${PW_DIR}/node_modules/playwright`)) ({ webkit } = createRequire(`${PW_DIR}/`)('playwright'));
async function chromium() {
  const b = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
  return { name: 'Chromium', close: () => b.close(), async page(q) {
    const p = await b.newPage(); await hermetic(p);
    p.on('pageerror', (e) => pageErrors.push(e.message));
    await p.setViewport({ ...VP, deviceScaleFactor: 1, hasTouch: true });
    await p.goto(BASE + q); return p;
  } };
}
async function wk() {
  const b = await webkit.launch();
  return { name: 'WebKit', close: () => b.close(), async page(q) {
    const ctx = await b.newContext({ viewport: VP, hasTouch: true });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => pageErrors.push(e.message));
    await p.route('**/*', (r) => { const u = new URL(r.request().url()); return (u.hostname === '127.0.0.1' && !u.pathname.startsWith('/api/')) || u.protocol === 'data:'
      ? r.continue() : r.fulfill({ status: 200, contentType: 'image/svg+xml', body: svgFor(u.href) }); });
    await p.goto(BASE + q); p.close = () => ctx.close(); return p;
  } };
}

const CARD = `__card.shadowRoot`;
const BRH = `${CARD}.querySelector('jb-browse')`;
const BR = `${BRH}.shadowRoot`;
const BD = `${BR}.querySelector('jb-detail')?.shadowRoot`;
const SVH = `${CARD}.querySelector('jb-search')`;
const SV = `${SVH}.shadowRoot`;
const SD = `${SV}.querySelector('jb-detail')?.shadowRoot`;
const ev = (p, e) => p.evaluate((x) => eval(x), e);
async function wait(p, e, ms = 6000) { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(p, e).catch(() => false)) return true; await sleep(50); } return false; }
const center = (p, expr) => p.evaluate((e) => { const el = eval(e); if (!el) return null; el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width }; }, expr);
/** one press by touch, mouse, or keyboard (focus the button, Enter) */
async function press(p, kind, expr) {
  if (kind === 'key') { if (!(await ev(p, `!!(${expr})`).catch(() => false))) { console.log('NOTE  nothing to press: ' + expr.slice(-80)); return false; } await ev(p, `${expr}.focus()`); await p.keyboard.press('Enter'); await sleep(150); return true; }
  const c = await center(p, expr);
  if (!c || !c.w) { console.log('NOTE  nothing to press: ' + expr.slice(-80)); return false; }
  if (kind === 'touch') await p.touchscreen.tap(c.x, c.y); else await p.mouse.click(c.x, c.y);
  await sleep(150);
}
/** rows and tiles are pressed by touch or mouse; 'key' runs use the mouse to get there, then the keyboard on buttons */
const navK = (kind) => (kind === 'key' ? 'mouse' : kind);
// music_assistant.search calls since the artist was opened (the dev page's own start-up probe is not the artist page's)
const searches = (p) => ev(p, `window.__calls.slice(window.__sBase ?? 0).filter((c) => c.domain === 'music_assistant' && c.service === 'search').length`);
const sent = (p, type) => ev(p, `window.__ws.filter((m) => m.type === ${J(type)}).map((m) => m.uri)`);
const det = (p, R = BD) => ev(p, `(() => { const r = ${R}; if (!r || !r.querySelector('.detail')) return null; const q = (s) => [...r.querySelectorAll(s)];
  const t = (el) => el ? el.textContent.replace(/\\s+/g, ' ').trim() : '';
  const nm = (el) => { const b = el.querySelector('b'); if (!b) return ''; const c = b.cloneNode(true); c.querySelector('.ver')?.remove(); return c.textContent.trim(); };
  return { uri: r.querySelector('.detail').dataset.uri, loading: r.querySelector('.detail').hasAttribute('data-loading'), src: r.querySelector('.detail').dataset.src,
    albums: q('.albums [data-type="album"]').map(nm), tracks: q('.tracks [data-type="track"]').map(nm), heads: q('h3.eyebrow').map((h) => t(h)),
    err: t(r.querySelector('.note.err:not([data-part])')), albumsErr: t(r.querySelector('.note.err[data-part="albums"]')), tracksErr: t(r.querySelector('.note.err[data-part="tracks"]')),
    retry: q('[data-action="retry"]').map((b) => b.dataset.part ?? 'page'), note: t(r.querySelector('.note.src')), matched: !!r.querySelector('h3 em'),
    meta: t(r.querySelector('.meta')), noAlbums: !!r.querySelector('.noalbums'), noTracks: !!r.querySelector('.notracks') }; })()`);
const URL0 = '?fresh=1&latency=30&artistfx=1&layout=separate&tab=browse&lhome=0';
const ready = (p) => wait(p, 'window.__ready === true', 10000);
const loaded = (R) => `(() => { const r = ${R}; return !!(r && r.querySelector('.detail') && !r.querySelector('.detail').hasAttribute('data-loading')); })()`;
async function libArtist(p, kind, name) {
  await ready(p); await sleep(250);
  await wait(p, `${BR}.querySelector('.cats .fc[data-cat="artist"]')`);
  await press(p, navK(kind), `${BR}.querySelector('.cats .fc[data-cat="artist"]')`);
  const tile = `[...${BR}.querySelectorAll('[data-type="artist"]')].find((x) => (x.querySelector('b')?.textContent ?? '').trim() === ${J(name)})`;
  await wait(p, tile);
  await ev(p, 'window.__sBase = window.__calls.length');
  await press(p, navK(kind), tile);
  await wait(p, loaded(BD));
  await sleep(150);
}

async function suite(make) {
  const E = await make();
  const tag = (k) => `${E.name}/${k}`;

  // 1. a library artist: both lists from the integration, at once, with the exact uri; never a search
  for (const kind of ['touch', 'mouse', 'key']) {
    const p = await E.page(URL0);
    await libArtist(p, kind, 'Test Artist');
    const d = await det(p);
    const s0 = await searches(p);
    const t = await sent(p, 'item_tracks'), a = await sent(p, 'item_albums');
    check(`AP1 [${tag(kind)}] artist page asks item_tracks and item_albums once each, with the artist's exact uri`,
      !!d && t.length === 1 && a.length === 1 && t[0] === d.uri && a[0] === d.uri && /^library:\/\/artist\//.test(d.uri), J({ t, a, uri: d?.uri }));
    check(`AP2 [${tag(kind)}] zero music_assistant.search calls on artist open`, s0 === 0, `searches=${s0}`);
    check(`AP3 [${tag(kind)}] albums are the library artist's own, newest first (the Apple Music-only album is left out)`,
      J(d?.albums) === J(['Test Album 2', 'Test Album 1']), J(d?.albums));
    check(`AP4 [${tag(kind)}] top tracks listed; headings "Albums" and "Top tracks"; header count "3 tracks"`,
      J(d?.tracks) === J(['Test Track 1', 'Test Track 2', 'Test Track 3']) && J(d?.heads) === J(['Albums', 'Top tracks']) && d?.meta === '3 tracks', J(d));
    check(`AP5 [${tag(kind)}] no "found by searching" note, no "matched by search", no error`, !!d && !d.note && !d.matched && !d.err && !d.albumsErr && !d.tracksErr && d.src === 'kiosk', J(d));
    await p.close();
  }

  // 2. library artist with no library albums and no tracks: the linked service's albums; "No tracks found."; still no search
  for (const kind of ['touch', 'mouse']) {
    const p = await E.page(URL0);
    await libArtist(p, kind, 'Test Artist 2');
    const d = await det(p);
    check(`AP6 [${tag(kind)}] library artist with 0 library albums shows the linked service's albums, newest first`,
      J(d?.albums) === J(['Test Album 5', 'Test Album 4']), J(d?.albums));
    check(`AP7 [${tag(kind)}] empty tracks: "No tracks found.", no header track count, no note`, !!d && d.noTracks && d.tracks.length === 0 && !d.meta && !d.note && !d.matched, J(d));
    check(`AP8 [${tag(kind)}] zero music_assistant.search calls on empty tracks`, (await searches(p)) === 0);
    await p.close();
  }

  // 3. both lists fail: the page's error with Retry; Retry asks both again; nothing searched
  for (const kind of ['touch', 'mouse', 'key']) {
    const p = await E.page(URL0 + '&kfail=item_tracks,item_albums');
    await libArtist(p, kind, 'Test Artist');
    let d = await det(p);
    check(`AP9 [${tag(kind)}] both fail: "Couldn't load this artist. Check Music Assistant." with Retry, no Albums/empty states`,
      !!d && /^Couldn.t load this artist\. Check Music Assistant\./.test(d.err) && J(d.retry) === J(['page']) && !d.heads.includes('Albums') && !d.noAlbums && !d.noTracks, J(d));
    check(`AP10 [${tag(kind)}] both fail: zero music_assistant.search calls`, (await searches(p)) === 0);
    await ev(p, `window.__kfail = ''`);
    await press(p, kind, `${BD}.querySelector('[data-action="retry"]')`);
    await wait(p, `${BD}.querySelectorAll('.albums [data-type="album"]').length === 2`);
    d = await det(p);
    check(`AP11 [${tag(kind)}] Retry asks both lists again and shows them`, (await sent(p, 'item_tracks')).length === 2 && (await sent(p, 'item_albums')).length === 2
      && d.albums.length === 2 && d.tracks.length === 3 && !d.err && (await searches(p)) === 0, J(d));
    await p.close();
  }

  // 4. albums fail only: tracks shown, the albums error with its own Retry
  for (const kind of ['touch', 'mouse', 'key']) {
    const p = await E.page(URL0 + '&kfail=item_albums');
    await libArtist(p, kind, 'Test Artist');
    let d = await det(p);
    check(`AP12 [${tag(kind)}] albums fail: the tracks show, plus "Couldn't load the albums." with Retry under Albums`,
      !!d && d.tracks.length === 3 && /^Couldn.t load the albums\. Check Music Assistant\./.test(d.albumsErr) && J(d.retry) === J(['albums']) && !d.err && !d.noAlbums && d.meta === '3 tracks', J(d));
    check(`AP13 [${tag(kind)}] albums fail: zero music_assistant.search calls`, (await searches(p)) === 0);
    await ev(p, `window.__kfail = ''`);
    await press(p, kind, `${BD}.querySelector('[data-action="retry"][data-part="albums"]')`);
    await wait(p, `${BD}.querySelectorAll('.albums [data-type="album"]').length === 2`);
    d = await det(p);
    check(`AP14 [${tag(kind)}] albums Retry asks only item_albums again; albums appear, tracks untouched`,
      (await sent(p, 'item_albums')).length === 2 && (await sent(p, 'item_tracks')).length === 1 && J(d.albums) === J(['Test Album 2', 'Test Album 1']) && d.tracks.length === 3 && !d.albumsErr, J(d));
    await p.close();
  }

  // 5. tracks fail only: albums shown, the tracks error with its own Retry
  for (const kind of ['touch', 'mouse', 'key']) {
    const p = await E.page(URL0 + '&kfail=item_tracks');
    await libArtist(p, kind, 'Test Artist');
    let d = await det(p);
    check(`AP15 [${tag(kind)}] tracks fail: the albums show, plus "Couldn't load the top tracks." with Retry; no track count`,
      !!d && J(d.albums) === J(['Test Album 2', 'Test Album 1']) && /^Couldn.t load the top tracks\. Check Music Assistant\./.test(d.tracksErr) && J(d.retry) === J(['tracks']) && !d.err && !d.noTracks && !d.meta, J(d));
    check(`AP16 [${tag(kind)}] tracks fail: zero music_assistant.search calls, no search note`, (await searches(p)) === 0 && !!d && !d.note && !d.matched);
    await ev(p, `window.__kfail = ''`);
    await press(p, kind, `${BD}.querySelector('[data-action="retry"][data-part="tracks"]')`);
    await wait(p, `${BD}.querySelectorAll('.tracks [data-type="track"]').length === 3`);
    d = await det(p);
    check(`AP17 [${tag(kind)}] tracks Retry asks only item_tracks again; tracks and the count appear`,
      (await sent(p, 'item_tracks')).length === 2 && (await sent(p, 'item_albums')).length === 1 && d.tracks.length === 3 && d.meta === '3 tracks' && !d.tracksErr, J(d));
    await p.close();
  }

  // 6. an older integration (no artist_albums capability): a clean albums error, item_albums never sent, no search
  for (const kind of ['touch', 'mouse']) {
    const p = await E.page(URL0 + '&kcaps=' + encodeURIComponent(J({ artist_albums: false })));
    await libArtist(p, kind, 'Test Artist');
    const d = await det(p);
    check(`AP18 [${tag(kind)}] older integration: tracks show, "Couldn't load the albums. Update the Jukebox Kiosk integration.", no name search`,
      !!d && d.tracks.length === 3 && /Update the Jukebox Kiosk integration/.test(d.albumsErr) && (await sent(p, 'item_albums')).length === 0 && (await searches(p)) === 0 && !d.note, J(d));
    await p.close();
  }

  // 7. Library "Filter by Test Artist": the filter's items come from the same loader (the artist page's lists), no search
  for (const kind of ['touch', 'mouse', 'key']) {
    const p = await E.page(URL0 + '&cfg=' + encodeURIComponent(J({ library_view: 'tiles' })));
    await libArtist(p, kind, 'Test Artist');
    const scope = `${BD}.querySelector('.da .scope')`;
    const label = await ev(p, `${scope}?.textContent.trim()`);
    await press(p, kind, scope);
    const on = await wait(p, `${BR}.querySelector('.sc[data-scope="artist"]') && ${BR}.querySelectorAll('.grid.album .tile').length > 0`);
    const albums = await ev(p, `[...${BR}.querySelectorAll('.grid.album .tile b')].map((b) => b.textContent.trim())`);
    check(`AP19 [${tag(kind)}] "Filter by Test Artist" filters the Library to the artist's albums; no music_assistant.search`,
      label === 'Filter by Test Artist' && on && albums.includes('Test Album 2') && albums.includes('Test Album 1') && !albums.some((n) => !/^Test Album/.test(n)) && (await searches(p)) === 0, J({ label, on, albums }));
    check(`AP20 [${tag(kind)}] the filter reused the artist page's lists (no second item_tracks / item_albums)`,
      (await sent(p, 'item_tracks')).length === 1 && (await sent(p, 'item_albums')).length === 1, J({ t: await sent(p, 'item_tracks'), a: await sent(p, 'item_albums') }));
    await p.close();
  }

  // 8. Search tab: the artist page from a search result, then "Search in Test Artist" (the query is typed on the hardware keyboard in every run)
  for (const kind of ['touch', 'mouse', 'key']) {
    const p = await E.page('?fresh=1&latency=30&artistfx=1&layout=separate&tab=search');
    await ready(p); await sleep(250);
    await ev(p, `${SVH}.focusSearch?.()`);
    await p.keyboard.type('TEST ARTIST', { delay: 30 }); await sleep(500);
    const row = `[...${SV}.querySelectorAll('.row[data-group="artists"]')].find((r) => (r.querySelector('.rt b')?.textContent ?? '').trim() === 'Test Artist')`;
    await wait(p, row);
    await ev(p, 'window.__sBase = window.__calls.length');
    await press(p, navK(kind), `${row}.querySelector('.rt')`);
    await wait(p, loaded(SD));
    await sleep(300);
    const d = await det(p, SD);
    check(`AP21 [${tag(kind)}] Search tab: the artist page lists the same albums and tracks; opening it made no search call`,
      !!d && J(d.albums) === J(['Test Album 2', 'Test Album 1']) && d.tracks.length === 3 && (await searches(p)) === 0 && !d.note && !d.matched, J({ d, searches: await searches(p) }));
    const scope = `${SD}.querySelector('.da .scope')`;
    const label = await ev(p, `${scope}?.textContent.trim()`);
    // in the search host Enter opens the top result, so the keyboard run clicks this button (as artist-filter-clear does)
    await press(p, navK(kind), scope);
    const on = await wait(p, `${SV}.querySelector('.sc[data-scope="artist"]') && !${SV}.querySelector('jb-detail')`);
    check(`AP22 [${tag(kind)}] "Search in Test Artist" scopes Search to the artist with the page's lists (no second item_tracks / item_albums)`,
      label === 'Search in Test Artist' && on && (await sent(p, 'item_tracks')).length === 1 && (await sent(p, 'item_albums')).length === 1, J({ label, on }));
    await p.close();
  }
  await E.close();
}

for (const make of [chromium, ...(webkit ? [wk] : [])]) await suite(make);
if (!webkit) console.log(`NOTE  WebKit skipped: Playwright not found in ${PW_DIR} (set PW_DIR)`);
if (pageErrors.length) { console.log('PAGE ERRORS', J(pageErrors)); failures++; }
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
