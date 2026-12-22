// Phase 1.3: unit tests for getGridOptions() / getCardSize() helpers.
// Usage: node test/unit/grid-options.unit.mjs
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = new URL('../../', import.meta.url);
const TMP = new URL('../tmp/grid-options/', import.meta.url);
mkdirSync(TMP, { recursive: true });

const r = spawnSync(
  process.execPath,
  [
    new URL('../../node_modules/typescript/bin/tsc', import.meta.url).pathname,
    '--module', 'esnext', '--target', 'es2022', '--moduleResolution', 'bundler',
    '--skipLibCheck', '--outDir', TMP.pathname,
    new URL('../../src/grid-options.ts', import.meta.url).pathname,
  ],
  { cwd: ROOT.pathname, encoding: 'utf8' },
);
if (r.status !== 0 || !existsSync(new URL('grid-options.js', TMP))) {
  console.error('tsc failed:', r.stdout, r.stderr);
  process.exit(1);
}

const { cardGridOptions, cardSizeEstimate, enabledSectionIds, isOnlyHeader } = await import(pathToFileURL(new URL('grid-options.js', TMP).pathname).href);

let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + info : ''}`); };

const def = cardGridOptions({});
check('default getGridOptions does not force columns: full', def.columns !== 'full' && typeof def.columns === 'number', JSON.stringify(def));
check('default getGridOptions defaults to 12 columns with min_columns/rows/min_rows',
  def.columns === 12 && def.min_columns >= 3 && def.min_columns <= 6 && def.rows >= 6 && def.min_rows >= 3 && def.min_rows <= def.rows,
  JSON.stringify(def));
check('default getCardSize returns 12 for full card', cardSizeEstimate({}) === 12);

const onlyNow = { show_now_playing: true, show_speakers: false, show_library: false, show_search: false, show_queue: false };
const nowGrid = cardGridOptions(onlyNow);
check('single-section Now Playing uses compact grid defaults (6 cols, 6 rows)',
  nowGrid.columns === 6 && nowGrid.min_columns === 4 && nowGrid.rows === 6 && nowGrid.min_rows === 4,
  JSON.stringify(nowGrid));
check('single-section Now Playing getCardSize returns 6', cardSizeEstimate(onlyNow) === 6);

const onlySpk = { show_now_playing: false, show_speakers: true, show_library: false, show_search: false, show_queue: false };
check('single-section Speakers uses compact grid defaults', cardGridOptions(onlySpk).columns === 6 && cardSizeEstimate(onlySpk) === 6);

const onlyQueue = { show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: true };
check('single-section Queue uses compact grid defaults', cardGridOptions(onlyQueue).columns === 6 && cardSizeEstimate(onlyQueue) === 6);

const onlySearch = { library_layout: 'separate', show_now_playing: false, show_speakers: false, show_library: false, show_search: true, show_queue: false };
check('single-section Search (separate layout) counts as 1 section',
  enabledSectionIds(onlySearch).length === 1 && cardGridOptions(onlySearch).columns === 6 && cardSizeEstimate(onlySearch) === 6);

const twoSections = { show_now_playing: true, show_speakers: false, show_library: false, show_search: false, show_queue: true };
check('multi-section (2 sections) uses full-width default (12 cols) and size 12',
  cardGridOptions(twoSections).columns === 12 && cardSizeEstimate(twoSections) === 12);

const onlyKb = { show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false, show_keyboard: true };
const kbGrid = cardGridOptions(onlyKb);
check('standalone Keyboard card uses rows: auto (hugs the keys) with min_rows 5 so keys stay >= 48px when resized',
  kbGrid.columns === 12 && kbGrid.min_columns === 6 && kbGrid.rows === 'auto' && kbGrid.min_rows === 5,
  JSON.stringify(kbGrid));

const onlyHdr = { show_header: true, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false };
const hdrGrid = cardGridOptions(onlyHdr);
check('standalone Header card isOnlyHeader returns true', isOnlyHeader(onlyHdr) === true && isOnlyHeader(onlyNow) === false && isOnlyHeader(onlyKb) === false);
check('standalone Header card uses 12 cols x 1 row (min 4 cols x 1 row)',
  hdrGrid.columns === 12 && hdrGrid.min_columns === 4 && hdrGrid.rows === 1 && hdrGrid.min_rows === 1,
  JSON.stringify(hdrGrid));
check('standalone Header card getCardSize returns 1', cardSizeEstimate(onlyHdr) === 1);

console.log(`\n${total - failures}/${total} grid-options unit checks passed`);
process.exit(failures ? 1 : 0);
