// Unit tests for the fixed Card height section (optional Rows -> Home Assistant grid_options.rows) in the card configuration editor.
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = join(tmpdir(), 'jb-card-height-section-unit-' + process.pid) + '/';
const bundle = await rollup({
  input: ['src/editor.ts'],
  plugins: [resolve({ browser: true }), typescript({ tsconfig: './tsconfig.json', declaration: false, compilerOptions: { outDir: OUT } })],
});
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: 'chunk-[hash].mjs' });

globalThis.window = globalThis;
globalThis.HTMLElement ??= class {};
globalThis.customElements ??= { get: () => undefined, define: () => {} };
globalThis.document ??= { createElement: () => ({}), createComment: () => ({}), createTreeWalker: () => ({}), importNode: () => ({}) };

const Ed = await import(OUT + 'editor.mjs');
const J = JSON.stringify;
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + info : ''}`); };

const makeEd = (c = {}) => {
  const e = new Ed.JukeboxCardEditor();
  e.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_group', ...c });
  let last = null;
  e.dispatchEvent = (ev) => { last = ev.detail.config; if (ev.type === 'config-changed') e.setConfig(ev.detail.config); return true; };
  return { e, last: () => last };
};
const change = (e, value) => e._cardHeightChanged({ detail: { value } });

const NOTE = "Optional. Home Assistant's Layout tab stops at 8 rows. Enter a number here (1–30) to set a taller height without editing YAML. Leave blank to use Home Assistant's normal Layout tab sizing.";

// 1. Schema and label
{
  const s = Ed.cardHeightSchema?.();
  check('H1 cardHeightSchema is one number field grid_rows, 1..30, step 1, box mode',
    Array.isArray(s) && s.length === 1 && s[0].name === 'grid_rows' &&
    J(s[0].selector?.number) === J({ min: 1, max: 30, step: 1, mode: 'box' }), J(s));
  check('H2 label is "Rows (optional)"', Ed.LABELS.grid_rows === 'Rows (optional)', J(Ed.LABELS.grid_rows));
  check('H3 note text is exact', Ed.CARD_HEIGHT_NOTE === NOTE, J(Ed.CARD_HEIGHT_NOTE));
  const full = Ed.editorSchema({});
  check('H4 existing editorSchema order unchanged (ends with Multi-card) and never lists grid_rows',
    full.at(-1)?.name === 'multi_card' && !J(full).includes('grid_rows') && !J(full).includes('card_height'), J(full.map((x) => x.name)));
}

// 2. Reading
{
  check('R1 numeric grid_options.rows is shown', J(Ed.gridRowsFormData({ grid_options: { rows: 12 } })) === J({ grid_rows: 12 }));
  check('R2 rows: auto shows blank', J(Ed.gridRowsFormData({ grid_options: { rows: 'auto' } })) === J({ grid_rows: undefined }));
  check('R3 no grid_options shows blank', J(Ed.gridRowsFormData({})) === J({ grid_rows: undefined }) && J(Ed.gridRowsFormData(undefined)) === J({ grid_rows: undefined }));
  check('R4 columns only shows blank', J(Ed.gridRowsFormData({ grid_options: { columns: 12 } })) === J({ grid_rows: undefined }));
}

// 3. Writing
{
  const { e, last } = makeEd();
  change(e, { grid_rows: 12 });
  check('W1 typing 12 saves grid_options: { rows: 12 } and no grid_rows key',
    J(last()?.grid_options) === J({ rows: 12 }) && !('grid_rows' in (last() ?? {})), J(last()));

  const c = makeEd({ grid_options: { columns: 12, min_columns: 4 } });
  change(c.e, { grid_rows: 10 });
  check('W2 writing rows keeps grid_options.columns and other grid_options keys',
    J(c.last()?.grid_options) === J({ columns: 12, min_columns: 4, rows: 10 }), J(c.last()));

  const hi = makeEd(); change(hi.e, { grid_rows: 45 });
  check('W3 45 is clamped to 30', hi.last()?.grid_options?.rows === 30, J(hi.last()));
  const lo = makeEd(); change(lo.e, { grid_rows: 0 });
  check('W4 0 is clamped to 1', lo.last()?.grid_options?.rows === 1, J(lo.last()));
  const neg = makeEd(); change(neg.e, { grid_rows: -3 });
  check('W5 -3 is clamped to 1', neg.last()?.grid_options?.rows === 1, J(neg.last()));
  const frac = makeEd(); change(frac.e, { grid_rows: 12.6 });
  check('W6 12.6 is rounded to 13', frac.last()?.grid_options?.rows === 13, J(frac.last()));
  const str = makeEd(); change(str.e, { grid_rows: '9' });
  check('W7 string "9" is saved as number 9', str.last()?.grid_options?.rows === 9, J(str.last()));
  const top = makeEd(); change(top.e, { grid_rows: 30 });
  check('W8 30 is kept', top.last()?.grid_options?.rows === 30, J(top.last()));
  const au = makeEd({ grid_options: { rows: 'auto', columns: 'full' } });
  change(au.e, { grid_rows: 14 });
  check('W9 entering a number replaces rows: auto and keeps columns: full', J(au.last()?.grid_options) === J({ rows: 14, columns: 'full' }), J(au.last()));
}

// 4. Clearing
{
  const a = makeEd({ grid_options: { rows: 12 } });
  change(a.e, { grid_rows: undefined });
  check('C1 clearing the only rows removes rows and drops empty grid_options', !('grid_options' in (a.last() ?? {})) && !('grid_rows' in (a.last() ?? {})), J(a.last()));

  const b = makeEd({ grid_options: { columns: 12, rows: 12 } });
  change(b.e, {});
  check('C2 clearing keeps grid_options.columns', J(b.last()?.grid_options) === J({ columns: 12 }), J(b.last()));

  const c = makeEd({ grid_options: { rows: 12 } });
  change(c.e, { grid_rows: '' });
  check('C3 empty string clears', !('grid_options' in (c.last() ?? {})), J(c.last()));

  const d = makeEd({ grid_options: { rows: 12 } });
  change(d.e, { grid_rows: null });
  check('C4 null clears', !('grid_options' in (d.last() ?? {})), J(d.last()));

  const f = makeEd({ grid_options: { rows: 12 } });
  change(f.e, { grid_rows: NaN });
  check('C5 NaN clears', !('grid_options' in (f.last() ?? {})), J(f.last()));

  const g = makeEd({ title: 'Test' });
  change(g.e, { grid_rows: undefined });
  check('C6 clearing when nothing was saved leaves config unchanged and adds no grid_options',
    J(g.last()) === J({ type: 'custom:jukebox-card', entity: 'media_player.test_group', title: 'Test' }), J(g.last()));
}

// 5. Other sections never clobber grid_options and never write grid_rows
{
  for (const [name, go] of [['rows: auto', { rows: 'auto' }], ['rows 12 + columns', { columns: 12, rows: 12 }], ['columns full', { columns: 'full' }]]) {
    const { e, last } = makeEd({ grid_options: go });
    e._applyFormValue({ ...e.formData(), header_show_clock: false });
    check(`O1 editing another setting keeps grid_options (${name})`, J(last()?.grid_options) === J(go) && last()?.header_show_clock === false && !('grid_rows' in (last() ?? {})), J(last()));
  }
  const { e, last } = makeEd({ grid_options: { rows: 12 } });
  e._applyFormValue({ ...e.formData(), grid_rows: 5 });
  check('O2 a stray grid_rows in form data is never written to the saved config', !('grid_rows' in (last() ?? {})) && last()?.grid_options?.rows === 12, J(last()));
  const n = makeEd();
  const out = n.e.toConfig(n.e.formData());
  check('O3 untouched editor writes no grid_options and no grid_rows', !('grid_options' in out) && !('grid_rows' in out), J(out));
}

console.log(`\n${total - failures}/${total} card-height-section unit checks passed`);
process.exit(failures ? 1 : 0);
