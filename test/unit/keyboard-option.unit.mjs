// Minor release before flexible layouts: the visual editor option "Keyboard" (keyboard: on_screen | system, everywhere in the card) (keyboard: on_screen | system).
// Config validation, editor default / round trip, and the search view's system-keyboard mode. Bundled on the fly; no browser.
// Usage: node test/unit/keyboard-option.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, readFileSync } from 'node:fs';

const OUT = new URL('../tmp/unit-keyboard-option/', import.meta.url).pathname;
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
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const src = (f) => readFileSync(new URL('../../src/' + f, import.meta.url), 'utf8');

// ---------------- config type + validation ----------------
{
  const types = src('types.ts'), card = src('jukebox-card.ts');
  check('K1 types: keyboard?: \'on_screen\' | \'system\' | \'card\'', /keyboard\?: 'on_screen' \| 'system' \| 'card';/.test(types));
  const m = card.match(/if \(config\.keyboard !== undefined && !\['on_screen', 'system', 'card'\]\.includes\(config\.keyboard\)\) throw new Error\('jukebox-card: keyboard must be one of on_screen, system, card\.'\);/);
  check('K2 setConfig refuses any keyboard value other than on_screen or system, in the existing "must be one of" style', !!m);
  check('K3 the existing speaker validation style is unchanged', card.includes("throw new Error(`jukebox-card: ${String(k)} must be one of ${vals.join(', ')}.`);"));
}

// ---------------- visual editor ----------------
{
  const flat = (c) => Ed.editorSchema(c).flatMap((x) => x.schema ?? [x]);
  const fields = flat({});
  const kb = fields.find((f) => f.name === 'keyboard');
  check('E1 the editor has a keyboard dropdown', !!kb && kb.selector?.select?.mode === 'dropdown', J(kb));
  check('E2 choices: On-screen keyboard (on_screen), System keyboard (system), Use the keyboard card (card)',
    J(kb?.selector?.select?.options) === J([{ value: 'on_screen', label: 'On-screen keyboard' }, { value: 'system', label: 'System keyboard' }, { value: 'card', label: 'Use the keyboard card' }]), J(kb?.selector?.select?.options));
  const kbGroup = Ed.editorSchema({}).find((x) => x.name === 'keyboard_settings');
  check('E3 it sits in the Keyboard section alongside tab_label_keyboard and keyboard_display', !!kbGroup && kbGroup.title === 'Keyboard' && J(kbGroup.schema?.map((f) => f.name)) === J(['tab_label_keyboard', 'keyboard', 'keyboard_display']), J(kbGroup?.schema?.map((f) => f.name)));
  check('E4 plain-language label', typeof Ed.LABELS.keyboard === 'string' && !/_|on_screen/.test(Ed.LABELS.keyboard), Ed.LABELS.keyboard);
  check('E5 shown default is on_screen', Ed.SHOWN_DEFAULTS.keyboard === 'on_screen');

  const ed = (cfg) => { const e = new Ed.JukeboxCardEditor(); e.setConfig(cfg); return e; };
  const base = { type: 'custom:jukebox-card', entity: 'media_player.test_speaker_1' };
  const e1 = ed({ ...base });
  check('E6 unset shows On-screen keyboard', e1.formData().keyboard === 'on_screen', J(e1.formData().keyboard));
  const same = e1.toConfig({ ...e1.formData() });
  check('E7 saving with the unchanged default does not write keyboard', !('keyboard' in same), J(same));
  const sys = e1.toConfig({ ...e1.formData(), keyboard: 'system' });
  check('E8 picking System keyboard saves keyboard: system', sys.keyboard === 'system', J(sys));
  const e2 = ed({ ...base, keyboard: 'system' });
  check('E9 a saved system choice shows System keyboard', e2.formData().keyboard === 'system');
  const back = e2.toConfig({ ...e2.formData(), keyboard: 'on_screen' });
  check('E10 switching back to On-screen keyboard saves keyboard: on_screen (an explicit choice is kept)', back.keyboard === 'on_screen', J(back));
  const e3 = ed({ ...base, keyboard: 'system' });
  const keep = e3.toConfig({ ...e3.formData(), tab_label_browse: 'Music' });
  check('E11 editing another field keeps keyboard: system', keep.keyboard === 'system' && keep.tab_labels?.browse === 'Music', J(keep));
}

// ---------------- search view mode ----------------
{
  const sv = src('search-view.ts');
  check('S1 system mode = keyboard: system only (unset and on_screen keep the built-in keyboard)', /private sysKb\(\) \{ return this\.config\?\.keyboard === 'system'; \}/.test(sv));
  check('S2 system mode renders a real <input type="search"> with aria-label "Search music"', /<input class="q qs" type="search" aria-label="Search music"/.test(sv));
  check('S3 the built-in keyboard and the Keyboard pill are not rendered in system mode',
    sv.includes("${this.noInlineKb() ? nothing : html`<jb-keyboard") && sv.includes("${this._kbHidden && !this.noInlineKb() ? html`<button class=\"kb-open\""));
  check('S4 the search box does not block the tap (no preventDefault) in system mode', sv.includes('@pointerdown=${this.sysKb() ? nothing : (e: PointerEvent) => { e.preventDefault(); if (this.cardKb()) activateKbTarget(this); else if (this.popupKb()) this.openPopupKb(); else this._kbHidden = false; }}'));
  check('S5 typing in the field goes through the same setQuery as the on-screen keyboard', /private onSysInput = \(e: Event\) => \{[\s\S]*?this\.setQuery\(el\.value\);/.test(sv));
  check('S6 the default readonly search box is still there', sv.includes('<div class="q" role="searchbox" aria-label="Search music" aria-readonly="true"'));
  check('S7 system mode drops the keyboard grid area', /\.sx\.kb-sys \{ grid-template-rows: auto auto minmax\(0, 1fr\); grid-template-areas: "q" "rec" "res"; \}/.test(sv));
  check('S8 the hardware-keyboard handler still ignores keys typed into a text field', sv.includes("(n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName)))) return;"));
}

// ---------------- everywhere: Queue search and the separate Library tab's Filter ----------------
{
  check('E12 the editor label is plain "Keyboard type" inside the Keyboard group', Ed.LABELS.keyboard === 'Keyboard type', Ed.LABELS.keyboard);
  const qv = src('queue-view.ts'), bv = src('browse-view.ts');
  const card = src('jukebox-card.ts');
  check('Q0 the card passes its config to the Queue view and the separate Library tab', /<jb-queue \.hass=\${h} \.config=\${c}/.test(card) && /<jb-browse \.hass=\${h} \.config=\${c}/.test(card));
  check('Q1 queue: system mode = keyboard: system only', /private sysKb\(\) \{ return this\.config\?\.keyboard === 'system'; \}/.test(qv));
  check('Q2 queue: system mode renders a real <input type="search"> labelled "Search the queue"', /<input class="qs" type="search" aria-label="Search the queue"/.test(qv));
  check('Q3 queue: the built-in keyboard is not rendered in system mode', qv.includes("${this.noInlineKb() ? nothing : html`<jb-keyboard class=\"qkbd\""));
  check('Q4 queue: the default readonly search box is still there', /class="qsq [^"]*" role="searchbox" aria-label="Search the queue" aria-readonly="true"/.test(qv));
  check('Q5 queue: system mode drops the keyboard grid area (wide and narrow)', (qv.match(/\.qsx\.qs-sys \{[^}]*grid-template-areas: "q" "res"; \}/g) ?? []).length === 2);
  check('Q6 queue: the hardware-keyboard handler still ignores keys typed into a text field', qv.includes("(n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName)))) return;"));
  check('Q7 queue: typing in the field uses the same 60-character and leading-space rules as the on-screen keys', /this\.setQueueQuery\(el\.value\);/.test(qv) && /this\._q = q\.slice\(0, 60\)\.replace\(\/\^\\s\+\/\, ''\);/.test(qv));
  check('B1 library: system mode = keyboard: system only', /private sysKb\(\) \{ return this\.config\?\.keyboard === 'system'; \}/.test(bv));
  check('B2 library: system mode renders a real <input type="search"> labelled "Filter this list"', /<input class="lfv qs" type="search" aria-label="Filter this list"/.test(bv));
  check('B3 library: system mode never uses the keyboard split, so no built-in keyboard is rendered', bv.includes('const split = kbOpen && !this.noInlineKb();') && bv.includes('${split ? html`<div class="lsplit">'));
  check('B4 library: typing in the field goes through the same setFilterText as the on-screen keyboard', /private onSysInput = \(e: Event\) => \{[\s\S]*?this\.setFilterText\(el\.value\);/.test(bv));
  check('B5 library: the default filter box with its caret is still there', bv.includes('<span class="lfv ${this._lq ? \'\' : \'ph\'}">${this._lq || ph}</span><i class="caret"></i>'));
  check('B6 library: the system filter keeps its Clear (x) button', /if \(this\.sysKb\(\)\) return html`<div class="lfq"[\s\S]*?aria-label="Clear filter text"/.test(bv));
  const users = ['search-view.ts', 'queue-view.ts', 'browse-view.ts'];
  const standaloneUsers = ['jukebox-card.ts'];
  const { readdirSync } = await import('node:fs');
  const all = readdirSync(new URL('../../src/', import.meta.url), { recursive: true }).filter((f) => String(f).endsWith('.ts')).map(String);
  const kbUsers = all.filter((f) => /<jb-keyboard/.test(src(f)));
  check('A1 every file that renders the built-in keyboard is covered by the keyboard setting (plus standalone Keyboard section)', kbUsers.every((f) => users.includes(f) || standaloneUsers.includes(f)) && kbUsers.length === 4, J(kbUsers));
  check('A2 every one of those files checks keyboard: system', users.every((f) => src(f).includes("this.config?.keyboard === 'system'")));
}

console.log(`\nkeyboard-option unit: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
