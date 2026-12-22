// Speakers / Zones tab: when it is listed, its place in the bar, the editor Start tab choice, and that the Speakers
// pop-up is gone. Bundled on the fly; no browser, no network. Usage: node test/unit/speakers-tab.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, readFileSync } from 'node:fs';

const OUT = new URL('../tmp/unit-speakers-tab/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const bundle = await rollup({
  onwarn: (w, def) => { if (w.code !== 'THIS_IS_UNDEFINED') def(w); },
  input: ['src/speakers-tab.ts', 'src/editor.ts'],
  plugins: [resolve({ exportConditions: ['node'] }), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })],
});
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
await bundle.close();

globalThis.window = globalThis;
globalThis.HTMLElement ??= class {};
globalThis.customElements ??= { get: () => undefined, define: () => {} };
globalThis.document ??= { createElement: () => ({}), createComment: () => ({}), createTreeWalker: () => ({}), importNode: () => ({}) };
const origWarn = console.warn; console.warn = () => {};
const T = await import(OUT + 'speakers-tab.mjs');
const Ed = await import(OUT + 'editor.mjs');
console.warn = origWarn;

let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const J = JSON.stringify;

const A = 'media_player.living_room', B = 'media_player.kitchen', C = 'media_player.cast';
const ma = (id) => ({ entity_id: id, platform: 'music_assistant' });
const hass = { entities: { [A]: ma(A), [B]: ma(B), [C]: { entity_id: C, platform: 'cast' } }, states: {} };
const cfg = (o = {}) => ({ type: 'custom:jukebox-card', entity: A, ...o });

check('ST1 one speaker programmed (Player only): the tab is hidden', T.speakersTabOn(cfg(), hass) === false && T.speakerEntities(cfg(), hass).length === 1);
check('ST2 Player plus a different room: the tab is shown', T.speakersTabOn(cfg({ rooms: [B] }), hass) === true && J(T.speakerEntities(cfg({ rooms: [B] }), hass)) === J([A, B]));
check('ST3 the same player listed again as a room still counts as one: the tab is hidden', T.speakersTabOn(cfg({ rooms: [A] }), hass) === false);
check('ST4 a room that is not a Music Assistant player is not counted', T.speakersTabOn(cfg({ rooms: [C] }), hass) === false);
check('ST5 no config hides the tab', T.speakersTabOn(undefined, hass) === false && T.speakerEntities(undefined, hass).length === 0);

const labels = (c, h) => Ed.startTabOptions(c, h).map((o) => o.label);
const values = (c, h) => Ed.startTabOptions(c, h).map((o) => o.value);
const two = cfg({ rooms: [B] });
check('ST6 Start tab lists Speakers / Zones immediately after Now Playing when that tab would show',
  J(labels(two, hass)) === J(['Now Playing', 'Speakers / Zones', 'Library', 'Queue']) && values(two, hass)[0] === 'now' && values(two, hass)[1] === 'speakers');
check('ST7 separate Library layout: Search stays after Library, Speakers / Zones still right after Now Playing when that tab would show',
  J(labels({ ...two, library_layout: 'separate' }, hass)) === J(['Now Playing', 'Speakers / Zones', 'Library', 'Search', 'Queue']));
check('ST8 editor default_tab includes speakers only when the tab would show; wording no longer says Speakers panel',
  values(two, hass).includes('speakers') && !values(cfg(), hass).includes('speakers') && !('speaker_mode' in Ed.LABELS) && !Object.values(Ed.LABELS).some((s) => /Speakers panel/i.test(s)));

const card = readFileSync(new URL('../../src/jukebox-card.ts', import.meta.url), 'utf8');
const view = readFileSync(new URL('../../src/speakers-view.ts', import.meta.url), 'utf8');
const tabs = [...card.matchAll(/\{ id: '([^']+)', label: '([^']+)'/g)].map((m) => [m[1], m[2]]);
check('ST9 the bar lists Speakers / Zones immediately after Now Playing (then Library, then Queue)',
  J(tabs.map((t) => t[0])) === J(['now', 'speakers', 'browse', 'search', 'queue', 'keyboard']) && tabs[1][1] === 'Speakers / Zones');
check('ST10 the card falls back to the first enabled tab (Now Playing by default) when the active tab is not shown',
  /if \(this\._config && !this\.tabs\(\)\.some\(\(t\) => t\.id === this\._tab\)\) this\._tab = this\.tabs\(\)\[0\]\?\.id \?\? 'now'/.test(card)
  && /if \(!enabledTabs\.some\(\(t\) => t\.id === this\._tab\)\) this\._tab = enabledTabs\[0\]\?\.id \?\? 'now'/.test(card));
check('ST11 the Speakers pop-up is gone: the tab is a full view, the bottom bar and the Speakers button open it (a header pill only selects a player), there is no Close and no sheet',
  /class="tabv"/.test(view) && !/<section class="sheet"/.test(view) && !/data-action="close"/.test(view)
  && /private showSpeakers\(\) \{ if \(!this\.tabs\(\)\.some\(\(t\) => t\.id === 'speakers'\)\) return; this\.closeSheet\(\); this\._tab = 'speakers'; \}/.test(card)
  && /private onSpeakers = \(e: CustomEvent\) => \{ if \(e\.detail\?\.open !== false\) this\.showSpeakers\(\); \};/.test(card)
  && !/open Speakers \/ Zones/.test(card) && !/@click=\$\{\(\) => this\.showSpeakers\(\)\}/.test(card));

console.log(`\n${total - failures}/${total} speakers-tab unit checks passed`);
process.exit(failures ? 1 : 0);
