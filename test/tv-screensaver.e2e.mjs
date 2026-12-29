// End-to-end tests for the standalone TV screensaver page at 1920x1080 and 1024x600 (SOW section 13.3).
// Usage: node test/tv-screensaver.e2e.mjs
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './themes-lib.mjs';

const TV_JS = readFileSync(fileURLToPath(new URL('../custom_components/jukebox_kiosk/www/jukebox-tv.js', import.meta.url)));
// Minimal valid 1x1 PNG
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

let failures = 0, total = 0;
const check = (name, ok, info = '') => {
  total++;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
};

function createMockTvServer() {
  let stateStatus = 200;
  let stateDelayMs = 0;
  let stateBody = null;
  let lyricsStatus = 200;
  let lyricsBody = { track_key: 'qi:t1', kind: 'none', lines: [] };
  let artStatus = 200;
  let artRequests = 0;
  let stateRequests = 0;
  const sockets = new Set();

  const handler = async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/favicon.ico') { res.writeHead(204).end(); return; }
    if (u.pathname === '/jukebox_kiosk_static/jukebox-tv.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
      res.end(TV_JS);
      return;
    }
    if (u.pathname === '/api/jukebox_kiosk/tv') {
      const player = u.searchParams.get('player') ?? '';
      const lyrics = u.searchParams.get('lyrics') !== '0';
      const cfg = JSON.stringify({ player, lyrics })
        .replace(/&/g, '\\u0026').replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
      const html =
        '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>Jukebox</title>' +
        '<style>html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden;}' +
        'jb-tv-page{display:block;width:100%;height:100%;}</style></head><body>' +
        '<jb-tv-page></jb-tv-page>' +
        `<script>window.__JB_TV_CONFIG__=${cfg};</script>` +
        '<script type="module" src="/jukebox_kiosk_static/jukebox-tv.js?v=2.0.0-dev.11"></script></body></html>';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(html);
      return;
    }
    if (u.pathname === '/api/jukebox_kiosk/tv/state') {
      stateRequests++;
      if (stateDelayMs > 0) await sleep(stateDelayMs);
      if (stateStatus !== 200) {
        res.writeHead(stateStatus, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ error: stateStatus === 404 ? 'player_not_found' : stateStatus === 503 ? 'ma_offline' : 'forbidden' }));
        return;
      }
      const body = { ...stateBody, server_time: Date.now() / 1000 };
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
      return;
    }
    if (u.pathname === '/api/jukebox_kiosk/tv/lyrics') {
      res.writeHead(lyricsStatus, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(lyricsBody));
      return;
    }
    if (u.pathname === '/api/jukebox_kiosk/tv/art') {
      artRequests++;
      if (artStatus !== 200) {
        res.writeHead(artStatus, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'private, max-age=3600' });
      res.end(PNG_1X1);
      return;
    }
    res.writeHead(404).end('not found');
  };

  let server;
  let port = 0;
  const start = async (fixedPort = 0) => {
    server = createServer(handler);
    server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
    await new Promise((resolve) => server.listen(fixedPort, '127.0.0.1', resolve));
    port = server.address().port;
    return `http://127.0.0.1:${port}`;
  };
  const stop = async () => {
    for (const s of sockets) s.destroy();
    await new Promise((resolve) => server.close(resolve));
  };

  return {
    start,
    stop,
    get port() { return port; },
    get artRequests() { return artRequests; },
    get stateRequests() { return stateRequests; },
    resetCounts() { artRequests = 0; stateRequests = 0; },
    set(opts) {
      if ('stateStatus' in opts) stateStatus = opts.stateStatus;
      if ('stateDelayMs' in opts) stateDelayMs = opts.stateDelayMs;
      if ('stateBody' in opts) stateBody = opts.stateBody;
      if ('lyricsStatus' in opts) lyricsStatus = opts.lyricsStatus;
      if ('lyricsBody' in opts) lyricsBody = opts.lyricsBody;
      if ('artStatus' in opts) artStatus = opts.artStatus;
    },
  };
}

const baseState = (over = {}) => ({
  player: 'media_player.test_speaker_1',
  available: true,
  state: 'playing',
  track_key: 'qi:t1',
  title: 'Test Track',
  artist: 'Test Artist',
  album: 'Test Album',
  duration: 245,
  position: 15,
  art: true,
  radio: false,
  lyrics: 'ready',
  clock: { language: 'en', time_zone: 'America/Chicago', hour_cycle: 'h12' },
  ...over,
});

// WCAG relative luminance and contrast ratio, from a computed CSS colour ("rgb(...)" / "rgba(...)") composited over a background.
const rgba = (c) => { const m = String(c ?? '').match(/[\d.]+/g)?.map(Number) ?? []; return { r: m[0] ?? 0, g: m[1] ?? 0, b: m[2] ?? 0, a: m.length > 3 ? m[3] : 1 }; };
const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const over = (c, bg) => ({ r: c.r * c.a + bg.r * (1 - c.a), g: c.g * c.a + bg.g * (1 - c.a), b: c.b * c.a + bg.b * (1 - c.a), a: 1 });
const contrast = (fg, bgCss) => { const bg = rgba(bgCss); const l1 = lum(over(rgba(fg), bg)), l2 = lum(bg); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
const lightOnDark = (colors, bgCss, min = 3) => colors.length > 0 && colors.every((c) => { const x = rgba(c); return Math.min(x.r, x.g, x.b) >= 128 && contrast(c, bgCss) >= min; });
const J2 = (x) => JSON.stringify(x);

const SNAP = () => {
  const host = document.querySelector('jb-tv-page');
  const root = host?.shadowRoot;
  const amb = root?.querySelector('.amb');
  if (!amb) return null;
  const bg = amb.querySelector('.sv-bg');
  const ly = amb.querySelector('jb-lyrics');
  const lyRoot = ly?.shadowRoot;
  const curLine = lyRoot?.querySelector('.ln.cur')?.textContent?.trim() ?? null;
  const lyLines = lyRoot ? [...lyRoot.querySelectorAll('.ln')].map((e) => e.textContent.trim()) : [];
  const drift = amb.querySelector('.sv-drift');
  const color = (el) => (el ? getComputedStyle(el).color : null);
  const all = lyRoot ? [...lyRoot.querySelectorAll('.m-saver .ln')] : [];
  return {
    lyColors: {
      cur: color(lyRoot?.querySelector('.m-saver.st-synced .ln.cur')),
      past: [...new Set(all.filter((l) => l.classList.contains('past')).map(color))],
      upcoming: [...new Set(all.filter((l) => l.closest('.st-synced') && !l.classList.contains('cur') && !l.classList.contains('past')).map(color))],
      plain: [...new Set(all.filter((l) => l.closest('.st-plain')).map(color))],
    },
    statusColor: color(amb.querySelector('.sv-lys')),
    ambBg: getComputedStyle(amb).backgroundColor,
    hasHint: !!amb.querySelector('.sv-hint'),
    hasRoleBtn: amb.getAttribute('role') === 'button',
    clock: amb.querySelector('.sv-clock')?.textContent?.trim() ?? '',
    date: amb.querySelector('.sv-date')?.textContent?.trim() ?? '',
    title: amb.querySelector('.sv-np b')?.textContent?.trim() ?? null,
    artist: amb.querySelector('.sv-np small')?.textContent?.trim() ?? null,
    bgPresent: !!bg,
    bgNoArt: !!bg?.classList.contains('noart'),
    bgImg: bg ? getComputedStyle(bg).backgroundImage : '',
    bgAnim: bg ? getComputedStyle(bg).animationName : '',
    driftAnim: drift ? getComputedStyle(drift).animationName : '',
    rmClass: !!root.querySelector('.tv-root.rm'),
    hasLyricsEl: !!ly,
    curLine,
    lyCount: lyLines.length,
    lyStatus: amb.querySelector('.sv-lys')?.textContent?.trim() ?? null,
    lyStatusAttr: amb.querySelector('.sv-lys')?.getAttribute('data-status') ?? null,
  };
};

const browser = await launch();
const mock = createMockTvServer();
const ORIGIN = await mock.start();

async function openTv(size, query = 'player=media_player.test_speaker_1', opts = {}) {
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource:')) errs.push(m.text()); });
  await page.setViewport({ width: size.w, height: size.h, deviceScaleFactor: 1 });
  if (opts.reducedMotion) {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  }
  await page.goto(`${ORIGIN}/api/jukebox_kiosk/tv?${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('.amb'), { timeout: 8000 });
  return { page, errs };
}

for (const size of [{ label: '1920x1080', w: 1920, h: 1080 }, { label: '1024x600', w: 1024, h: 600 }]) {
  // 1. Playing + synced lyrics
  mock.set({
    stateStatus: 200, stateDelayMs: 0, artStatus: 200,
    stateBody: baseState({ track_key: 'qi:sync', position: 15 }),
    lyricsStatus: 200,
    lyricsBody: { track_key: 'qi:sync', kind: 'synced', lines: [{ t: 10, text: 'Line one' }, { t: 15, text: 'Line two' }, { t: 30, text: 'Line three' }] },
  });
  let { page, errs } = await openTv(size);
  await page.waitForFunction(() => document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('jb-lyrics')?.shadowRoot?.querySelector('.ln.cur')?.textContent?.trim() === 'Line two', { timeout: 6000 });
  await sleep(200);
  let s = await page.evaluate(SNAP);
  check(`${size.label} playing + synced lyrics`,
    s.title === 'Test Track' && s.artist === 'Test Artist' && s.bgPresent && !s.bgNoArt && /url\(/.test(s.bgImg)
    && s.hasLyricsEl && s.curLine === 'Line two' && !s.hasHint && !s.hasRoleBtn && !!s.clock && !!s.date && errs.length === 0,
    JSON.stringify({ cur: s.curLine, hint: s.hasHint, errs }));
  const lc = s.lyColors;
  check(`${size.label} upcoming synced lyric lines are light and readable on the dark background`,
    lightOnDark(lc.upcoming, s.ambBg) && lc.upcoming.every((c) => c === 'rgb(155, 155, 155)'),
    J2({ upcoming: lc.upcoming, contrast: lc.upcoming.map((c) => +contrast(c, s.ambBg).toFixed(2)), bg: s.ambBg }));
  check(`${size.label} current and past synced lyric lines stay white and translucent white`,
    lc.cur === 'rgb(255, 255, 255)' && lc.past.length > 0 && lc.past.every((c) => c === 'rgba(255, 255, 255, 0.4)'),
    J2({ cur: lc.cur, past: lc.past }));
  await page.close();

  // 2. Playing + plain lyrics
  mock.set({
    stateBody: baseState({ track_key: 'qi:plain' }),
    lyricsStatus: 200,
    lyricsBody: { track_key: 'qi:plain', kind: 'plain', lines: [{ t: 0, text: 'Plain A' }, { t: 1, text: 'Plain B' }] },
  });
  ({ page, errs } = await openTv(size));
  await page.waitForFunction(() => (document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('jb-lyrics')?.shadowRoot?.querySelectorAll('.ln').length ?? 0) === 2, { timeout: 6000 });
  s = await page.evaluate(SNAP);
  check(`${size.label} playing + plain lyrics`, s.hasLyricsEl && s.lyCount === 2 && !s.hasHint && errs.length === 0);
  check(`${size.label} plain lyric lines are light and readable on the dark background`,
    lightOnDark(s.lyColors.plain, s.ambBg) && s.lyColors.plain.every((c) => c === 'rgba(255, 255, 255, 0.8)'),
    J2({ plain: s.lyColors.plain, contrast: s.lyColors.plain.map((c) => +contrast(c, s.ambBg).toFixed(2)) }));
  await page.close();

  // 3. Playing + no lyrics found
  mock.set({
    stateBody: baseState({ track_key: 'qi:none', lyrics: 'none' }),
    lyricsStatus: 200,
    lyricsBody: { track_key: 'qi:none', kind: 'none', lines: [] },
  });
  ({ page, errs } = await openTv(size));
  await page.waitForFunction(() => document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('.sv-lys')?.textContent?.trim() === 'No lyrics', { timeout: 6000 });
  s = await page.evaluate(SNAP);
  check(`${size.label} playing + no lyrics`, s.lyStatus === 'No lyrics' && !s.hasLyricsEl && !s.hasHint && errs.length === 0);
  check(`${size.label} lyrics status line (${"no lyrics"}) is light and readable on the dark background`,
    lightOnDark([s.statusColor].filter(Boolean), s.ambBg) && s.statusColor === 'rgba(255, 255, 255, 0.42)',
    J2({ status: s.statusColor, contrast: s.statusColor ? +contrast(s.statusColor, s.ambBg).toFixed(2) : null }));
  await page.close();

  // 4. Playing + lyrics loading -> arrives on next poll
  mock.set({
    stateBody: baseState({ track_key: 'qi:load', lyrics: 'loading' }),
    lyricsStatus: 202,
    lyricsBody: { track_key: 'qi:load', kind: 'loading' },
  });
  ({ page, errs } = await openTv(size));
  await page.waitForFunction(() => document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('.sv-lys')?.textContent?.trim() === 'Looking for lyrics…', { timeout: 6000 });
  s = await page.evaluate(SNAP);
  check(`${size.label} playing + lyrics loading`, s.lyStatus === 'Looking for lyrics…' && !s.hasHint);
  check(`${size.label} lyrics status line (${"loading"}) is light and readable on the dark background`,
    lightOnDark([s.statusColor].filter(Boolean), s.ambBg) && s.statusColor === 'rgba(255, 255, 255, 0.42)',
    J2({ status: s.statusColor, contrast: s.statusColor ? +contrast(s.statusColor, s.ambBg).toFixed(2) : null }));
  mock.set({
    stateBody: baseState({ track_key: 'qi:load', lyrics: 'ready' }),
    lyricsStatus: 200,
    lyricsBody: { track_key: 'qi:load', kind: 'synced', lines: [{ t: 10, text: 'Arrived line' }] },
  });
  await page.waitForFunction(() => document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('jb-lyrics')?.shadowRoot?.querySelector('.ln.cur')?.textContent?.trim() === 'Arrived line', { timeout: 6000 });
  check(`${size.label} lyrics arrive after loading`, errs.length === 0);
  await page.close();

  // 5. Playing + lyrics error
  mock.set({
    stateBody: baseState({ track_key: 'qi:err', lyrics: 'error' }),
    lyricsStatus: 502,
    lyricsBody: { track_key: 'qi:err', kind: 'error' },
  });
  ({ page, errs } = await openTv(size));
  await page.waitForFunction(() => document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('.sv-lys')?.textContent?.trim() === 'Lyrics unavailable', { timeout: 6000 });
  s = await page.evaluate(SNAP);
  check(`${size.label} playing + lyrics error`, s.lyStatus === 'Lyrics unavailable' && !s.hasHint && errs.length === 0);
  check(`${size.label} lyrics status line (${"error"}) is light and readable on the dark background`,
    lightOnDark([s.statusColor].filter(Boolean), s.ambBg) && s.statusColor === 'rgba(255, 255, 255, 0.42)',
    J2({ status: s.statusColor, contrast: s.statusColor ? +contrast(s.statusColor, s.ambBg).toFixed(2) : null }));
  await page.close();

  // 6. Playing + lyrics=0
  mock.set({
    stateBody: baseState({ track_key: 'qi:off', lyrics: 'none' }),
    lyricsStatus: 200,
    lyricsBody: { track_key: 'qi:off', kind: 'none', lines: [] },
  });
  ({ page, errs } = await openTv(size, 'player=media_player.test_speaker_1&lyrics=0'));
  await page.waitForFunction(() => document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('.sv-np b')?.textContent?.trim() === 'Test Track', { timeout: 6000 });
  await sleep(300);
  s = await page.evaluate(SNAP);
  check(`${size.label} playing + lyrics=0 hides lyrics & status`,
    s.title === 'Test Track' && !s.hasLyricsEl && s.lyStatus === null && !s.hasHint && errs.length === 0);
  await page.close();

  // 7. Playing + no art
  mock.set({
    stateBody: baseState({ track_key: 'qi:noart', art: false }),
    lyricsStatus: 200,
    lyricsBody: { track_key: 'qi:noart', kind: 'none', lines: [] },
  });
  ({ page, errs } = await openTv(size));
  await page.waitForFunction(() => !!document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('.sv-bg.noart'), { timeout: 6000 });
  s = await page.evaluate(SNAP);
  check(`${size.label} playing + no art shows gradient`, s.bgPresent && s.bgNoArt && /linear-gradient/.test(s.bgImg) && !s.hasHint);
  await page.close();

  // 8. Playing + art 404 fallback (tried once per track)
  mock.resetCounts();
  mock.set({
    stateBody: baseState({ track_key: 'qi:badart', art: true }),
    artStatus: 404,
    lyricsStatus: 200,
    lyricsBody: { track_key: 'qi:badart', kind: 'none', lines: [] },
  });
  ({ page, errs } = await openTv(size));
  await page.waitForFunction(() => !!document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('.sv-bg.noart'), { timeout: 6000 });
  await sleep(2300); // wait across a second poll to prove art isn't retried for the same track
  check(`${size.label} failed art falls back to no-art and does not retry same track`, mock.artRequests === 1, `artReqs=${mock.artRequests}`);
  await page.close();

  // 9. Paused
  mock.set({
    artStatus: 200,
    stateBody: baseState({ track_key: 'qi:paused', state: 'paused', position: 25 }),
    lyricsStatus: 200,
    lyricsBody: { track_key: 'qi:paused', kind: 'synced', lines: [{ t: 10, text: 'Paused line' }] },
  });
  ({ page, errs } = await openTv(size));
  await page.waitForFunction(() => document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('.sv-np small')?.textContent?.includes('Paused'), { timeout: 6000 });
  s = await page.evaluate(SNAP);
  check(`${size.label} paused shows artist · Paused`, s.artist === 'Test Artist · Paused' && !s.hasHint && errs.length === 0);
  await page.close();

  // 10. Idle, 11. Player unavailable, 12. Player unknown (404), 16. Option off (403)
  for (const [label, cfg] of [
    ['idle', { stateStatus: 200, stateBody: baseState({ state: 'idle', track_key: null, title: null, artist: null, album: null, art: false, lyrics: 'none' }) }],
    ['player unavailable', { stateStatus: 200, stateBody: baseState({ available: false, state: 'idle', track_key: null, title: null, artist: null, art: false, lyrics: 'none' }) }],
    ['player unknown (404)', { stateStatus: 404 }],
    ['option off (403)', { stateStatus: 403 }],
  ]) {
    mock.set(cfg);
    ({ page, errs } = await openTv(size));
    await sleep(400);
    s = await page.evaluate(SNAP);
    check(`${size.label} ${label} -> black clock & date only`,
      s.ambBg === 'rgb(0, 0, 0)' && !!s.clock && !!s.date && !s.bgPresent && s.title === null && !s.hasLyricsEl && !s.hasHint,
      JSON.stringify({ bg: s.bgPresent, title: s.title, hint: s.hasHint }));
    await page.close();
  }

  // 17. Page opened before first answer (slow /state)
  mock.set({ stateStatus: 200, stateDelayMs: 1200, stateBody: baseState({ track_key: 'qi:slow' }) });
  ({ page, errs } = await openTv(size));
  s = await page.evaluate(SNAP);
  check(`${size.label} before first answer -> black clock & date only`,
    s.ambBg === 'rgb(0, 0, 0)' && !!s.clock && !!s.date && !s.bgPresent && s.title === null && !s.hasHint);
  await page.close();
  mock.set({ stateDelayMs: 0 });
}

// Track change without reload + MA offline (503) + server stop/start recovery + reduced motion + non-interactive input
const size1080 = { label: '1920x1080', w: 1920, h: 1080 };
mock.set({
  stateStatus: 200, artStatus: 200, stateDelayMs: 0,
  stateBody: baseState({ track_key: 'qi:tr1', title: 'Track One', artist: 'Test Artist 1', position: 15 }),
  lyricsStatus: 200,
  lyricsBody: { track_key: 'qi:tr1', kind: 'synced', lines: [{ t: 10, text: 'First song lyric' }] },
});
{
  const { page, errs } = await openTv(size1080);
  await page.evaluate(() => { window.__pageToken = 'same-doc'; });
  await page.waitForFunction(() => document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('.sv-np b')?.textContent?.trim() === 'Track One', { timeout: 6000 });

  // Track change without reloading page
  mock.set({
    stateBody: baseState({ track_key: 'qi:tr2', title: 'Track Two', artist: 'Test Artist 2', position: 15 }),
    lyricsBody: { track_key: 'qi:tr2', kind: 'synced', lines: [{ t: 10, text: 'Second song lyric' }] },
  });
  await page.waitForFunction(() =>
    document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('.sv-np b')?.textContent?.trim() === 'Track Two'
    && document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('jb-lyrics')?.shadowRoot?.querySelector('.ln.cur')?.textContent?.trim() === 'Second song lyric',
    { timeout: 6000 },
  );
  const sameDoc = await page.evaluate(() => window.__pageToken === 'same-doc');
  check('track change updates title, art, lyrics without reloading', sameDoc && errs.length === 0);

  // MA offline (503) keeps last screen
  mock.set({ stateStatus: 503 });
  await sleep(2300);
  let s = await page.evaluate(SNAP);
  check('MA offline (503) keeps last screen', s.title === 'Track Two' && !s.hasHint);

  // Server stopped and started again -> keeps last screen, then recovers with new track
  const savedPort = mock.port;
  await mock.stop();
  await sleep(2300);
  s = await page.evaluate(SNAP);
  check('server stopped keeps last screen (no error page)', s.title === 'Track Two' && !s.hasHint);

  mock.set({
    stateStatus: 200,
    stateBody: baseState({ track_key: 'qi:tr3', title: 'Recovered Track', artist: 'Test Artist 3', position: 15 }),
    lyricsBody: { track_key: 'qi:tr3', kind: 'synced', lines: [{ t: 10, text: 'Back online' }] },
  });
  await mock.start(savedPort);
  await page.waitForFunction(() => document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('.sv-np b')?.textContent?.trim() === 'Recovered Track', { timeout: 8000 });
  s = await page.evaluate(SNAP);
  check('server restarted recovers and updates automatically', s.title === 'Recovered Track' && s.curLine === 'Back online');

  // Touch (tap, hold, swipe), mouse click, and keyboard do nothing and cause no errors
  const errsBeforeInput = errs.length;
  await page.mouse.click(500, 400);
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await sleep(600);
  await page.mouse.move(700, 300);
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Space');
  await page.keyboard.press('Enter');
  await page.evaluate(() => {
    const el = document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('.amb');
    el?.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', clientX: 200, clientY: 200, bubbles: true }));
    el?.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', clientX: 200, clientY: 200, bubbles: true }));
  });
  await sleep(200);
  s = await page.evaluate(SNAP);
  check('touch, mouse click, and keyboard do nothing and cause no errors',
    s.title === 'Recovered Track' && !s.hasHint && errs.length === errsBeforeInput);
  await page.close();
}

// Reduced motion on TV page
{
  const { page, errs } = await openTv(size1080, 'player=media_player.test_speaker_1', { reducedMotion: true });
  await page.waitForFunction(() => document.querySelector('jb-tv-page')?.shadowRoot?.querySelector('.sv-np b')?.textContent?.trim() === 'Recovered Track', { timeout: 6000 });
  const s = await page.evaluate(SNAP);
  check('reduced motion disables Ken Burns (.sv-bg animation=none) and uses hop on .sv-drift',
    s.rmClass && s.bgAnim === 'none' && s.driftAnim === 'hop' && !s.hasHint && errs.length === 0,
    JSON.stringify({ rm: s.rmClass, bgAnim: s.bgAnim, driftAnim: s.driftAnim }));
  await page.close();
}

await mock.stop();
await browser.close();
console.log(`
${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
