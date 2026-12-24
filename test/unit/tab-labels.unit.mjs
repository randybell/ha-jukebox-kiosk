// Rename section tabs (tab_labels): tabLabel(), libraryTabLabel()/searchTabLabel(), the old library_label, the editor's
// Section names group, its labels, formData() and toConfig() round-trips. Bundled on the fly; no browser.
// Usage: node test/unit/tab-labels.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync } from 'node:fs';

const OUT = new URL('../tmp/unit-tab-labels/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const bundle = await rollup({
  onwarn: (w, def) => { if (w.code !== 'THIS_IS_UNDEFINED') def(w); },
  input: ['src/editor.ts', 'src/library-home.ts'],
  plugins: [resolve({ exportConditions: ['node'] }), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })],
});
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
await bundle.close();

globalThis.window = globalThis;
globalThis.HTMLElement ??= class {};
globalThis.customElements ??= { get: () => undefined, define: () => {} };
globalThis.document ??= { createElement: () => ({}), createComment: () => ({}), createTreeWalker: () => ({}), importNode: () => ({}) };
const Ed = await import(OUT + 'editor.mjs');
const LH = await import(OUT + 'library-home.mjs');

let failures = 0, total = 0;
const J = JSON.stringify;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (info && !ok ? '  — ' + info : '')); }
const DEF = ['now', 'speakers', 'browse', 'search', 'queue', 'keyboard'];
const DEF_LABELS = { now: 'Now Playing', speakers: 'Speakers / Zones', browse: 'Library', search: 'Search', queue: 'Queue', keyboard: 'Keyboard' };
const TWO = { entity: 'media_player.test_speaker_1', rooms: [{ name: 'Test Speaker 2', entity: 'media_player.test_speaker_2' }] };
const HASS = { entities: { 'media_player.test_speaker_1': { platform: 'music_assistant' }, 'media_player.test_speaker_2': { platform: 'music_assistant' } } };
const ed = (c) => { const e = new Ed.JukeboxCardEditor(); e.hass = HASS; e.setConfig({ type: 'custom:jukebox-card', ...TWO, ...c }); return e; };
const noVirtual = (c) => !DEF.some((id) => ('tab_label_' + id) in c) && !('section_tabs' in c) && !('section_names' in c);

// ---------------- tabLabel ----------------
{
  check('L1 DEFAULT_TAB_LABELS are the six default names', J(LH.DEFAULT_TAB_LABELS) === J(DEF_LABELS), J(LH.DEFAULT_TAB_LABELS));
  check('L2 no config: every tab has its default name', DEF.every((id) => LH.tabLabel(undefined, id) === DEF_LABELS[id] && LH.tabLabel({}, id) === DEF_LABELS[id]));
  const all = { tab_labels: { now: 'Playing', speakers: 'Rooms', browse: 'Music', search: 'Find', queue: 'Up Next', keyboard: 'Keys' } };
  check('L3 custom name for each of the six tabs', DEF.every((id) => LH.tabLabel(all, id) === all.tab_labels[id]));
  check('L4 custom names are trimmed', LH.tabLabel({ tab_labels: { queue: '  Up Next  ' } }, 'queue') === 'Up Next');
  check('L5 blank or whitespace custom name = default', LH.tabLabel({ tab_labels: { queue: '' } }, 'queue') === 'Queue' && LH.tabLabel({ tab_labels: { now: '   ' } }, 'now') === 'Now Playing');
  check('L6 old library_label still names the Library tab', LH.tabLabel({ library_label: 'Music' }, 'browse') === 'Music' && LH.libraryTabLabel({ library_label: ' Music ' }) === 'Music');
  check('L7 tab_labels.browse wins over library_label', LH.tabLabel({ library_label: 'Music', tab_labels: { browse: 'Tunes' } }, 'browse') === 'Tunes');
  check('L8 blank tab_labels.browse falls back to library_label, then Library',
    LH.tabLabel({ library_label: 'Music', tab_labels: { browse: '  ' } }, 'browse') === 'Music' && LH.tabLabel({ library_label: ' ', tab_labels: {} }, 'browse') === 'Library');
  check('L9 library_label does not rename other tabs', LH.tabLabel({ library_label: 'Music' }, 'search') === 'Search');
  check('L10 libraryTabLabel and searchTabLabel follow tab_labels',
    LH.libraryTabLabel({ tab_labels: { browse: 'Music' } }) === 'Music' && LH.searchTabLabel({}) === 'Search' && LH.searchTabLabel({ tab_labels: { search: 'Find' } }) === 'Find');
  check('L11 a bad tab_labels value (list, text, null) is ignored', ['x', ['a'], null, 3].every((bad) => LH.tabLabel({ tab_labels: bad }, 'queue') === 'Queue' && LH.tabLabel({ tab_labels: bad, library_label: 'Music' }, 'browse') === 'Music'));
  check('L12 a non-text custom name is read as text', LH.tabLabel({ tab_labels: { queue: 5 } }, 'queue') === '5');
}

// ---------------- editor schema ----------------
{
  const sec = Ed.editorSchema({ ...TWO }).find((x) => x.name === 'sections');
  const sn = sec?.schema?.find((x) => x.name === 'section_names');
  check('S1 Section names is a nested collapsed group right below Section tabs',
    sec.schema[2] === sn && sn?.type === 'expandable' && sn?.title === 'Section names' && sn?.icon === 'mdi:form-textbox' && sn?.flatten === true && sn?.expanded !== true, J(sn));
  check('S2 Section names has six text boxes in default tab order',
    J(sn?.schema?.map((x) => x.name)) === J(DEF.map((id) => 'tab_label_' + id)) && sn.schema.every((x) => x.selector?.text), J(sn?.schema));
  check('S3 Section names labels', J(DEF.map((id) => Ed.LABELS['tab_label_' + id])) === J(DEF.map((id) => DEF_LABELS[id] + ' (empty = ' + DEF_LABELS[id] + ')')));
  const lib = Ed.editorSchema({ ...TWO }).find((x) => x.name === 'library');
  check('S4 the old Library tab name field is gone from Library', !lib.schema.some((x) => x.name === 'library_label') && !('library_label' in Ed.LABELS));
  const custom = { ...TWO, tab_labels: { now: 'Playing', speakers: 'Rooms', browse: 'Music', search: 'Find', queue: 'Up Next', keyboard: 'Keys' }, show_keyboard: true, library_layout: 'separate' };
  const opts = Ed.editorSchema(custom).find((x) => x.name === 'sections').schema[1].selector.select.options;
  check('S5 Section tabs (in this order) shows the custom names', J(opts.map((o) => o.label)) === J(['Playing', 'Rooms', 'Music', 'Find', 'Up Next', 'Keys']), J(opts));
  const st = Ed.startTabOptions(custom, HASS);
  check('S6 Start tab shows the custom names', ['Playing', 'Music', 'Find', 'Up Next', 'Keys'].every((l) => st.some((o) => o.label === l)) && !st.some((o) => ['Now Playing', 'Library', 'Search', 'Queue', 'Keyboard'].includes(o.label)), J(st));
  const legacy = Ed.editorSchema({ ...TWO, library_label: 'Music' }).find((x) => x.name === 'sections').schema[1].selector.select.options;
  check('S7 old library_label still shows in Section tabs', legacy.find((o) => o.value === 'browse')?.label === 'Music', J(legacy));
  check('S8 defaults unchanged in Start tab', J(Ed.startTabOptions({ ...TWO }, HASS).map((o) => o.label)).includes('Now Playing'));
}

// ---------------- editor form data and saving ----------------
{
  const f0 = ed({}).formData();
  check('F1 new card: all six name boxes blank', DEF.every((id) => f0['tab_label_' + id] === ''), J(f0));
  const f1 = ed({ library_label: 'Music' }).formData();
  check('F2 old library_label shows in the Library name box', f1.tab_label_browse === 'Music' && !('tab_labels' in f1), J(f1));
  const f3 = ed({ library_label: 'Music', tab_labels: { browse: 'Tunes', queue: 'Up Next' } }).formData();
  check('F3 saved tab_labels fill the boxes (Library from tab_labels first)', f3.tab_label_browse === 'Tunes' && f3.tab_label_queue === 'Up Next' && f3.tab_label_now === '', J(f3));

  const e0 = ed({});
  const same = e0.toConfig(e0.formData());
  check('F4 saving without changes writes no tab_labels and no form-only fields', !('tab_labels' in same) && noVirtual(same), J(same));

  const e1 = ed({});
  const c1 = e1.toConfig({ ...e1.formData(), tab_label_now: ' Playing ', tab_label_queue: 'Up Next', tab_label_search: '   ' });
  check('F5 typed names are saved trimmed in tab_labels, blank ones left out', J(c1.tab_labels) === J({ now: 'Playing', queue: 'Up Next' }) && noVirtual(c1), J(c1));

  const e2 = ed({ library_label: 'Music' });
  const c2 = e2.toConfig({ ...e2.formData(), keyboard: 'on_screen' });
  check('F6 old library_label survives an edit as the same name (moved into tab_labels)', LH.libraryTabLabel(c2) === 'Music' && !('library_label' in c2), J(c2));

  const e3 = ed({ library_label: 'Music' });
  const c3 = e3.toConfig({ ...e3.formData(), tab_label_browse: '' });
  check('F7 clearing the Library name on an old card restores Library', !('library_label' in c3) && !('tab_labels' in c3) && LH.libraryTabLabel(c3) === 'Library', J(c3));

  const e4 = ed({ library_label: 'Music', tab_labels: { browse: 'Tunes' } });
  const c4 = e4.toConfig({ ...e4.formData(), tab_label_browse: '' });
  check('F8 clearing the Library name when both are saved restores Library', LH.libraryTabLabel(c4) === 'Library' && !('library_label' in c4), J(c4));

  const e5 = ed({ tab_labels: { now: 'Playing', queue: 'Up Next' } });
  const c5 = e5.toConfig({ ...e5.formData(), tab_label_now: '', tab_label_queue: ' ' });
  check('F9 clearing every name removes tab_labels', !('tab_labels' in c5) && noVirtual(c5), J(c5));

  const e6 = ed({ tab_labels: { queue: 'Up Next' } });
  e6.setConfig(e6.toConfig({ ...e6.formData(), tab_label_keyboard: 'Keys' }));
  const c6 = e6.toConfig({ ...e6.formData(), show_header: false });
  check('F10 names survive later edits of other fields', J(c6.tab_labels) === J({ queue: 'Up Next', keyboard: 'Keys' }) && c6.show_header === false, J(c6));

  const e7 = ed({ library_label: 'Music' });
  const c7 = e7.toConfig({ ...e7.formData(), tab_label_browse: 'Tunes' });
  check('F11 renaming Library on an old card saves the new name only', J(c7.tab_labels) === J({ browse: 'Tunes' }) && !('library_label' in c7), J(c7));

  const e8 = ed({});
  const fd = { ...e8.formData() }; for (const id of DEF) delete fd['tab_label_' + id];
  const c8 = e8.toConfig({ ...fd, library_label: 'Music' });
  check('F12 a form without the name boxes leaves library_label alone', c8.library_label === 'Music', J(c8));
}

console.log('\n' + (total - failures) + '/' + total + ' tab-labels unit checks passed');
process.exit(failures ? 1 : 0);
