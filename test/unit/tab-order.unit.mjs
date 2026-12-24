// Re-order section tabs: tab_order config, orderedTabIds(), the editor's Section tabs check-and-drag list,
// Start tab order, and formData()/toConfig() round-trips (including existing show_* configs).
// Bundled on the fly; no browser. Usage: node test/unit/tab-order.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync } from 'node:fs';

const OUT = new URL('../tmp/unit-tab-order/', import.meta.url).pathname;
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
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (info ? '  — ' + info : '')); }
const DEF = ['now', 'speakers', 'browse', 'search', 'queue', 'keyboard'];
const TWO = { entity: 'media_player.test_speaker_1', rooms: [{ name: 'Test Speaker 2', entity: 'media_player.test_speaker_2' }] };
const HASS = { entities: { 'media_player.test_speaker_1': { platform: 'music_assistant' }, 'media_player.test_speaker_2': { platform: 'music_assistant' } } };
const ed = (c) => { const e = new Ed.JukeboxCardEditor(); e.hass = HASS; e.setConfig({ type: 'custom:jukebox-card', ...TWO, ...c }); return e; };
const SWITCHES = ['show_now_playing', 'show_speakers', 'show_library', 'show_search', 'show_queue', 'show_keyboard'];

// ---------------- orderedTabIds ----------------
{
  check('O1 DEFAULT_TAB_ORDER is now, speakers, browse, search, queue, keyboard', J(LH.DEFAULT_TAB_ORDER) === J(DEF), J(LH.DEFAULT_TAB_ORDER));
  check('O2 unset returns the default order', J(LH.orderedTabIds({})) === J(DEF) && J(LH.orderedTabIds(undefined)) === J(DEF));
  check('O3 empty list returns the default order', J(LH.orderedTabIds({ tab_order: [] })) === J(DEF));
  check('O4 full custom order is kept', J(LH.orderedTabIds({ tab_order: ['queue', 'keyboard', 'search', 'browse', 'speakers', 'now'] })) === J(['queue', 'keyboard', 'search', 'browse', 'speakers', 'now']));
  check('O5 partial list: the rest follow in default order', J(LH.orderedTabIds({ tab_order: ['queue', 'browse'] })) === J(['queue', 'browse', 'now', 'speakers', 'search', 'keyboard']));
  check('O6 duplicates keep the first occurrence', J(LH.orderedTabIds({ tab_order: ['queue', 'now', 'queue', 'browse', 'now'] })) === J(['queue', 'now', 'browse', 'speakers', 'search', 'keyboard']));
  check('O7 unknown / non-string entries are ignored', J(LH.orderedTabIds({ tab_order: ['bogus', 3, null, 'search', 'QUEUE'] })) === J(['search', 'now', 'speakers', 'browse', 'queue', 'keyboard']));
  check('O8 only unknown entries = default order', J(LH.orderedTabIds({ tab_order: ['x', 'y'] })) === J(DEF));
  check('O9 a non-array tab_order falls back to the default order', J(LH.orderedTabIds({ tab_order: 'queue' })) === J(DEF));
  const a = ['queue']; LH.orderedTabIds({ tab_order: a });
  check('O10 orderedTabIds does not change the saved list', J(a) === J(['queue']));
}

// ---------------- editor schema ----------------
{
  const sec = Ed.editorSchema({ ...TWO }).find((x) => x.name === 'sections');
  const f = sec?.schema ?? [];
  check('E1 Sections: Header switch, then Section tabs list, then Section names', J(f.map((x) => x.name)) === J(['show_header', 'section_tabs', 'section_names']) && !!f[0].selector?.boolean, J(f));
  const sel = f[1]?.selector?.select;
  check('E2 Section tabs is HA\'s check-and-drag list (multiple, reorder, list mode)', sel?.multiple === true && sel?.reorder === true && sel?.mode === 'list', J(sel));
  check('E3 label "Section tabs (in this order)"', Ed.LABELS.section_tabs === 'Section tabs (in this order)');
  check('E4 options are the 6 tabs with plain names', J(sel?.options) === J([
    { value: 'now', label: 'Now Playing' }, { value: 'speakers', label: 'Speakers / Zones' }, { value: 'browse', label: 'Library' },
    { value: 'search', label: 'Search' }, { value: 'queue', label: 'Queue' }, { value: 'keyboard', label: 'Keyboard' }]), J(sel?.options));
  const lib = Ed.editorSchema({ ...TWO, library_label: 'Music' }).find((x) => x.name === 'sections').schema[1].selector.select.options;
  check('E5 a custom Library tab name shows in the list', lib.find((o) => o.value === 'browse')?.label === 'Music', J(lib));
  const libCat = Ed.editorSchema({ ...TWO }).flatMap((g) => g.schema ?? []).find((x) => x.name === 'library_categories').selector.select;
  check('E6 same selector pattern as Library category buttons', sel.multiple === libCat.multiple && sel.reorder === libCat.reorder && sel.mode === libCat.mode);
}

// ---------------- Start tab order ----------------
{
  const vals = (c) => Ed.startTabOptions({ ...TWO, ...c }, HASS).map((o) => o.value);
  check('S1 Start tab follows tab_order (combined)', J(vals({ tab_order: ['queue', 'browse', 'now'] })) === J(['queue', 'browse', 'now', 'speakers']), J(vals({ tab_order: ['queue', 'browse', 'now'] })));
  check('S2 Start tab follows tab_order (separate, Search moved)', J(vals({ library_layout: 'separate', tab_order: ['search', 'queue'] })) === J(['search', 'queue', 'now', 'speakers', 'browse']), J(vals({ library_layout: 'separate', tab_order: ['search', 'queue'] })));
  check('S3 Start tab follows tab_order with Keyboard on', J(vals({ show_keyboard: true, tab_order: ['keyboard'] })) === J(['keyboard', 'now', 'speakers', 'browse', 'queue']), J(vals({ show_keyboard: true, tab_order: ['keyboard'] })));
  check('S4 Start tab skips turned-off tabs in the custom order', J(vals({ show_now_playing: false, tab_order: ['now', 'queue', 'browse'] })) === J(['queue', 'browse', 'speakers']), J(vals({ show_now_playing: false, tab_order: ['now', 'queue', 'browse'] })));
  check('S5 custom Library tab name in Start tab', Ed.startTabOptions({ ...TWO, library_label: 'Music', tab_order: ['browse'] }, HASS)[0]?.label === 'Music');
  const e = ed({ tab_order: ['queue', 'browse'] });
  check('S6 no saved Start tab: the editor shows the first enabled tab in the order', e.formData().default_tab === 'queue', J(e.formData().default_tab));
  const e2 = ed({ tab_order: ['queue', 'browse'], default_tab: 'browse' });
  check('S7 a saved Start tab is shown as saved', e2.formData().default_tab === 'browse', J(e2.formData().default_tab));
  const e3 = ed({ tab_order: ['queue'], default_tab: 'speakers', show_speakers: false });
  check('S8 a saved Start tab that is off falls back to the first enabled tab in the order', e3.formData().default_tab === 'queue', J(e3.formData().default_tab));
}

// ---------------- formData / toConfig round-trip ----------------
{
  const fd = ed({}).formData();
  check('R1 default card: Section tabs shows the 5 default-on tabs in default order', J(fd.section_tabs) === J(['now', 'speakers', 'browse', 'search', 'queue']), J(fd.section_tabs));
  const out = ed({}).toConfig(fd);
  check('R2 saving an untouched default card writes no tab_order, no section_tabs, no switches, no default_tab',
    !('tab_order' in out) && !('section_tabs' in out) && !SWITCHES.some((k) => k in out) && !('default_tab' in out), J(out));

  const kb = ed({ show_keyboard: true }).formData();
  check('R3 Keyboard on: it appears last in the default order', J(kb.section_tabs) === J(DEF), J(kb.section_tabs));
  const kbOut = ed({ show_keyboard: true }).toConfig(kb);
  check('R4 Keyboard on, untouched: keeps show_keyboard true, no tab_order', kbOut.show_keyboard === true && !('tab_order' in kbOut), J(kbOut));

  const off = ed({}).toConfig({ ...fd, section_tabs: fd.section_tabs.filter((x) => x !== 'speakers' && x !== 'search') });
  check('R5 unchecking Speakers and Search writes exactly those switches off', off.show_speakers === false && off.show_search === false && !('show_now_playing' in off) && !('show_library' in off) && !('show_queue' in off) && !('show_keyboard' in off) && !('tab_order' in off), J(off));
  const kbOn = ed({}).toConfig({ ...fd, section_tabs: [...fd.section_tabs, 'keyboard'] });
  check('R6 checking Keyboard writes show_keyboard true, no tab_order', kbOn.show_keyboard === true && !('tab_order' in kbOn), J(kbOn));
  const qfd = ed({ show_queue: false }).formData();
  const back = ed({ show_queue: false }).toConfig({ ...qfd, section_tabs: [...qfd.section_tabs, 'queue'] });
  check('R7 re-checking a tab saved as off writes it back on', back.show_queue === true, J(back));
  const kfd = ed({ show_keyboard: true }).formData();
  const kbOff = ed({ show_keyboard: true }).toConfig({ ...kfd, section_tabs: kfd.section_tabs.filter((x) => x !== 'keyboard') });
  check('R8 unchecking Keyboard saved as on writes show_keyboard false', kbOff.show_keyboard === false, J(kbOff));

  const old = { show_now_playing: false, show_queue: false, show_keyboard: true };
  const oldFd = ed(old).formData();
  check('R9 existing show_* config: list shows the on tabs in default order', J(oldFd.section_tabs) === J(['speakers', 'browse', 'search', 'keyboard']), J(oldFd.section_tabs));
  const oldOut = ed(old).toConfig(oldFd);
  check('R10 existing show_* config round-trips unchanged', oldOut.show_now_playing === false && oldOut.show_queue === false && oldOut.show_keyboard === true && !('show_speakers' in oldOut) && !('tab_order' in oldOut) && !('section_tabs' in oldOut), J(oldOut));
  check('R11 existing show_*: no Start tab saved, shown Start tab is the first enabled one and is not written back', oldFd.default_tab === 'speakers' && !('default_tab' in oldOut), J({ shown: oldFd.default_tab, out: oldOut }));

  const drag = ed({}).toConfig({ ...fd, section_tabs: ['queue', 'now', 'speakers', 'browse', 'search'] });
  check('R12 dragging writes tab_order with the dragged order, no switch changes', J(drag.tab_order) === J(['queue', 'now', 'speakers', 'browse', 'search']) && !SWITCHES.some((k) => k in drag) && !('section_tabs' in drag), J(drag));
  check('R13 after dragging, the shown Start tab (first in the order) is not written as default_tab', !('default_tab' in drag), J(drag));
  const dragFd = ed({ tab_order: drag.tab_order }).formData();
  check('R14 saved order reloads in the list and as the shown Start tab', J(dragFd.section_tabs) === J(['queue', 'now', 'speakers', 'browse', 'search']) && dragFd.default_tab === 'queue', J(dragFd));
  const again = ed({ tab_order: drag.tab_order }).toConfig(dragFd);
  check('R15 re-saving a custom order keeps it exactly', J(again.tab_order) === J(drag.tab_order), J(again));

  const lfd = ed({ show_library: false }).formData();
  const withOff = ed({ show_library: false }).toConfig({ ...lfd, section_tabs: ['search', 'queue', 'now', 'speakers'] });
  check('R16 dragging with a tab off keeps that tab off and saves the dragged order', withOff.show_library === false && J(withOff.tab_order) === J(['search', 'queue', 'now', 'speakers']), J(withOff));
  const c17 = { show_library: false, tab_order: withOff.tab_order };
  const fd17 = ed(c17).formData();
  const reOn = ed(c17).toConfig({ ...fd17, section_tabs: [...fd17.section_tabs, 'browse'] });
  check('R17 turning the off tab back on appends it in the default order and keeps the dragged order', !('default_tab' in reOn) && J(LH.orderedTabIds(reOn)) === J(['search', 'queue', 'now', 'speakers', 'browse', 'keyboard']) && reOn.show_library === true, J(reOn));

  const c18 = { tab_order: ['queue', 'now', 'speakers', 'browse', 'search'] };
  const reset = ed(c18).toConfig({ ...ed(c18).formData(), section_tabs: ['now', 'speakers', 'browse', 'search', 'queue'] });
  check('R18 dragging back to the default order keeps a clean, valid order', !('default_tab' in reset) && !('tab_order' in reset) || J(LH.orderedTabIds({ tab_order: reset.tab_order })) === J(DEF), J(reset));
  const partialDefault = ed({}).toConfig({ ...fd, section_tabs: ['now', 'browse', 'queue'] });
  check('R19 unchecking tabs without reordering writes no tab_order', !('tab_order' in partialDefault) && partialDefault.show_speakers === false && partialDefault.show_search === false, J(partialDefault));

  const partial = { tab_order: ['keyboard', 'queue'], show_keyboard: true };
  const pFd = ed(partial).formData();
  check('R20 partial saved order loads as keyboard, queue, then the rest', J(pFd.section_tabs) === J(['keyboard', 'queue', 'now', 'speakers', 'browse', 'search']), J(pFd.section_tabs));
  const pOut = ed(partial).toConfig(pFd);
  check('R21 partial saved order round-trips to the same order', J(LH.orderedTabIds(pOut)) === J(['keyboard', 'queue', 'now', 'speakers', 'browse', 'search']), J(pOut));
  const messy = { tab_order: ['queue', 'bogus', 'queue', 'now'] };
  const mOut = ed(messy).toConfig(ed(messy).formData());
  check('R22 saved order with unknown and repeated entries loads and saves the cleaned order', J(LH.orderedTabIds(mOut)) === J(['queue', 'now', 'speakers', 'browse', 'search', 'keyboard']), J(mOut));

  const c23 = { tab_order: ['queue', 'now'] };
  const pick = ed(c23).toConfig({ ...ed(c23).formData(), default_tab: 'browse' });
  check('R23 picking a different Start tab saves it', pick.default_tab === 'browse', J(pick));
  const keep = ed({ default_tab: 'now' }).toConfig(ed({ default_tab: 'now' }).formData());
  check('R24 an explicitly saved Start tab stays saved', keep.default_tab === 'now', J(keep));
  const pickNow = ed(c23).toConfig({ ...ed(c23).formData(), default_tab: 'now' });
  check('R24b first tab is Queue, no Start tab saved: picking Now Playing as Start tab saves it', pickNow.default_tab === 'now', J(pickNow));
  const sameChange = ed(c23).toConfig({ ...ed(c23).formData(), section_tabs: ['browse', 'queue', 'now', 'speakers', 'search'] });
  check('R24c reordering so Library is first, Start tab left as shown: no default_tab written', !('default_tab' in sameChange) && J(sameChange.tab_order) === J(['browse', 'queue', 'now', 'speakers', 'search']), J(sameChange));
  const hdr = ed({}).toConfig({ ...fd, show_header: false });
  check('R25 turning Header off leaves the tabs and order alone', hdr.show_header === false && !('tab_order' in hdr) && !SWITCHES.some((k) => k in hdr), J(hdr));
  const allBut = ed({}).toConfig({ ...fd, section_tabs: ['browse'] });
  check('R26 unchecking every tab but Library writes the other four off', ['show_now_playing', 'show_speakers', 'show_search', 'show_queue'].every((k) => allBut[k] === false) && !('show_library' in allBut), J(allBut));
}

console.log('\n' + (total - failures) + '/' + total + ' checks passed');
process.exit(failures ? 1 : 0);
