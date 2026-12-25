// Header bar options: Icon / Title / Player pills / Clock switches, custom header icon, header title (spaces while typing),
// header volume slider width. Editor schema, labels, SHOWN_DEFAULTS, formData() / toConfig() round-trips, and the card's
// setConfig validation and header rendering (source checks). Bundled on the fly; no browser.
// Usage: node test/unit/header-options.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, readFileSync } from 'node:fs';

const OUT = new URL('../tmp/unit-header-options/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const bundle = await rollup({
  onwarn: (w, def) => { if (w.code !== 'THIS_IS_UNDEFINED') def(w); },
  input: ['src/editor.ts', 'src/jukebox-card.ts'],
  plugins: [resolve({ exportConditions: ['node'] }), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })],
});
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
await bundle.close();

globalThis.window = globalThis;
globalThis.HTMLElement ??= class {};
globalThis.customElements ??= { get: () => undefined, define: () => {} };
globalThis.document ??= { createElement: () => ({}), createComment: () => ({}), createTreeWalker: () => ({}), importNode: () => ({}) };
const Ed = await import(OUT + 'editor.mjs');
const Card = await import(OUT + 'jukebox-card.mjs');

let failures = 0, total = 0;
const J = JSON.stringify;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + info : ''}`); };
const src = (f) => readFileSync(new URL('../../src/' + f, import.meta.url), 'utf8');
const BASE = { type: 'custom:jukebox-card', entity: 'media_player.test_group' };
const ed = (c = {}) => { const e = new Ed.JukeboxCardEditor(); e.setConfig({ ...BASE, ...c }); return e; };
// one editor change as HA does it: the form sends its value, the editor emits config-changed, HA calls setConfig with it
const change = (e, patch) => {
  let out;
  e.dispatchEvent = (ev) => { if (ev.type === 'config-changed') out = ev.detail.config; return true; };
  e.changed({ detail: { value: { ...e.formData(), ...patch } } });
  e.setConfig(out); // HA hands the saved config back to the editor
  return out;
};
const NEW_BOOLS = ['header_show_icon', 'header_show_title', 'header_show_players', 'header_show_clock'];
const HDR_KEYS = ['header_show_icon', 'header_icon', 'header_show_title', 'title', 'header_show_players', 'header_show_source', 'header_show_autoplay', 'header_show_volume', 'header_volume_width', 'header_show_clock'];

// ---------------- editor schema and labels ----------------
{
  const grpDef = Ed.editorSchema({}).find((x) => x.name === 'header_controls');
  check('S1a Header group hides header_volume_width while Master volume is off', J((grpDef?.schema ?? []).map((f) => f.name)) === J(HDR_KEYS.filter((k) => k !== 'header_volume_width')), J(grpDef?.schema));
  const grp = Ed.editorSchema({ header_show_volume: true }).find((x) => x.name === 'header_controls');
  check('S1 Header group lists every header element in the approved order when Master volume is on', J((grp?.schema ?? []).map((f) => f.name)) === J(HDR_KEYS), J(grp?.schema));
  const by = Object.fromEntries((grp?.schema ?? []).map((f) => [f.name, f.selector]));
  check('S2 switches are HA boolean selectors', ['header_show_icon', 'header_show_title', 'header_show_players', 'header_show_source', 'header_show_autoplay', 'header_show_volume', 'header_show_clock'].every((k) => by[k]?.boolean));
  check('S3 Custom icon uses HA\'s icon picker', !!by.header_icon?.icon, J(by.header_icon));
  check('S4 Title text is a text box', !!by.title?.text, J(by.title));
  check('S5 Volume slider width is a number box 60..400 px', J(by.header_volume_width) === J({ number: { min: 60, max: 400, step: 1, mode: 'box', unit_of_measurement: 'px' } }), J(by.header_volume_width));
  const L = Ed.LABELS;
  check('S6 labels', L.header_show_icon === 'Icon' && L.header_icon === 'Custom icon (empty = default disc)' && L.header_show_title === 'Title'
    && L.title === 'Title text (empty = Jukebox)' && L.header_show_players === 'Player pills' && L.header_show_source === 'Music source'
    && L.header_show_autoplay === 'Autoplay' && L.header_show_volume === 'Master volume' && L.header_volume_width === 'Volume slider width (empty = default)'
    && L.header_show_clock === 'Clock', J(HDR_KEYS.map((k) => L[k])));
}

// ---------------- defaults shown, untouched card not polluted ----------------
{
  const f = ed({}).formData();
  check('D1 new switches show on by default', NEW_BOOLS.every((k) => f[k] === true), J(NEW_BOOLS.map((k) => f[k])));
  check('D2 existing switches still show off by default', f.header_show_source === false && f.header_show_autoplay === false && f.header_show_volume === false);
  check('D3 title, custom icon and width boxes start blank', (f.title ?? '') === '' && (f.header_icon ?? '') === '' && (f.header_volume_width ?? '') === '', J({ t: f.title, i: f.header_icon, w: f.header_volume_width }));
  const out = ed({}).toConfig(ed({}).formData());
  check('D4 saving an untouched card writes none of the new header keys', ![...NEW_BOOLS, 'header_icon', 'title', 'header_volume_width'].some((k) => k in out), J(out));
  const e = ed({});
  const o2 = change(e, { show_lyrics: false });
  check('D5 changing an unrelated option writes none of the new header keys', ![...NEW_BOOLS, 'header_icon', 'title', 'header_volume_width'].some((k) => k in o2), J(o2));
}

// ---------------- boolean toggles ----------------
{
  for (const k of NEW_BOOLS) {
    const e = ed({});
    const off = change(e, { [k]: false });
    check(`B ${k}: switching off saves false`, off[k] === false, J(off));
    check(`B ${k}: form shows off`, e.formData()[k] === false);
    const on = change(e, { [k]: true });
    check(`B ${k}: switching back on saves true (it was saved off)`, on[k] === true, J(on));
  }
  for (const k of ['header_show_source', 'header_show_autoplay', 'header_show_volume']) {
    const on = change(ed({}), { [k]: true });
    check(`B ${k}: existing switch still saves true`, on[k] === true, J(on));
  }
}

// ---------------- custom icon ----------------
{
  const e = ed({});
  let o = change(e, { header_icon: 'mdi:music' });
  check('I1 custom icon saved', o.header_icon === 'mdi:music', J(o));
  o = change(e, { header_icon: '  mdi:radio  ' });
  check('I2 custom icon saved trimmed', o.header_icon === 'mdi:radio', J(o));
  check('I3 form shows the saved icon', e.formData().header_icon === 'mdi:radio');
  o = change(e, { header_icon: '' });
  check('I4 clearing the icon removes the key (default disc)', !('header_icon' in o), J(o));
  o = change(ed({ header_icon: 'mdi:music' }), { header_icon: '   ' });
  check('I5 whitespace-only icon removes the key', !('header_icon' in o), J(o));
  o = change(ed({ header_icon: 'mdi:music' }), { header_show_clock: false });
  check('I6 saved icon kept when another header option changes', o.header_icon === 'mdi:music', J(o));
}

// ---------------- title: spaces while typing ----------------
{
  const e = ed({});
  const seen = [];
  let o;
  let typed = '';
  for (const ch of 'Garage Jukebox') { typed += ch; o = change(e, { title: typed }); seen.push(e.formData().title); }
  check('T1 typing "Garage Jukebox" keeps the space after every keystroke', J(seen) === J(['G', 'Ga', 'Gar', 'Gara', 'Garag', 'Garage', 'Garage ', 'Garage J', 'Garage Ju', 'Garage Juk', 'Garage Juke', 'Garage Jukeb', 'Garage Jukebo', 'Garage Jukebox']), J(seen));
  check('T2 saved title is "Garage Jukebox"', o.title === 'Garage Jukebox', J(o));
  // double space
  const e2 = ed({});
  let t2 = '';
  const seen2 = [];
  for (const ch of 'My  Music') { t2 += ch; change(e2, { title: t2 }); seen2.push(e2.formData().title); }
  check('T3 typing "My  Music" keeps both spaces', seen2.at(-1) === 'My  Music' && seen2[3] === 'My  ', J(seen2));
  // backspace to "My "
  for (const s of ['My  Musi', 'My  Mus', 'My  Mu', 'My  M', 'My  ', 'My ']) { change(e2, { title: s }); }
  check('T4 backspacing to "My " keeps the trailing space in the box', e2.formData().title === 'My ', J(e2.formData().title));
  check('T5 saved title while ending in a space is trimmed ("My")', e2._config.title === 'My', J(e2._config));
  const o5 = change(e2, { title: 'My Room' });
  check('T6 continuing after the trailing space gives "My Room"', e2.formData().title === 'My Room' && o5.title === 'My Room', J({ box: e2.formData().title, o: o5 }));
  // trailing space typed at the end stays visible
  const o6 = change(e2, { title: 'My Room ' });
  check('T7 trailing space stays in the box and is trimmed in the saved title', e2.formData().title === 'My Room ' && o6.title === 'My Room', J({ box: e2.formData().title, o: o6 }));
  // clearing restores Jukebox
  const o7 = change(e2, { title: '' });
  check('T8 clearing the title removes the key (header shows Jukebox)', !('title' in o7) && e2.formData().title === '', J(o7));
  const o8 = change(ed({ title: 'Kitchen' }), { title: '   ' });
  check('T9 whitespace-only title removes the key', !('title' in o8), J(o8));
  // reopen saved
  check('T10 reopening a saved title shows it', ed({ title: 'Living Room Music' }).formData().title === 'Living Room Music');
  // external YAML edit overrides the draft
  const e3 = ed({});
  change(e3, { title: 'Garage ' });
  e3.setConfig({ ...BASE, title: 'Office' });
  check('T11 an external YAML edit of the title replaces what was being typed', e3.formData().title === 'Office', J(e3.formData().title));
  const e4 = ed({});
  change(e4, { title: 'Garage ' });
  e4.setConfig({ ...BASE, title: 'Garage' });
  check('T12 the same title coming back (round-trip) keeps the typed trailing space', e4.formData().title === 'Garage ', J(e4.formData().title));
  const e5 = ed({ title: 'Garage Jukebox' });
  const o9 = change(e5, { header_show_icon: false });
  check('T13 saved title kept when another header option changes', o9.title === 'Garage Jukebox', J(o9));
  const o10 = change(ed({}), { title: '  Padded Title  ' });
  check('T14 saved title is trimmed at both ends', o10.title === 'Padded Title', J(o10));
}

// ---------------- volume slider width ----------------
{
  const cases = [[200, 200], [320, 320], [60, 60], [400, 400], [20, 60], [999, 400], [150.6, 151], ['250', 250], [' 90 ', 90]];
  for (const [inp, want] of cases) {
    const o = change(ed({}), { header_volume_width: inp });
    check(`W editor width ${J(inp)} saves ${want}`, o.header_volume_width === want, J(o.header_volume_width));
  }
  for (const inp of ['', null, undefined, 'abc', NaN]) {
    const o = change(ed({ header_volume_width: 200 }), { header_volume_width: inp });
    check(`W editor width ${J(inp)} removes the key (default width)`, !('header_volume_width' in o), J(o));
  }
  const o = ed({}).toConfig(ed({}).formData());
  check('W untouched width is not written', !('header_volume_width' in o));
  const hw = Card.headerVolumeWidth;
  check('W card width helper exists', typeof hw === 'function');
  if (typeof hw === 'function') {
    const cc = [[200, 200], ['320', 320], [10, 60], [1000, 400], [60, 60], [400, 400], [75.4, 75], [undefined, undefined], ['', undefined], ['abc', undefined], [null, undefined], [true, undefined], [Infinity, undefined], [NaN, undefined]];
    for (const [inp, want] of cc) check(`W card width ${J(inp)} -> ${J(want)}`, hw(inp) === want, J(hw(inp)));
  }
}

// ---------------- volume slider width: typed keystroke by keystroke (HA hands the saved config back after each one) ----------------
{
  // HA's number box reports a number (undefined when empty); the form data carries the other fields as shown
  const typeKeys = (e, keys) => { const seen = [], saved = []; for (const k of keys) { const o = change(e, { header_volume_width: k }); seen.push(e.formData().header_volume_width ?? ''); saved.push(o.header_volume_width); } return { seen, saved }; };
  {
    const e = ed({});
    const { seen, saved } = typeKeys(e, [2, 20, 200]);
    check('V1 typing 2, 0, 0 shows 2, 20, 200 in the box', J(seen) === J([2, 20, 200]), J(seen));
    check('V2 typing 2, 0, 0 saves 60, 60, 200 (saved width always 60..400)', J(saved) === J([60, 60, 200]), J(saved));
    check('V3 final saved width is 200', e._config.header_volume_width === 200, J(e._config));
  }
  {
    const e = ed({});
    const { seen, saved } = typeKeys(e, [1, 15, 150]);
    check('V4 typing 1, 5, 0 shows 1, 15, 150 and saves 150', J(seen) === J([1, 15, 150]) && saved.at(-1) === 150, J({ seen, saved }));
  }
  {
    const e = ed({ header_volume_width: 200 });
    const { seen, saved } = typeKeys(e, [20, 2, undefined]);
    check('V5 backspacing 200 to 20, 2, empty shows 20, 2, empty', J(seen) === J([20, 2, '']), J(seen));
    check('V6 backspacing to empty removes the width (default width)', !('header_volume_width' in e._config) && saved.at(-1) === undefined, J({ saved, c: e._config }));
    const o = change(e, { header_volume_width: 3 });
    check('V7 typing again after clearing shows 3', e.formData().header_volume_width === 3 && o.header_volume_width === 60, J({ f: e.formData().header_volume_width, o }));
  }
  {
    const e = ed({});
    const { seen, saved } = typeKeys(e, [5, 50, 500]);
    check('V8 typing 500 shows 500 while the saved width is 400', J(seen) === J([5, 50, 500]) && saved.at(-1) === 400, J({ seen, saved }));
    const o = change(e, { header_show_clock: false });
    check('V9 toggling Clock keeps 500 in the box and 400 saved', e.formData().header_volume_width === 500 && o.header_volume_width === 400 && o.header_show_clock === false, J({ f: e.formData().header_volume_width, o }));
  }
  {
    const e = ed({});
    typeKeys(e, [2, 20, 200]);
    const o = change(e, { header_show_clock: false });
    check('V10 toggling Clock while 200 is typed keeps 200 in the box and saved', e.formData().header_volume_width === 200 && o.header_volume_width === 200, J({ f: e.formData().header_volume_width, o }));
    let o2 = change(e, { header_volume_width: 201 });
    check('V11 stepper up from 200 gives 201', e.formData().header_volume_width === 201 && o2.header_volume_width === 201, J({ f: e.formData().header_volume_width, o: o2 }));
    o2 = change(e, { header_volume_width: 200 });
    o2 = change(e, { header_volume_width: 199 });
    check('V12 stepper down to 199 gives 199', e.formData().header_volume_width === 199 && o2.header_volume_width === 199, J({ f: e.formData().header_volume_width, o: o2 }));
  }
  {
    const e = ed({});
    typeKeys(e, [2, 20]);
    e.setConfig({ ...BASE, header_volume_width: 180 });
    check('V13 an external YAML edit to 180 replaces what was being typed', e.formData().header_volume_width === 180, J(e.formData().header_volume_width));
    const e2 = ed({});
    typeKeys(e2, [2, 20, 200]);
    e2.setConfig({ ...BASE });
    check('V14 an external YAML edit that removes the width empties the box', (e2.formData().header_volume_width ?? '') === '', J(e2.formData().header_volume_width));
    const e3 = ed({});
    typeKeys(e3, [5, 50, 500]);
    e3.setConfig({ ...BASE, header_volume_width: 400 });
    check('V15 the clamped 400 coming back (round-trip) keeps the typed 500', e3.formData().header_volume_width === 500, J(e3.formData().header_volume_width));
    const e4 = ed({});
    typeKeys(e4, ['2', '20', '200']);
    check('V16 width reported as text "2", "20", "200" shows 200 and saves 200', e4.formData().header_volume_width === '200' && e4._config.header_volume_width === 200, J({ f: e4.formData().header_volume_width, c: e4._config }));
    const e5 = ed({});
    typeKeys(e5, [0]);
    check('V17 typing 0 shows 0 and saves 60', e5.formData().header_volume_width === 0 && e5._config.header_volume_width === 60, J({ f: e5.formData().header_volume_width, c: e5._config }));
    check('V18 reopening a saved width shows it', ed({ header_volume_width: 250 }).formData().header_volume_width === 250);
    const cw = Ed.clampHeaderVolumeWidth;
    check('V19 clamp helper: 2 -> 60, 500 -> 400, 200 -> 200, empty/blank/not a number -> undefined', typeof cw === 'function' && cw(2) === 60 && cw(500) === 400 && cw(200) === 200 && cw('') === undefined && cw(undefined) === undefined && cw(null) === undefined && cw('abc') === undefined, typeof cw);
  }
}

// ---------------- card source: validation and rendering ----------------
{
  const card = src('jukebox-card.ts'), types = src('types.ts');
  check('C1 types declare the new header options', ['header_show_icon?: boolean', 'header_show_title?: boolean', 'header_show_players?: boolean', 'header_show_clock?: boolean', 'header_icon?: string', 'header_volume_width?: number'].every((k) => types.includes(k)));
  const boolLine = card.split('\n').find((l) => l.includes("'header_show_source'") && l.includes('as const')) ?? '';
  check('C2 setConfig validates the new switches as true or false', NEW_BOOLS.every((k) => boolLine.includes(`'${k}'`)), boolLine);
  check('C3 setConfig rejects a non-text header_icon', card.includes("typeof config.header_icon !== 'string'"));
  check('C4 brand block only when Icon or Title is on', card.includes('${showIcon || showTitle ? html`<div class="brand">'));
  check('C5 custom icon renders ha-icon, else the disc', card.includes('<ha-icon class="brand-i" .icon=${customIcon}></ha-icon>') && card.includes("icon('disc', 'i brand-i')"));
  check('C6 player pills only when on', card.includes('${!showPlayers ? nothing : pills.length ? html`<div class="pills"'));
  check('C7 spacer when pills are off or empty', card.includes('${!showPlayers || !pills.length ? html`<div class="spacer"></div>` : nothing}'));
  check('C8 clock only when on', card.includes('${showClock ? html`<div class="clock">${this.timeStr()}</div>` : nothing}'));
  check('C9 blank title shows Jukebox', card.includes("String(c.title ?? '').trim() || 'Jukebox'"));
  check('C10 default slider width rule unchanged', card.includes('.hdr-vol .hvs { width: clamp(var(--ha-space-16, 64px), 8cqi, var(--ha-space-20, 80px));'));
  check('C11 custom width only applies with data-custom-w', card.includes('.hdr-vol[data-custom-w] .hvs { width: var(--_hdr-vol-w); max-width: 100%;'));
}

console.log(`\n${total - failures}/${total} header-options unit checks passed`);
process.exit(failures ? 1 : 0);
