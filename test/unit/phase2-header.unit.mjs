// Phase 2: unit tests for Header section, standalone Header card, default dashboard sync, and Header / Now Playing toggles.
// Bundled on the fly; no browser. Usage: node test/unit/phase2-header.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, readFileSync } from 'node:fs';

const OUT = new URL('../tmp/unit-phase2-header/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const bundle = await rollup({
  onwarn: (w, def) => { if (w.code !== 'THIS_IS_UNDEFINED') def(w); },
  input: ['src/editor.ts', 'src/grid-options.ts'],
  plugins: [resolve({ exportConditions: ['node'] }), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })],
});
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
await bundle.close();

globalThis.window = globalThis;
globalThis.HTMLElement ??= class {};
globalThis.customElements ??= { get: () => undefined, define: () => {} };
globalThis.document ??= { createElement: () => ({}), createComment: () => ({}), createTreeWalker: () => ({}), importNode: () => ({}) };
const Ed = await import(OUT + 'editor.mjs');
const Grid = await import(OUT + 'grid-options.mjs');

let failures = 0, total = 0;
const J = JSON.stringify;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + info : ''}`); };
const src = (f) => readFileSync(new URL('../../src/' + f, import.meta.url), 'utf8');

const ONLY_HEADER = {
  entity: 'media_player.test_speaker_1',
  show_header: true,
  show_now_playing: false,
  show_speakers: false,
  show_library: false,
  show_search: false,
  show_queue: false,
};

// 1. Types & validation coverage
{
  const types = src('types.ts'), card = src('jukebox-card.ts');
  for (const k of [
    'show_header',
    'header_show_source', 'header_show_autoplay', 'header_show_volume',
    'now_playing_show_source', 'now_playing_show_autoplay', 'now_playing_show_volume',
  ]) {
    check(`T1 types.ts declares ${k}?: boolean`, new RegExp(`${k}\\?: boolean;`).test(types));
    check(`T2 setConfig validates ${k} boolean`, card.includes(`'${k}'`));
  }
  check('T3 setConfig checks all 7 sections including show_header',
    card.includes('config.show_header !== false') && card.includes('jukebox-card: At least one section must be enabled.'));
}

// 2. Grid options & standalone Header detection
{
  check('G1 isOnlyHeader detects standalone Header card (show_header true or unset, all 6 content sections off)',
    Grid.isOnlyHeader(ONLY_HEADER) === true &&
    Grid.isOnlyHeader({ ...ONLY_HEADER, show_header: undefined }) === true &&
    Grid.isOnlyHeader({ ...ONLY_HEADER, show_header: false }) === false &&
    Grid.isOnlyHeader({ ...ONLY_HEADER, show_now_playing: true }) === false &&
    Grid.isOnlyHeader({ ...ONLY_HEADER, show_keyboard: true }) === false);
  const g = Grid.cardGridOptions(ONLY_HEADER);
  check('G2 standalone Header cardGridOptions returns 12x1 (min 4x1)',
    g.columns === 12 && g.min_columns === 4 && g.rows === 1 && g.min_rows === 1, J(g));
  check('G3 standalone Header cardSizeEstimate returns 1', Grid.cardSizeEstimate(ONLY_HEADER) === 1);
}

// 3. Editor schema, labels, defaults, and round-trip
{
  const schema = Ed.editorSchema({ ...ONLY_HEADER, header_show_volume: true });
  const hdrGrp = schema.find((x) => x.name === 'header_controls');
  const npGrp = schema.find((x) => x.name === 'now_playing_controls');
  check('E1 editor has Header expandable group with every header element in order (Icon, Custom icon, Title, Title text, Player pills, Music source, Autoplay, Master volume, Volume slider width, Clock)',
    hdrGrp?.title === 'Header' && hdrGrp?.flatten === true &&
    J((hdrGrp?.schema ?? []).map((f) => f.name)) === J(['header_show_icon', 'header_icon', 'header_show_title', 'title', 'header_show_players', 'header_show_source', 'header_show_autoplay', 'header_show_volume', 'header_volume_width', 'header_show_clock']) &&
    (hdrGrp?.schema ?? []).filter((f) => f.name !== 'header_icon' && f.name !== 'title' && f.name !== 'header_volume_width').every((f) => f.selector?.boolean !== undefined), J(hdrGrp));
  check('E2 editor has Now Playing expandable group with Tab name, layout choice, 4 boolean toggles, and nested Lyrics',
    npGrp?.title === 'Now Playing' && npGrp?.flatten === true &&
    J((npGrp?.schema ?? []).map((f) => f.name)) === J(['tab_label_now', 'now_playing_layout', 'now_playing_show_source', 'now_playing_show_autoplay', 'now_playing_show_volume', 'now_playing_show_playing_on', 'lyrics']) &&
    (npGrp?.schema ?? []).filter((f) => f.name.startsWith('now_playing_show_')).every((f) => f.selector?.boolean !== undefined), J(npGrp));
  check('E3 LABELS has plain labels for Header and Now Playing toggles',
    Ed.LABELS.show_header === 'Header' &&
    Ed.LABELS.header_show_source === 'Music source' &&
    Ed.LABELS.header_show_autoplay === 'Autoplay' &&
    Ed.LABELS.header_show_volume === 'Master volume' &&
    Ed.LABELS.now_playing_show_source === 'Music source' &&
    Ed.LABELS.now_playing_show_autoplay === 'Autoplay' &&
    Ed.LABELS.now_playing_show_volume === 'Master volume');
  check('E4 SHOWN_DEFAULTS: header toggles default false, Now Playing toggles default true',
    Ed.SHOWN_DEFAULTS.show_header === true &&
    Ed.SHOWN_DEFAULTS.header_show_source === false &&
    Ed.SHOWN_DEFAULTS.header_show_autoplay === false &&
    Ed.SHOWN_DEFAULTS.header_show_volume === false &&
    Ed.SHOWN_DEFAULTS.now_playing_show_source === true &&
    Ed.SHOWN_DEFAULTS.now_playing_show_autoplay === true &&
    Ed.SHOWN_DEFAULTS.now_playing_show_volume === true);

  // Header never appears in Start tab picker
  check('E5 Header never appears in startTabOptions',
    !Ed.startTabOptions({}).some((o) => o.value === 'header') &&
    Ed.startTabOptions(ONLY_HEADER).length === 0);

  // Standalone Header editor defaults sync_player_across_dashboard to true, omits untouched default, saves explicit false
  const ed = new Ed.JukeboxCardEditor();
  ed.setConfig({ type: 'custom:jukebox-card', ...ONLY_HEADER });
  const fd = ed.formData();
  check('E6 standalone Header formData shows sync_player_across_dashboard = true by default',
    fd.sync_player_across_dashboard === true &&
    fd.header_show_source === false && fd.header_show_autoplay === false && fd.header_show_volume === false &&
    fd.now_playing_show_source === true && fd.now_playing_show_autoplay === true && fd.now_playing_show_volume === true);
  const outDefault = ed.toConfig(fd);
  check('E7 standalone Header toConfig omits untouched sync & toggle defaults',
    !('sync_player_across_dashboard' in outDefault) &&
    !('header_show_source' in outDefault) && !('header_show_autoplay' in outDefault) && !('header_show_volume' in outDefault) &&
    !('now_playing_show_source' in outDefault) && !('now_playing_show_autoplay' in outDefault) && !('now_playing_show_volume' in outDefault), J(outDefault));
  const outChanged = ed.toConfig({ ...fd, sync_player_across_dashboard: false, header_show_volume: true, now_playing_show_volume: false });
  check('E8 toConfig saves explicit false for standalone Header sync and changed toggle values',
    outChanged.sync_player_across_dashboard === false &&
    outChanged.header_show_volume === true &&
    outChanged.now_playing_show_volume === false, J(outChanged));
}

console.log(`\n${total - failures}/${total} phase2-header unit checks passed`);
process.exit(failures ? 1 : 0);
