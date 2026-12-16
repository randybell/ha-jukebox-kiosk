// JAD-27 artist page loader (src/detail-view.ts loadDetail): with the Jukebox Kiosk integration (kiosk backend) the artist's
// track list and albums are asked for at once with the exact uri, and music_assistant.search is never called (on open, on empty,
// on error, with an older integration). Without the integration the labelled search path is unchanged. Fake hass + backend,
// no browser, generic names only. Usage: node test/unit/artist-page.unit.mjs
import { rollup } from 'rollup';
import typescript from '@rollup/plugin-typescript';
import resolve from '@rollup/plugin-node-resolve';
import { mkdirSync } from 'node:fs';

const OUT = new URL('../tmp/unit-artist-page/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const bundle = await rollup({
  onwarn: (w, def) => { if (w.code !== 'THIS_IS_UNDEFINED') def(w); },
  input: ['src/detail-view.ts'],
  plugins: [resolve(), typescript({ tsconfig: './tsconfig.json', outDir: OUT, noEmitOnError: true })],
});
await bundle.write({ dir: OUT, format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' });
await bundle.close();

globalThis.window = globalThis;
globalThis.HTMLElement ??= class {};
globalThis.customElements ??= { get: () => undefined, define: () => {} };
globalThis.document ??= { createElement: () => ({}), createComment: () => ({}), createTreeWalker: () => ({}), importNode: () => ({}) };
const LS = new Map();
globalThis.localStorage ??= { getItem: (k) => (LS.has(k) ? LS.get(k) : null), setItem: (k, v) => LS.set(k, String(v)), removeItem: (k) => LS.delete(k) };
const origWarn = console.warn; console.warn = () => {};
const DV = await import(OUT + 'detail-view.mjs');

let failures = 0, total = 0;
function check(name, ok, info = '') { total++; if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); }
const J = JSON.stringify;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const ARTIST = { media_type: 'artist', uri: 'library://artist/7', name: 'Test Artist' };
const TRACK = (n) => ({ media_title: `Test Track ${n}`, media_content_id: `library://track/${n}`, duration: 200, media_image: '', favorite: false, media_album_name: 'Test Album 1', media_artist: 'Test Artist' });
const ALBUM = (n, year) => ({ uri: `library://album/${n}`, name: `Test Album ${n}`, version: '', artists: [{ name: 'Test Artist', uri: 'library://artist/7' }], image: '', year, provider: 'library', favorite: false });

function hassFake() {
  const svc = [];
  const hass = { states: {}, config: { components: ['music_assistant', 'jukebox_kiosk'] },
    callService: async (domain, service, data) => { svc.push({ domain, service, data }); return { response: { tracks: [{ uri: 'x://track/1', name: 'Test Track 9', artists: [{ name: 'Test Artist' }] }], albums: [] } }; } };
  return { hass, svc };
}
/** a kiosk backend whose two calls are held until released, to see that both are asked for at once */
function kiosk({ tracks = [TRACK(1), TRACK(2)], albums = [ALBUM(2, 2021), ALBUM(1, 2004)], failTracks = false, failAlbums = false, artistAlbums = true, hold = false } = {}) {
  const log = [];
  const gates = [];
  const gate = () => (hold ? new Promise((r) => gates.push(r)) : Promise.resolve());
  const be = {
    kind: 'kiosk', caps: { trackLists: true, podcastEpisodes: true, artistAlbums },
    async itemTracks(type, uri, page) { log.push(['item_tracks', type, uri, page]); await gate(); if (failTracks) throw Object.assign(new Error('down'), { code: 'ma_error' }); return { tracks, more: false, total: tracks.length }; },
    async itemAlbums(uri) { log.push(['item_albums', uri]); await gate(); if (failAlbums) throw Object.assign(new Error('down'), { code: 'ma_error' }); return albums; },
  };
  return { be, log, release: () => gates.splice(0).forEach((r) => r()) };
}
const cfg = (be) => ({ type: 'custom:jukebox-card', entity: 'media_player.test_group', _backend: be });
const searches = (svc) => svc.filter((c) => c.domain === 'music_assistant' && c.service === 'search').length;

// U1 both asked at once (neither answered yet), exact uri; U2 lists as the server sends them; no search
{
  const { hass, svc } = hassFake();
  const k = kiosk({ hold: true });
  const pr = DV.loadDetail(hass, cfg(k.be), ARTIST, 'artist');
  await tick(5);
  check('U1 item_tracks and item_albums are both asked for before either answers, with the exact uri',
    J(k.log) === J([['item_tracks', 'artist', 'library://artist/7', 0], ['item_albums', 'library://artist/7']]), J(k.log));
  k.release();
  const d = await pr;
  check('U2 albums in the server order (newest first) with year, tracks listed, src kiosk, no note', J(d.albums.map((a) => [a.name, a.year, a.media_type])) === J([['Test Album 2', 2021, 'album'], ['Test Album 1', 2004, 'album']])
    && J(d.tracks.map((t) => t.name)) === J(['Test Track 1', 'Test Track 2']) && d.src === 'kiosk' && !d.note && !d.error && !d.loading, J(d));
  check('U3 zero music_assistant.search calls on artist open', searches(svc) === 0, J(svc));
}
// U4 empty tracks and albums: empty lists, no search, no note
{
  const { hass, svc } = hassFake();
  const k = kiosk({ tracks: [], albums: [] });
  const d = await DV.loadDetail(hass, cfg(k.be), ARTIST, 'artist');
  check('U4 empty tracks and albums: empty lists, no error, no note, zero search calls', d.tracks.length === 0 && d.albums.length === 0 && !d.error && !d.note && d.src === 'kiosk' && searches(svc) === 0, J({ d, svc }));
}
// U5 both fail; U6 albums fail; U7 tracks fail
{
  const { hass, svc } = hassFake();
  const d = await DV.loadDetail(hass, cfg(kiosk({ failTracks: true, failAlbums: true }).be), ARTIST, 'artist');
  check('U5 both fail: the page error "Couldn\'t load this artist. Check Music Assistant.", no per-list errors, zero search', d.error === DV.ARTIST_FAILED && !d.albumsErr && !d.tracksErr && searches(svc) === 0, J(d));
  const a = await DV.loadDetail(hass, cfg(kiosk({ failAlbums: true }).be), ARTIST, 'artist');
  check('U6 albums fail: tracks kept, albums error, no page error, zero search', a.tracks.length === 2 && a.albumsErr === DV.ARTIST_ALBUMS_FAILED && !a.error && !a.tracksErr && searches(svc) === 0, J(a));
  const t = await DV.loadDetail(hass, cfg(kiosk({ failTracks: true }).be), ARTIST, 'artist');
  check('U7 tracks fail: albums kept, tracks error, no page error, zero search', t.albums.length === 2 && t.tracksErr === DV.ARTIST_TRACKS_FAILED && !t.error && !t.albumsErr && searches(svc) === 0, J(t));
}
// U8 older integration: item_albums is not asked for, a clean error, no search
{
  const { hass, svc } = hassFake();
  const k = kiosk({ artistAlbums: false });
  const d = await DV.loadDetail(hass, cfg(k.be), ARTIST, 'artist');
  check('U8 older integration (no artist_albums): item_albums never sent, albums error names the integration, tracks kept, zero search',
    !k.log.some((x) => x[0] === 'item_albums') && d.albumsErr === DV.ARTIST_ALBUMS_OLD && d.tracks.length === 2 && searches(svc) === 0, J({ d, log: k.log }));
}
// U9 no integration (native backend): the labelled search path is unchanged
{
  const { hass, svc } = hassFake();
  const be = { kind: 'native', caps: { trackLists: false, podcastEpisodes: false, artistAlbums: false }, itemTracks: async () => { throw new Error('unsupported'); } };
  const d = await DV.loadDetail(hass, { ...cfg(be), _backend: be }, ARTIST, 'artist');
  check('U9 no integration: still the labelled music_assistant.search path (src search, note)', searches(svc) === 1 && d.src === 'search' && /not set up/.test(d.note), J({ d, svc }));
}
// U10 album and playlist pages are untouched: still item_tracks only, no item_albums
{
  const { hass } = hassFake();
  const k = kiosk();
  await DV.loadDetail(hass, cfg(k.be), { media_type: 'album', uri: 'library://album/1', name: 'Test Album 1', artists: [{ name: 'Test Artist' }] }, 'album');
  await DV.loadDetail(hass, cfg(k.be), { media_type: 'playlist', uri: 'library://playlist/1', name: 'Test Playlist' }, 'playlist');
  check('U10 album and playlist pages: item_tracks as before, never item_albums', J(k.log.map((x) => x[0] + ':' + x[1])) === J(['item_tracks:album', 'item_tracks:playlist']), J(k.log));
}

console.warn = origWarn;
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
