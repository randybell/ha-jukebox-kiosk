// Unit tests for the fixed Multi-card section in the card configuration editor.
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = join(tmpdir(), 'jb-multi-card-section-unit-' + process.pid) + '/';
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

const INTRO = 'Optional. Use these settings when you split Jukebox across multiple cards on a dashboard, or want other media cards and automations to follow the speaker selected here.';
const SYNC_HELP = 'Turn on for each Jukebox card on the same dashboard so switching speakers on one card switches them all.';
const PROXY_HELP = 'Optional. A proxy media player that always mirrors whichever speaker is active on this card, so other media cards or automations can follow what is playing. You must create one first: go to Settings → Devices & services → Jukebox Kiosk, click Add media player, give it a unique name, then select it here (and point your other cards to the same proxy).';
const srcText = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');

// 1. Placement
{
  check('M1 topSchema is only entity (Player) and default_tab (Start tab)',
    J(Ed.topSchema({}).map((f) => f.name)) === J(['entity', 'default_tab']), J(Ed.topSchema({}).map((f) => f.name)));
  const full = Ed.editorSchema({});
  const mc = full.at(-1);
  check('M2 editorSchema ends with the fixed Multi-card section, right after Screensaver',
    mc?.name === 'multi_card' && full.at(-2)?.name === 'screensaver' && mc?.fixed === true && mc?.draggable !== true && mc?.title === 'Multi-card' && mc?.icon === 'mdi:view-dashboard-outline',
    J(full.map((x) => x.name)));
  check('M3 multiCardSchema is exported with sync switch then Media Player Proxy picker',
    typeof Ed.multiCardSchema === 'function' && J(Ed.multiCardSchema().map((f) => f.name)) === J(['sync_player_across_dashboard', 'media_player_entity']) &&
    Ed.multiCardSchema()[0].selector?.boolean !== undefined, J(Ed.multiCardSchema?.()));
  const mpe = Ed.multiCardSchema?.()[1];
  check('M4 Media Player Proxy picker is filtered to media_player entities from jukebox_kiosk',
    mpe?.selector?.entity?.filter?.domain === 'media_player' && mpe?.selector?.entity?.filter?.integration === 'jukebox_kiosk', J(mpe));
  check('M5 labels: "Sync selected speaker across dashboard" and "Media Player Proxy (optional)"',
    Ed.LABELS.sync_player_across_dashboard === 'Sync selected speaker across dashboard' && Ed.LABELS.media_player_entity === 'Media Player Proxy (optional)',
    J([Ed.LABELS.sync_player_across_dashboard, Ed.LABELS.media_player_entity]));
}

// 2. Wording and panel markup
{
  check('M6 intro note is the approved wording', Ed.MULTI_CARD_INTRO === INTRO, J(Ed.MULTI_CARD_INTRO));
  check('M7 helper texts are the approved wording',
    Ed.HELPERS?.sync_player_across_dashboard === SYNC_HELP && Ed.HELPERS?.media_player_entity === PROXY_HELP, J(Ed.HELPERS));
  const src = srcText('src/editor.ts');
  const panel = src.slice(src.indexOf('private _renderMultiCard'), src.indexOf('  render() {'));
  check('M8 Multi-card form uses computeLabel and computeHelper', panel.includes('.computeLabel=') && panel.includes('.computeHelper='));
  check('M9 Multi-card panel has no visibility switch, no drag handle, and no link',
    panel.length > 0 && !panel.includes('ha-switch') && !panel.includes('class="drag"') && !(panel.includes('<a') || panel.includes('href=')));
  const dev = srcText('dev/editor.html');
  check('M10 dev editor stub renders computeHelper text', /set computeHelper/.test(dev) && /className = 'helper'/.test(dev));
}

// 3. Config round trip: existing configs load, edit and save the same way
{
  const { e } = makeEd({ sync_player_across_dashboard: true, media_player_entity: 'media_player.test_proxy_a' });
  const fd = e.formData();
  const out = e.toConfig({ ...fd });
  check('M11 saved sync and proxy load into the form and save back unchanged',
    fd.sync_player_across_dashboard === true && fd.media_player_entity === 'media_player.test_proxy_a' &&
    out.sync_player_across_dashboard === true && out.media_player_entity === 'media_player.test_proxy_a', J(out));

  const { e: e2 } = makeEd();
  const fd2 = e2.formData();
  const untouched = e2.toConfig({ ...fd2 });
  check('M12 untouched card writes neither key', !('sync_player_across_dashboard' in untouched) && !('media_player_entity' in untouched), J(untouched));
  const on = e2.toConfig({ ...fd2, sync_player_across_dashboard: true, media_player_entity: 'media_player.test_proxy_b' });
  check('M13 turning sync on and picking a proxy saves both', on.sync_player_across_dashboard === true && on.media_player_entity === 'media_player.test_proxy_b', J(on));
  e2.setConfig(on);
  const off = e2.toConfig({ ...e2.formData(), sync_player_across_dashboard: false, media_player_entity: '' });
  check('M14 turning sync off saves false and clearing the proxy removes the key',
    off.sync_player_across_dashboard === false && !('media_player_entity' in off), J(off));
}

// 4. Theme compliance
{
  const src = srcText('src/editor.ts');
  const styleBlock = src.slice(src.indexOf('static styles = css'));
  check('M15 src/editor.ts styles contain zero hardcoded hex/rgb/hsl colors', !/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(styleBlock));
  const i = styleBlock.indexOf('.mc-note');
  const note = i >= 0 ? styleBlock.slice(i, styleBlock.indexOf('}', i)) : '';
  check('M16 intro note uses the HA secondary text color variable', note.includes('var(--secondary-text-color)'), note);
}

console.log(`\n${total - failures}/${total} multi-card-section unit checks passed`);
process.exit(failures ? 1 : 0);
