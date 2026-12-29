// Library Shuffle: commands with and without an active queue, and the item menu's Shuffle row. Usage: node test/unit/shuffle-on.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync, readFileSync } from 'node:fs';

const OUT = new URL('../tmp/unit-shuffle-on/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const bundle = await rollup({
  onwarn: (w, def) => { if (w.code !== 'THIS_IS_UNDEFINED') def(w); },
  input: ['src/ma-player.ts', 'src/shared.ts', 'src/speakers/model.ts', 'src/queue-model.ts'],
  plugins: [resolve({ exportConditions: ['node'] }), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })],
});
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
await bundle.close();

globalThis.window = globalThis;
globalThis.HTMLElement ??= class {};
globalThis.customElements ??= { get: () => undefined, define: () => {} };
globalThis.document ??= { createElement: () => ({}), createComment: () => ({}), createTreeWalker: () => ({}), importNode: () => ({}) };

const origWarn = console.warn; console.warn = () => {};
const P = await import(OUT + 'ma-player.mjs');
const S = await import(OUT + 'shared.mjs');
const M = await import(OUT + 'model.mjs');
const Q = await import(OUT + 'queue-model.mjs');
console.warn = origWarn;

let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && info ? '  — ' + info : ''}`); }
const J = JSON.stringify;

const E = 'media_player.test_group';
const OTHER = 'media_player.test_speaker';

function setup({ active = true, live = true, shuffle = false } = {}) {
  const calls = [];
  const state = { active, shuffle };
  const q = new Q.QueueModel();
  q.entity = E; q.loadedFor = E;
  q.snap = { ...q.snap, noQueue: !active };
  if (live) q.liveQueueId = () => (state.active ? 'test_queue' : null);
  const make = () => ({
    states: { [E]: { entity_id: E, state: active ? 'playing' : 'idle', attributes: { shuffle: state.shuffle } } },
    callService: async (domain, service, data, target) => {
      calls.push({ service: `${domain}.${service}`, data, entity: target?.entity_id });
      if (fail && fail === service) throw new Error('failed');
      if (service === 'shuffle_set' && state.active) state.shuffle = !!data.shuffle;
      if (service === 'play_media') {
        state.active = true;
        if (resetOnPlay) state.shuffle = false;
        q.snap = { ...q.snap, noQueue: false };
      }
      q.hass = make();
      return {};
    },
  });
  let fail = '', resetOnPlay = false;
  const hass = make();
  q.hass = hass;
  const config = { type: 'custom:jukebox-card', entity: E, _queue: q };
  return { calls, state, q, hass, config, setFail: (f) => { fail = f; }, setReset: () => { resetOnPlay = true; } };
}
const seq = (t) => t.calls.map((c) => c.service.split('.')[1]).join(',');

for (const type of ['album', 'playlist', 'artist']) {
  const it = { media_type: type, uri: `library://${type}/1`, name: `Test ${type}` };
  for (const live of [true, false]) {
    const t = setup({ active: false, live });
    const r = await S.shufflePlay(t.hass, t.config, it, type);
    check(`${type}: no active queue (${live ? 'live feed' : 'queue read'}) → shuffle_set again after play_media, and Shuffle is on`,
      !!r && seq(t) === 'shuffle_set,play_media,shuffle_set' && t.state.shuffle === true
      && t.calls[2].data.shuffle === true && t.calls.every((c) => c.entity === E)
      && t.calls[1].data.enqueue === 'replace' && t.calls[1].data.media_id === it.uri && t.calls[1].data.media_type === type, J(t.calls));
  }
  {
    const t = setup({ active: false, shuffle: true });
    await S.shufflePlay(t.hass, t.config, it, type);
    check(`${type}: no active queue still sends shuffle_set after play_media when the old shuffle attribute was true`,
      seq(t) === 'shuffle_set,play_media,shuffle_set', J(t.calls));
  }
  for (const shuffle of [false, true]) {
    const t = setup({ active: true, shuffle });
    const r = await S.shufflePlay(t.hass, t.config, it, type);
    check(`${type}: existing queue (shuffle ${shuffle ? 'on' : 'off'}) → shuffle_set, then play_media replace; no extra call`,
      !!r && seq(t) === 'shuffle_set,play_media' && t.state.shuffle === true && t.calls[0].data.shuffle === true && t.calls[1].data.enqueue === 'replace', J(t.calls));
  }
  {
    const t = setup({ active: true });
    t.setReset();
    await S.shufflePlay(t.hass, t.config, it, type);
    check(`${type}: existing queue, shuffle off after play_media → shuffle_set again`, seq(t) === 'shuffle_set,play_media,shuffle_set' && t.state.shuffle, J(t.calls));
  }
}

{
  const it = { media_type: 'playlist', uri: 'library://playlist/1', name: 'Test playlist' };
  const t = setup({ active: false });
  t.setFail('play_media');
  let threw = false;
  try { await S.shufflePlay(t.hass, t.config, it, 'playlist'); } catch { threw = true; }
  check('play_media fails → no shuffle_set after it', threw && seq(t) === 'shuffle_set,play_media', J(t.calls));

  const g = setup({ active: false });
  const r = await S.shufflePlay(g.hass, { ...g.config, _guard: async () => false }, it, 'playlist');
  check('start guard cancelled → nothing sent', r === null && g.calls.length === 0, J(g.calls));

  const o2 = setup({ active: true, shuffle: true });
  o2.q.entity = OTHER; o2.q.liveQueueId = () => null;
  await S.shufflePlay(o2.hass, o2.config, it, 'playlist');
  check("another player's missing queue does not add a shuffle call", seq(o2) === 'shuffle_set,play_media', J(o2.calls));
}

// The menu row is back, labeled Shuffle: playlists, albums and artists only, right after Play now.
for (const type of ['playlist', 'album', 'artist', 'track', 'radio', 'podcast', 'podcast_episode', 'audiobook', 'genre']) {
  const it = { media_type: type, uri: `library://${type}/1`, name: 'Test item' };
  check(`${type}: menu Shuffle ${['playlist', 'album', 'artist'].includes(type) ? 'offered' : 'not offered'}`,
    S.canShuffle?.(type, it) === ['playlist', 'album', 'artist'].includes(type));
}
check('a radio station URI is never offered Shuffle', !S.canShuffle?.('playlist', { uri: 'library://radio/1', name: 'Test station' }));
{
  let asked = 0;
  const acts = S.mediaActions(() => {}, () => {}, () => {}, false, false, false, () => { asked++; });
  check('menu order: Open, Add to queue, Play next, Play now, Shuffle, Start radio',
    J(acts.map((a) => a.label)) === J(['Open', 'Add to queue', 'Play next', 'Play now', 'Shuffle', 'Start radio']) && acts[4].icon === 'shuffle', J(acts.map((a) => a.label)));
  acts[4].run();
  check('menu Shuffle runs its confirmation', asked === 1);
  const plain = S.mediaActions(() => {}, () => {}, () => {}, false, false, false);
  check('without the Shuffle handler the menu has no Shuffle row',
    J(plain.map((a) => a.label)) === J(['Open', 'Add to queue', 'Play next', 'Play now', 'Start radio']), J(plain.map((a) => a.label)));
  const radio = S.mediaActions(() => {}, () => {}, () => {}, false, true, false, () => {});
  check('radio station menu stays Open and Play now', J(radio.map((a) => a.label)) === J(['Open', 'Play now']));
  const shared = readFileSync(new URL('../../src/shared.ts', import.meta.url), 'utf8');
  const detail = readFileSync(new URL('../../src/detail-view.ts', import.meta.url), 'utf8');
  check('the Shuffle confirmation keeps its old wording: Shuffle “name” now? with Cancel and Shuffle',
    shared.includes("shuffle: { q: (n) => `Shuffle “${n}” now?`, body: 'This replaces the current queue for everyone.', ok: 'Shuffle', icon: 'shuffle' },"));
  check('the detail header button reads Shuffle, and the missing-track-list note says Shuffle',
    detail.includes("btn('shuffle', 'shuffle', 'Shuffle')") && detail.includes('Play, Shuffle or Add the whole ${type} above.'));
  check('no Shuffle On wording is left in the card source',
    ![shared, detail, ...['browse-view', 'search-view', 'hold-sheet'].map((f) => readFileSync(new URL(`../../src/${f}.ts`, import.meta.url), 'utf8'))].some((t) => t.includes('Shuffle On')));
}

console.log(`\nshuffle-on.unit: ${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
