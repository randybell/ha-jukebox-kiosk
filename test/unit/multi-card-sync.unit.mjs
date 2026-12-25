// Phase 1.2: multi-card focus/keyboard isolation & sync_player_across_dashboard config/editor/bus.
// Bundled on the fly; no browser. Usage: node test/unit/multi-card-sync.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';

let failures = 0, total = 0;
const J = JSON.stringify;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const src = (f) => readFileSync(new URL('../../src/' + f, import.meta.url), 'utf8');

// ---------------- types & card validation ----------------
{
  const types = src('types.ts'), card = src('jukebox-card.ts');
  check('C1 types.ts declares sync_player_across_dashboard?: boolean', /sync_player_across_dashboard\?: boolean;/.test(types));
  check('C2 jukebox-card.ts validates sync_player_across_dashboard boolean', card.includes("'sync_player_across_dashboard'"));
  check('C3 jukebox-card.ts cleans up speaker sync listener in disconnectedCallback', card.includes('removeEventListener(SPEAKER_SYNC_EVENT'));
}

// ---------------- editor option ----------------
{
  const OUT = new URL('../tmp/unit-multi-card/', import.meta.url).pathname;
  mkdirSync(OUT, { recursive: true });
  const inputs = ['src/editor.ts'];
  const hasBus = existsSync(new URL('../../src/card-bus.ts', import.meta.url));
  if (hasBus) inputs.push('src/card-bus.ts');
  const bundle = await rollup({
    onwarn: (w, def) => { if (w.code !== 'THIS_IS_UNDEFINED') def(w); },
    input: inputs,
    plugins: [resolve({ exportConditions: ['node'] }), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })],
  });
  await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
  await bundle.close();

  globalThis.window = globalThis;
  globalThis.HTMLElement ??= class {};
  globalThis.customElements ??= { get: () => undefined, define: () => {} };
  globalThis.document ??= { createElement: () => ({}), createComment: () => ({}), createTreeWalker: () => ({}), importNode: () => ({}) };
  const Ed = await import(OUT + 'editor.mjs');

  const mcSection = Ed.editorSchema({}).find((f) => f.name === 'multi_card');
  const syncField = (mcSection?.schema ?? []).find((f) => f.name === 'sync_player_across_dashboard');
  check('E1 Multi-card section has sync_player_across_dashboard boolean toggle (not at the top)', !!syncField && syncField.selector?.boolean !== undefined && !Ed.editorSchema({}).some((f) => f.name === 'sync_player_across_dashboard'), J(syncField));
  check('E2 LABELS has plain label for sync_player_across_dashboard',
    Ed.LABELS.sync_player_across_dashboard === 'Sync selected speaker across dashboard', J(Ed.LABELS.sync_player_across_dashboard));
  check('E3 SHOWN_DEFAULTS defaults sync_player_across_dashboard to false', Ed.SHOWN_DEFAULTS.sync_player_across_dashboard === false);

  const ed = new Ed.JukeboxCardEditor();
  ed.setConfig({ type: 'custom:jukebox-card', entity: 'media_player.test_speaker_1' });
  const fd = ed.formData();
  check('E4 formData shows sync_player_across_dashboard as false by default', fd.sync_player_across_dashboard === false);
  const outDef = ed.toConfig(fd);
  check('E5 toConfig omits default sync_player_across_dashboard: false', !('sync_player_across_dashboard' in outDef), J(outDef));
  const outOn = ed.toConfig({ ...fd, sync_player_across_dashboard: true });
  check('E6 toConfig saves sync_player_across_dashboard: true when enabled', outOn.sync_player_across_dashboard === true, J(outOn));

  // ---------------- card-bus unit tests ----------------
  check('B1 src/card-bus.ts exists', hasBus);
  if (hasBus) {
    const Bus = await import(OUT + 'card-bus.mjs');
    Bus.resetCardBus();
    const cardA = { name: 'A' }, cardB = { name: 'B' }, cardC = { name: 'C' };

    Bus.registerCard(cardA);
    check('B2 single mounted card is active by default', Bus.isCardActive(cardA) === true);

    Bus.registerCard(cardB);
    Bus.registerCard(cardC);
    check('B3 with 3 cards, initial active card stays A until another is activated',
      Bus.isCardActive(cardA) === true && Bus.isCardActive(cardB) === false && Bus.isCardActive(cardC) === false);

    Bus.markCardActive(cardB);
    check('B4 markCardActive(B) makes only B active',
      Bus.isCardActive(cardA) === false && Bus.isCardActive(cardB) === true && Bus.isCardActive(cardC) === false);

    Bus.unregisterCard(cardB);
    Bus.unregisterCard(cardC);
    check('B5 unregistering back to 1 card makes the remaining card active', Bus.isCardActive(cardA) === true);
    Bus.unregisterCard(cardA);

    // matchSyncTarget: allowed list filtering
    const allowed = [
      { id: 'p_1', entity: 'media_player.test_speaker_1' },
      { id: 'p_2', entity: 'media_player.test_speaker_2' },
    ];
    check('B6 matchSyncTarget matches by playerId', Bus.matchSyncTarget(allowed, { playerId: 'p_2', entity: 'media_player.other' })?.id === 'p_2');
    check('B7 matchSyncTarget matches by entity', Bus.matchSyncTarget(allowed, { playerId: 'unknown', entity: 'media_player.test_speaker_1' })?.id === 'p_1');
    check('B8 matchSyncTarget returns undefined when speaker not in allowed list', Bus.matchSyncTarget(allowed, { playerId: 'p_99', entity: 'media_player.test_speaker_99' }) === undefined);

    // broadcastSpeakerSync dispatches CustomEvent on window with source, entity, playerId
    let received = null;
    const origDispatch = globalThis.window.dispatchEvent;
    globalThis.window.dispatchEvent = (ev) => { received = ev; return true; };
    Bus.broadcastSpeakerSync(cardA, 'media_player.test_speaker_2', 'p_2');
    globalThis.window.dispatchEvent = origDispatch;
    check('B9 broadcastSpeakerSync dispatches jukebox-card-speaker-sync with source, entity, playerId',
      received?.type === 'jukebox-card-speaker-sync' &&
      received?.detail?.source === cardA &&
      received?.detail?.entity === 'media_player.test_speaker_2' &&
      received?.detail?.playerId === 'p_2', J(received?.detail));
  }
}

console.log(`
${total - failures}/${total} checks passed`);
process.exit(failures ? 1 : 0);
