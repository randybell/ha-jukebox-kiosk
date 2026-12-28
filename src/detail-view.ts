import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { tokens, base } from './styles';
import { icon } from './icons';
import { providerLabel } from './providers';
import { songInfo, INFO_TYPES } from './song-info';
import {
  mediaStyles, noFocus, artTpl, provTpl, artistNames, fmtDur, unwrap, fire, PressController, menuTpl,
  playMedia, playInOrder, shufflePlay, shuffleMenuPlay, canShuffle, playMessage, normItem, safeImage, canRadio, isRadio, mediaActions, hideStartRadio, swallowNextClick, confirmTpl, drillable,
  type MenuAction, type MenuPos, type ConfirmState,
  maCall,
} from './shared';
import type { Enqueue, HomeAssistant, JukeboxCardConfig, MaItem } from './types';
import type { MaBackend, TrackListType } from './backend/types';
import { defineElement } from './define';
import { libraryViewFor, tilesAcrossStyle } from './library-home';
import { FavController, heartTpl, heartType } from './heart';

/** Track-list `page` is 0..1000. A first page shorter than this is taken as the whole list (no "load more" call). */
export const QUEUE_PAGE_MIN = 25;
export const QUEUE_PAGE_MAX = 1000;
const ONE: Record<string, string> = { artist: 'artist', album: 'album', playlist: 'playlist', podcast: 'podcast' };

/**
 * Track-list row (jukebox_kiosk/item_tracks) -> MA-like item. Shape: {media_title, media_content_id, duration (s, 0 = unknown), media_image ("" or https URL),
 * favorite, media_album_name, media_artist, position (playlists only, may be null)}; optional local_image_encoded.
 */
export function fromQueueTrack(t: any, mediaType = 'track'): MaItem {
  const dur = Number(t?.duration);
  const img = safeImage(t?.media_image) || safeImage(t?.image) || (t?.local_image_encoded ? `data:image/jpeg;base64,${t.local_image_encoded}` : '');
  return normItem({
    media_type: mediaType, uri: t?.media_content_id ?? t?.uri ?? '', name: t?.media_title ?? t?.name ?? '',
    artists: t?.media_artist ? [{ name: t.media_artist }] : t?.artists, album: t?.media_album_name ? { name: t.media_album_name } : t?.album,
    image: img || null, duration: Number.isFinite(dur) && dur > 0 ? dur : undefined, favorite: !!t?.favorite,
    ...(typeof t?.position === 'number' ? { position: t.position } : {}),
  });
}
/** Unwrap {response:{tracks|episodes}} / {result:{response:{..}}} / {tracks} / [..] into card items. */
export function queueTracks(r: any, mediaType = 'track'): MaItem[] {
  const d = unwrap(r?.result ?? r);
  const raw = Array.isArray(d) ? d : Array.isArray(d?.tracks) ? d.tracks : Array.isArray(d?.episodes) ? d.episodes : [];
  return raw.map((t: any) => fromQueueTrack(t, mediaType)).filter((t: MaItem) => t.uri && t.name);
}
/**
 * Merge one more playlist page when the server reports no `more` flag: stop when a page is empty, shorter than the first one, or a run of tracks we
 * already have (the server repeated itself). Playlists may legitimately contain the same track twice, so no per-uri dedupe.
 */
export function mergePage(have: MaItem[], page: MaItem[], firstLen: number): { tracks: MaItem[]; more: boolean } {
  if (!page.length) return { tracks: have, more: false };
  const sig = (l: MaItem[]) => l.map((t) => t.uri).join('\n');
  if (page.length <= have.length && ('\n' + sig(have) + '\n').includes('\n' + sig(page) + '\n')) return { tracks: have, more: false };
  return { tracks: [...have, ...page], more: page.length >= firstLen };
}

const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const byArtist = (it: MaItem) => (x: MaItem) => (x.artists ?? []).some((a: any) => (a?.uri && a.uri === it.uri) || same(typeof a === 'string' ? a : a?.name, it.name));
/** One album per name+version; a library:// copy wins over a provider copy of the same album. */
export function dedupeAlbums(list: MaItem[]): MaItem[] {
  const out = new Map<string, MaItem>();
  for (const a of list) {
    const k = `${a.name.trim().toLowerCase()}|${(a.version ?? '').toLowerCase()}`;
    const had = out.get(k);
    if (!had || (!had.uri.startsWith('library://') && a.uri.startsWith('library://'))) out.set(k, a);
  }
  return [...out.values()];
}
const dedupeUri = (l: MaItem[]) => { const s = new Set<string>(); return l.filter((t) => !s.has(t.uri) && !!s.add(t.uri)); };

/** Where the track list came from. 'search' = approximate (labelled "matched by search"). */
/** 'kiosk' = the integration's exact list. */
export type TrackSrc = 'kiosk' | 'search' | 'none';
export interface DetailData {
  tracks: MaItem[]; albums: MaItem[]; loading: boolean; error: string; src: TrackSrc; note: string;
  /** playlist paging (item_tracks `page`) */
  page: number; more: boolean; loadingMore: boolean; firstLen: number;
  /** artist page with the integration: one list failed while the other loaded (each has its own Retry) */
  albumsErr: string; tracksErr: string; albumsLoading: boolean; tracksLoading: boolean;
}
export interface DetailEntry { item: MaItem; type: string; scroll?: number; data?: DetailData }
export const emptyDetail = (): DetailData => ({ tracks: [], albums: [], loading: true, error: '', src: 'none', note: '', page: 0, more: false, loadingMore: false, firstLen: 0,
  albumsErr: '', tracksErr: '', albumsLoading: false, tracksLoading: false });

export const ARTIST_FAILED = "Couldn't load this artist. Check Music Assistant.";
export const ARTIST_TRACKS_FAILED = "Couldn't load the top tracks. Check Music Assistant.";
export const ARTIST_ALBUMS_FAILED = "Couldn't load the albums. Check Music Assistant.";
/** an integration older than the card has no jukebox_kiosk/item_albums (no artist_albums capability) */
export const ARTIST_ALBUMS_OLD = "Couldn't load the albums. Update the Jukebox Kiosk integration.";
/** Artist page with the integration: the artist's own track list (jukebox_kiosk/item_tracks with the exact uri). Never a search. */
export async function artistTracks(be: MaBackend, it: MaItem): Promise<MaItem[]> {
  const r = await be.itemTracks('artist', it.uri, 0);
  return dedupeUri(queueTracks(r.tracks));
}
/** Artist page with the integration: the artist's albums as the server lists them (jukebox_kiosk/item_albums). Never a search. */
export async function artistAlbums(be: MaBackend, it: MaItem): Promise<MaItem[]> {
  if (!be.caps.artistAlbums || !be.itemAlbums) throw Object.assign(new Error(ARTIST_ALBUMS_OLD), { code: 'no_artist_albums' });
  const rows = await be.itemAlbums(it.uri);
  return rows.filter((x: any) => x?.uri && x?.name).map((x: any) => normItem({ ...x, media_type: 'album', image: safeImage(x.image) || null }));
}
const albumsErrText = (e: any) => (e?.code === 'no_artist_albums' ? ARTIST_ALBUMS_OLD : ARTIST_ALBUMS_FAILED);
/** Artist page with the integration: both lists at once; a failed one gets its own error, both failing the page's error. */
async function loadArtistKiosk(be: MaBackend, it: MaItem, d: DetailData): Promise<DetailData> {
  const [t, a] = await Promise.allSettled([artistTracks(be, it), artistAlbums(be, it)]);
  d.src = 'kiosk';
  if (t.status === 'fulfilled') d.tracks = t.value; else console.warn('[jukebox-card] kiosk item_tracks (artist) failed', t.reason);
  if (a.status === 'fulfilled') d.albums = a.value; else console.warn('[jukebox-card] kiosk item_albums failed', a.reason);
  if (t.status === 'rejected' && a.status === 'rejected') d.error = ARTIST_FAILED;
  else if (t.status === 'rejected') d.tracksErr = ARTIST_TRACKS_FAILED;
  else if (a.status === 'rejected') d.albumsErr = albumsErrText(a.reason);
  d.loading = false;
  return d;
}

/**
 * Load a detail view. Nothing here plays anything.
 *  artist   -> with the integration: jukebox_kiosk/item_tracks (top tracks) and jukebox_kiosk/item_albums together, with the
 *              artist's exact uri; never a search, and each list that fails has its own error and Retry.
 *              Without the integration: music_assistant.search {name, media_type:[album,track]} (filtered by artist), labelled.
 *  album    -> the backend's album track list; fallback search {name: album, artist, media_type:[track]} filtered by album name.
 *  playlist -> the backend's playlist track list page 0 (more pages on scroll). No search can list a playlist: labelled note.
 *  podcast  -> the backend's episode list.
 */
export async function loadDetail(hass: HomeAssistant, config: JukeboxCardConfig, it: MaItem, type: string): Promise<DetailData> {
  // the card's backend lists tracks (kiosk: jukebox_kiosk/item_tracks; native has no track lists)
  const be: MaBackend | undefined = config._backend;
  const lists = !!be?.caps.trackLists && (type !== 'podcast' || be.caps.podcastEpisodes);
  const src: TrackSrc = 'kiosk';
  const d = emptyDetail();
  if (type === 'artist' && be?.kind === 'kiosk') return loadArtistKiosk(be, it, d);
  let firstMore: boolean | undefined;
  const search = async (data: Record<string, any>) =>
    unwrap(await maCall(hass, config, 'search', data)) ?? {};
  const svc = ({ artist: 'get_artist_tracks', album: 'get_album_tracks', playlist: 'get_playlist_tracks', podcast: 'get_podcast_episodes' } as Record<string, string>)[type];
  let mqErr: unknown = null;
  const viaMq = lists && svc
    ? be!.itemTracks(type as TrackListType, it.uri, 0).then((r) => { firstMore = r.more; return queueTracks(r.tracks, type === 'podcast' ? 'podcast_episode' : 'track'); })
      .catch((e) => { mqErr = e; console.warn(`[jukebox-card] ${be!.kind} ${svc} failed`, e); return null; })
    : Promise.resolve(null);
  if (type === 'artist') {
    const [t, s] = await Promise.all([viaMq, search({ name: it.name, media_type: ['album', 'track'], limit: 25 }).catch((e) => { console.warn('[jukebox-card] artist search failed', e); return null; })]);
    d.albums = dedupeAlbums((s?.albums ?? []).filter((x: any) => x?.uri && x?.name).map(normItem).filter(byArtist(it)));
    if (t && t.length) { d.tracks = dedupeUri(t); d.src = src; }
    else if (s) { d.tracks = dedupeUri((s.tracks ?? []).filter((x: any) => x?.uri && x?.name).map(normItem).filter(byArtist(it))); d.src = 'search'; }
    if (!t && !s) d.error = "Couldn't load this artist. Check Music Assistant.";
  } else if (type === 'album') {
    const t = await viaMq;
    if (t && t.length) { d.tracks = t; d.src = src; }
    else {
      const by = artistNames(it).split(',')[0].trim();
      try {
        const s = await search({ name: it.name, media_type: ['track'], limit: 50, ...(by ? { artist: by } : {}) });
        d.tracks = dedupeUri((s.tracks ?? []).filter((x: any) => x?.uri && x?.name).map(normItem)
          .filter((x: MaItem) => same(x.album?.name, it.name) && (!by || (x.artists ?? []).some((a: any) => same(a?.name, by)))));
        d.src = 'search';
      } catch (e) { console.warn('[jukebox-card] album search failed', e); d.error = "Couldn't load the track list. Check Music Assistant."; }
    }
  } else if (type === 'playlist' || type === 'podcast') {
    const t = await viaMq;
    if (t) {
      d.tracks = t; d.src = src; d.firstLen = t.length;
      d.more = firstMore ?? (type === 'playlist' && t.length >= QUEUE_PAGE_MIN);
    } else if (mqErr) d.error = `Couldn't load the ${type === 'podcast' ? 'episodes' : 'track list'}. You can still play the whole ${type}.`;
    else d.note = `${type === 'podcast' ? 'Episode lists' : 'Playlist tracks'} need the Jukebox Kiosk integration. Play, Shuffle On or Add the whole ${type} above.`;
  }
  if (d.src === 'search') d.note = lists
    ? `The Jukebox Kiosk integration couldn't list these tracks, so they were found by searching for “${it.name}”. Some may be missing.`
    : `The Jukebox Kiosk integration is not set up, so these tracks were found by searching for “${it.name}”. Some may be missing.`;
  d.loading = false;
  return d;
}

/**
 * Detail page for an artist / album / playlist / podcast. Owns its scroller (scroll position is kept per stack entry),
 * its menus and its toast. Emits `jb-nav` {op:'push', item, type} | {op:'back'} for the host's back stack.
 */
/** 0.7.10: the artist page's Albums column header names (only here; buttons elsewhere keep their own titles). */

export class JbDetail extends LitElement {
  static properties = {
    hass: { attribute: false }, config: { attribute: false }, entry: { attribute: false }, trail: { attribute: false }, scopeLabel: { attribute: false }, scopeClear: { attribute: false },
    _menu: { state: true }, _toast: { state: true }, _confirm: { state: true }, _sel: { state: true },
  };
  hass?: HomeAssistant;
  config!: JukeboxCardConfig;
  entry?: DetailEntry;
  /** names of the views below this one, for the "Search › Chicago" breadcrumb */
  trail: string[] = [];
  /** v0.7 search filters: set by the host on artist / album pages; "Search in JJ Grey" emits jb-nav {op:'scope'} */
  scopeLabel?: (it: MaItem, type: string) => string;
  /** 0.8.2 (#91): while this page's own filter is on the host returns the "Clear filter by …" label (else ''); a tap emits jb-nav {op:'unscope'} */
  scopeClear?: (it: MaItem, type: string) => string;
  private _menu: { item: MaItem; type: string; pos: MenuPos; actions: MenuAction[] } | null = null;
  private _toast = '';
  private _toastTimer?: number;
  private _confirm: ConfirmState | null = null;
  private _sel = '';
  private hearts = new FavController(this);
  private press = new PressController<{ it: MaItem; type: string; key: string }>(this,
    (p) => (this.isSong(p.it, p.type) ? (swallowNextClick(), this.songMenu(p.it, p.type, p.key)) : this.tap(p.it, p.type, p.key)),
    (p, el) => (p.key.startsWith('al|') ? this.albumMenu(p.it, p.key, el) : this.isSong(p.it, p.type) ? this.songMenu(p.it, p.type, p.key) : this.tap(p.it, p.type, p.key)));

  get data(): DetailData | undefined { return this.entry?.data; }
  private get scroller() { return this.renderRoot?.querySelector('.scroll') as HTMLElement | null; }
  protected shouldUpdate(ch: PropertyValues) { return !(ch.size === 1 && ch.has('hass')); }
  protected willUpdate(ch: PropertyValues) {
    if (ch.has('entry')) {
      const old = ch.get('entry') as DetailEntry | undefined;
      if (old && this.scroller) old.scroll = this.scroller.scrollTop;
      this._menu = null; this._confirm = null; this._sel = ''; this.press.release();
      if (this.entry && !this.entry.data) this.load(this.entry);
    }
  }
  protected updated(ch: PropertyValues) {
    if (ch.has('entry') && this.scroller) this.scroller.scrollTop = this.entry?.scroll ?? 0;
  }
  private set(e: DetailEntry, patch: Partial<DetailData>) {
    e.data = { ...(e.data ?? emptyDetail()), ...patch };
    if (this.entry === e) { this.requestUpdate(); if (e.data.more && !e.data.loadingMore) this.updateComplete.then(() => this.fillScreen()); }
  }
  async load(e: DetailEntry) {
    if (!this.hass) return;
    e.data = emptyDetail();
    const d = await loadDetail(this.hass, this.config, e.item, e.type).catch((err) => {
      console.warn('[jukebox-card] detail failed', err);
      return { ...emptyDetail(), loading: false, error: "Couldn't load this. Check Music Assistant." };
    });
    this.set(e, d);
  }
  /** Artist page with the integration: Retry for the one list that failed (the other stays as it is). */
  async retryArtist(e: DetailEntry, part: 'albums' | 'tracks') {
    const be = this.config._backend;
    if (!be) return;
    const albums = part === 'albums';
    this.set(e, albums ? { albumsErr: '', albumsLoading: true } : { tracksErr: '', tracksLoading: true });
    try {
      if (albums) this.set(e, { albums: await artistAlbums(be, e.item), albumsLoading: false });
      else this.set(e, { tracks: await artistTracks(be, e.item), tracksLoading: false });
    } catch (err) {
      console.warn(`[jukebox-card] artist ${part} retry failed`, err);
      this.set(e, albums ? { albumsLoading: false, albumsErr: albumsErrText(err) } : { tracksLoading: false, tracksErr: ARTIST_TRACKS_FAILED });
    }
  }
  private partErr(e: DetailEntry, part: 'albums' | 'tracks', msg: string) {
    return html`<div class="note err" role="alert" data-part=${part}>${msg}
      <button class="sbtn retry" data-action="retry" data-part=${part} tabindex="-1" @pointerdown=${noFocus} @click=${() => this.retryArtist(e, part)}>Retry</button></div>`;
  }
  /** If the first page does not fill the scroller there is no scroll event, so pull the next page now. */
  private fillScreen() {
    const el = this.scroller;
    if (el && this.data?.more && el.scrollHeight <= el.clientHeight + 400) this.loadMoreTracks();
  }
  /** `auto` = scroll / fill-screen. */
  async loadMoreTracks(auto = true) {
    const e = this.entry, d = e?.data;
    const be = this.config._backend;
    if (!e || !d || !d.more || d.loadingMore || !be || !this.hass) return;
    if (e.type !== 'playlist' && be.kind !== 'kiosk') return;
    const page = d.page + 1;
    if (page > QUEUE_PAGE_MAX) { this.set(e, { more: false }); return; }
    this.set(e, { loadingMore: true });
    try {
      const r = await be.itemTracks(e.type as TrackListType, e.item.uri, page);
      const got = queueTracks(r.tracks, e.type === 'podcast' ? 'podcast_episode' : 'track');
      // the server reports `more`; without it, guess from the page sizes
      const m = r.more !== undefined ? { tracks: [...e.data!.tracks, ...got], more: r.more && got.length > 0 } : mergePage(e.data!.tracks, got, d.firstLen);
      this.set(e, { tracks: m.tracks, more: m.more, page, loadingMore: false });
    } catch (err) {
      console.warn('[jukebox-card] playlist page failed', err);
      this.set(e, { more: false, loadingMore: false, error: "Couldn't load more tracks." });
    }
  }
  private onScroll() {
    this.press.scrolled();
    const el = this.scroller;
    if (el && el.scrollTop + el.clientHeight > el.scrollHeight - 400) this.loadMoreTracks();
  }

  private toast(t: string) { this._toast = t; window.clearTimeout(this._toastTimer); this._toastTimer = window.setTimeout(() => (this._toast = ''), 2400); }
  private closeMenu() { this._menu = null; this.press.release(); }
  /** play_media type for a row: podcast episodes omit media_type (not in HA's list; MA infers it from the URI). */
  private mt(it: MaItem, type: string) { return it.media_type === 'podcast_episode' ? '' : type; }
  async play(it: MaItem, type: string, enqueue: Enqueue = 'play', radio = false) {
    if (!this.hass) return;
    this.closeMenu();
    if (type === 'radio' || isRadio(it)) enqueue = 'replace';
    try {
      const r = await playMedia(this.hass, this.config, it, this.mt(it, type), enqueue, radio);
      if (!r) return;
      this.toast(playMessage(this.hass, this.config, it, enqueue, radio));
      fire(this, 'jukebox-played', { item: it, ...r });
    } catch (err) { this.toast(`Couldn't play ${it.name}`); console.warn('[jukebox-card] play_media failed', err); }
  }
  /** Header buttons, the whole list. Play (in order) and Shuffle replace the queue, so they ask first; Add does not. */
  private headerAct(mode: 'play' | 'shuffle' | 'add' | 'radio') {
    const e = this.entry; if (!e || !this.hass) return;
    if (mode === 'add') { this.play(e.item, e.type, 'add'); return; }
    if (mode === 'radio') { this._confirm = { kind: 'radio', item: e.item, run: () => this.play(e.item, e.type, 'replace', true) }; return; }
    this._confirm = { kind: mode, item: e.item, run: () => this.playAll(mode) };
  }
  private async playAll(mode: 'play' | 'shuffle') {
    const e = this.entry; if (!e || !this.hass) return;
    try {
      const r = mode === 'shuffle' ? await shufflePlay(this.hass, this.config, e.item, e.type, 'replace') : await playInOrder(this.hass, this.config, e.item, e.type, 'replace');
      if (!r) return;
      this.toast(playMessage(this.hass, this.config, e.item, 'play', false, mode === 'shuffle'));
      fire(this, 'jukebox-played', { item: e.item, ...r });
    } catch (err) { this.toast(`Couldn't play ${e.item.name}`); console.warn('[jukebox-card] play failed', err); }
  }
  /** Row tap: an album / artist / playlist / podcast row opens its detail; a station row is only highlighted. Track / episode rows go through songMenu. */
  private tap(it: MaItem, type: string, key: string) {
    if (type !== 'track' && type !== 'podcast_episode' && drillable(type, this.config)) { this.press.release(); fire(this, 'jb-nav', { op: 'push', item: it, type }); return; }
    this._sel = this._sel === key ? '' : key;
  }
  /** A track / episode row here opens the same pop-up (jb-hold-sheet) as Library Tracks, on a tap or a hold. Stations and every other row type keep their old tap. */
  private isSong(it: MaItem, type: string) { return (type === 'track' || type === 'podcast_episode') && !isRadio(it); }
  private songMenu(it: MaItem, type: string, key: string) {
    const pt = it.media_type === 'podcast_episode' ? '' : type;
    const ask = (k: 'replace' | 'radio') => { this.closeMenu(); this.press.release(); this._confirm = { kind: k, item: it, run: () => this.play(it, pt, 'replace', k === 'radio') }; };
    const actions = mediaActions((enq) => this.play(it, pt, enq), undefined, ask, canRadio(type, it), false, hideStartRadio(type, it));
    this.press.held = key; this.requestUpdate();
    const info = INFO_TYPES.includes(it.media_type ?? type) ? songInfo(it, this.hass) : undefined;
    fire(this, 'jukebox-sheet', { item: it, sub: this.sub(it, type) || providerLabel(it.uri), actions, info, close: () => this.press.release(), playOn: true });
  }
  /** Press-and-hold on an artist page Albums row opens the item pop-up. */
  private albumMenu(it: MaItem, key: string, el: HTMLElement) {
    const ask = (k: 'replace' | 'radio') => { this.closeMenu(); this._confirm = { kind: k, item: it, run: () => this.play(it, 'album', 'replace', k === 'radio') }; };
    const open = () => { this.closeMenu(); this.tap(it, 'album', key); };
    const shuffle = canShuffle('album', it) ? () => { this.closeMenu(); this._confirm = { kind: 'shuffle', item: it, run: () => { void shuffleMenuPlay(this, it, 'album', (t) => this.toast(t)); } }; } : undefined;
    const actions = mediaActions((enq) => { this.closeMenu(); this.play(it, 'album', enq); }, open, ask, canRadio('album', it), false, false, shuffle);
    // 0.7.10: the large centered sheet at card level (jb-hold-sheet)
    this.press.held = key; this.requestUpdate(); void el;
    fire(this, 'jukebox-sheet', { item: it, sub: this.sub(it, 'album') || 'Album', actions, close: () => this.press.release(), playOn: true });
  }
  private sub(it: MaItem, type: string) {
    if (type === 'track' || type === 'album') return [artistNames(it), type === 'track' ? it.album?.name : ''].filter(Boolean).join(' · ');
    if (type === 'playlist') return it.owner ?? '';
    return artistNames(it);
  }
  // ---------- hearts (v0.7): page header (album / artist / playlist / podcast) and every row ----------
  private async toggleFav(it: MaItem, type: string) {
    const t = heartType(this.config, type, it);
    if (!t) return;
    await this.hearts.toggle(it, t); // the outcome shows in the card's top-right status chip
  }
  private heart(it: MaItem, type: string) { return heartTpl(it, this.hearts.isFav(it), () => this.toggleFav(it, type)); }
  private pageView() { return libraryViewFor(this.config, ({ artist: 'artist_page', album: 'album_page', playlist: 'playlist_page' } as Record<string, string>)[this.entry?.type ?? ''] ?? ''); }
  /** Minimal page tile so the artist/album/playlist-page setting can be tested. Themes owns the look. */
  private tile(it: MaItem, type: string, n?: number, i = 0) {
    const key = type === 'album' ? 'al|' + it.uri : `${i}|${it.uri}`;
    const p = this.press.handlers(key, { it, type, key });
    return html`<div class="tile ${this.press.held === key ? 'held' : ''}" data-uri=${it.uri} data-type=${type}
        @pointerdown=${p.down} @pointermove=${p.move} @pointerup=${p.up} @pointercancel=${p.cancel} @pointerleave=${p.cancel}
        @contextmenu=${(e: Event) => e.preventDefault()}>
      ${artTpl(it, 'big')}<b>${it.name}</b>
    </div>`;
  }
  /** Album row inside an artist: tap opens the album; a hold opens the album's pop-up. */
  private albumRow(it: MaItem) {
    const key = 'al|' + it.uri;
    const p = this.press.handlers(key, { it, type: 'album', key });
    const fav = !!heartType(this.config, 'album', it);
    return html`<div class="row drill ${fav ? 'hasfav' : ''} ${this.press.held === key ? 'held' : ''} ${this.press.pressing === key ? 'hp' : ''}" data-uri=${it.uri} data-type="album" aria-label="Open ${it.name}"
        @pointerdown=${p.down} @pointermove=${p.move} @pointerup=${p.up} @pointercancel=${p.cancel} @pointerleave=${p.cancel}
        @contextmenu=${(e: Event) => e.preventDefault()}>
      ${artTpl(it, 'th')}
      <div class="rt"><b>${it.name}${it.version ? html` <i class="ver">${it.version}</i>` : nothing}</b>
        <small>${provTpl(it.uri, it.provider, 'album')}<span class="st">${['Album', (it as any).year].filter(Boolean).join(' · ')}</span></small></div>
      <span class="du"></span>
      ${fav ? this.heart(it, 'album') : nothing}
    </div>`;
  }
  private row(it: MaItem, n?: number, i = 0) {
    const type = it.media_type === 'podcast_episode' ? 'podcast_episode' : 'track';
    const key = `${i}|${it.uri}`;
    const p = this.press.handlers(key, { it, type, key });
    const fav = !!heartType(this.config, type, it);
    return html`<div class="row ${fav ? 'hasfav' : ''} ${this.press.held === key ? 'held' : ''} ${this._sel === key ? 'sel' : ''}" data-uri=${it.uri} data-type=${type}
        @pointerdown=${p.down} @pointermove=${p.move} @pointerup=${p.up} @pointercancel=${p.cancel} @pointerleave=${p.cancel}
        @contextmenu=${(e: Event) => e.preventDefault()}>
      ${n !== undefined ? html`<span class="n">${n}</span>` : artTpl(it, 'th')}
      <div class="rt"><b>${it.name}${it.version ? html` <i class="ver">${it.version}</i>` : nothing}</b>
        <small>${provTpl(it.uri, it.provider)}${it.duration ? html`<span class="du2">${fmtDur(it.duration)}</span>` : nothing}<span class="st">${this.sub(it, 'track')}</span></small></div>
      <span class="du">${fmtDur(it.duration)}</span>
      ${fav ? this.heart(it, type) : nothing}
    </div>`;
  }
  /** "9 tracks · 43 min" (a "+" while more playlist pages are pending). */
  private meta(d: DetailData, type: string) {
    const secs = d.tracks.reduce((a, t) => a + (t.duration ?? 0), 0);
    const word = type === 'podcast' ? 'episode' : 'track';
    const n = `${d.tracks.length}${d.more ? '+' : ''} ${word}${d.tracks.length === 1 && !d.more ? '' : 's'}`;
    if (!secs || type === 'artist') return n;
    const m = Math.round(secs / 60);
    return `${n} · ${m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`}`;
  }

  private scopeTpl(it: MaItem, type: string, d: DetailData) {
    const clear = (type === 'artist' || type === 'album') && this.scopeClear ? this.scopeClear(it, type) : '';
    if (clear) return html`<button class="sbtn scope" data-action="unscope" tabindex="-1" aria-label=${clear} @pointerdown=${noFocus}
      @click=${() => { this.closeMenu(); fire(this, 'jb-nav', { op: 'unscope', item: it, type }); }}>${icon('close')}<span>${clear}</span></button>`;
    const label = (type === 'artist' || type === 'album') && this.scopeLabel ? this.scopeLabel(it, type) : '';
    if (!label) return nothing;
    return html`<button class="sbtn scope" data-action="scope" tabindex="-1" aria-label=${label} @pointerdown=${noFocus}
      @click=${() => { this.closeMenu(); fire(this, 'jb-nav', { op: 'scope', item: it, type, data: d.loading ? undefined : d, trail: this.trail }); }}>${icon('search')}<span>${label}</span></button>`;
  }
  render() {
    const e = this.entry;
    if (!e) return nothing;
    const it = e.item, d = e.data ?? emptyDetail(), type = e.type;
    const prov = providerLabel(it.uri);
    const btn = (id: string, ic: string, label: string, cls = 'sbtn') => html`<button class=${cls} data-action=${id} tabindex="-1"
      aria-label=${label} @pointerdown=${noFocus} @click=${() => this.headerAct(id as any)}>${icon(ic)}${label}</button>`;
    const tracksTitle = type === 'artist' ? 'Top tracks' : type === 'podcast' ? 'Episodes' : 'Tracks';
    const m = this._menu;
    return html`<div class="dx">
      <div class="scroll panel" @scroll=${this.onScroll}>
        <div class="detail" data-type=${type} data-uri=${it.uri} data-src=${d.src} ?data-loading=${d.loading}>
          <div class="nav">
            <button class="back" data-action="back" tabindex="-1" aria-label="Back" @pointerdown=${noFocus}
              @click=${() => { this.closeMenu(); fire(this, 'jb-nav', { op: 'back' }); }}>${icon('back')}<span>Back</span></button>
            ${this.trail.length ? html`<span class="trail">${this.trail.join(' › ')}</span>` : nothing}
          </div>
          <div class="dh">
            ${artTpl(it, type === 'artist' ? 'dart circ' : 'dart')}
            <div class="dt"><span class="eyebrow">${ONE[type] ?? type}${prov ? ` · ${prov}` : ''}</span><h2>${it.name}</h2>
              ${this.sub(it, type) ? html`<small>${this.sub(it, type)}</small>` : nothing}
              ${!d.loading && d.tracks.length ? html`<small class="meta" data-tracks=${d.tracks.length}>${this.meta(d, type)}</small>` : nothing}
              <div class="da">
                ${btn('play', 'play', 'Play', 'pbtn')}${btn('shuffle', 'shuffle', 'Shuffle On')}${btn('add', 'qadd', 'Add to queue')}
                ${canRadio(type, it) ? btn('radio', 'tower', 'Start radio') : nothing}
                ${heartType(this.config, type, it) ? heartTpl(it, this.hearts.isFav(it), () => this.toggleFav(it, type), 'sbtn hfav') : nothing}
                ${this.scopeTpl(it, type, d)}
              </div></div>
          </div>
          ${d.loading ? html`<div class="empty"><span>Loading…</span></div>` : nothing}
          ${d.error ? html`<div class="note err" role="alert">${d.error}
            <button class="sbtn retry" data-action="retry" tabindex="-1" @pointerdown=${noFocus} @click=${() => { e.data = undefined; this.load(e); this.requestUpdate(); }}>Retry</button></div>` : nothing}
          ${d.note ? html`<div class="note src" data-src=${d.src}>${d.note}</div>` : nothing}
          ${type === 'artist' && !d.loading && !(d.error && d.src === 'kiosk') ? html`<h3 class="eyebrow">Albums</h3>${d.albumsErr ? this.partErr(e, 'albums', d.albumsErr)
            : d.albumsLoading ? html`<div class="empty"><span>Loading…</span></div>` : d.albums.length
            ? (this.pageView() === 'tiles'
              ? html`<div class="grid lib albums" data-layout="tiles" style=${tilesAcrossStyle(this.config)}>${d.albums.map((a) => this.tile(a, 'album'))}</div>`
              : html`<div class="list albums" data-layout="rows">${d.albums.map((a) => this.albumRow(a))}</div>`)
            : html`<div class="empty noalbums"><span>No albums found.</span></div>`}` : nothing}
          ${d.tracks.length ? html`<h3 class="eyebrow">${tracksTitle}${d.src === 'search' ? html` <em>matched by search</em>` : nothing}</h3>
            ${this.pageView() === 'tiles'
              ? html`<div class="grid lib tracks" data-layout="tiles" style=${tilesAcrossStyle(this.config)}>${d.tracks.map((t, i) => this.tile(t, 'track', type === 'album' && d.src === 'kiosk' ? i + 1 : undefined, i))}</div>`
              : html`<div class="list tracks" data-layout="rows">${d.tracks.map((t, i) => this.row(t, type === 'album' && d.src === 'kiosk' ? i + 1 : undefined, i))}</div>`}
            ${d.more || d.loadingMore ? html`<button class="sbtn more-t" data-action="more" tabindex="-1" ?disabled=${d.loadingMore} @pointerdown=${noFocus}
              @click=${() => this.loadMoreTracks(false)}>${d.loadingMore ? 'Loading more tracks…' : 'Load more tracks'}</button>` : nothing}`
            : d.tracksErr ? this.partErr(e, 'tracks', d.tracksErr)
            : d.tracksLoading ? html`<div class="empty"><span>Loading…</span></div>`
            : !d.loading && !d.error && !d.note ? html`<div class="empty notracks"><span>No ${type === 'podcast' ? 'episodes' : 'tracks'} found.</span></div>` : nothing}
        </div>
      </div>
      ${m ? menuTpl(m.pos, { item: m.item, sub: this.sub(m.item, 'track') || providerLabel(m.item.uri) }, m.actions, () => this.closeMenu()) : nothing}
      ${this._toast ? html`<div class="toast" role="status">${this._toast}</div>` : nothing}
      ${confirmTpl(this._confirm, () => (this._confirm = null))}
    </div>`;
  }

  static styles = [tokens, base, mediaStyles, css`
    :host { display: block; height: 100%; min-height: 0; color: var(--_fg); font-family: var(--_font-body); }
    .dx { position: relative; height: 100%; display: flex; flex-direction: column; min-height: 0; }
    .scroll { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; overscroll-behavior: contain; padding: clamp(var(--ha-space-2, 8px), 3cqi, var(--ha-space-4, 16px)); touch-action: pan-y;
      padding-bottom: calc(clamp(var(--ha-space-2, 8px), 3cqi, var(--ha-space-4, 16px)) + var(--_fab-space, 0px)); scroll-padding-bottom: var(--_fab-space, 0px); }
    .scroll::-webkit-scrollbar { display: none; }
    /* the list sits directly on the HA card surface: no second fill */
    .scroll.panel { background: transparent; }
    .detail { display: flex; flex-direction: column; gap: var(--ha-space-4, 16px); }
    .nav { display: flex; align-items: center; gap: var(--ha-space-3, 12px); min-width: 0; }
    .grid.lib { display: grid; grid-template-columns: repeat(var(--_cols, 3), minmax(0, 1fr)); gap: clamp(var(--ha-space-3, 12px), 2.5cqi, var(--ha-space-4, 16px)) clamp(var(--ha-space-2, 8px), 2.5cqi, var(--ha-space-4, 16px)); }
    /* #146: the Library tile look (theme radius, spacing and colours) */
    .grid.lib .tile { min-width: 0; display: flex; flex-direction: column; gap: var(--ha-space-1, 4px); padding: var(--ha-space-1, 4px); border-radius: var(--ha-border-radius-lg, 12px); cursor: pointer; }
    .grid.lib .tile.held { background: var(--_chip-sel); box-shadow: 0 0 0 var(--ha-border-width-md, 2px) var(--_active); }
    .grid.lib .tile .big { width: 100%; height: auto; aspect-ratio: 1; border-radius: var(--ha-border-radius-md, 8px); }
    .grid.lib .tile .big.circ { border-radius: var(--ha-border-radius-circle, 50%); }
    .grid.lib .tile b { font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-bold, 700); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: var(--ha-space-1, 4px); }
    .back { flex: none; display: inline-flex; align-items: center; gap: var(--ha-space-2, 8px); min-height: var(--_touch-min); padding: 0 var(--ha-space-4, 16px) 0 var(--ha-space-3, 12px); border-radius: var(--ha-border-radius-pill, 9999px); background: var(--_chip-bg);
      border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); color: var(--_fg); font-weight: var(--ha-font-weight-bold, 700); font-size: var(--ha-font-size-m, 14px); }
    .back .i { width: calc(var(--_icon) * 22 / 24); height: calc(var(--_icon) * 22 / 24); }
    .trail { min-width: 0; font-size: var(--ha-font-size-m, 14px); color: var(--_inactive); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .dh { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: clamp(var(--ha-space-3, 12px), 3cqi, var(--ha-space-4, 16px)); align-items: center; }
    .dart { width: clamp(96px, 22cqi, 150px); height: clamp(96px, 22cqi, 150px); border-radius: var(--ha-border-radius-lg, 12px); }
    .dart.circ { border-radius: var(--ha-border-radius-circle, 50%); }
    .th.circ { border-radius: var(--ha-border-radius-circle, 50%); }
    .dt { min-width: 0; display: flex; flex-direction: column; gap: var(--ha-space-1, 4px); }
    .dt .eyebrow { font-size: var(--ha-font-size-s, 12px); color: var(--_inactive); }
    .dt h2 { font-family: var(--_font-display); font-size: clamp(var(--ha-font-size-xl, 20px), 4.5cqi, var(--ha-font-size-3xl, 28px)); font-weight: var(--ha-font-weight-bold, 700); line-height: var(--ha-line-height-condensed, 1.2);
      overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
    .dt small { color: var(--_muted); font-size: var(--ha-font-size-m, 14px); }
    .meta { font-size: var(--ha-font-size-m, 14px) !important; font-variant-numeric: tabular-nums; }
    .da { display: flex; gap: var(--ha-space-2, 8px); flex-wrap: wrap; margin-top: var(--ha-space-2, 8px); }
    .sbtn.hfav { padding: 0; aspect-ratio: 1; justify-content: center; color: var(--_inactive); }
    .sbtn.hfav.on { color: var(--_active); border-color: currentColor; }
    .pbtn, .sbtn { display: inline-flex; align-items: center; gap: var(--ha-space-2, 8px); min-height: var(--_touch-min); padding: 0 var(--ha-space-4, 16px); border-radius: var(--ha-border-radius-pill, 9999px); font-weight: var(--ha-font-weight-bold, 700);
      font-size: clamp(var(--ha-font-size-m, 14px), 3cqi, var(--ha-font-size-l, 16px)); }
    .pbtn { background: var(--_active); color: var(--_on-accent); }
    .sbtn { border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); color: var(--_fg); }
    .pbtn .i, .sbtn .i { width: calc(var(--_icon) * 22 / 24); height: calc(var(--_icon) * 22 / 24); }
    .sbtn.scope { border-color: var(--_active); color: var(--_active); max-width: 100%; }
    .sbtn.scope span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .note { font-size: var(--ha-font-size-m, 14px); color: var(--_muted); padding: var(--ha-space-2, 8px) var(--ha-space-3, 12px); border-radius: var(--ha-border-radius-md, 8px); border: var(--ha-border-width-sm, 1px) dashed var(--_divider); }
    .note.err { color: var(--_fg); display: flex; align-items: center; justify-content: space-between; gap: var(--ha-space-3, 12px); flex-wrap: wrap; }
    .note .retry { min-height: var(--_touch-min); }
    h3.eyebrow { font-size: var(--ha-font-size-s, 12px); color: var(--_muted); } h3 em { font-style: normal; font-weight: var(--ha-font-weight-medium, 500); letter-spacing: 0; text-transform: none; color: var(--_inactive); margin-left: var(--ha-space-2, 8px); }
    .more-t { align-self: center; min-width: 220px; justify-content: center; }
    .empty { padding: var(--ha-space-4, 16px); }
    /* #117 kept as a container query on the card's own width (a structural choice): on a narrow card the Play / Shuffle / heart buttons
       take a full line under the cover and title instead of squeezing beside a 96px cover, and rows drop the provider badge */
    @container np (max-width: 520px) {
      .da { grid-column: 1 / -1; }
      .row .pv { display: none; }
    }
  `];
}
defineElement('jb-detail', JbDetail);
