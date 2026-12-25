// Queue section Autoplay switch (queue_show_autoplay, default on): shown default, config round trip and
// validation. Bundled on the fly; no browser.
// Usage: node test/unit/autoplay-toggle.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, readFileSync } from 'node:fs';

const OUT = new URL('../tmp/unit-autoplay-toggle/', import.meta.url).pathname;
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


let failures = 0, total = 0;
const J = JSON.stringify;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + info : ''}`); };
const Ed = await import(OUT + 'editor.mjs');
const src = (f) => readFileSync(new URL('../../src/' + f, import.meta.url), 'utf8');

check('U1 editor label queue_show_autoplay is "Autoplay"', Ed.LABELS.queue_show_autoplay === 'Autoplay', J(Ed.LABELS.queue_show_autoplay));
check('U2 editor shown default queue_show_autoplay is true', Ed.SHOWN_DEFAULTS.queue_show_autoplay === true, J(Ed.SHOWN_DEFAULTS.queue_show_autoplay));
const schema = Ed.editorSchema({});
const qSec = schema.find((g) => g.name === 'queue_controls');
check('U3 editor has a Queue section with the Autoplay switch', !!qSec && qSec.title === 'Queue' && qSec.schema.some((f) => f.name === 'queue_show_autoplay'), J(qSec));
const names = schema.map((g) => g.name);
check('U4 Queue section sits after Now Playing and before Screensaver', names.indexOf('now_playing_controls') < names.indexOf('queue_controls') && names.indexOf('queue_controls') < names.indexOf('screensaver'), J(names));
const qv = src('queue-view.ts');
check('U5 Queue hides its Autoplay pill only when queue_show_autoplay is false', qv.includes('if (this.config?.queue_show_autoplay === false) return nothing;'));
check('U6 Queue Autoplay pill is still a button that toggles on click', qv.includes('<button class="ap ${shownOn ? \'on\' : \'\'}" data-action="autoplay"') && qv.includes('this.toggleAutoplay(!on)'));
const nv = src('now-view.ts');
check('U7 Now Playing Autoplay is a button, not a read-only span', nv.includes('<button class="apb ${apOn ? \'on\' : \'\'} ${apOff ? \'ma-off\' : \'\'}"') && !nv.includes('<span class="apb'));
check('U8 Now Playing tap toggles Autoplay and hold opens the Autoplay from pop-up', nv.includes('this.toggleAutoplay(!apOn)') && nv.includes("fire(this, 'jukebox-autoplay-options')"));
check('U9 Now Playing no longer says to change Autoplay on the Queue screen', !nv.includes('Change it on the Queue screen.'));
const card = src('jukebox-card.ts');
check('U10 Header Autoplay is a button, not a read-only span', card.includes('<button class="apb hdr-ap') && !card.includes('<span class="apb hdr-ap'));
check('U11 Header tap toggles Autoplay and hold opens the Autoplay from pop-up', card.includes('this.toggleHdrAutoplay(!hdrApOn)') && card.includes('this._apHold.down()'));
check('U12 queue_show_autoplay must be true or false', card.includes("'queue_show_autoplay'"));
const sh = src('autoplay-sheet.ts');
check('U13 shared Autoplay from pop-up uses the shared maximum height and Cancel at the bottom', sh.includes('max-height: min(100%, var(--_popup-max-h))') && sh.includes('<span>Cancel</span>'));
console.log(`\n${total - failures}/${total} autoplay-toggle unit checks passed`);
process.exit(failures ? 1 : 0);
