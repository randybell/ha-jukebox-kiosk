// Phase 1 Media Player Entity: editor selector, config validation, and backwards compatibility.
// Bundled on the fly; no browser. Usage: node test/unit/media-player-entity.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, readFileSync } from 'node:fs';

const OUT = new URL('../tmp/unit-media-player-entity/', import.meta.url).pathname;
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
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + info : ''}`); };
const src = (f) => readFileSync(new URL('../../src/' + f, import.meta.url), 'utf8');

// Editor schema & label checks
const schema = Ed.editorSchema({});
const mcSection = schema.find((s) => s.name === 'multi_card');
const mpeField = (mcSection?.schema ?? []).find((s) => s.name === 'media_player_entity');
check('U1 editorSchema includes media_player_entity field (in the Multi-card section)', !!mpeField && !schema.some((s) => s.name === 'media_player_entity'), J(schema.map((s) => s.name)));
check('U2 media_player_entity filters to domain media_player and integration jukebox_kiosk',
  mpeField?.selector?.entity?.filter?.domain === 'media_player' &&
  mpeField?.selector?.entity?.filter?.integration === 'jukebox_kiosk',
  J(mpeField));
check('U3 label is "Media Player Proxy (optional)"', Ed.LABELS.media_player_entity === 'Media Player Proxy (optional)', J(Ed.LABELS.media_player_entity));
check('U4 media_player_entity is not in SHOWN_DEFAULTS (unset by default)', !('media_player_entity' in Ed.SHOWN_DEFAULTS));

// Editor round-trip & backwards compatibility
const ed = Object.create(Ed.JukeboxCardEditor.prototype);
const base = { type: 'custom:jukebox-card', entity: 'media_player.test_group' };
ed.setConfig(base);
const untouched = ed.toConfig({ ...ed.formData() });
check('U5 existing config without media_player_entity stays unchanged', !('media_player_entity' in untouched), J(untouched));

const saved = ed.toConfig({ ...ed.formData(), media_player_entity: 'media_player.test_entry_a' });
check('U6 choosing a Media Player Entity saves media_player_entity', saved.media_player_entity === 'media_player.test_entry_a', J(saved));

ed.setConfig(saved);
check('U7 editor formData displays saved media_player_entity', ed.formData().media_player_entity === 'media_player.test_entry_a', J(ed.formData().media_player_entity));

const cleared = ed.toConfig({ ...ed.formData(), media_player_entity: '' });
check('U8 clearing Media Player Entity removes key from saved config', !('media_player_entity' in cleared), J(cleared));

// Source checks: minimal hooks, WS command, no new card face controls
const cardSrc = src('jukebox-card.ts');
check('U9 card sends jukebox_kiosk/set_active_speaker WS command when media_player_entity is set',
  cardSrc.includes("type: 'jukebox_kiosk/set_active_speaker'"));
check('U10 card checks media_player_entity state in shouldUpdate so proxy updates are never dropped',
  cardSrc.includes('old.states[mpe] !== this.hass?.states[mpe]'));
check('U11 card validates media_player_entity starts with media_player.',
  cardSrc.includes('media_player_entity must be a media_player entity'));

// In-flight speaker switch: the card holds its pick until the Media Player Entity confirms it
const notifySrc = cardSrc.slice(cardSrc.indexOf('private notifyMediaPlayerEntity('), cardSrc.indexOf('private syncFromMediaPlayerEntity('));
const syncSrc = cardSrc.slice(cardSrc.indexOf('private syncFromMediaPlayerEntity('), cardSrc.indexOf('private effective('));
const effSrc = cardSrc.slice(cardSrc.indexOf('private effective('), cardSrc.indexOf('private playerGone('));
const dashSrc = cardSrc.slice(cardSrc.indexOf('private onSpeakerSync ='), cardSrc.indexOf('private onCardActivate'));
const discSrc = cardSrc.slice(cardSrc.indexOf('disconnectedCallback()'), cardSrc.indexOf('disconnectedCallback()') + 400);
check('U12 card tracks a pending Media Player Entity target with a sequence number and a timeout',
  /private _pendingProxyTarget: string \| null = null;/.test(cardSrc) && /private _pendingProxySeq = 0;/.test(cardSrc)
  && notifySrc.includes('++this._pendingProxySeq') && notifySrc.includes('this._pendingProxyTarget = targetEntity')
  && notifySrc.includes('window.setTimeout') && /PROXY_PENDING_MS = 5000/.test(cardSrc));
check('U13 syncFromMediaPlayerEntity does not revert while a switch is pending, and clears it once confirmed',
  syncSrc.includes('if (this._pendingProxyTarget)') && syncSrc.includes('if (active !== this._pendingProxyTarget) return;')
  && syncSrc.includes('this.clearPendingProxy();'));
check('U14 effective() uses the pending target instead of the stale Media Player Entity speaker',
  effSrc.includes('this._pendingProxyTarget ?? this.proxyActiveEntity(h, b)'));
check('U15 a failed set_active_speaker clears the pending target, logs a warning, and re-syncs from the real state',
  !notifySrc.includes('.catch(() => {})') && notifySrc.includes("console.warn('[jukebox-card] jukebox_kiosk/set_active_speaker failed'")
  && /seq !== this\._pendingProxySeq\) return;\s*this\.clearPendingProxy\(\);[\s\S]*resyncFromMediaPlayerEntity/.test(notifySrc));
check('U16 a successful reply only clears the pending target once the Media Player Entity already shows it',
  notifySrc.includes('if (this.proxyActiveEntity() === this._pendingProxyTarget) this.clearPendingProxy();'));
check('U17 the timeout clears the pending target and re-syncs from the real state',
  /this\._pendingProxyTarget = null;\s*this\.resyncFromMediaPlayerEntity\(\);/.test(notifySrc));
check('U18 disconnectedCallback clears the pending target and its timer',
  discSrc.includes('this.clearPendingProxy();') && cardSrc.includes('window.clearTimeout(this._pendingProxyTimer)'));
check('U19 a dashboard sync received by a linked card is sent to its Media Player Entity, without repeating a change it already shows',
  dashSrc.includes('this.notifyMediaPlayerEntity(match.entity)')
  && dashSrc.includes('this.proxyActiveEntity() !== match.entity') && dashSrc.includes('this._pendingProxyTarget !== match.entity'));
const e2e = readFileSync(new URL('../media-player-entity.e2e.mjs', import.meta.url), 'utf8');
check('U20 new tests and mocks use generic names (no room names)',
  !/garage|kitchen|patio/i.test(e2e.replace(/entity: 'media_player\.(garage|kitchen)'/g, ''))
  && !/garage|kitchen|patio/i.test(readFileSync(new URL('../../tests/test_media_player_entity.py', import.meta.url), 'utf8'))
  && !/media_player\.(garage|kitchen)|'(Garage|Kitchen|Patio)'/.test(readFileSync(new URL('./media-player-entity.unit.mjs', import.meta.url), 'utf8')));

console.log(`
media-player-entity unit: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
