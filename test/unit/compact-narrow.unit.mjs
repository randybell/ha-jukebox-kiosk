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
check('U1 Now Playing section starts with the layout choice, then the existing toggles', JSON.stringify(names) === JSON.stringify(['now_playing_layout', 'now_playing_show_source', 'now_playing_show_autoplay', 'now_playing_show_volume']), JSON.stringify(names));
const opts = np.schema[0].selector.select.options;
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
const card = src('jukebox-card.ts'), now = src('now-view.ts');
check('U10 card accepts only full and compact_narrow', card.includes("!['full', 'compact_narrow'].includes(config.now_playing_layout)"));
check('U11 compact layout leaves out Shuffle, Repeat, Favorite, Lyrics, source and Autoplay', (() => { const a = now.indexOf('private renderCompact'); const b = now.indexOf('  render() {', a); const body = now.slice(a, b); return !/shuffle|repeat|fav|lyr|prov|apTpl|upn/i.test(body.replace(/\/\*[^]*?\*\//g, '').replace(/\/\/.*$/gm, '')); })());
check('U12 no Mini Bar or Compact Bar layout in the source', !/mini_bar|compact_bar/.test(now + card + src('editor.ts') + src('types.ts')));

console.log(`\ncompact-narrow unit: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
