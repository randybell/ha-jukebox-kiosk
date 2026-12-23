// Now Playing "Playing on" switch (now_playing_show_playing_on, default off): editor schema, label, shown default,
// config round trip, validation, and Compact Narrow Card keeping the saved Full value. Bundled on the fly; no browser.
// Usage: node test/unit/playing-on-switch.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, readFileSync } from 'node:fs';

const OUT = new URL('../tmp/unit-playing-on-switch/', import.meta.url).pathname;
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
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + info : ''}`); };
const src = (f) => readFileSync(new URL('../../src/' + f, import.meta.url), 'utf8');
const K = 'now_playing_show_playing_on';

const npOf = (c) => Ed.editorSchema(c).find((x) => x.name === 'now_playing_controls').schema;
const names = npOf({}).map((s) => s.name);
check('P1 "Playing on" switch is in the Now Playing group, after Master volume', names.indexOf(K) === names.indexOf('now_playing_show_volume') + 1 && npOf({})[names.indexOf(K)].selector?.boolean !== undefined, J(names));
check('P2 Header group has no "Playing on" switch', !Ed.editorSchema({}).find((x) => x.name === 'header_controls').schema.some((s) => /playing_on/.test(s.name)));
check('P3 editor label is "Playing on"', Ed.LABELS[K] === 'Playing on');
check('P4 shown default is off', Ed.SHOWN_DEFAULTS[K] === false);
check('P5 types.ts declares the option and setConfig validates it as true or false', new RegExp(`${K}\\?: boolean;`).test(src('types.ts')) && src('jukebox-card.ts').includes(`'${K}'`));
check('P6 Full Now Playing draws the pill only when the option is true', /now_playing_show_playing_on === true/.test(src('now-view.ts')));

const base = { type: 'custom:jukebox-card', entity: 'media_player.test_group' };
{
  const e = new Ed.JukeboxCardEditor();
  e.setConfig(base);
  check('P7 unset: editor shows "Playing on" off', e.formData()[K] === false);
  const untouched = e.toConfig(e.formData());
  check('P8 untouched default is not written back', !(K in untouched), J(untouched));
  const on = e.toConfig({ ...e.formData(), [K]: true });
  check('P9 switching it on saves true', on[K] === true, J(on));
  e.setConfig(on);
  check('P10 saved on: editor shows it on', e.formData()[K] === true);
  const off = e.toConfig({ ...e.formData(), [K]: false });
  check('P11 switching it off again saves false', off[K] === false, J(off));
}
check('P12 Full (default): "Playing on" is available', npOf({})[names.indexOf(K)].disabled !== true && npOf({ now_playing_layout: 'full' }).find((s) => s.name === K).disabled !== true);
check('P13 Compact Narrow Card: "Playing on" is unavailable', npOf({ now_playing_layout: 'compact_narrow' }).find((s) => s.name === K).disabled === true);

for (const [tag, start, saved] of [['unset (default off)', base, undefined], ['saved on', { ...base, [K]: true }, true], ['saved off', { ...base, [K]: false }, false]]) {
  const e = new Ed.JukeboxCardEditor();
  e.setConfig(start);
  const c1 = e.toConfig({ ...e.formData(), now_playing_layout: 'compact_narrow' });
  check(`P14 ${tag}: choosing Compact Narrow Card keeps the saved Full value`, c1[K] === saved, J(c1));
  e.setConfig(c1);
  const fd = e.formData();
  check(`P15 ${tag}: Compact Narrow Card shows "Playing on" off`, fd[K] === false, J(fd));
  const c2 = e.toConfig({ ...fd, now_playing_show_volume: false });
  check(`P16 ${tag}: changing another switch while Compact is chosen keeps the saved Full value`, c2[K] === saved && c2.now_playing_show_volume === false, J(c2));
  e.setConfig(c2);
  const forced = e.toConfig({ ...e.formData(), [K]: true });
  check(`P17 ${tag}: the unavailable switch cannot change the saved value while Compact is chosen`, forced[K] === saved, J(forced));
  const b = e.toConfig({ ...e.formData(), now_playing_layout: 'full' });
  check(`P18 ${tag}: switching back to Full restores the saved Full value`, b[K] === saved, J(b));
  e.setConfig(b);
  check(`P19 ${tag}: Full again shows the saved Full value`, e.formData()[K] === (saved === true), J(e.formData()[K]));
}

console.log(`\nplaying-on-switch unit: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
