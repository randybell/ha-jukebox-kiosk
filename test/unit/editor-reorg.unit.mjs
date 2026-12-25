// Unit tests for the reorganized card configuration editor.
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = join(tmpdir(), 'jb-editor-reorg-unit-' + process.pid) + '/';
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

const TWO = { entity: 'media_player.test_speaker_1', rooms: [{ name: 'Test Speaker 2', entity: 'media_player.test_speaker_2' }] };
const HASS = { entities: { 'media_player.test_speaker_1': { platform: 'music_assistant' }, 'media_player.test_speaker_2': { platform: 'music_assistant' } } };
const makeEd = (c = {}) => {
  const e = new Ed.JukeboxCardEditor();
  e.hass = HASS;
  e.setConfig({ type: 'custom:jukebox-card', ...TWO, ...c });
  let last = null;
  e.dispatchEvent = (ev) => { last = ev.detail.config; return true; };
  return { e, last: () => last };
};

// 1. Top-level fields
{
  const top = Ed.topSchema(TWO, HASS).map((f) => f.name);
  check('T1 topSchema has entity, media_player_entity, sync_player_across_dashboard, default_tab',
    J(top) === J(['entity', 'media_player_entity', 'sync_player_across_dashboard', 'default_tab']), J(top));
  const full = Ed.editorSchema(TWO, HASS);
  check('T2 old Sections, Section names, and Display drawers are gone',
    !full.some((x) => ['sections', 'section_names', 'display'].includes(x.name)), J(full.map((x) => x.name)));
  check('T3 top-level order: 4 top fields, fixed Header, 6 draggable tabs, fixed Screensaver',
    J(full.map((x) => x.name)) === J([
      'entity', 'media_player_entity', 'sync_player_across_dashboard', 'default_tab',
      'header_controls', 'now_playing_controls', 'speakers', 'library', 'advanced', 'queue_controls', 'keyboard_settings', 'screensaver',
    ]), J(full.map((x) => x.name)));
}

// 2. Fixed Header conditional sub-options
{
  const def = Ed.headerSchema({}).map((f) => f.name);
  check('H1 default Header hides header_volume_width, shows header_icon and title',
    def.includes('header_icon') && def.includes('title') && !def.includes('header_volume_width'), J(def));
  const allOff = Ed.headerSchema({ header_show_icon: false, header_show_title: false, header_show_volume: false }).map((f) => f.name);
  check('H2 Header hides header_icon, title, and header_volume_width when their parent switches are off',
    !allOff.includes('header_icon') && !allOff.includes('title') && !allOff.includes('header_volume_width'), J(allOff));
  const volOn = Ed.headerSchema({ header_show_volume: true }).map((f) => f.name);
  check('H3 Header shows header_volume_width when header_show_volume is true', volOn.includes('header_volume_width'), J(volOn));
}

// 3. Draggable tab sections structure & nested groups
{
  const np = Ed.tabSectionSchema('now', {});
  check('N1 Now Playing has Tab name, layout, toggles, and nested Lyrics sub-group',
    np[0].name === 'tab_label_now' && np.at(-1).name === 'lyrics' && np.at(-1).type === 'expandable' &&
    J(np.at(-1).schema.map((f) => f.name)) === J(['show_lyrics', 'lyrics_seek', 'lyrics_offset_ms']), J(np.map((x) => x.name)));

  const spk = Ed.tabSectionSchema('speakers', {}).map((f) => f.name);
  check('S1 Speakers has Tab name, rooms (moved from top), targets, permissions, drop behavior',
    J(spk) === J(['tab_label_speakers', 'rooms', 'targets', 'grouping', 'grouping_users', 'guest_access', 'leader_drop', 'confirm_drop']), J(spk));

  const lib = Ed.tabSectionSchema('browse', {});
  const viewsGrp = lib.find((x) => x.name === 'library_views_group');
  const radioGrp = lib.find((x) => x.name === 'library_radio_group');
  check('L1 Library has Tab name, core controls, nested Views (14 fields), and nested Radio (3 fields)',
    lib[0].name === 'tab_label_browse' &&
    viewsGrp?.type === 'expandable' && viewsGrp.schema.length === 14 &&
    radioGrp?.type === 'expandable' && J(radioGrp.schema.map((f) => f.name)) === J(['radio_browse', 'radio_country', 'radio_favorites_only']),
    J({ views: viewsGrp?.schema?.length, radio: radioGrp?.schema?.map((f) => f.name) }));

  const srch = Ed.tabSectionSchema('search', {}).map((f) => f.name);
  check('SR1 Search starts with tab_label_search followed by search fields',
    J(srch) === J(['tab_label_search', 'limit', 'search_categories', 'search_default_category', 'search_sources', 'search_filters', 'library_first']), J(srch));

  const q = Ed.tabSectionSchema('queue', {}).map((f) => f.name);
  check('Q1 Queue has tab_label_queue and queue_show_autoplay', J(q) === J(['tab_label_queue', 'queue_show_autoplay']), J(q));

  const kb = Ed.tabSectionSchema('keyboard', {}).map((f) => f.name);
  check('K1 Keyboard has tab_label_keyboard, keyboard, keyboard_display', J(kb) === J(['tab_label_keyboard', 'keyboard', 'keyboard_display']), J(kb));
}

// 4. Fixed Screensaver toggle & timeout restore
{
  check('SV1 SAVER_PRESETS are 1, 5, 10, 15, 30, 60 (Off is the section switch)', J(Ed.SAVER_PRESETS) === J([1, 5, 10, 15, 30, 60]), J(Ed.SAVER_PRESETS));
  check('SV2 parseSaver(0) still returns 0 for YAML backwards compatibility', Ed.parseSaver(0) === 0 && Ed.parseSaver('0') === 0);

  const { e, last } = makeEd({ screensaver_minutes: 25 });
  e.toggleSection('screensaver', false);
  check('SV3 toggling Screensaver off sets screensaver_minutes: 0', last()?.screensaver_minutes === 0, J(last()));
  e.toggleSection('screensaver', true);
  check('SV4 toggling Screensaver back on restores previous 25 minutes', last()?.screensaver_minutes === 25, J(last()));

  const { e: e0, last: last0 } = makeEd({ screensaver_minutes: 0 });
  e0.toggleSection('screensaver', true);
  check('SV5 turning on a YAML-disabled Screensaver (0) defaults to 10 minutes', last0()?.screensaver_minutes === 10, J(last0()));
}

// 5. toggleSection & reorderTab
{
  const { e, last } = makeEd();
  e.toggleSection('header', false);
  check('TG1 toggling Header off writes show_header: false', last()?.show_header === false, J(last()));
  e.toggleSection('keyboard', true);
  check('TG2 toggling Keyboard on writes show_keyboard: true', last()?.show_keyboard === true, J(last()));
  e.reorderTab(4, 0); // move queue to top
  check('RO1 reorderTab moves queue to top and writes tab_order without default_tab',
    J(last()?.tab_order) === J(['queue', 'now', 'speakers', 'browse', 'search', 'keyboard']) && !('default_tab' in last()), J(last()));
  e.reorderTab(0, 4); // move queue back to default position
  check('RO2 dragging back to default order removes tab_order cleanly', !('tab_order' in last()), J(last()));
}

// 6. HA CSS theme compliance: no hardcoded hex/rgb/hsl colors in src/editor.ts styles
{
  const src = readFileSync(new URL('../../src/editor.ts', import.meta.url), 'utf8');
  const styleBlock = src.slice(src.indexOf('static styles = css'));
  check('TH1 src/editor.ts styles contain zero hardcoded hex/rgb/hsl colors',
    !/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(styleBlock), styleBlock.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g)?.join(', '));
}

console.log(`
${total - failures}/${total} editor-reorg unit checks passed`);
process.exit(failures ? 1 : 0);
