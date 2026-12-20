// Unit tests for shared screensaver module and TV screensaver state/timing/lyrics helpers (SOW section 13.2).
// Usage: node test/unit/tv-screensaver.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync } from 'node:fs';

let failures = 0, total = 0;
function check(name, ok, info = '') {
  total++;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`);
}

const OUT = new URL('../tmp/unit-tv/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const bundle = await rollup({
  onwarn: (w, def) => { if (w.code !== 'THIS_IS_UNDEFINED') def(w); },
  input: ['src/screensaver.ts', 'src/tv/tv-state.ts'],
  plugins: [resolve({ exportConditions: ['node'] }), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })],
});
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
await bundle.close();

const SV = await import(OUT + 'screensaver.mjs');
const TV = await import(OUT + 'tv-state.mjs');

// Helper to flatten a Lit TemplateResult into a comparable markup string (strings + values)
function flattenTpl(v) {
  if (v === null || v === undefined || typeof v === 'symbol') return '';
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.map(flattenTpl).join('');
  if (v && typeof v === 'object' && Array.isArray(v.strings) && Array.isArray(v.values)) {
    let out = '';
    for (let i = 0; i < v.strings.length; i++) {
      out += v.strings[i];
      if (i < v.values.length) {
        const val = v.values[i];
        out += typeof val === 'function' ? '[fn]' : flattenTpl(val);
      }
    }
    return out;
  }
  return '';
}

// 1. Shared screensaver module renders the exact 1.2.2 card markup when showHint=true & onClose provided
const cardMarkup = flattenTpl(SV.renderScreensaver({
  use: 'saver',
  state: 'on',
  playing: true,
  paused: true,
  title: 'Test Track',
  artist: 'Test Artist',
  pic: '/art/test.jpg',
  picOk: true,
  time: '8:15 PM',
  date: 'Saturday, December 19',
  lyricsActive: false,
  lyricsStatus: 'none',
  lyricsStatusText: SV.SAVER_LYRICS_STATUS.none,
  showHint: true,
  onClose: () => {},
  onSwallow: () => {},
}));

check('card screensaver has .amb saver on + role="button" + aria-label="Close"',
  cardMarkup.includes('class="amb saver on"') && cardMarkup.includes('role=button') && cardMarkup.includes('aria-label=Close'));
check('card screensaver has .sv-bg with background-image',
  cardMarkup.includes('class="sv-bg"') && cardMarkup.includes('background-image:url("/art/test.jpg")'));
check('card screensaver has clock, date, title, artist · Paused',
  cardMarkup.includes('<div class="sv-clock">8:15 PM</div>')
  && cardMarkup.includes('<div class="sv-date">Saturday, December 19</div>')
  && cardMarkup.includes('<b>Test Track</b><small>Test Artist · Paused</small>'));
check('card screensaver has lyrics status line "No lyrics"',
  cardMarkup.includes('class="sv-lys" role="status" data-status=none>No lyrics</div>'));
check('card screensaver keeps "Tap to close" hint',
  cardMarkup.includes('<div class="sv-hint">Tap to close</div>'));

// No-art gradient fallback
const noArtMarkup = flattenTpl(SV.renderScreensaver({
  use: 'saver', state: 'on', playing: true, paused: false,
  title: 'Test Track', artist: 'Test Artist', pic: undefined, picOk: false,
  time: '8:15 PM', date: 'Saturday, December 19', showHint: true,
}));
check('no-art uses .sv-bg.noart gradient from title hash',
  noArtMarkup.includes('class="sv-bg noart"') && noArtMarkup.includes('linear-gradient('));

// TV mode hides "Tap to close" and removes interactive role/aria-label
const tvMarkup = flattenTpl(SV.renderScreensaver({
  use: 'tv',
  state: 'on',
  playing: true,
  paused: false,
  title: 'Test Track',
  artist: 'Test Artist',
  pic: '/api/jukebox_kiosk/tv/art?player=test&track=qi%3A1',
  picOk: true,
  time: '8:15 PM',
  date: 'Saturday, December 19',
  showHint: false,
}));
check('TV screensaver hides "Tap to close"', !tvMarkup.includes('sv-hint') && !tvMarkup.includes('Tap to close'));
check('TV screensaver is non-interactive (no role=button)', !tvMarkup.includes('role=button') && !tvMarkup.includes('aria-label=Close'));
check('TV screensaver has same .sv-clock, .sv-date, .sv-np',
  tvMarkup.includes('class="amb tv on"') && tvMarkup.includes('<div class="sv-clock">8:15 PM</div>') && tvMarkup.includes('<b>Test Track</b>'));

// 2. Position advance between polls, paused holds, idle=0, duration clamp, server time correction
const t0 = 1_797_720_000_000;
check('position advances while playing',
  Math.abs(TV.interpolatedPosition({ state: 'playing', position: 61.4, duration: 245 }, t0, t0 + 1500) - 62.9) < 1e-6);
check('position clamps at duration',
  TV.interpolatedPosition({ state: 'playing', position: 244, duration: 245 }, t0, t0 + 5000) === 245);
check('position holds still while paused',
  TV.interpolatedPosition({ state: 'paused', position: 61.4, duration: 245 }, t0, t0 + 10_000) === 61.4);
check('position is 0 when idle',
  TV.interpolatedPosition({ state: 'idle', position: 61.4, duration: 245 }, t0, t0 + 5000) === 0);

const offset = TV.computeClockOffsetMs(1_797_720_010.5, 1_797_720_000_000);
check('server time correction computes exact offset (ms)', offset === 10_500, String(offset));
check('correctedNowMs applies server offset', TV.correctedNowMs(1_797_720_002_000, offset) === 1_797_720_012_500);

// 3. Lyrics line timing with 500 ms offset
const lines = [{ t: 10.0, text: 'Line 1' }, { t: 20.0, text: 'Line 2' }, { t: 30.0, text: 'Line 3' }];
check('TV_LYRICS_OFFSET_MS is 500 ms', TV.TV_LYRICS_OFFSET_MS === 500);
check('before first line minus 500ms -> -1', TV.lyricIndexAt(lines, 9.4) === -1);
check('at 9.5s + 500ms offset = 10.0s -> line 0 active', TV.lyricIndexAt(lines, 9.5) === 0);
check('at 19.6s + 500ms offset = 20.1s -> line 1 active', TV.lyricIndexAt(lines, 19.6) === 1);
check('at 35.0s -> last line active', TV.lyricIndexAt(lines, 35.0) === 2);

// 4. lyrics=0 hides lyrics and status line
for (const st of ['loading', 'none', 'error', 'synced', 'plain']) {
  check(`lyrics=0 hides status line for ${st}`, TV.tvLyricsStatusText(false, true, st) === undefined);
}
check('lyrics=1 shows Looking for lyrics… when loading', TV.tvLyricsStatusText(true, true, 'loading') === 'Looking for lyrics…');
check('lyrics=1 shows No lyrics when none', TV.tvLyricsStatusText(true, true, 'none') === 'No lyrics');
check('lyrics=1 shows Lyrics unavailable on error', TV.tvLyricsStatusText(true, true, 'error') === 'Lyrics unavailable');
check('idle hides status line even when lyrics=1', TV.tvLyricsStatusText(true, false, 'none') === undefined);

// 5. Clock formatting follows server clock settings (h12 vs h23, time_zone)
const sampleDate = new Date('2026-12-19T20:05:00Z'); // 14:05 America/Chicago (UTC-6)
const t12 = TV.formatTvTime(sampleDate, { language: 'en', time_zone: 'America/Chicago', hour_cycle: 'h12' });
const t24 = TV.formatTvTime(sampleDate, { language: 'en-GB', time_zone: 'America/Chicago', hour_cycle: 'h23' });
check('formatTvTime h12 formats 2:05 PM', /2:05\s*PM/i.test(t12), t12);
check('formatTvTime h23 formats 14:05', /14:05/.test(t24), t24);
const dtStr = TV.formatTvDate(sampleDate, { language: 'en', time_zone: 'America/Chicago', hour_cycle: 'h12' });
check('formatTvDate formats weekday and date', /Saturday.*December.*19/i.test(dtStr), dtStr);

console.log(`
${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
