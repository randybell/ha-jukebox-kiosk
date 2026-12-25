// Compact Narrow Card: Now Playing layout choice in the editor schema, labels, shown defaults and config round trip.
// Bundled on the fly; no browser. Usage: node test/unit/phase2-header.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, readFileSync } from 'node:fs';

const OUT = new URL('../tmp/unit-compact-narrow/', import.meta.url).pathname;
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


const np = Ed.editorSchema({}).find((s) => s.name === 'now_playing_controls');
const names = np.schema.map((s) => s.name);
check('U1 Now Playing section starts with Tab name, layout choice, toggles, and nested Lyrics', JSON.stringify(names) === JSON.stringify(['tab_label_now', 'now_playing_layout', 'now_playing_show_source', 'now_playing_show_autoplay', 'now_playing_show_volume', 'now_playing_show_playing_on', 'lyrics']), JSON.stringify(names));
const opts = np.schema.find((s) => s.name === 'now_playing_layout').selector.select.options;
check('U2 choices are Full and Compact Narrow Card only (no Mini Bar, no Compact Bar with volume)', JSON.stringify(opts) === JSON.stringify([{ value: 'full', label: 'Full' }, { value: 'compact_narrow', label: 'Compact Narrow Card' }]), JSON.stringify(opts));
check('U3 label is "Now Playing layout"', Ed.LABELS.now_playing_layout === 'Now Playing layout');
check('U4 shown default is full', Ed.SHOWN_DEFAULTS.now_playing_layout === 'full');
const ed = Object.create(Ed.JukeboxCardEditor.prototype);
const base = { type: 'custom:jukebox-card', entity: 'media_player.test_group' };
ed.setConfig(base);
check('U5 editor shows Full for a config without the option', ed.formData().now_playing_layout === 'full');
const saved = ed.toConfig({ ...ed.formData(), now_playing_layout: 'compact_narrow' });
check('U6 choosing Compact Narrow Card is saved', saved.now_playing_layout === 'compact_narrow', JSON.stringify(saved));
const untouched = ed.toConfig({ ...ed.formData() });
check('U7 untouched default Full is not written into the config', !('now_playing_layout' in untouched), JSON.stringify(untouched));
ed.setConfig({ ...base, now_playing_layout: 'compact_narrow' });
check('U8 editor shows Compact Narrow Card when saved', ed.formData().now_playing_layout === 'compact_narrow');
const back = ed.toConfig({ ...ed.formData(), now_playing_layout: 'full' });
check('U9 switching back to Full keeps Full', back.now_playing_layout === 'full' || back.now_playing_layout === undefined, JSON.stringify(back));
// ---- editor: while Compact Narrow Card is chosen, Music source and Autoplay show off and unavailable; saved Full values are kept ----
const npOf = (c) => Ed.editorSchema(c).find((x) => x.name === 'now_playing_controls').schema;
const dis = (c, n) => npOf(c).find((x) => x.name === n).disabled === true;
const K = ['now_playing_show_source', 'now_playing_show_autoplay'];
check('U13 Full (default): Music source and Autoplay are not unavailable', K.every((k) => !dis({}, k)) && K.every((k) => !dis({ now_playing_layout: 'full' }, k)));
check('U14 Compact Narrow Card: Music source and Autoplay are unavailable, Master volume is not', K.every((k) => dis({ now_playing_layout: 'compact_narrow' }, k)) && !dis({ now_playing_layout: 'compact_narrow' }, 'now_playing_show_volume'));
check('U15 no new labels: Music source, Autoplay, Master volume unchanged', Ed.LABELS.now_playing_show_source === 'Music source' && Ed.LABELS.now_playing_show_autoplay === 'Autoplay' && Ed.LABELS.now_playing_show_volume === 'Master volume');
{
  const e = Object.create(Ed.JukeboxCardEditor.prototype);
  // defaults on (unset)
  e.setConfig(base);
  const toCompact = e.toConfig({ ...e.formData(), now_playing_layout: 'compact_narrow' });
  check('U16 choosing Compact Narrow Card does not write Music source or Autoplay', !K.some((k) => k in toCompact), J(toCompact));
  e.setConfig(toCompact);
  const fd = e.formData();
  check('U17 Compact Narrow Card: editor shows Music source and Autoplay off, Master volume unchanged', fd.now_playing_show_source === false && fd.now_playing_show_autoplay === false && fd.now_playing_show_volume === true, J(fd));
  const other = e.toConfig({ ...fd, now_playing_show_volume: false });
  check('U18 changing another switch while Compact is chosen keeps saved Music source and Autoplay (unset)', other.now_playing_show_volume === false && !K.some((k) => k in other), J(other));
  const backFull = e.toConfig({ ...fd, now_playing_layout: 'full' });
  check('U19 switching back to Full keeps saved Music source and Autoplay (unset = on)', !K.some((k) => k in backFull), J(backFull));
  e.setConfig(backFull);
  check('U20 Full again: editor shows Music source and Autoplay on', e.formData().now_playing_show_source === true && e.formData().now_playing_show_autoplay === true);
  // saved Full values off / mixed
  const savedOff = { ...base, now_playing_show_source: false, now_playing_show_autoplay: true };
  e.setConfig(savedOff);
  const c2 = e.toConfig({ ...e.formData(), now_playing_layout: 'compact_narrow' });
  check('U21 choosing Compact Narrow Card keeps saved Full values off/on', c2.now_playing_show_source === false && c2.now_playing_show_autoplay === true, J(c2));
  e.setConfig(c2);
  const fd2 = e.formData();
  check('U22 Compact Narrow Card: shown off even when saved Autoplay is on', fd2.now_playing_show_source === false && fd2.now_playing_show_autoplay === false);
  const b2 = e.toConfig({ ...fd2, now_playing_layout: 'full' });
  check('U23 switching back to Full restores saved Music source off and Autoplay on', b2.now_playing_show_source === false && b2.now_playing_show_autoplay === true, J(b2));
  e.setConfig(b2);
  check('U24 Full again: editor shows the saved values (off, on)', e.formData().now_playing_show_source === false && e.formData().now_playing_show_autoplay === true);
  // even if the form sent on for the unavailable switches, the saved values stay
  e.setConfig(c2);
  const forced = e.toConfig({ ...e.formData(), now_playing_show_source: true, now_playing_show_autoplay: false });
  check('U25 unavailable switches cannot change the saved values while Compact is chosen', forced.now_playing_show_source === false && forced.now_playing_show_autoplay === true, J(forced));
  // Lyrics untouched
  check('U26 Lyrics switch is not affected by Compact Narrow Card', !Ed.editorSchema({ now_playing_layout: 'compact_narrow' }).find((x) => x.name === 'now_playing_controls').schema.find((x) => x.name === 'lyrics').schema.some((x) => x.disabled));
}

const card = src('jukebox-card.ts'), now = src('now-view.ts');
check('U10 card accepts only full and compact_narrow', card.includes("!['full', 'compact_narrow'].includes(config.now_playing_layout)"));
check('U11 compact layout leaves out Shuffle, Repeat, Favorite, Lyrics, source and Autoplay', (() => { const a = now.indexOf('private renderCompact'); const b = now.indexOf('  render() {', a); const body = now.slice(a, b); return !/shuffle|repeat|fav|lyr|prov|apTpl|upn/i.test(body.replace(/\/\*[^]*?\*\//g, '').replace(/\/\/.*$/gm, '')); })());
check('U12 no Mini Bar or Compact Bar layout in the source', !/mini_bar|compact_bar/.test(now + card + src('editor.ts') + src('types.ts')));

console.log(`\ncompact-narrow unit: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
