// Unit tests for the "Cover full screen (whole dashboard)" screensaver option in the card configuration editor.
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = join(tmpdir(), 'jb-fullscreen-screensaver-unit-' + process.pid) + '/';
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

// 1. Schema, label, default
{
  const s = Ed.screensaverSchema({});
  const f = s.find((x) => x.name === 'screensaver_fullscreen');
  check('F1 Screensaver section lists screensaver_fullscreen as a boolean, after the lyrics switch',
    !!f && J(f.selector) === J({ boolean: {} }) && s.findIndex((x) => x.name === 'screensaver_lyrics') < s.indexOf(f), J(s));
  check('F2 label is "Cover full screen (whole dashboard)"', Ed.LABELS.screensaver_fullscreen === 'Cover full screen (whole dashboard)', J(Ed.LABELS.screensaver_fullscreen));
  check('F3 shown default is off', Ed.SHOWN_DEFAULTS.screensaver_fullscreen === false, J(Ed.SHOWN_DEFAULTS.screensaver_fullscreen));
  const sec = Ed.editorSchema({}).find((x) => x.name === 'screensaver');
  check('F4 the option lives in the existing Screensaver section', !!sec?.schema?.some((x) => x.name === 'screensaver_fullscreen'), J(sec));
}

// 2. Form data and round trip
{
  const { e } = makeEd();
  check('F5 unset shows off in the form', e.formData().screensaver_fullscreen === false, J(e.formData().screensaver_fullscreen));
  const { e: e2 } = makeEd({ screensaver_fullscreen: true });
  check('F6 saved true shows on in the form', e2.formData().screensaver_fullscreen === true, J(e2.formData().screensaver_fullscreen));
}
{
  const { e, last } = makeEd();
  e._applyFormValue({ ...e.formData(), screensaver_fullscreen: true });
  check('F7 turning it on saves screensaver_fullscreen: true', last()?.screensaver_fullscreen === true, J(last()));
  e._applyFormValue({ ...e.formData(), screensaver_fullscreen: false });
  check('F8 turning it off again saves false (same as the other default-off switches once they were set)', last()?.screensaver_fullscreen === false, J(last()));
}
{
  const { e, last } = makeEd();
  e._applyFormValue({ ...e.formData(), screensaver_lyrics: false });
  check('F9 changing another Screensaver option never writes the default-off key', last() && !('screensaver_fullscreen' in last()) && last().screensaver_lyrics === false, J(last()));
}
{
  const { e, last } = makeEd({ screensaver_fullscreen: false });
  e._applyFormValue({ ...e.formData(), screensaver_lyrics: false });
  check('F10 an explicitly saved false stays false', last()?.screensaver_fullscreen === false, J(last()));
}
{
  const { e, last } = makeEd({ screensaver_fullscreen: true, screensaver_minutes: 5 });
  e.toggleSection('screensaver', false);
  check('F11 turning the Screensaver section off keeps the saved full-screen choice', last()?.screensaver_minutes === 0 && last()?.screensaver_fullscreen === true, J(last()));
  e.toggleSection('screensaver', true);
  check('F12 turning the Screensaver section back on keeps it', last()?.screensaver_minutes === 5 && last()?.screensaver_fullscreen === true, J(last()));
}

console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
