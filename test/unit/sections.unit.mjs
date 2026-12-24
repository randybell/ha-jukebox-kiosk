// Phase 1.1: section on/off switches, all-off error, single-section bar hiding, default_tab fallback, and editor Sections schema.
// Bundled on the fly; no browser. Usage: node test/unit/sections.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, readFileSync } from 'node:fs';

const OUT = new URL('../tmp/unit-sections/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const bundle = await rollup({
  onwarn: (w, def) => { if (w.code !== 'THIS_IS_UNDEFINED') def(w); },
  input: ['src/editor.ts'],
  plugins: [resolve({ exportConditions: ['node'] }), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })],
});
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
await bundle.close();

globalThis.window = globalThis;
globalThis.HTMLElement ??= class {};
globalThis.customElements ??= { get: () => undefined, define: () => {} };
globalThis.document ??= { createElement: () => ({}), createComment: () => ({}), createTreeWalker: () => ({}), importNode: () => ({}) };
const Ed = await import(OUT + 'editor.mjs');

let failures = 0, total = 0;
const J = JSON.stringify;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const src = (f) => readFileSync(new URL('../../src/' + f, import.meta.url), 'utf8');

const TWO_SPEAKERS = {
  entity: 'media_player.test_speaker_1',
  rooms: [{ name: 'Test Speaker 2', entity: 'media_player.test_speaker_2' }],
};

// ---------------- types & setConfig validation ----------------
{
  const types = src('types.ts'), card = src('jukebox-card.ts');
  for (const k of ['show_header', 'show_now_playing', 'show_speakers', 'show_library', 'show_search', 'show_queue']) {
    check(`T1 types.ts declares ${k}?: boolean`, new RegExp(`${k}\\?: boolean;`).test(types));
  }
  check('T2 setConfig validates section booleans',
    ['show_header', 'show_now_playing', 'show_speakers', 'show_library', 'show_search', 'show_queue'].every((k) => card.includes(`'${k}'`)));
  check('T3 setConfig throws At least one section must be enabled.',
    card.includes('jukebox-card: At least one section must be enabled.'));
}

// ---------------- editor Sections group ----------------
{
  const schema = Ed.editorSchema(TWO_SPEAKERS);
  const sec = schema.find((x) => x.name === 'sections');
  check('E1 editor has an expandable Sections group', !!sec && sec.type === 'expandable' && sec.title === 'Sections' && sec.flatten === true, J(sec));
  const names = (sec?.schema ?? []).map((f) => f.name);
  const stSel = sec?.schema?.[1]?.selector?.select;
  check('E2 Sections group has the Header switch, then the reorderable Section tabs list with all 6 tabs',
    J(names) === J(['show_header', 'section_tabs', 'section_names']) && sec.schema[0].selector?.boolean !== undefined &&
    stSel?.multiple === true && stSel?.reorder === true && stSel?.mode === 'list' &&
    J(stSel.options) === J([{ value: 'now', label: 'Now Playing' }, { value: 'speakers', label: 'Speakers / Zones' }, { value: 'browse', label: 'Library' },
      { value: 'search', label: 'Search' }, { value: 'queue', label: 'Queue' }, { value: 'keyboard', label: 'Keyboard' }]), J(sec?.schema));
  check('E2b Section tabs list label is "Section tabs (in this order)"', Ed.LABELS.section_tabs === 'Section tabs (in this order)', Ed.LABELS.section_tabs);
  check('E3 LABELS has plain names for all 6 default-on section switches',
    Ed.LABELS.show_header === 'Header' &&
    Ed.LABELS.show_now_playing === 'Now Playing' &&
    Ed.LABELS.show_speakers === 'Speakers / Zones' &&
    Ed.LABELS.show_library === 'Library' &&
    Ed.LABELS.show_search === 'Search' &&
    Ed.LABELS.show_queue === 'Queue', J({
      now: Ed.LABELS.show_now_playing, spk: Ed.LABELS.show_speakers, lib: Ed.LABELS.show_library,
      search: Ed.LABELS.show_search, queue: Ed.LABELS.show_queue,
    }));
  check('E4 SHOWN_DEFAULTS has all 6 default-on section switches default true',
    Ed.SHOWN_DEFAULTS.show_header === true &&
    Ed.SHOWN_DEFAULTS.show_now_playing === true &&
    Ed.SHOWN_DEFAULTS.show_speakers === true &&
    Ed.SHOWN_DEFAULTS.show_library === true &&
    Ed.SHOWN_DEFAULTS.show_search === true &&
    Ed.SHOWN_DEFAULTS.show_queue === true);

  // Round-trip: untouched defaults are omitted from saved config
  const ed = new Ed.JukeboxCardEditor();
  ed.setConfig({ type: 'custom:jukebox-card', ...TWO_SPEAKERS });
  const fd = ed.formData();
  check('E5 formData shows Header on and the Section tabs list with the 5 default-on tabs in default order (Keyboard off)',
    fd.show_header === true && J(fd.section_tabs) === J(['now', 'speakers', 'browse', 'search', 'queue']), J(fd.section_tabs));
  const outDefault = ed.toConfig(fd);
  check('E6 toConfig omits untouched section defaults and writes no tab_order or section_tabs',
    !('show_header' in outDefault) && !('show_now_playing' in outDefault) && !('show_speakers' in outDefault) && !('show_library' in outDefault) && !('show_search' in outDefault) && !('show_queue' in outDefault) &&
    !('show_keyboard' in outDefault) && !('tab_order' in outDefault) && !('section_tabs' in outDefault) && !('default_tab' in outDefault), J(outDefault));
  const outOff = ed.toConfig({ ...fd, section_tabs: fd.section_tabs.filter((x) => x !== 'now' && x !== 'queue') });
  check('E7 toConfig writes false when user unchecks a section tab',
    outOff.show_now_playing === false && outOff.show_queue === false && !('show_library' in outOff) && !('tab_order' in outOff) && !('section_tabs' in outOff), J(outOff));
}

// ---------------- startTabOptions filtering ----------------
{
  const HASS = { entities: { 'media_player.test_speaker_1': { platform: 'music_assistant' }, 'media_player.test_speaker_2': { platform: 'music_assistant' } } };
  const vals = (c) => Ed.startTabOptions({ ...TWO_SPEAKERS, ...c }, HASS).map((o) => o.value);
  check('S1 default combined layout offers now, speakers, browse, queue', J(vals({})) === J(['now', 'speakers', 'browse', 'queue']), J(vals({})));
  check('S2 default separate layout offers now, speakers, browse, search, queue', J(vals({ library_layout: 'separate' })) === J(['now', 'speakers', 'browse', 'search', 'queue']), J(vals({ library_layout: 'separate' })));
  check('S3 show_now_playing: false removes now', J(vals({ show_now_playing: false })) === J(['speakers', 'browse', 'queue']), J(vals({ show_now_playing: false })));
  check('S4 show_speakers: false removes speakers', J(vals({ show_speakers: false })) === J(['now', 'browse', 'queue']), J(vals({ show_speakers: false })));
  check('S5 show_library: false removes browse (combined layout: Search stays on as its own tab)', J(vals({ show_library: false })) === J(['now', 'speakers', 'search', 'queue']), J(vals({ show_library: false })));
  check('S5b show_library: false and show_search: false removes browse and search', J(vals({ show_library: false, show_search: false })) === J(['now', 'speakers', 'queue']), J(vals({ show_library: false, show_search: false })));
  check('S5c combined layout, only Search on: start tab offers search', J(vals({ show_now_playing: false, show_speakers: false, show_library: false, show_queue: false })) === J(['search']), J(vals({ show_now_playing: false, show_speakers: false, show_library: false, show_queue: false })));
  check('S6 show_queue: false removes queue', J(vals({ show_queue: false })) === J(['now', 'speakers', 'browse']), J(vals({ show_queue: false })));
  check('S7 show_search: false in separate layout removes search', J(vals({ library_layout: 'separate', show_search: false })) === J(['now', 'speakers', 'browse', 'queue']), J(vals({ library_layout: 'separate', show_search: false })));
  check('S8 single section (queue only) offers only queue', J(vals({ show_now_playing: false, show_speakers: false, show_library: false, show_search: false })) === J(['queue']), J(vals({ show_now_playing: false, show_speakers: false, show_library: false, show_search: false })));
  check('S9 speakers only with 1 speaker still offers speakers',
    J(Ed.startTabOptions({ entity: 'media_player.test_speaker_1', show_now_playing: false, show_library: false, show_queue: false, show_search: false }).map((o) => o.value)) === J(['speakers']));
  check('S10 all sections off yields empty startTabOptions',
    J(vals({ show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false })) === J([]));

  // formData adjusts default_tab when Now Playing is off and default_tab is unset
  const ed = new Ed.JukeboxCardEditor();
  ed.setConfig({ type: 'custom:jukebox-card', ...TWO_SPEAKERS, show_now_playing: false, show_speakers: false });
  check('S11 formData falls back default_tab to first enabled section when now is off', ed.formData().default_tab === 'browse', J(ed.formData().default_tab));
}

console.log(`
${total - failures}/${total} checks passed`);
process.exit(failures ? 1 : 0);
