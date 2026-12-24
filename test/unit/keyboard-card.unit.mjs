// Phase 1.4: unit tests for show_keyboard, Keyboard editor group, grid-options keyboard-only sizing, and card-bus keyboard routing.
// Usage: node test/unit/keyboard-card.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync } from 'node:fs';

const OUT = new URL('../tmp/unit-keyboard-card/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const bundle = await rollup({
  onwarn: (w, def) => { if (w.code !== 'THIS_IS_UNDEFINED') def(w); },
  input: ['src/editor.ts', 'src/card-bus.ts', 'src/grid-options.ts'],
  plugins: [resolve({ exportConditions: ['node'] }), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })],
});
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
await bundle.close();

globalThis.window = globalThis;
globalThis.HTMLElement ??= class {};
globalThis.customElements ??= { get: () => undefined, define: () => {} };
globalThis.document ??= { createElement: () => ({}), createComment: () => ({}), createTreeWalker: () => ({}), importNode: () => ({}) };

const Ed = await import(OUT + 'editor.mjs');
const Bus = await import(OUT + 'card-bus.mjs');
const Grid = await import(OUT + 'grid-options.mjs');

let total = 0, failures = 0;
const J = JSON.stringify;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + info : ''}`); };

// 1. Editor schema & defaults
const schema = Ed.editorSchema({});
const sections = schema.find((g) => g.name === 'sections');
const secNames = sections?.schema?.map((f) => f.name) ?? [];
check('E1 Sections group has the Header switch first, then the Section tabs list, which offers Keyboard',
  J(secNames) === J(['show_header', 'section_tabs', 'section_names']) &&
  (sections?.schema?.[1]?.selector?.select?.options ?? []).some((o) => o.value === 'keyboard' && o.label === 'Keyboard'), J(sections?.schema));
check('E2 show_keyboard defaults to false in SHOWN_DEFAULTS', Ed.SHOWN_DEFAULTS.show_keyboard === false);
check('E3 LABELS.show_keyboard is "Keyboard"', Ed.LABELS.show_keyboard === 'Keyboard');

const kbGroup = schema.find((g) => g.name === 'keyboard_settings');
check('E4 Keyboard expandable group holds keyboard and keyboard_display',
  kbGroup?.title === 'Keyboard' && J(kbGroup.schema?.map((f) => f.name)) === J(['keyboard', 'keyboard_display']), J(kbGroup));
const kbOpts = kbGroup?.schema?.find((f) => f.name === 'keyboard')?.selector?.select?.options ?? [];
check('E5 Keyboard type has 3 options: on_screen, system, card',
  J(kbOpts) === J([
    { value: 'on_screen', label: 'On-screen keyboard' },
    { value: 'system', label: 'System keyboard' },
    { value: 'card', label: 'Use the keyboard card' },
  ]), J(kbOpts));
const dispOpts = kbGroup?.schema?.find((f) => f.name === 'keyboard_display')?.selector?.select?.options ?? [];
check('E6 Keyboard display mode has 2 options: always, popup',
  J(dispOpts) === J([
    { value: 'always', label: 'Always on screen' },
    { value: 'popup', label: 'Pop up on tap' },
  ]), J(dispOpts));
check('E7 keyboard_display defaults to always', Ed.SHOWN_DEFAULTS.keyboard_display === 'always');
check('E8 startTabOptions includes Keyboard only when show_keyboard is true',
  !Ed.startTabOptions({}).some((o) => o.value === 'keyboard') &&
  Ed.startTabOptions({ show_keyboard: true }).some((o) => o.value === 'keyboard'));
check('E9 the removed "Show search box above keyboard" option is gone from the editor schema, labels and defaults',
  !Ed.editorSchema({}).flatMap((g) => [g, ...(g.schema ?? [])]).some((f) => f.name === 'keyboard_show_search')
  && !('keyboard_show_search' in Ed.LABELS) && !('keyboard_show_search' in Ed.SHOWN_DEFAULTS)
  && !JSON.stringify(Ed.editorSchema({})).includes('Show search box above keyboard'));
{
  const e = new Ed.JukeboxCardEditor();
  e.setConfig({ type: 'custom:jukebox-card', show_header: false, show_now_playing: false, show_speakers: false, show_library: false, show_search: false, show_queue: false, show_keyboard: true, keyboard_show_search: true });
  const saved = e.toConfig({ ...e.formData(), keyboard_display: 'popup' });
  check('E9b saving an old config that still has keyboard_show_search: true drops it and keeps the other settings',
    !('keyboard_show_search' in saved) && saved.show_keyboard === true && saved.keyboard_display === 'popup', J(saved));
}
const libGroup = schema.find((g) => g.name === 'library');
check('E10 Library expandable group has library_show_search toggle defaulting to true with label "Show search box"',
  !!libGroup?.schema?.some((f) => f.name === 'library_show_search') &&
  Ed.SHOWN_DEFAULTS.library_show_search === true &&
  Ed.LABELS.library_show_search === 'Show search box');

// 2. Grid options for keyboard-only card
const onlyKbCfg = {
  show_now_playing: false, show_speakers: false, show_library: false,
  show_search: false, show_queue: false, show_keyboard: true,
};
const kbGrid = Grid.cardGridOptions(onlyKbCfg);
check('G1 keyboard-only card grid options default to 12 cols x auto rows (min 6 cols x 5 rows)',
  kbGrid.columns === 12 && kbGrid.min_columns === 6 && kbGrid.rows === 'auto' && kbGrid.min_rows === 5, J(kbGrid));
check('G2 keyboard-only cardSizeEstimate returns 4', Grid.cardSizeEstimate(onlyKbCfg) === 4);

// 3. Card-bus keyboard target routing
Bus.resetCardBus();
check('B1 sendKeyboardCardKey with no targets registered no-ops cleanly and returns false',
  Bus.sendKeyboardCardKey({ type: 'char', value: 'A' }) === false);

const log1 = [], log2 = [];
let q1 = 'JAZZ', q2 = 'ROCK';
const t1 = { id: { name: 'lib' }, onKey: (d) => log1.push(d), isReady: () => true, getState: () => ({ query: q1, placeholder: 'Search music…', label: 'Search music' }) };
const t2 = { id: { name: 'queue' }, onKey: (d) => log2.push(d), isReady: () => true, getState: () => ({ query: q2, placeholder: 'Type to search the queue…', label: 'Search the queue' }) };
Bus.registerKbTarget(t1);
Bus.registerKbTarget(t2);

// Auto-targets first ready target if none active yet
check('B2 auto-targets first ready target when none is active',
  Bus.sendKeyboardCardKey({ type: 'char', value: 'J' }) === true && log1.length === 1 && Bus.isActiveKbTarget(t1.id));

// Explicitly switching target routes subsequent keys to target 2
Bus.activateKbTarget(t2.id);
check('B3 activateKbTarget moves active target to t2', Bus.isActiveKbTarget(t2.id) && !Bus.isActiveKbTarget(t1.id));
Bus.sendKeyboardCardKey({ type: 'char', value: 'Q' });
Bus.sendKeyboardCardKey({ type: 'backspace' });
check('B4 keys route only to active target t2', log2.length === 2 && log1.length === 1, J({ log1, log2 }));

// Unregistering the active target clears it cleanly
Bus.unregisterKbTarget(t2.id);
check('B5 unregisterKbTarget clears active target',
  Bus.getActiveKbTarget() === null);

Bus.resetCardBus();
console.log(`\n${total - failures}/${total} keyboard-card unit checks passed`);
process.exit(failures ? 1 : 0);
