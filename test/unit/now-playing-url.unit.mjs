// Unit tests for the Now Playing URL section in the card configuration editor: address builder, default player, copy fallback.
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = join(tmpdir(), 'jb-now-playing-url-unit-' + process.pid) + '/';
const bundle = await rollup({
  input: ['src/editor.ts', 'src/now-playing-url.ts'],
  plugins: [resolve({ browser: true }), typescript({ tsconfig: './tsconfig.json', declaration: false, compilerOptions: { outDir: OUT } })],
});
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: 'chunk-[hash].mjs' });

globalThis.window = globalThis;
globalThis.HTMLElement ??= class {};
globalThis.customElements ??= { get: () => undefined, define: () => {} };
globalThis.document ??= { createElement: () => ({}), createComment: () => ({}), createTreeWalker: () => ({}), importNode: () => ({}) };

globalThis.location = { origin: 'http://172.20.1.2:8123' };
const NP = await import(OUT + 'now-playing-url.mjs');
const Ed = await import(OUT + 'editor.mjs');
const J = JSON.stringify;
let total = 0, failures = 0;
const check = (name, ok, info = '') => { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + info : ''}`); };

const O = 'http://172.20.1.2:8123';

// 1. Address builder
check('U1 lyrics off (default) adds lyrics=0, because the page shows lyrics unless lyrics=0',
  NP.buildNowPlayingUrl(O, 'media_player.test_speaker') === O + '/api/jukebox_kiosk/tv?player=media_player.test_speaker&lyrics=0',
  NP.buildNowPlayingUrl(O, 'media_player.test_speaker'));
check('U2 lyrics on leaves lyrics out (page default shows lyrics)',
  NP.buildNowPlayingUrl(O, 'media_player.test_speaker', { lyrics: true }) === O + '/api/jukebox_kiosk/tv?player=media_player.test_speaker',
  NP.buildNowPlayingUrl(O, 'media_player.test_speaker', { lyrics: true }));
check('U3 lyrics: false explicitly is the same as default',
  NP.buildNowPlayingUrl(O, 'media_player.test_group', { lyrics: false }) === O + '/api/jukebox_kiosk/tv?player=media_player.test_group&lyrics=0');
check('U4 player is URL-encoded (spaces, &, ?, #, +, unicode)',
  NP.buildNowPlayingUrl(O, 'Test Speaker & Co?#＋', { lyrics: true }) === O + '/api/jukebox_kiosk/tv?player=' + encodeURIComponent('Test Speaker & Co?#＋'),
  NP.buildNowPlayingUrl(O, 'Test Speaker & Co?#＋', { lyrics: true }));
check('U5 proxy player entity id works the same',
  NP.buildNowPlayingUrl(O, 'media_player.test_proxy') === O + '/api/jukebox_kiosk/tv?player=media_player.test_proxy&lyrics=0');
check('U6 trailing slash on origin is not doubled',
  NP.buildNowPlayingUrl(O + '/', 'media_player.test_speaker', { lyrics: true }) === O + '/api/jukebox_kiosk/tv?player=media_player.test_speaker');
check('U7 no player: address without player parameter, lyrics=0 kept',
  NP.buildNowPlayingUrl(O, '') === O + '/api/jukebox_kiosk/tv?lyrics=0', NP.buildNowPlayingUrl(O, ''));
check('U8 https origin kept', NP.buildNowPlayingUrl('https://ha.example', 'media_player.test_speaker', { lyrics: true }).startsWith('https://ha.example/api/jukebox_kiosk/tv?'));
check('U9 path constant is the tv.py page path', NP.NOW_PLAYING_PATH === '/api/jukebox_kiosk/tv');
check('U10 websocket command names', NP.NP_GET === 'jukebox_kiosk/now_playing_url' && NP.NP_SET === 'jukebox_kiosk/set_now_playing_url');
check('U11 description text', NP.NOW_PLAYING_DESCRIPTION === 'Opens a full-screen, read-only Now Playing display (album art, track info, and optional lyrics) on any TV, monitor, or browser on your local network without signing in. Nothing can be controlled or changed from that page.', NP.NOW_PLAYING_DESCRIPTION);

// 2. Default player
const hass = {
  states: {
    'media_player.test_speaker_b': { entity_id: 'media_player.test_speaker_b', state: 'idle', attributes: {} },
    'media_player.test_proxy': { entity_id: 'media_player.test_proxy', state: 'idle', attributes: {} },
    'media_player.test_speaker_a': { entity_id: 'media_player.test_speaker_a', state: 'idle', attributes: {} },
    'media_player.other_thing': { entity_id: 'media_player.other_thing', state: 'idle', attributes: {} },
    'light.test_light': { entity_id: 'light.test_light', state: 'on', attributes: {} },
  },
  entities: {
    'media_player.test_speaker_b': { platform: 'music_assistant' },
    'media_player.test_proxy': { platform: 'jukebox_kiosk' },
    'media_player.test_speaker_a': { platform: 'music_assistant' },
    'media_player.other_thing': { platform: 'cast' },
    'light.test_light': { platform: 'hue' },
  },
};
check('U12 player list: only Music Assistant and Jukebox proxy media players, sorted',
  J(NP.nowPlayingPlayers(hass)) === J(['media_player.test_proxy', 'media_player.test_speaker_a', 'media_player.test_speaker_b']), J(NP.nowPlayingPlayers(hass)));
check('U13 card player is the default when set', NP.defaultNowPlayingPlayer('media_player.test_group', hass) === 'media_player.test_group');
check('U14 blank card player falls back to the first Music Assistant or proxy player', NP.defaultNowPlayingPlayer('', hass) === 'media_player.test_proxy' && NP.defaultNowPlayingPlayer(undefined, hass) === 'media_player.test_proxy');
check('U15 no players known: empty', NP.defaultNowPlayingPlayer(undefined, { states: {} }) === '');

// 3. Editor: section state never changes card config
{
  const e = new Ed.JukeboxCardEditor();
  const cfg = { type: 'custom:jukebox-card', entity: 'media_player.test_group' };
  e.setConfig(cfg);
  const events = [];
  e.dispatchEvent = (ev) => { events.push(ev.type); return true; };
  e.hass = { ...hass, user: { is_admin: true }, callWS: async () => ({ enabled: false }) };
  e.toggleExpand('now_playing_url');
  e._npPlayerChanged({ detail: { value: { np_player: 'media_player.test_proxy' } }, stopPropagation() {} });
  e._npLyrics = true;
  const url = e._npUrl();
  check('U16 picking a player and turning lyrics on changes only the address', url.endsWith('/api/jukebox_kiosk/tv?player=media_player.test_proxy'), url);
  check('U17 no config-changed from expanding, player pick, lyrics', events.length === 0, J(events));
  check('U18 card config object unchanged', J(e._config) === J(cfg), J(e._config));
  e._npPlayerChanged({ detail: { value: { np_player: '' } }, stopPropagation() {} });
  check('U19 clearing the picker goes back to the card player', e._npUrl().endsWith('player=media_player.test_group'), e._npUrl());
}

// 4. Copy fallback
{
  const made = [];
  let execCalled = 0, execValue = '';
  const ta = () => ({ value: '', style: {}, setAttribute() {}, focus() {}, select() {}, setSelectionRange() {}, remove() { this.removed = true; } });
  globalThis.document = {
    body: { appendChild(x) { made.push(x); } },
    activeElement: null,
    createElement: (tag) => { const t = ta(); t.tag = tag; return t; },
    execCommand: (cmd) => { execCalled++; execValue = made.at(-1)?.value; return cmd === 'copy'; },
  };
  // LAN HTTP: no navigator.clipboard
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  globalThis.window = { isSecureContext: false };
  let ok = await NP.copyText('http://x/api/jukebox_kiosk/tv?player=a&lyrics=0');
  check('U20 without navigator.clipboard the text box fallback copies the exact text', ok && execCalled === 1 && execValue === 'http://x/api/jukebox_kiosk/tv?player=a&lyrics=0' && made.at(-1).removed, J({ ok, execCalled, execValue }));

  // clipboard present and secure
  let written = '';
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async (t) => { written = t; } } }, configurable: true });
  globalThis.window = { isSecureContext: true };
  execCalled = 0;
  ok = await NP.copyText('abc');
  check('U21 with navigator.clipboard it writes through the clipboard', ok && written === 'abc' && execCalled === 0, J({ ok, written, execCalled }));

  // clipboard rejects -> fallback
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => { throw new Error('denied'); } } }, configurable: true });
  ok = await NP.copyText('def');
  check('U22 clipboard failure falls back to the text box', ok && execCalled === 1 && execValue === 'def', J({ ok, execCalled, execValue }));
}

console.log(`\nnow-playing-url unit: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
