import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { tokens, base, kbPopupStyles } from './styles';
import { songInfo, INFO_TYPES } from './song-info';
import { icon } from './icons';
import { providerLabel } from './providers';
import { parseSearchProviders } from './search-sources';
import { pageAll } from './page-all';
import {
  mediaStyles, noFocus, artTpl, provTpl, artistNames, fmtDur, unwrap, fire, PressController, swallowNextClick, menuPos, menuTpl, mediaActions, tapActions,
  playMedia, playMessage, normItem, drillable, canRadio, isRadio, hideStartRadio, confirmTpl, type MenuAction, type MenuPos, type ConfirmState,
  maCall, syncPopupLayer,
} from './shared';
import './detail-view';
import type { DetailEntry, JbDetail } from './detail-view';
export { fromQueueTrack, queueTracks, mergePage, QUEUE_PAGE_MIN, QUEUE_PAGE_MAX } from './detail-view';
import type { Enqueue, HomeAssistant, JukeboxCardConfig, MaItem, RadioBrowseMode } from './types';
import { defineElement } from './define';
import { removeFromQueue } from './queue-row-remove';
import { radioModes, defaultCountry, countryName, countryPath, modePath, rbRoot, RB_ROOT, MODE_LABEL, rbList, type RbListing, type RbFolder } from './radio-browse';
import {
  discoverWanted, DEFAULT_ROWS, parseRows, pickRows, parseItems, resumeFraction, memGet, memPut, memClear, ROWS_TTL_MS, ITEMS_TTL_MS, DISCOVER_CONCURRENCY,
  type DiscoverRow,
} from './discover';
import { libraryHomeOn, configuredTiles, visibleTiles, tileDef, libraryCategories, libraryViewFor, tilesAcrossStyle, type TileId } from './library-home';
import { loadDetail } from './detail-view';
import { PoolCache, libraryFiltered, normText, type ScopePool } from './search-scope';
import type { KeyDetail } from './keyboard';
import './keyboard';
import { KB_TARGET_CHANGE_EVENT, registerKbTarget, unregisterKbTarget, activateKbTarget, deactivateKbTarget, isActiveKbTarget, notifyKbStateChange, setPopupKeyboardClose, clearPopupKeyboardClose, hideOwnSearchBox, noteTargetOwner, ownerCardOf } from './card-bus';

export interface Cat { type: string; label: string; one: string }
/** Every Library category (0.7.2: Songs and Genres; the button row shows `library_categories`, by default
 *  Playlists, Artists, Songs, Genres, Radio). Genres come from MA's music/genres/library_items (kiosk). */
export const CATS: Cat[] = [
  { type: 'playlist', label: 'Playlists', one: 'playlist' },
  { type: 'artist', label: 'Artists', one: 'artist' },
  { type: 'track', label: 'Tracks', one: 'track' },
  { type: 'genre', label: 'Genres', one: 'genre' },
  { type: 'radio', label: 'Radio', one: 'station' },
  { type: 'album', label: 'Albums', one: 'album' },
  { type: 'podcast', label: 'Podcasts', one: 'podcast' },
  { type: 'audiobook', label: 'Audiobooks', one: 'audiobook' },
];
/** The 0.7.1 chip row, kept for `library_layout: separate` without `library_categories` (empty categories hidden). */
export const LEGACY_CATS: Cat[] = [
  { type: 'playlist', label: 'Playlists', one: 'playlist' },
  { type: 'album', label: 'Albums', one: 'album' },
  { type: 'artist', label: 'Artists', one: 'artist' },
  { type: 'track', label: 'Tracks', one: 'track' },
  { type: 'radio', label: 'Radio', one: 'station' },
  { type: 'podcast', label: 'Podcasts', one: 'podcast' },
  { type: 'audiobook', label: 'Audiobooks', one: 'audiobook' },
];
/** v0.7: first Browse chip when `discover` is set and the backend can read recommendations. */
export const DISCOVER_CAT: Cat = { type: 'discover', label: 'Discover', one: 'item' };
const catOf = (t: string, legacy = false) => (t === DISCOVER_CAT.type ? DISCOVER_CAT : (legacy ? LEGACY_CATS : CATS).find((c) => c.type === t) ?? CATS.find((c) => c.type === t) ?? CATS[0]);
/** play_media type for an item: podcast episodes / audiobook chapters go without one (MA infers it from the URI). */
const playType = (it: MaItem, type: string) => (it.media_type === 'podcast_episode' ? '' : type);
type RMode = 'library' | RadioBrowseMode;
interface RbState { path: string; data?: RbListing; loading: boolean; error: string; stale: boolean }
interface RowState { items: MaItem[]; loading: boolean; error: string; done: boolean }

const SORTS = [
  { id: 'name', label: 'A–Z' },
  { id: 'timestamp_added_desc', label: 'Recently added' },
  { id: 'last_played_desc', label: 'Recently played' },
];
/** Radio gets a "Popular" (most played) sort first; get_library has no popularity order, play_count_desc is the closest. */
const RADIO_SORTS = [{ id: 'play_count_desc', label: 'Popular' }, ...SORTS];
/** v0.7 Library filters: an artist scope lists that artist's albums and tracks only. */
const LART_CATS = ['album', 'track'];
/** artist filter: library albums / tracks are read 100 at a time, at most 10 pages (1000) each, and the filter's pool keeps that many */
const LART_PAGE = 100, LART_MAX_PAGES = 10;
const sortsFor = (type: string) => (type === 'radio' ? RADIO_SORTS : type === 'genre' ? SORTS.slice(0, 2) : SORTS);
/** MA genre sort keys (music/genres/library_items) for the card's sorts */
const GENRE_ORDER: Record<string, string> = { name: 'sort_name', timestamp_added_desc: 'timestamp_added_desc' };
/** Search used to find stations when the library has none (Radio Browser stations are not in the MA library until added). */
const RADIO_FALLBACK_QUERY = 'radio';

interface Page { items: MaItem[]; offset: number; done: boolean; loading: boolean; error: string; src?: Src; favs?: MaItem[] }
/** Where the radio grid came from: the MA library, or a Radio Browser search because the library had no stations. */
type Src = 'library' | 'search';

export const libraryItems = (r: any): MaItem[] => {
  const d = unwrap(r);
  const items = Array.isArray(d?.items) ? d.items : Array.isArray(d) ? d : [];
  return items.filter((x: any) => x && x.uri && x.name).map(normItem).filter((x: MaItem) => x.name);
};
export class JbBrowse extends LitElement {
  static properties = {
    hass: { attribute: false }, config: { attribute: false }, active: { type: Boolean }, embedded: { type: Boolean, reflect: true },
    _cat: { state: true }, _fav: { state: true }, _sort: { state: true }, _pages: { state: true }, _avail: { state: true },
    _stack: { state: true }, _home: { state: true }, _menu: { state: true }, _toast: { state: true }, _confirm: { state: true },
    _rmode: { state: true }, _rtrail: { state: true }, _rb: { state: true }, _disc: { state: true }, _ditems: { state: true },
    _lq: { state: true }, _lkb: { state: true }, _kbPopOpen: { state: true }, _lart: { state: true }, _lpool: { state: true },
  };
  hass?: HomeAssistant;
  config!: JukeboxCardConfig;
  active = false;
  /** 0.7.2 combined Library tab: jb-search hosts this list under its search box and category buttons (no own chips,
   *  tiles or filter keyboard; the search box is the filter) */
  embedded = false;
  private _cat = 'playlist';
  private _fav = false;
  private _sort = 'name';
  private _pages: Record<string, Page> = {};
  /** type -> has items (null = probing) */
  private _avail: Record<string, boolean | null> = {};
  /** detail back stack (artist -> album -> ...); empty = the category grid */
  private _stack: DetailEntry[] = [];
  /** v0.7 Library home (library_home): the tile grid is showing (no category open). */
  private _home = true;
  private _gridScroll = 0;
  private _menu: { item: MaItem; type: string; pos: MenuPos; actions: MenuAction[] } | null = null;
  private _toast = '';
  /** Replace queue / Start radio from the long-press menu wait here for Cancel / confirm */
  private _confirm: ConfirmState | null = null;
  private _toastTimer?: number;
  private _probed = false;
  /** the user picked a category (Discover no longer takes over when it becomes available) */
  private _catTouched = false;
  // ---- v0.7 radio "Stations by…" ----
  private _rmode: RMode = 'library';
  /** folders entered inside the current mode (Country › United States) */
  private _rtrail: RbFolder[] = [];
  private _rb: RbState | null = null;
  /** Radio Browser browse root from MA's provider list (e.g. radiobrowser--abcd://); null until the list has loaded */
  private _rbRoot: string | null = null;
  /** the server refused the instance-id path (a guest may only browse `radiobrowser://`): use the plain domain path from now on */
  private _rbPlain = false;
  // ---- v0.7 Discover ----
  private _disc: { rows: DiscoverRow[]; loading: boolean; error: string; key: string } | null = null;
  private _ditems: Record<string, RowState> = {};
  private _dq: DiscoverRow[] = [];
  private _dbusy = 0;
  private _io?: IntersectionObserver;
  // ---- v0.7 Library filters (search_filters) ----
  /** text filter typed on the on-screen keyboard (get_library `search`) */
  private _lq = '';
  /** the filter keyboard is open */
  private _lkb = false;
  private _kbPopOpen = false;
  /** artist scope ("Artist: JJ Grey"): Albums / Tracks show only this artist's library items */
  private _lart: MaItem | null = null;
  private _lpool: { key: string; pool?: ScopePool; error: string } | null = null;
  private lpools = new PoolCache(undefined, undefined, undefined, { albums: LART_MAX_PAGES * LART_PAGE, tracks: LART_MAX_PAGES * LART_PAGE });
  private _lqTimer?: number;
  /** Tap never plays: artists / albums / playlists (and podcasts with the Jukebox Kiosk integration) open their detail, everything else a sheet. */
  private press = new PressController<{ it: MaItem; type: string }>(this, (p, el) => this.tap(p.it, p.type, el), (p, el) => this.openMenu(p.it, p.type, el));

  private _told = '';
  protected updated() {
    if (this._kbPopOpen) syncPopupLayer(this.renderRoot);
    this.observeRows();
    // 0.7.2: the combined tab's buttons follow the current category and which ones this user can read
    if (!this.embedded) return;
    const t = this.libTools();
    const k = `${this._cat}|${this.visibleCats().map((c) => c.type).join(',')}|${t ? `${t.fav}|${t.sort}` : '-'}`;
    if (k !== this._told) { this._told = k; this.dispatchEvent(new CustomEvent('jb-cat', { detail: { cat: this._cat } })); }
  }
  protected shouldUpdate(ch: PropertyValues) { return !(ch.size === 1 && ch.has('hass')); }
  protected willUpdate(ch: PropertyValues) {
    if (ch.has('config')) {
      // Discover appears when the config asks for it and the backend answers; it leaves when either goes away
      if (this.discoverOn() && !this.homeOn() && !this._catTouched && this._cat !== DISCOVER_CAT.type && !this._stack.length) this._cat = DISCOVER_CAT.type;
      if (!this.discoverOn() && this._cat === DISCOVER_CAT.type) { this._cat = this.visibleCats()[0]?.type ?? 'playlist'; if (this._probed) this.ensure(); }
      if (this._cat === DISCOVER_CAT.type && this._disc && this._disc.key !== this.discKey()) this._disc = null;
      if (this._rmode !== 'library' && !this.rmodes().includes(this._rmode)) { this._rmode = 'library'; this._rb = null; }
    }
    if (ch.has('active') && !this.active && this._kbPopOpen) this.closePopupKb();
    if (ch.has('active') || ch.has('config')) notifyKbStateChange(this);
    if ((ch.has('active') || ch.has('hass')) && this.active && this.hass && !this._probed) { this._probed = true; this.probe(); }
    if (ch.has('config') && this._probed && this._avail.genre == null && this.be?.ext?.genres) this.probeGenre();
    if (this.active && this.hass && this._cat === DISCOVER_CAT.type && !this._disc) this.loadDiscover();
  }
  private onKbTargetChange = () => { this.requestUpdate(); };
  private closePopupKb = () => { this._kbPopOpen = false; this.removeAttribute('kb-popup-open'); clearPopupKeyboardClose(this.closePopupKb); };
  private openPopupKb() { this._kbPopOpen = true; this.setAttribute('kb-popup-open', ''); setPopupKeyboardClose(this.closePopupKb); }
  private filterPlaceholder(): string {
    return `Filter ${catOf(this._cat, this.legacyRow()).label.toLowerCase()}…`;
  }
  connectedCallback() {
    super.connectedCallback();
    registerKbTarget({
      id: this,
      onKey: (d) => this.applyFilterKey(d),
      isReady: () => this.cardKb() && this._lkb && this.active,
      getState: () => ({ query: this._lq, placeholder: this.filterPlaceholder(), label: 'Filter this list' }),
      kind: () => 'library' as const,
      cardKb: () => this.cardKb(),
      shown: () => this.active,
      embedded: () => this.embedded,
      escapeBusy: () => !!this._confirm || !!this._menu || this._stack.length > 0 || (!this._home && !this.embedded),
    });
    noteTargetOwner(this, ownerCardOf(this));
    window.addEventListener(KB_TARGET_CHANGE_EVENT, this.onKbTargetChange);
  }
  disconnectedCallback() {
    clearPopupKeyboardClose(this.closePopupKb);
    this._kbPopOpen = false;
    unregisterKbTarget(this);
    window.removeEventListener(KB_TARGET_CHANGE_EVENT, this.onKbTargetChange);
    super.disconnectedCallback(); this._io?.disconnect(); this._io = undefined;
  }
  private get be() { return this.config?._backend; }
  /** Discover: the config lists rows and the backend can read recommendations. */
  discoverOn() { return this.discRows().length > 0 && !!this.be?.ext?.discover; }
  /** Discover rows: the `discover` list, or the defaults when only the Library home's Discover tile asks for it. */
  private discRows() {
    const w = discoverWanted(this.config ?? {});
    return w.length || !this.homeOn() || !configuredTiles(this.config).some((t) => t.id === 'discover') ? w : [...DEFAULT_ROWS];
  }
  /** v0.7 Library home on (default off). */
  homeOn() { return !this.embedded && libraryHomeOn(this.config); }
  /** Library home tiles this user/backend can use (guests lose the ones the probe says they can't read). */
  tiles() { return visibleTiles(this.config, this._avail, this.be?.ext, this.rmodes().length > 0); }
  private openTile(id: TileId) {
    if (id === 'search') {
      this.dispatchEvent(new CustomEvent('jukebox-nav', { detail: { tab: 'search', focus: true }, bubbles: true, composed: true }));
      return;
    }
    // Radio opens on "My stations" (favourites first); everything else on its list
    if (id === 'radio' && this._rmode !== 'library') { this._rmode = 'library'; this._rb = null; this._rtrail = []; }
    this._home = false; this._menu = null; this.setCat(id);
  }
  private homeLabel() { return String(this.config?.library_label ?? '').trim() || 'Library'; }
  /** #51 Esc: the confirm, the options menu, then one step back (detail → list → tiles) */
  escape() {
    if (this._confirm) this._confirm = null;
    else if (this._menu) { this._menu = null; this.press.release(); }
    else if (this._stack.length) void this.back();
    else if (!this._home && !this.embedded) this.goHome();
    else return false;
    return true;
  }
  /** Back to the tile grid (the back button, or tapping the Library tab again). */
  goHome() { this._home = true; this._stack = []; this._menu = null; clearTimeout(this._lqTimer); this._lq = ''; this._lart = null; this._lpool = null; this._lkb = false; }
  /** Radio "Stations by…" modes (config order), [] when off or unsupported. */
  rmodes(): RadioBrowseMode[] { return this.be?.ext?.radioBrowse ? radioModes(this.config ?? {}) : []; }
  private discKey() { return this.discRows().join(','); }

  /** A favourite changed elsewhere in the card (item detail or the station sheet): drop the cached pages of that type so the
   *  grid (Radio: My stations) is fresh when shown; the current category reloads at once (one get_library call). */
  favoritesChanged(type = 'radio') {
    const pages = Object.fromEntries(Object.entries(this._pages).filter(([k]) => !k.startsWith(`${type}|`)));
    if (Object.keys(pages).length === Object.keys(this._pages).length) return;
    this._pages = pages;
    if (this._probed && this._cat === type) this.load();
  }

  private get limit() { return Math.max(1, Math.min(500, this.config.browse_limit ?? 60)); }
  private key(type = this._cat, fav = this._fav, sort = this._sort, q = this.lq()) { return `${type}|${fav ? 1 : 0}|${sort}${q ? `|q=${q}` : ''}`; }
  /** v0.7 Library filters are on (`search_filters`, default on). */
  filtersOn() { return this.config?.search_filters !== false; }
  /** the text filter as sent to get_library (trimmed; '' when filters are off) */
  private lq() { return this.filtersOn() ? this._lq.trim() : ''; }
  private lib(data: Record<string, any>) {
    return maCall(this.hass!, this.config, 'get_library', data);
  }

  /** One cheap get_library per type so empty categories (e.g. Radio with no radio provider) are hidden. Radio also counts a
   *  one-result station search, only to decide whether the chip shows (the grid itself never lists search results). */
  /** 0.7.1 chip row: the separate layout (not embedded in the combined tab) without `library_categories`. */
  legacyRow() { return !this.embedded && !(Array.isArray(this.config?.library_categories) && this.config!.library_categories!.length); }
  private async probe() {
    if (this.legacyRow()) {
      this._avail = Object.fromEntries(LEGACY_CATS.map((c) => [c.type, null]));
      await Promise.all(LEGACY_CATS.map(async (c) => {
        try {
          let n = libraryItems(await this.lib({ media_type: c.type, limit: 1 })).length;
          if (!n && c.type === 'radio') n = (await this.radioSearch(1)).length;
          this._avail = { ...this._avail, [c.type]: n > 0 };
        } catch { this._avail = { ...this._avail, [c.type]: false }; }
      }));
      const lv = this.visibleCats();
      if (!lv.some((c) => c.type === this._cat) && lv.length) this._cat = lv[0].type;
      this.load();
      return;
    }
    // 0.7.2: the configured buttons always show (an empty category says so); only a read this user can't do hides one
    const want = libraryCategories(this.config);
    this._avail = Object.fromEntries(CATS.map((c) => [c.type, want.includes(c.type as any) ? null : false]));
    await Promise.all(CATS.filter((c) => want.includes(c.type as any)).map(async (c) => {
      if (c.type === 'genre') return this.probeGenre();
      try {
        await this.lib({ media_type: c.type, limit: 1 });
        this._avail = { ...this._avail, [c.type]: true };
      } catch { this._avail = { ...this._avail, [c.type]: false }; }
    }));
    const vis = this.visibleCats();
    if (!vis.some((c) => c.type === this._cat) && vis.length) this._cat = vis[0].type;
    this.load();
  }
  /** Genres need the kiosk backend's capabilities, which may arrive after the first probe: unknown (null) until then. */
  private async probeGenre() {
    if (!this.be?.ext?.genres || this.legacyRow() || !libraryCategories(this.config).includes('genre')) return;
    this._avail = { ...this._avail, genre: true };
    try { await this.be.send('music/genres/library_items', { limit: 1, offset: 0, hide_empty: true }); }
    catch { this._avail = { ...this._avail, genre: false }; }
  }
  /** The button row: `library_categories` in order (default Playlists, Artists, Songs, Genres, Radio), minus Genres
   *  without a genre-capable backend and any category this user can't read; Discover first when configured. */
  visibleCats() {
    const radioBrowse = this.rmodes().length > 0;
    if (this.legacyRow()) return [...(this.discoverOn() ? [DISCOVER_CAT] : []), ...LEGACY_CATS.filter((c) => this._avail[c.type] !== false || (c.type === 'radio' && radioBrowse))];
    const cats = libraryCategories(this.config).map((t) => CATS.find((c) => c.type === t)!).filter(Boolean)
      .filter((c) => (c.type === 'genre' ? !!this.be?.ext?.genres && this._avail.genre !== false
        : this._avail[c.type] !== false || (c.type === 'radio' && radioBrowse)));
    return [...(this.discoverOn() ? [DISCOVER_CAT] : []), ...cats];
  }
  /** current category (the combined tab's buttons show it) */
  get cat() { return this._cat; }
  /** The combined tab's category buttons: open that category's list (from a detail page too). */
  selectCat(t: string) {
    if (t === 'radio' && this._rmode !== 'library') { this._rmode = 'library'; this._rb = null; this._rtrail = []; }
    this._menu = null;
    if (this._probed) this.setCat(t); else { this._cat = t; this._stack = []; this._catTouched = true; }
  }
  /** Radio Browser stations via music_assistant.search (used when the library has no radio). */
  private async radioSearch(limit: number): Promise<MaItem[]> {
    const r = unwrap(await maCall(this.hass!, this.config, 'search',
      { name: RADIO_FALLBACK_QUERY, media_type: ['radio'], limit: Math.max(1, Math.min(100, limit)) })) ?? {};
    return (Array.isArray(r.radio) ? r.radio : []).filter((x: any) => x && x.uri && x.name).map(normItem).filter((x: MaItem) => x.name);
  }

  private async load(more = false) {
    if (!this.hass || this._cat === DISCOVER_CAT.type) return;
    const k = this.key(); const type = this._cat, fav = this._fav, sort = this._sort;
    const cur = this._pages[k];
    if (cur && (cur.loading || (!more) || cur.done)) return;
    const offset = cur ? cur.offset : 0;
    this._pages = { ...this._pages, [k]: { items: cur?.items ?? [], offset, done: false, loading: true, error: '' } };
    try {
      const data: Record<string, any> = { media_type: type, limit: this.limit, offset, order_by: sort };
      if (fav) data.favorite = true;
      const q = this.lq();
      if (q) data.search = q;
      let items = type === 'genre' ? await this.genres(data) : libraryItems(await this.lib(data));
      const src: Src = 'library';
      // Radio "My stations" (0.6.1): favourite stations first, then the rest of the library stations (followed stations a
      // provider syncs into the library are not favourites, so they must still show). No keyword-search fallback any more:
      // a Radio Browser search for "radio" filled the grid with unrelated stations. An empty library gets a hint instead.
      let favs = cur?.favs;
      if (type === 'radio' && !offset && !fav && !q) {
        if (!items.length && sort !== 'name') items = libraryItems(await this.lib({ ...data, order_by: 'name' }));
        favs = libraryItems(await this.lib({ media_type: 'radio', favorite: true, limit: this.limit, offset: 0, order_by: sort }));
      }
      const prev = this._pages[k]?.items ?? [];
      const seen = new Set(prev.map((i) => i.uri));
      this._pages = { ...this._pages, [k]: { items: [...prev, ...items.filter((i) => !seen.has(i.uri))], offset: offset + items.length,
        done: items.length < this.limit, loading: false, error: '', src, favs } };
    } catch (err) {
      console.warn('[jukebox-card] get_library failed', err);
      this._pages = { ...this._pages, [k]: { items: cur?.items ?? [], offset, done: true, loading: false, error: 'Library unavailable. Check Music Assistant.' } };
    }
  }
  /** Library genres (MA music/genres/library_items, only genres with music mapped to them). */
  private async genres(d: Record<string, any>): Promise<MaItem[]> {
    const be = this.be;
    if (!be?.ext?.genres) throw new Error('genres need the Jukebox Kiosk integration');
    const args: Record<string, any> = { limit: d.limit, offset: d.offset, order_by: GENRE_ORDER[d.order_by] ?? 'sort_name', hide_empty: true };
    if (d.search) args.search = d.search;
    return libraryItems(await be.send('music/genres/library_items', args)).map((g) => ({ ...g, media_type: 'genre' }));
  }
  private ensure() {
    if (this._lart && this.filtersOn() && LART_CATS.includes(this._cat)) { this.loadLart(); return; }
    if (this._cat === DISCOVER_CAT.type) { if (!this._disc) this.loadDiscover(); return; }
    if (this._cat === 'radio' && this._rmode !== 'library') { if (!this._rb) this.loadRb(); return; }
    if (!this._pages[this.key()]) this.load(true);
  }
  private setCat(t: string) {
    if (this._lart && !LART_CATS.includes(t)) this._lart = null;
    this._cat = t; this._stack = []; this._catTouched = true;
    if (!sortsFor(t).some((s) => s.id === this._sort)) this._sort = 'name';
    if (t === 'radio' && this._sort === 'name' && !this._sortTouched) this._sort = 'play_count_desc';
    this.ensure(); this.renderRoot.querySelector('.scroll')?.scrollTo({ top: 0 });
  }
  private _sortTouched = false;
  /** 0.7.3 combined tab: the Favorites and sort toggles, drawn by jb-search as small corner icons next to the category
   *  buttons (null when the list has none: Discover, radio browse modes, a detail page). */
  libTools(): { fav: boolean | null; sort: string } | null {
    if (this._cat === DISCOVER_CAT.type || (this._cat === 'radio' && this._rmode !== 'library') || this._stack.length) return null;
    return { fav: this._cat === 'genre' ? null : this._fav, sort: (sortsFor(this._cat).find((s) => s.id === this._sort) ?? SORTS[0]).label };
  }
  toggleFavorites() { this.setFav(); }
  private setFav() { this._fav = !this._fav; this._stack = []; this.ensure(); }
  private cycleSort() {
    const L = sortsFor(this._cat); const i = L.findIndex((s) => s.id === this._sort);
    this._sort = L[(i + 1) % L.length].id; this._sortTouched = true; this.ensure();
  }
  private onScroll(e: Event) {
    this.press.scrolled();
    const el = e.target as HTMLElement;
    if (this._cat === DISCOVER_CAT.type) { this.queueNearbyRows(true); return; }
    if (!this._stack.length && !this._lart && el.scrollTop + el.clientHeight > el.scrollHeight - 400) this.load(true);
  }

  // ---------- v0.7 radio "Stations by…" ----------
  private rbBase() { return this._rmode === 'library' ? '' : modePath(this._rmode, this._rbRoot ?? RB_ROOT); }
  private rbPath() { return this._rtrail.length ? this._rtrail[this._rtrail.length - 1].path : this.rbBase(); }
  /** The Radio Browser root: built from the instance_id in the provider list the card already loads (kiosk search_providers).
   *  No list or no Radio Browser instance: the plain `radiobrowser://` (the error text then stays as it was). A failed list load is retried next time. */
  private async resolveRbRoot(): Promise<string> {
    if (this._rbRoot) return this._rbRoot;
    const be = this.be;
    let root = RB_ROOT, known = true;
    if (be?.ext?.searchProviders && be.searchProviders) {
      try { root = rbRoot(parseSearchProviders(await be.searchProviders())); }
      catch (e) { console.warn('[jukebox-card] radio provider lookup failed', e); known = false; }
    }
    if (known) this._rbRoot = root;
    return root;
  }
  /** music/browse with the instance-id root; if the server refuses it, once more with `radiobrowser://` (what the card always sent before) */
  private rbSend = async (cmd: string, data: Record<string, unknown>): Promise<any> => {
    const be = this.be!, root = this._rbRoot, path = String(data.path ?? '');
    if (cmd !== 'music/browse' || !root || root === RB_ROOT || !path.startsWith(root)) return be.send(cmd, data);
    const plain = { ...data, path: RB_ROOT + path.slice(root.length) };
    if (this._rbPlain) return be.send(cmd, plain);
    try { return await be.send(cmd, data); }
    catch (e) {
      const r = await be.send(cmd, plain).catch(() => { throw e; });
      this._rbPlain = true;
      return r;
    }
  };
  setRMode(m: RMode) {
    this._rmode = m; this._stack = []; this._menu = null; this._rb = null; this._rtrail = [];
    this.renderRoot.querySelector('.scroll')?.scrollTo({ top: 0 });
    if (m === 'library') { this.ensure(); return; }
    void this.startRb(m);
  }
  private async startRb(m: RMode) {
    const root = await this.resolveRbRoot();
    if (this._rmode !== m || this._rtrail.length) return;
    if (m === 'country') {
      const cc = defaultCountry(this.config, this.hass);
      if (cc) this._rtrail = [{ name: countryName(cc, this.hass?.language || 'en'), path: countryPath(cc, root) }];
    }
    this.loadRb();
  }
  private openFolder(f: RbFolder) { this._rtrail = [...this._rtrail, f]; this._rb = null; this.loadRb(); this.renderRoot.querySelector('.scroll')?.scrollTo({ top: 0 }); }
  private rbUp() { this._rtrail = this._rtrail.slice(0, -1); this._rb = null; this.loadRb(); }
  async loadRb() {
    const be = this.be;
    if (!be) return;
    if (!this._rtrail.length) await this.resolveRbRoot();
    const path = this.rbPath();
    if (!path || this._rmode === 'library') return;
    this._rb = { path, loading: true, error: '', stale: false };
    try {
      const r = await rbList(this.rbSend, path);
      if (this._rb?.path !== path) return;
      this._rb = { path, data: r.data, loading: false, error: '', stale: r.stale };
      if (r.stale) this.toast("Couldn't refresh the stations, showing a saved list.");
    } catch (err) {
      console.warn('[jukebox-card] radio browse failed', err);
      if (this._rb?.path === path) this._rb = { path, loading: false, error: "Couldn't load stations. Check Music Assistant's Radio Browser provider.", stale: false };
    }
  }
  private rbTitle(): string {
    const last = this._rtrail[this._rtrail.length - 1];
    switch (this._rmode) {
      case 'popular': return 'Popular stations';
      case 'country': return last ? `Stations in ${last.name}` : 'Choose a country';
      case 'language': return last ? `${last.name} stations` : 'Choose a language';
      case 'tag': return last ? `Stations tagged “${last.name}”` : 'Choose a tag';
      default: return '';
    }
  }
  private renderRb() {
    const rb = this._rb, d = rb?.data, trail = this._rtrail;
    const head = html`<div class="rbh">
      ${trail.length && (this._rmode !== 'country' || trail.length > 1)
        ? html`<button class="fc tog up" data-action="rb-up" tabindex="-1" @pointerdown=${noFocus} @click=${() => this.rbUp()}>${icon('back', 'i xs')}Back</button>` : nothing}
      <b class="rbt">${this.rbTitle()}</b>
      ${this._rmode === 'country' && trail.length === 1
        ? html`<button class="fc tog" data-action="rb-change" tabindex="-1" @pointerdown=${noFocus} @click=${() => this.rbUp()}>${icon('globe', 'i xs')}Change</button>` : nothing}
    </div>`;
    if (!rb || (rb.loading && !d)) return html`${head}<div class="empty"><span>Loading stations…</span></div>`;
    if (rb.error && !d) return html`${head}<div class="empty rberr"><b>Radio Browser unavailable</b><span>${rb.error}</span>
      <button class="fc tog" data-action="rb-retry" tabindex="-1" @pointerdown=${noFocus} @click=${() => this.loadRb()}>Retry</button></div>`;
    const tags = this._rmode === 'tag' && !trail.length;
    return html`${head}
      ${d!.folders.length ? (tags
        ? html`<div class="tagc">${d!.folders.map((f) => html`<button class="fc" data-path=${f.path} tabindex="-1" @pointerdown=${noFocus}
            @click=${() => this.openFolder(f)}>${f.name}</button>`)}</div>`
        : html`<div class="list folders">${d!.folders.map((f) => html`<div class="row fold" role="button" data-path=${f.path}
            @click=${() => this.openFolder(f)}>${f.image ? artTpl({ name: f.name, image: f.image, uri: f.path }, 'th') : html`<span class="ar th gl">${icon('globe')}</span>`}
            <div class="rt"><b>${f.name}</b></div><span class="du"></span><span class="mo">${icon('open')}</span></div>`)}</div>`) : nothing}
      ${d!.stations.length ? this.libItems(d!.stations, 'radio', 'radiobrowser') : nothing}
      ${!d!.folders.length && !d!.stations.length ? html`<div class="empty"><b>No stations here</b><span>Try another ${this._rmode === 'popular' ? 'list' : this._rmode}.</span></div>` : nothing}`;
  }

  // ---------- v0.7 Discover ----------
  async loadDiscover() {
    const be = this.be, key = this.discKey();
    if (!be || !this.discoverOn()) return;
    this._disc = { rows: [], loading: true, error: '', key };
    this._ditems = {}; this._dq = [];
    try {
      let all = memGet<DiscoverRow[]>('rows', ROWS_TTL_MS);
      if (!all) { all = parseRows(await be.send('music/recommendations', {})); memPut('rows', all); }
      if (this._disc?.key !== key) return;
      this._disc = { rows: pickRows(all, this.discRows()), loading: false, error: '', key };
    } catch (err) {
      console.warn('[jukebox-card] recommendations failed', err);
      if (this._disc?.key === key) this._disc = { rows: [], loading: false, error: "Couldn't load Discover. Check Music Assistant.", key };
    }
  }
  /** Lazy rows: load a row when it comes within 300 px of the viewport (all at once without IntersectionObserver). */
  private observeRows() {
    if (this._cat !== DISCOVER_CAT.type || this._stack.length || !this._disc?.rows.length) { this._io?.disconnect(); return; }
    const els = [...this.renderRoot.querySelectorAll<HTMLElement>('.drow[data-key]')].filter((el) => !this._ditems[el.dataset.key!]);
    if (!els.length) return;
    if (typeof IntersectionObserver === 'undefined') { els.forEach((el) => this.queueRow(el.dataset.key!)); return; }
    const root = this.renderRoot.querySelector('.scroll') as HTMLElement | null;
    if (!this._io || (this._io.root !== root)) {
      this._io?.disconnect();
      this._io = new IntersectionObserver((ents) => ents.forEach((en) => {
        if (en.isIntersecting) { this._io?.unobserve(en.target); this.queueRow((en.target as HTMLElement).dataset.key!); }
      }), { root, rootMargin: '300px 0px' });
    }
    els.forEach((el) => this._io!.observe(el));
    this.queueNearbyRows();
  }
  /** Load a Discover row within 300 px of the scrollport. On scroll, also load the next rows when the list is at the bottom — tall Rows/Tiles lists can hide later `.drow`s from IntersectionObserver (`content-visibility` in a flex `.scroll`). */
  private queueNearbyRows(fromScroll = false) {
    if (this._cat !== DISCOVER_CAT.type || this._stack.length || !this._disc?.rows.length) return;
    const root = this.renderRoot.querySelector('.scroll') as HTMLElement | null;
    const els = [...this.renderRoot.querySelectorAll<HTMLElement>('.drow[data-key]')].filter((el) => !this._ditems[el.dataset.key!]);
    if (!els.length) return;
    if (!root) { els.forEach((el) => this.queueRow(el.dataset.key!)); return; }
    const rr = root.getBoundingClientRect();
    const atBottom = fromScroll && root.scrollTop + root.clientHeight > root.scrollHeight - 400;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (atBottom || (r.top < rr.bottom + 300 && r.bottom > rr.top - 300)) this.queueRow(el.dataset.key!);
    }
  }
  private queueRow(key: string) {
    const row = this._disc?.rows.find((r) => r.key === key);
    if (!row || this._ditems[key]) return;
    this._ditems = { ...this._ditems, [key]: { items: [], loading: true, error: '', done: false } };
    this._dq.push(row); this.pump();
  }
  private pump() {
    while (this._dbusy < DISCOVER_CONCURRENCY && this._dq.length) {
      const row = this._dq.shift()!; this._dbusy++;
      this.loadRow(row).finally(() => { this._dbusy--; this.pump(); });
    }
  }
  private async loadRow(row: DiscoverRow) {
    const be = this.be; if (!be) return;
    const ck = `items:${row.key}`;
    try {
      let items = memGet<MaItem[]>(ck, ITEMS_TTL_MS);
      if (!items) { items = parseItems(await be.send('music/recommendations/items', { provider: row.provider, item_id: row.id })); memPut(ck, items); }
      this._ditems = { ...this._ditems, [row.key]: { items, loading: false, error: '', done: true } };
    } catch (err) {
      console.warn('[jukebox-card] recommendation row failed', row.key, err);
      this._ditems = { ...this._ditems, [row.key]: { items: [], loading: false, error: "Couldn't load this row.", done: true } };
    }
  }
  private retryRow(key: string) { const { [key]: _drop, ...rest } = this._ditems; this._ditems = rest; this.queueRow(key); }
  private renderDiscover() {
    const d = this._disc;
    if (!d || d.loading) return html`<div class="empty"><span>Loading Discover…</span></div>`;
    if (d.error) return html`<div class="empty"><b>Discover unavailable</b><span>${d.error}</span>
      <button class="fc tog" data-action="disc-retry" tabindex="-1" @pointerdown=${noFocus} @click=${() => { memClear(); this.loadDiscover(); }}>Retry</button></div>`;
    const rows = d.rows.filter((r) => { const st = this._ditems[r.key]; return !(st?.done && !st.error && !st.items.length); });
    if (!rows.length) return html`<div class="empty"><b>Nothing to discover yet</b><span>Play some music, or browse the library.</span></div>`;
    const resume = !!this.be?.ext?.resume;
    return html`<div class="disc">${rows.map((r) => {
      const st = this._ditems[r.key];
      return html`<section class="drow" data-key=${r.key} data-row=${r.id} ?data-loaded=${!!st?.done}>
        <h3 class="eyebrow">${r.name}</h3>
        ${st?.error ? html`<div class="note rowerr">${st.error} <button class="fc tog" data-action="row-retry" tabindex="-1" @pointerdown=${noFocus}
            @click=${() => this.retryRow(r.key)}>Retry</button></div>`
          : st?.done ? (libraryViewFor(this.config, 'discover') === 'tiles'
              ? html`<div class="grid lib disc-grid" data-layout="tiles" style=${tilesAcrossStyle(this.config)}>${st.items.map((it) => this.tile(it, it.media_type || 'track', resume))}</div>`
              : html`<div class="list lib" data-layout="rows">${st.items.map((it) => this.itemRow(it, it.media_type || 'track', resume))}</div>`)
          : libraryViewFor(this.config, 'discover') === 'tiles'
            ? html`<div class="grid lib disc-grid" data-layout="tiles" aria-hidden="true" style=${tilesAcrossStyle(this.config)}>${[0, 1, 2, 3, 4, 5].map(() => html`<div class="tile"><span class="ar big"></span><b>&nbsp;</b></div>`)}</div>`
            : html`<div class="list lib" data-layout="rows" aria-hidden="true">${[0, 1, 2, 3, 4, 5].map(() => html`<div class="row"><span class="ar"></span><b>&nbsp;</b></div>`)}</div>`}
      </section>`;
    })}</div>`;
  }

  private toast(t: string) { this._toast = t; window.clearTimeout(this._toastTimer); this._toastTimer = window.setTimeout(() => (this._toast = ''), 2400); }
  async play(it: MaItem, type: string, enqueue: Enqueue | 'remove' = 'play', radio = false) {
    if (!this.hass) return;
    this._menu = null; this.press.release();
    if ((enqueue as string) === 'remove') { await this.removeRow(it, type); return; }
    if (type === 'radio' || isRadio(it)) enqueue = 'replace';
    try {
      const r = await playMedia(this.hass, this.config, it, type, enqueue as Enqueue, radio);
      if (!r) return;
      this.toast(playMessage(this.hass, this.config, it, enqueue as Enqueue, radio));
      fire(this, 'jukebox-played', { item: it, ...r });
    } catch (err) { this.toast(`Couldn't play ${it.name}`); console.warn('[jukebox-card] play_media failed', err); }
  }
  private async removeRow(it: MaItem, type: string) {
    this._menu = null;
    try {
      await removeFromQueue(this, it, type);
      this.toast(`Removed ${it.name} from the queue`);
    } catch (e) {
      this.toast(e instanceof Error ? e.message : `Couldn't remove ${it.name} from the queue`);
    }
  }
  private root() { return this.renderRoot.querySelector('.bx') as HTMLElement; }
  private tap(it: MaItem, type: string, el: HTMLElement) {
    if (drillable(type, this.config)) { this.press.release(); this.openDetail(it, type); return; }
    // a station (My stations, Favorites, the Favorites chip) opens the same library item pop-up as a hold on it, with Play on (SOW 30 Nov 2026);
    // its Open choice still opens the station sheet. A tap never plays (0.6.3); swallowNextClick: the pop-up opens under the finger
    if (type === 'radio') { swallowNextClick(); this.openMenu(it, type, el); return; }
    // 0.7.13 (issue #78): a tap on a Library Songs row opens the same pop-up (jb-hold-sheet) as a hold on it, not the old small menu
    // swallowNextClick: the pop-up opens under the finger, so the tap's own click must not land on one of its choices (a hold does the same)
    if (type === 'track' && !isRadio(it)) { swallowNextClick(); this.openMenu(it, type, el); return; }
    const actions = tapActions((enq) => this.play(it, playType(it, type), enq), type === 'radio');
    this._menu = { item: it, type, pos: menuPos(this.root(), el, actions.length), actions };
  }
  private openMenu(it: MaItem, type: string, el: HTMLElement) {
    const station = type === 'radio' || isRadio(it);
    const ask = (kind: 'replace' | 'radio') => { this._menu = null; this.press.release(); this._confirm = { kind, item: it, run: () => this.play(it, playType(it, type), 'replace', kind === 'radio') }; };
    const actions = mediaActions((enq) => this.play(it, playType(it, type), enq), drillable(type, this.config) ? () => this.openDetail(it, type)
      : station ? () => { this._menu = null; this.press.release(); fire(this, 'jukebox-station', { item: it }); } : undefined, ask, canRadio(type, it), station, hideStartRadio(type, it));
    // 0.7.10: the large centered sheet at card level (jb-hold-sheet), not the small anchored menu
    this.press.held = it.uri; this.requestUpdate(); void el;
    const info = !station && INFO_TYPES.includes(it.media_type ?? type) ? songInfo(it, this.hass) : undefined; // 0.7.12: More Info on songs, episodes, audiobooks
    fire(this, 'jukebox-sheet', { item: it, sub: this.sub(it, type) || providerLabel(it.uri), actions, info, close: () => this.press.release(), playOn: true });
  }

  // ---------- v0.7 Library filters ----------
  /** Text filter: the scoped grid filters at once; get_library (`search`) is asked after a short pause in typing. */
  /** 0.7.2 combined tab: back to the category list (tapping the Library tab again). */
  toList() { this._stack = []; this._menu = null; }
  setFilterText(v: string) {
    this._lq = v.slice(0, 60); this._stack = []; this._menu = null;
    clearTimeout(this._lqTimer);
    notifyKbStateChange(this);
    if (this._lart) return;
    this._lqTimer = window.setTimeout(() => { this.ensure(); this.renderRoot.querySelector('.scroll')?.scrollTo({ top: 0 }); }, 250);
  }
  private applyFilterKey(d: KeyDetail) {
    if (d.type === 'char') this.setFilterText(this._lq + d.value);
    else if (d.type === 'backspace') this.setFilterText(this._lq.slice(0, -1));
    else if (d.type === 'clear') this.setFilterText('');
    else if (d.type === 'hide') {
      if (this.popupKb()) this.closePopupKb();
      else this._lkb = false;
    }
  }
  private onFilterKey = (e: CustomEvent<KeyDetail>) => { e.stopPropagation(); this.applyFilterKey(e.detail); };
  /** `keyboard: system`: no built-in keyboard anywhere; the Library filter box is a real text field typed into with the device's own keyboard */
  private sysKb() { return this.config?.keyboard === 'system'; }
  private cardKb() { return this.config?.keyboard === 'card'; }
  private popupKb() { return !this.sysKb() && !this.cardKb() && this.config?.keyboard_display === 'popup'; }
  private noInlineKb() { return this.sysKb() || this.cardKb() || this.popupKb(); }
  private onSysInput = (e: Event) => {
    const el = e.target as HTMLInputElement;
    this.setFilterText(el.value);
    // setFilterText caps the length: keep the field showing exactly the filter text
    if (el.value !== this._lq) el.value = this._lq;
  };
  private onSysKey = (e: KeyboardEvent) => {
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    // Escape: keep the browser from clearing the field itself; the card's Escape handling does what Escape does on this tab
    if (e.key === 'Escape' || e.key === 'Enter') e.preventDefault();
  };
  private toggleFilter() { this._lkb = !this._lkb; if (!this._lkb) this.closePopupKb(); this._stack = []; this._menu = null; notifyKbStateChange(this); if (this.cardKb()) { if (this._lkb) activateKbTarget(this); else deactivateKbTarget(this); } }
  /** Artist scope from an artist page ("Filter by JJ Grey"): the grid switches to that artist's albums (tracks stay tracks). */
  setArtistFilter(a: MaItem | null, seed?: ScopePool) {
    this._menu = null; this._stack = [];
    if (!a) { this._lart = null; this._lpool = null; this.ensure(); return; }
    if (seed && (seed.albums.length || seed.tracks.length) && !this.lpools.has(a.uri)) this.lpools.put(a.uri, seed);
    this._lart = a; this._lpool = null; this._home = false;
    if (!LART_CATS.includes(this._cat)) this._cat = 'album';
    if (!sortsFor(this._cat).some((s) => s.id === this._sort)) this._sort = 'name';
    this.ensure();
    this.renderRoot.querySelector('.scroll')?.scrollTo({ top: 0 });
  }
  /** Clear filters: artist scope and text filter go, the keyboard closes. */
  clearFilters() {
    clearTimeout(this._lqTimer);
    this._lq = ''; this._lart = null; this._lpool = null; this._lkb = false; this._stack = []; this._menu = null;
    this.ensure();
  }
  /** Q60: idle reset: clear the Library filters (text and artist), only when one is set (browsing stays put otherwise) */
  idleReset(): boolean {
    if (!this._lq && !this._lart) return false;
    this.clearFilters();
    return true;
  }
  /** The artist's library albums + tracks: the artist page (tracks, albums) plus get_library by name, cached per artist. */
  private loadLart() {
    const a = this._lart; if (!a || !this.hass) return;
    if (this._lpool?.key === a.uri) return;
    this._lpool = { key: a.uri, error: '' };
    const hass = this.hass, cfg = this.config;
    // every page (100 at a time, up to LART_MAX_PAGES), not just the first 100
    const lib = (type: string) => pageAll((offset, limit) => this.lib({ media_type: type, search: a.name, limit, offset, order_by: 'name' }).then(libraryItems), LART_PAGE, LART_MAX_PAGES);
    this.lpools.get(a.uri, () => Promise.all([
      loadDetail(hass, cfg, a, 'artist'), lib('album'), lib('track'),
    ]).then(([d, al, tr]) => {
      if (d.error && !d.tracks.length && !d.albums.length && !al.length && !tr.length) throw new Error(d.error);
      return { albums: [...al, ...d.albums], tracks: [...tr, ...d.tracks] };
    })).then((pool) => { if (this._lart?.uri === a.uri) this._lpool = { key: a.uri, pool, error: '' }; })
      .catch((err) => {
        console.warn('[jukebox-card] library filter failed', err);
        if (this._lart?.uri === a.uri) this._lpool = { key: a.uri, error: `Couldn't load ${a.name}. Check Music Assistant.` };
      });
  }
  private scopeLabel = (it: MaItem, type: string) => (this.filtersOn() && type === 'artist' && this._lart?.uri !== it.uri ? `Filter by ${it.name}` : '');
  /** 0.8.2 (#91): on the filtered artist's own page the same button reads "Clear filter by <artist>" */
  private scopeClear = (it: MaItem, type: string) => (this.filtersOn() && type === 'artist' && this._lart?.uri === it.uri ? `Clear filter by ${it.name}` : '');
  private clearBtn() {
    return html`<button class="fc clr" data-action="clear-filters" tabindex="-1" @pointerdown=${noFocus} @click=${() => this.clearFilters()}>Clear filters</button>`;
  }
  private filterTpl() {
    const a = this._lart, q = this._lq.trim();
    if (!this.filtersOn() || (!a && !q)) return nothing;
    // while typing, the filter box already shows (and clears) the text: the phone hides the text chip (and the row if that's all)
    return html`<div class="scope ${this._lkb ? 'typing' : ''} ${a ? '' : 'textonly'}" role="group" aria-label="Library filters">
      ${a ? html`<button class="sc" data-scope="artist" tabindex="-1" aria-label=${`Remove filter Artist: ${a.name}`} @pointerdown=${noFocus}
        @click=${() => this.setArtistFilter(null)}><span class="scl">Artist:</span><b>${a.name}</b>${icon('close', 'i scx')}</button>` : nothing}
      ${q ? html`<button class="sc" data-scope="text" tabindex="-1" aria-label=${`Remove filter “${q}”`} @pointerdown=${noFocus}
        @click=${() => { this.setFilterText(''); }}><span class="scl">Filter:</span><b>“${q}”</b>${icon('close', 'i scx')}</button>` : nothing}
      ${this.clearBtn()}
    </div>`;
  }
  private filterBox() {
    if (!this._lkb || !this.filtersOn()) return nothing;
    // KD-13: the Keyboard card's search box is the only search box
    if (hideOwnSearchBox(this)) return nothing;
    const what = catOf(this._cat, this.legacyRow()).label.toLowerCase();
    const ph = this._lart ? `Filter ${this._lart.name} ${what}…` : `Filter ${what}…`;
    if (this.sysKb()) return html`<div class="lfq" data-act="filter-box">${icon('search', 'i xs')}
      <input class="lfv qs" type="search" aria-label="Filter this list" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"
        maxlength="60" .value=${this._lq} placeholder=${ph} data-query=${this._lq} @input=${this.onSysInput} @keydown=${this.onSysKey} />
      ${this._lq ? html`<button class="lfx" tabindex="-1" aria-label="Clear filter text" @pointerdown=${noFocus} @click=${() => this.setFilterText('')}>
        ${icon('close', 'i xs')}</button>` : nothing}
    </div>`;
    return html`<div class="lfq ${this.cardKb() && isActiveKbTarget(this) ? 'kb-targeted' : ''}" data-act="filter-box" @pointerdown=${this.cardKb() ? (e: PointerEvent) => { e.preventDefault(); activateKbTarget(this); } : this.popupKb() ? (e: PointerEvent) => { e.preventDefault(); this.openPopupKb(); } : nothing} @click=${this.cardKb() ? () => activateKbTarget(this) : this.popupKb() ? () => this.openPopupKb() : nothing}>${icon('search', 'i xs')}
      <span class="lfv ${this._lq ? '' : 'ph'}">${this._lq || ph}</span><i class="caret"></i>
      ${this._lq ? html`<button class="lfx" tabindex="-1" aria-label="Clear filter text" @pointerdown=${(e: PointerEvent) => { e.preventDefault(); e.stopPropagation(); }} @click=${(e: MouseEvent) => { e.stopPropagation(); this.setFilterText(''); }}>${icon('close', 'i xs')}</button>` : nothing}
    </div>`;
  }
  /** The artist-scoped grid (Albums / Tracks of one artist, library only, text filter applied locally). */
  private renderLart() {
    const a = this._lart!; const st = this._lpool;
    const what = catOf(this._cat, this.legacyRow()).label.toLowerCase();
    if (st?.error) return html`<div class="empty scoped"><b>Couldn't load ${a.name}</b><span>${st.error}</span>${this.clearBtn()}</div>`;
    if (!st?.pool) return html`<div class="empty"><span>Loading ${a.name}…</span></div>`;
    const items = libraryFiltered(this._cat === 'album' ? st.pool.albums : st.pool.tracks,
      { artist: a, q: this.lq(), fav: this._fav, sort: this._sort, type: this._cat });
    if (!items.length) return html`<div class="empty scoped" data-empty="filters"><b>No ${this.lq() ? 'matches' : `${this._fav ? 'favorite ' : ''}${what}`} in ${a.name}</b>
      <span>${this.lq() ? html`for “${this.lq()}” in your library ${what}` : `Nothing by ${a.name} in your library ${what}.`}</span>${this.clearBtn()}</div>`;
    return this._cat === 'track'
      ? html`<div class="list" data-scope="artist">${items.map((it) => this.row(it))}</div>`
      : html`<div class="grid album" data-src="library" data-scope="artist">${items.map((it) => this.tile(it, 'album'))}</div>`;
  }

  // ---------- drill-down (back stack) ----------
  /** Open a detail view on top of the current one (from the grid it starts the stack). Never plays. */
  openDetail(it: MaItem, type: string) {
    if (type === 'genre') return; // 0.7.11: the genre page is gone (an old separate-layout Genres list row opens nothing)
    this._menu = null; this.press.release();
    if (!this._stack.length) this._gridScroll = (this.renderRoot.querySelector('.scroll') as HTMLElement | null)?.scrollTop ?? 0;
    this._stack = [...this._stack, { item: it, type }];
  }
  /** Back: the previous detail (its scroll position restored by jb-detail) or the grid at its old scroll position. */
  async back() {
    this._menu = null;
    this._stack = this._stack.slice(0, -1);
    if (!this._stack.length) {
      await this.updateComplete;
      const el = this.renderRoot.querySelector('.scroll') as HTMLElement | null;
      if (el) el.scrollTop = this._gridScroll;
    }
  }
  get detail(): JbDetail | null { return this.renderRoot.querySelector('jb-detail') as JbDetail | null; }
  private onNav(e: CustomEvent) {
    e.stopPropagation();
    if (e.detail.op === 'back') this.back();
    else if (e.detail.op === 'scope') {
      const d = e.detail.data;
      // 0.7.2 combined tab: "Filter by" becomes the search box's artist chip (one filter, one Clear filters)
      if (this.embedded) {
        this._stack = []; this._menu = null;
        this.dispatchEvent(new CustomEvent('jb-lib-scope', { detail: { item: e.detail.item, type: e.detail.type, data: d && !d.loading ? d : undefined } }));
        return;
      }
      this.setArtistFilter(e.detail.item, d && !d.loading ? { albums: d.albums ?? [], tracks: d.tracks ?? [] } : undefined);
    } else if (e.detail.op === 'unscope') {
      // 0.8.2 (#91): clear only the artist filter; the artist page stays open, any typed filter text stays
      const st = this._stack; this.setArtistFilter(null); this._stack = st;
    } else this.openDetail(e.detail.item, e.detail.type);
  }

  // ---------- render ----------
  private sub(it: MaItem, type: string) {
    if (type === 'track' || type === 'album') return [artistNames(it), type === 'track' ? it.album?.name : ''].filter(Boolean).join(' · ');
    if (type === 'playlist') return it.owner ?? '';
    return artistNames(it);
  }
  /** The top level of a Library section, as `library_views.<section>` (else `library_view`) says: rows or an exact-column tile grid. */
  private libItems(items: MaItem[], type: string, src: string) {
    if (libraryViewFor(this.config, type) === 'tiles') {
      return html`<div class="grid lib ${type}" data-layout="tiles" data-src=${src} style=${tilesAcrossStyle(this.config)}>${items.map((it) => this.tile(it, type, false, true))}</div>`;
    }
    return html`<div class="list lib ${type === 'genre' ? 'genres' : type}" data-layout="rows" data-src=${src}>${items.map((it) => (type === 'track' ? this.row(it)
      : type === 'genre' ? this.genreRow(it) : this.itemRow(it, type)))}</div>`;
  }
  /** 0.7.20: a Library row for playlists, artists, albums, stations, podcasts and audiobooks: the same small cover as the track rows (no circle),
   *  title, sub line, source badge, and an arrow when a tap opens a page. No action buttons (the tiles had none). Tap and hold are the tile's.
   *  The favourite heart lives on the item detail screen (or the station sheet), not on these top-level rows. */
  private itemRow(it: MaItem, type: string, resume = false) {
    const p = this.press.handlers(it.uri, { it, type });
    const sub = this.sub(it, type);
    const rf = resume ? resumeFraction(it) : 0;
    return html`<div class="row ir ${this.press.held === it.uri ? 'held' : ''}" data-uri=${it.uri} data-type=${type}
        @pointerdown=${p.down} @pointermove=${p.move} @pointerup=${p.up} @pointercancel=${p.cancel} @pointerleave=${p.cancel}
        @contextmenu=${(e: Event) => e.preventDefault()}>
      ${rf ? html`<div class="tw">${artTpl(it, 'th')}<span class="rp" role="progressbar" aria-label="Listened" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(rf * 100)}><i style="width:${(rf * 100).toFixed(1)}%"></i></span></div>` : artTpl(it, 'th')}
      <div class="rt"><b>${it.name}</b>${sub ? html`<small>${sub}</small>` : nothing}</div>
      ${provTpl(it.uri, it.provider, it.media_type ?? type)}
      ${drillable(type, this.config) ? html`<span class="mo go" aria-hidden="true">${icon('open')}</span>` : nothing}
    </div>`;
  }
  /** A genre tile (0.7.20, tiles layout): the glyph cover like the genre row's; a tap opens nothing, as on the row. */
  private genreTile(it: MaItem) {
    // filters off (search_filters: false): a genre filters nothing, so the tile is plain text (no Filter pill, no button role or label)
    if (!this.filtersOn()) return html`<div class="tile gen off" data-uri=${it.uri} data-type="genre">
      <div class="tw"><span class="ar big gl" aria-hidden="true">${icon('genre')}</span></div>
      <b>${it.name}</b><small>Genre</small>
    </div>`;
    return html`<div class="tile gen" role="button" data-uri=${it.uri} data-type="genre" aria-label=${`Filter by genre ${it.name}`} @click=${() => this.genreTap(it)}>
      <div class="tw"><span class="ar big gl" aria-hidden="true">${icon('genre')}</span><span class="gf" aria-hidden="true">Filter</span></div>
      <b>${it.name}</b><small>Genre</small>
    </div>`;
  }
  private tile(it: MaItem, type: string, resume = false, lib = false) {
    if (type === 'genre') return this.genreTile(it);
    const p = this.press.handlers(it.uri, { it, type });
    const circ = type === 'artist' && !lib; // 0.7.20: no circles in the Library's top level; Discover rows keep theirs
    const rf = resume ? resumeFraction(it) : 0;
    return html`<div class="tile ${circ ? 'artist' : ''} ${this.press.held === it.uri ? 'held' : ''} ${this.press.pressing === it.uri ? 'hp' : ''}" data-uri=${it.uri} data-type=${type}
        @pointerdown=${p.down} @pointermove=${p.move} @pointerup=${p.up} @pointercancel=${p.cancel} @pointerleave=${p.cancel}
        @contextmenu=${(e: Event) => e.preventDefault()}>
      <div class="tw">${artTpl(it, circ ? 'big circ' : 'big')}${provTpl(it.uri, it.provider, it.media_type ?? type)}
        ${rf ? html`<span class="rp" role="progressbar" aria-label="Listened" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(rf * 100)}><i style="width:${(rf * 100).toFixed(1)}%"></i></span>` : nothing}</div>
      <b>${it.name}</b>${this.sub(it, type) ? html`<small>${this.sub(it, type)}</small>` : nothing}
    </div>`;
  }
  /** A Library track row (the top-level Tracks list, or tracks shown under an artist filter). The favourite heart lives on
   *  the item detail screen, not on these top-level rows. */
  private row(it: MaItem, n?: number) {
    const p = this.press.handlers(it.uri, { it, type: 'track' });
    return html`<div class="row ${this.press.held === it.uri ? 'held' : ''}" data-uri=${it.uri} data-type="track"
        @pointerdown=${p.down} @pointermove=${p.move} @pointerup=${p.up} @pointercancel=${p.cancel} @pointerleave=${p.cancel}
        @contextmenu=${(e: Event) => e.preventDefault()}>
      ${n !== undefined ? html`<span class="n">${n}</span>` : artTpl(it, 'th')}
      <div class="rt"><b>${it.name}${it.version ? html` <i class="ver">${it.version}</i>` : nothing}</b><small>${this.sub(it, 'track')}</small></div>
      ${provTpl(it.uri, it.provider)}<span class="du">${fmtDur(it.duration)}</span>
    </div>`;
  }

  /** #46: tapping a genre filters the results by it (MA's genre filter). Embedded in the combined Library tab the search
   *  view above applies it; the separate Library tab hands it to the Search tab. No genre page opens. */
  private genreTap(it: MaItem) {
    if (this.embedded) this.dispatchEvent(new CustomEvent('jb-lib-scope', { detail: { item: it, type: 'genre' } }));
    else this.dispatchEvent(new CustomEvent('jukebox-nav', { detail: { tab: 'search', genre: it }, bubbles: true, composed: true }));
  }
  /** A genre row (separate layout's Genres list): a tap filters by that genre (#46). */
  private genreRow(it: MaItem) {
    // filters off (search_filters: false): a plain row, as on the tile above
    if (!this.filtersOn()) return html`<div class="row gen off" data-uri=${it.uri} data-type="genre">
      <span class="ar th gl" aria-hidden="true">${icon('genre')}</span>
      <div class="rt"><b>${it.name}</b><small>Genre</small></div>
    </div>`;
    return html`<div class="row gen" role="button" data-uri=${it.uri} data-type="genre" aria-label=${`Filter by genre ${it.name}`}
        @click=${() => this.genreTap(it)}>
      <span class="ar th gl" aria-hidden="true">${icon('genre')}</span>
      <div class="rt"><b>${it.name}</b><small>Genre</small></div><span class="du"></span><span class="gf" aria-hidden="true">Filter</span>
    </div>`;
  }
  /** Radio "My stations": Favorites, then "More stations" (library stations that are not favourites); a hint when both are empty. */
  private renderStations(pg: Page) {
    const favs = pg.favs ?? [];
    const fu = new Set(favs.map((i) => i.uri));
    // v0.7 `radio_favorites_only`: My stations lists favourites only (provider-synced, non-favourite stations stay hidden)
    const only = !!this.config?.radio_favorites_only;
    const rest = only ? [] : pg.items.filter((i) => !fu.has(i.uri));
    if (!favs.length && !rest.length) return html`<div class="empty" data-empty="stations"><b>${only ? 'No favorite stations yet' : 'No stations yet'}</b>
      <span>${only ? 'Add stations to favorites in Music Assistant and they appear here.'
        : this.embedded ? 'Type a station name in the search box above and play it. Stations you add to favorites in Music Assistant appear here first.'
        : 'Find a station in Search and play it. Stations you add to favorites in Music Assistant appear here first.'}</span>
      <button class="fc" data-act="search-stations" tabindex="-1" @pointerdown=${noFocus}
        @click=${() => this.dispatchEvent(new CustomEvent('jukebox-nav', { detail: { tab: 'search', focus: true, category: 'radio' }, bubbles: true, composed: true }))}>${icon('search', 'i xs')}Search stations</button></div>`;
    return html`${favs.length ? html`<h3 class="sec" data-sec="favorites">${icon('heart', 'i xs')}Favorites</h3>
        ${this.libItems(favs, 'radio', 'favorites')}` : nothing}
      ${rest.length ? html`<h3 class="sec" data-sec="more">${favs.length ? 'More stations' : 'Stations'}</h3>
        ${this.libItems(rest, 'radio', 'library')}` : nothing}
      ${pg.loading ? html`<div class="empty"><span>Loading more…</span></div>` : nothing}`;
  }

  private renderGrid() {
    if (this._cat === DISCOVER_CAT.type) return this.renderDiscover();
    if (this._cat === 'radio' && this._rmode !== 'library') return this.renderRb();
    if (this._lart && this.filtersOn() && LART_CATS.includes(this._cat)) return this.renderLart();
    const pg = this._pages[this.key()];
    const cat = catOf(this._cat, this.legacyRow());
    const q = this.lq();
    // typing: until get_library answers, the unfiltered page is narrowed here (no blank grid between keystrokes)
    if (q && (!pg || (pg.loading && !pg.items.length))) {
      const base = Object.entries(this._pages).find(([k]) => k === this.key(undefined, undefined, undefined, ''))?.[1];
      const w = normText(q);
      const hint = base?.items.filter((it) => normText(it.name).includes(w)) ?? [];
      if (hint.length) return this.gridOf(hint, html`<div class="empty"><span>Filtering…</span></div>`);
    }
    if (q && pg && !pg.loading && !pg.error && !pg.items.length) return html`<div class="empty scoped" data-empty="filters"><b>No ${cat.label.toLowerCase()} match “${q}”</b>
      <span>${this._fav ? 'Only favorites are shown. ' : ''}Try fewer letters.</span>${this.clearBtn()}</div>`;
    if (!pg || (pg.loading && !pg.items.length)) return html`<div class="empty"><span>Loading ${cat.label.toLowerCase()}…</span></div>`;
    if (pg.error && !pg.items.length) return html`<div class="empty"><b>Library unavailable</b><span>${pg.error}</span></div>`;
    if (this._cat === 'radio' && !this._fav) return this.renderStations(pg);
    if (!pg.items.length) return html`<div class="empty"><b>No ${this._fav ? 'favorite ' : ''}${cat.label.toLowerCase()}</b>
      <span>${this._fav ? 'Tap the heart on Now Playing to add favorites.' : 'Nothing in the library yet.'}</span></div>`;
    return this.gridOf(pg.items, pg.loading && this._cat !== 'track' ? html`<div class="empty"><span>Loading more…</span></div>` : nothing, pg.src);
  }
  private gridOf(items: MaItem[], tail: unknown, src: Src = 'library') {
    return html`${this.libItems(items, this._cat, src)}${tail}`;
  }

  /** v0.7 Library home: big touch tiles, no backdrop-filter (light blur draws behind). */
  private renderHome() {
    const tiles = this.tiles();
    return html`<div class="scroll panel home-scroll"><div class="home" role="list" aria-label="Library">
      ${tiles.map((t) => html`<button class="lt" role="listitem" data-tile=${t.id} tabindex="-1" @pointerdown=${noFocus} @click=${() => this.openTile(t.id)}>
        <span class="lti">${icon(tileDef(t.id).icon)}</span><span class="ltl">${t.label}</span><span class="lts">${tileDef(t.id).sub}</span></button>`)}
    </div></div>`;
  }

  render() {
    const home = this.homeOn();
    if (home && this._home && !this._stack.length) return html`<div class="bx">${this.renderHome()}</div>`;
    const lart = this._lart && this.filtersOn() ? this._lart : null;
    const cats = lart ? this.visibleCats().filter((c) => LART_CATS.includes(c.type)) : this.visibleCats();
    const sort = sortsFor(this._cat).find((s) => s.id === this._sort) ?? SORTS[0];
    const m = this._menu;
    const top = this._stack[this._stack.length - 1];
    const cat = catOf(this._cat, this.legacyRow());
    const modes = this._cat === 'radio' ? this.rmodes() : [];
    const libTools = this._cat !== DISCOVER_CAT.type && !(this._cat === 'radio' && this._rmode !== 'library');
    const emb = this.embedded;
    const trail0 = this._cat === 'radio' && this._rmode !== 'library' ? `Radio · ${MODE_LABEL[this._rmode]}`
      : lart ? `${cat.label} · ${lart.name}` : `${this.homeLabel()} · ${cat.label}${this.lq() ? ` “${this.lq()}”` : ''}`;
    const filt = libTools && this.filtersOn() && !emb;
    // filter keyboard open: wide screens put box + chips + keyboard on the left and the list on the right (like Search);
    // narrower screens stack box, chips, list, keyboard (CSS order on .lkcol's children)
    const kbOpen = filt && this._lkb && !top;
    // keyboard: system: no keyboard column, so the filter box and chips sit above the list, which keeps the full width
    const split = kbOpen && !this.noInlineKb();
    const catChips = html`<div class="cats">${cats.map((c) => html`<button class="fc ${this._cat === c.type && !top ? 'on' : ''}" data-cat=${c.type} tabindex="-1"
          @pointerdown=${noFocus} @click=${() => this.setCat(c.type)}>${c.type === DISCOVER_CAT.type ? icon('compass', 'i xs') : nothing}${c.label}</button>`)}</div>`;
    const favOk = libTools && this._cat !== 'genre';
    // 0.7.3: embedded in the combined tab, Favorites and the sort are corner icons in jb-search's category row
    const bar = !emb || lart;
    return html`<div class="bx">
      ${!bar ? nothing : html`<div class="bar">
        ${home ? html`<div class="cats lhead"><button class="fc back" data-act="home" tabindex="-1" aria-label="Back to Library" @pointerdown=${noFocus}
          @click=${() => this.goHome()}>${icon('back', 'i xs')}${this.homeLabel()}</button>${lart ? catChips
            : html`<span class="lt-title">${configuredTiles(this.config).find((t) => t.id === this._cat)?.label ?? cat.label}</span>`}</div>`
        : emb ? (lart ? catChips : html`<span class="bsp"></span>`) : catChips}
        ${filt ? html`<button class="fc tog flt ${this._lkb || this.lq() ? 'on' : ''}" data-act="filter" tabindex="-1" aria-pressed=${this._lkb ? 'true' : 'false'}
          aria-label="Filter this list" @pointerdown=${noFocus} @click=${() => this.toggleFilter()}>${icon('search', 'i xs')}<span class="fl">Filter</span></button>` : nothing}
        ${favOk && !emb ? html`<button class="fc tog ${this._fav ? 'on' : ''}" data-cat="favorites" tabindex="-1" aria-pressed=${this._fav ? 'true' : 'false'}
          @pointerdown=${noFocus} @click=${() => this.setFav()}>${icon(this._fav ? 'heart' : 'heartline', 'i xs')}Favorites</button>` : nothing}
        ${libTools && !emb ? html`<button class="fc tog sort" tabindex="-1" @pointerdown=${noFocus} @click=${() => this.cycleSort()}>${icon('sort', 'i xs')}${sort.label}</button>` : nothing}
      </div>`}
      ${modes.length && !top ? html`<div class="modes" role="tablist" aria-label="Stations by">
        ${(['library', ...modes] as RMode[]).map((m) => html`<button class="fc sm ${this._rmode === m ? 'on' : ''}" role="tab" aria-selected=${this._rmode === m ? 'true' : 'false'}
          data-rmode=${m} tabindex="-1" @pointerdown=${noFocus} @click=${() => this.setRMode(m)}>${m === 'library' ? 'My stations' : MODE_LABEL[m]}</button>`)}
      </div>` : nothing}
      ${split ? nothing : libTools && !top ? html`${this.filterBox()}${this.filterTpl()}` : nothing}
      ${split ? html`<div class="lsplit">
          <div class="lkcol">${this.filterBox()}${this.filterTpl()}<jb-keyboard class="kbd" @jb-key=${this.onFilterKey}></jb-keyboard></div>
          <div class="scroll panel" @scroll=${this.onScroll}>${this.renderGrid()}</div>
        </div>`
      : top ? html`<jb-detail class="dv" .hass=${this.hass} .config=${this.config} .entry=${top} .scopeLabel=${this.scopeLabel} .scopeClear=${this.scopeClear}
          .trail=${[trail0, ...this._stack.slice(0, -1).map((x) => x.item.name)]} @jb-nav=${this.onNav}></jb-detail>`
        : html`<div class="scroll panel" @scroll=${this.onScroll}>${this.renderGrid()}</div>`}
      ${m ? menuTpl(m.pos, { item: m.item, sub: this.sub(m.item, m.type) || providerLabel(m.item.uri) }, m.actions,
        () => { this._menu = null; this.press.release(); }) : nothing}
      ${confirmTpl(this._confirm, () => (this._confirm = null))}
      ${this._toast ? html`<div class="toast" role="status">${this._toast}</div>` : nothing}
    </div>
    ${this.popupKb() && this._kbPopOpen && kbOpen ? html`<div class="kb-popup-layer" popover="manual"><div class="kb-popup-scrim" @pointerdown=${(e: PointerEvent) => { e.preventDefault(); this.closePopupKb(); }}></div>
      <div class="kb-popup-sheet" data-kb-popup="open"><div class="kb-popup-body"><jb-keyboard .collapsible=${true} @jb-key=${this.onFilterKey}></jb-keyboard></div></div></div>` : nothing}`;
  }

  static styles = [tokens, base, mediaStyles, kbPopupStyles, css`
    :host { display: block; height: 100%; min-height: 0; color: var(--_fg); font-family: var(--_font-body); }
    .bx { position: relative; height: 100%; display: flex; flex-direction: column; gap: clamp(var(--ha-space-2, 8px), 2cqi, var(--ha-space-3, 12px));
      padding: clamp(var(--ha-space-2, 8px), 3cqi, var(--ha-space-4, 16px)) var(--_pad) clamp(var(--ha-space-2, 8px), 2cqi, var(--ha-space-3, 12px)); }
    /* in a short fixed grid cell the filter keys stay 48 px tall, so the Library scrolls inside the card when it is taller */
    :host-context([data-grid-cell]) .bx { overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; }
    :host-context([data-grid-cell]) .bx::-webkit-scrollbar { display: none; }
    /* #117: the category buttons keep a line of their own once they can't get ~20em next to Filter / Favorites / sort (flex wrap, no width rule) */
    .bar { display: flex; flex-wrap: wrap; gap: var(--ha-space-2, 8px); align-items: center; min-width: 0; }
    /* 0.7.2 combined Library tab: jb-search draws the padding, search box and category buttons */
    :host([embedded]) .bx { padding: 0; gap: var(--ha-space-2, 8px); }
    :host([embedded]) .bar .fc { min-height: var(--_touch-min); padding: 0 var(--ha-space-3, 12px); font-size: var(--ha-font-size-m, 14px); }
    .bsp { flex: 1; }
    .row.gen { grid-template-columns: 44px minmax(0, 1fr) auto auto; cursor: pointer; }
    /* search_filters: false: a genre does nothing when tapped, so its row or tile does not look tappable */
    .row.gen.off, .tile.gen.off { cursor: default; }
    /* #46: "Filter" says what a tap on a genre does (a labeled pill, no small icon) */
    .gf { display: inline-flex; align-items: center; min-height: var(--_touch-min); padding: 0 var(--ha-space-4, 16px); border-radius: var(--ha-border-radius-pill, 9999px);
      border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); background: var(--_chip-bg); color: var(--_fg); font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-bold, 700); white-space: nowrap; flex: none; }
    .tile.gen .tw .gf { position: absolute; right: var(--ha-space-2, 8px); bottom: var(--ha-space-2, 8px); background: var(--ha-card-background, var(--card-background-color, var(--_bg))); }
    .cats { display: flex; gap: var(--ha-space-2, 8px); overflow-x: auto; scrollbar-width: none; flex: 1 1 20em; min-width: 0; }
    .cats::-webkit-scrollbar { display: none; }
    .fc { flex: none; display: inline-flex; align-items: center; gap: var(--ha-space-2, 8px); min-height: var(--_touch-min); padding: 0 clamp(var(--ha-space-3, 12px), 3cqi, var(--ha-space-4, 16px)); border-radius: var(--ha-border-radius-pill, 9999px); font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-bold, 700);
      color: var(--_inactive); border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); background: var(--_chip-bg); white-space: nowrap; }
    .fc.on { background: var(--_chip-sel); color: var(--_fg); border-color: transparent; }
    .fc.tog { padding: 0 clamp(var(--ha-space-3, 12px), 3cqi, var(--ha-space-4, 16px)); font-size: var(--ha-font-size-m, 14px); }
    /* v0.7 Library filters: chips (same as Search), the filter box and the on-screen keyboard under the grid */
    .scope { display: flex; align-items: center; gap: var(--ha-space-2, 8px); min-width: 0; flex-wrap: wrap; }
    .sc { display: inline-flex; align-items: center; gap: var(--ha-space-2, 8px); min-height: var(--_touch-min); max-width: 100%; padding: 0 var(--ha-space-2, 8px) 0 clamp(var(--ha-space-3, 12px), 3cqi, var(--ha-space-4, 16px)); border-radius: var(--ha-border-radius-pill, 9999px);
      background: var(--_chip-sel); color: var(--_fg); font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-medium, 500); min-width: 0; }
    .sc .scl { opacity: .8; flex: none; }
    .sc b { font-weight: var(--ha-font-weight-bold, 700); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
    .sc .scx { width: 28px; height: 28px; padding: var(--ha-space-1, 4px); border-radius: var(--ha-border-radius-circle, 50%); background: var(--_chip-bg); flex: none; }
    .fc.clr { min-height: var(--_touch-min); padding: 0 clamp(var(--ha-space-3, 12px), 3cqi, var(--ha-space-4, 16px)); font-size: var(--ha-font-size-m, 14px); color: var(--_fg); border-color: var(--_surface-border); }
    .empty .fc.clr { margin-top: var(--ha-space-4, 16px); }
    .lfq.kb-targeted { border-color: var(--primary-color, var(--_active)); outline: 2px solid var(--primary-color, var(--_active)); outline-offset: -1px; }
    .lfq { display: flex; align-items: center; gap: var(--ha-space-2, 8px); height: clamp(var(--_touch-min), 10cqi, 52px); padding: 0 var(--ha-space-2, 8px) 0 var(--ha-space-4, 16px); border-radius: var(--ha-border-radius-xl, 16px); border: var(--ha-border-width-sm, 1px) solid var(--_surface-border);
      background: var(--_input-bg); color: var(--_input-ink); font-size: clamp(var(--ha-font-size-l, 16px), 3.5cqi, var(--ha-font-size-xl, 20px)); font-weight: var(--ha-font-weight-bold, 700); min-width: 0; }
    .lfq .lfv { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
    .lfq .lfv.ph { color: var(--_input-label); font-weight: var(--ha-font-weight-medium, 500); }
    .lfq .caret { width: 2px; height: 26px; background: var(--_active); flex: none; margin-left: calc(-1 * var(--ha-space-2, 8px)); }
    /* keyboard: system: the real text field uses the same look as the filter box text (theme colours and fonts only) */
    .lfq input.lfv.qs { flex: 1; min-width: 0; align-self: stretch; padding: 0; margin: 0; border: none; outline: none; background: transparent; color: inherit;
      font: inherit; text-overflow: ellipsis; user-select: text; -webkit-user-select: text; -webkit-appearance: none; appearance: none; }
    .lfq input.lfv.qs::placeholder { color: var(--_input-label); font-weight: var(--ha-font-weight-medium, 500); opacity: 1; }
    .lfq input.lfv.qs::-webkit-search-cancel-button, .lfq input.lfv.qs::-webkit-search-decoration { -webkit-appearance: none; appearance: none; display: none; }
    .lfq .lfx { margin-left: auto; width: var(--_touch-min); height: var(--_touch-min); margin-right: calc(-1 * var(--ha-space-1, 4px)); display: grid; place-items: center; border-radius: var(--ha-border-radius-circle, 50%); color: var(--_inactive); flex: none; }
    /* #117: the filter keyboard uses the same fluid key size as the search keyboard (48 px touch size up to 60 px on a wide card), with
       the same height cap so a short card keeps room for the list */
    .kbd { flex: none; width: 100%; max-width: 1100px; align-self: center;
      --kh: clamp(var(--_touch-min), 12cqi, 60px); --kgap: clamp(var(--ha-space-1, 4px), 1.6cqi, var(--ha-space-2, 8px)); --_kh-room: max(var(--_kh-floor, 28px), 15cqh - 42px); }
    .lsplit { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: var(--ha-space-4, 16px); }
    .lkcol { display: flex; flex-direction: column; gap: var(--ha-space-3, 12px); min-height: 0; }
    .lkcol .kbd { margin-top: auto; }
    .lsplit > .scroll { min-height: 0; }
    /* 0.7.12 fluid: Library split/compact filters follow the card middle (np) width via host, not the window. */
    @container np (max-width: 999px) {
      .lsplit { display: flex; flex-direction: column; gap: var(--ha-space-3, 12px); }
      .lkcol { display: contents; }
      .lkcol .lfq { order: 1; } .lkcol .scope { order: 2; } .lsplit > .scroll { order: 3; flex: 1; } .lkcol .kbd { order: 4; margin-top: 0; }
    }
    /* #117 kept as a container query on the card's own width (a content choice, not sizes): on a narrow card the "matches the text" chip
       is dropped while typing, since the box above already shows the text and two lines of chips would push the list down */
    @container np (max-width: 600px) {
      .scope.typing.textonly { display: none; }
      .scope.typing .sc[data-scope="text"] { display: none; }
    }
    .scroll { flex: 1; min-height: 0; overflow-y: auto; container: np / inline-size; scrollbar-width: none; overscroll-behavior: contain; padding: clamp(var(--ha-space-2, 8px), 2cqi, var(--ha-space-4, 16px)); display: flex; flex-direction: column; gap: var(--ha-space-4, 16px); touch-action: pan-y; }
    .scroll::-webkit-scrollbar { display: none; }
    /* the list sits directly on the HA card surface: no second fill */
    .scroll.panel { background: transparent; }
    /* v0.7 Library home */
    .home { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(260px, calc(50% - var(--ha-space-2, 8px))), 1fr)); gap: clamp(var(--ha-space-3, 12px), 2.5cqi, var(--ha-space-4, 16px)); }
    .lt { display: flex; flex-direction: column; align-items: flex-start; justify-content: flex-end; gap: var(--ha-space-1, 4px); min-height: clamp(132px, 30cqi, 180px); padding: clamp(var(--ha-space-4, 16px), 4cqi, var(--ha-space-6, 24px));
      border-radius: clamp(var(--ha-border-radius-xl, 16px), 4cqi, var(--ha-border-radius-3xl, 24px)); border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); background: var(--_chip-bg); color: var(--_fg); text-align: left; cursor: pointer; }
    .lt:active { background: var(--_chip-sel); }
    .lti { flex: 1; display: flex; align-items: flex-start; } .lti svg { width: clamp(calc(var(--_icon) * 38 / 24), 9cqi, calc(var(--_icon) * 52 / 24)); height: clamp(calc(var(--_icon) * 38 / 24), 9cqi, calc(var(--_icon) * 52 / 24)); fill: var(--_active); }
    .ltl { font-family: var(--_font-display, inherit); font-size: clamp(var(--ha-font-size-xl, 20px), 5cqi, var(--ha-font-size-3xl, 28px)); font-weight: var(--ha-font-weight-bold, 700); line-height: var(--ha-line-height-condensed, 1.2); }
    .lts { font-size: var(--ha-font-size-m, 14px); color: var(--_inactive); }
    .lhead { align-items: center; gap: var(--ha-space-4, 16px); overflow: hidden; }
    .lt-title { font-size: clamp(var(--ha-font-size-l, 16px), 3.5cqi, var(--ha-font-size-xl, 20px)); font-weight: var(--ha-font-weight-bold, 700); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    /* #117: tiles never get narrower than two touch targets plus a gap (--_tile-min).
       #146: the largest auto tile is three touch targets plus a small gap (was a fixed 150px) */
    .grid { --_tmin: var(--_tile-min); display: grid; grid-template-columns: repeat(auto-fill, minmax(clamp(var(--_tmin), 28cqi, calc(3 * var(--_touch-min) + var(--_space-1-5))), 1fr)); gap: clamp(var(--ha-space-3, 12px), 2.5cqi, var(--ha-space-4, 16px)) clamp(var(--ha-space-2, 8px), 2.5cqi, var(--ha-space-4, 16px)); }
    .tile { display: flex; flex-direction: column; gap: var(--ha-space-1, 4px); min-width: 0; border-radius: var(--ha-border-radius-lg, 12px); padding: var(--ha-space-1, 4px); cursor: pointer; }
    .tile.held { background: var(--_chip-sel); box-shadow: 0 0 0 var(--ha-border-width-md, 2px) var(--_active); }
    .tw { position: relative; }
    .big { width: 100%; height: auto; aspect-ratio: 1; border-radius: var(--ha-border-radius-md, 8px); }
    .big.circ { border-radius: var(--ha-border-radius-circle, 50%); }
    .tw .pv { position: absolute; left: clamp(5px, 1.5cqi, 8px); bottom: clamp(5px, 1.5cqi, 8px); max-width: calc(100% - 16px); }
    .tile.artist .tw .pv { left: 50%; transform: translateX(-50%); bottom: 2px; }
    /* Playlist artwork (including lettering near its lower edge) must not sit behind a provider badge. */
    .tile[data-type="playlist"] .tw .pv { position: static; display: block; margin-top: var(--ha-space-2, 8px); max-width: 100%; }
    .tile[data-type="playlist"] b { white-space: normal; overflow: visible; overflow-wrap: anywhere; }
    .tile b { font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-bold, 700); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: var(--ha-space-1, 4px); }
    .tile.artist b { text-align: center; }
    /* #146: Tiles across is exact (1-8). No auto-fill shrink. */
    .grid.lib { grid-template-columns: repeat(var(--_cols, 3), minmax(0, 1fr)); }
    .row.ir { grid-template-columns: 44px minmax(0, 1fr); grid-auto-flow: column; grid-auto-columns: auto; }
    .tile small { font-size: var(--ha-font-size-s, 12px); color: var(--_muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .list { display: flex; flex-direction: column; }
    .row { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto auto auto; align-items: center; gap: var(--ha-space-3, 12px); min-height: 58px; padding: 0 var(--ha-space-1, 4px); border-radius: var(--ha-border-radius-md, 8px); cursor: pointer; }
    .row + .row { border-top: var(--ha-border-width-sm, 1px) solid var(--_divider); }
    .row.held { background: var(--_chip-sel); box-shadow: inset 0 0 0 var(--ha-border-width-md, 2px) var(--_active); }
    .row .n { text-align: center; color: var(--_inactive); font-size: var(--ha-font-size-m, 14px); font-variant-numeric: tabular-nums; }
    .rt { min-width: 0; display: flex; flex-direction: column; }
    .rt b { font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-bold, 700); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .rt .ver { font-style: normal; font-weight: var(--ha-font-weight-medium, 500); color: var(--_muted); }
    .rt small { font-size: var(--ha-font-size-m, 14px); color: var(--_muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .du { font-size: var(--ha-font-size-m, 14px); color: var(--_muted); text-align: right; font-variant-numeric: tabular-nums; }
    .mo { width: var(--_touch-min); height: var(--_touch-min); display: grid; place-items: center; color: var(--_inactive); }
    .dv { flex: 1; min-height: 0; }
    .sec { display: flex; align-items: center; gap: var(--ha-space-2, 8px); font-size: var(--ha-font-size-s, 12px); font-weight: var(--ha-font-weight-bold, 700); letter-spacing: .08em; text-transform: uppercase; color: var(--_muted); margin: 2px 0 calc(-1 * var(--ha-space-1, 4px)); }
    .sec .i { width: calc(var(--_icon) * 14 / 24); height: calc(var(--_icon) * 14 / 24); color: var(--_active); }
    .note { font-size: var(--ha-font-size-m, 14px); color: var(--_muted); padding: var(--ha-space-2, 8px) var(--ha-space-3, 12px); border-radius: var(--ha-border-radius-md, 8px); border: var(--ha-border-width-sm, 1px) dashed var(--_divider); }
    /* v0.7 radio "Stations by…" */
    .modes { display: flex; gap: var(--ha-space-2, 8px); overflow-x: auto; scrollbar-width: none; margin-top: calc(-1 * var(--ha-space-1, 4px)); }
    .modes::-webkit-scrollbar { display: none; }
    .fc.sm { min-height: var(--_touch-min); padding: 0 clamp(var(--ha-space-3, 12px), 3cqi, var(--ha-space-4, 16px)); font-size: var(--ha-font-size-m, 14px); }
    .rbh { display: flex; align-items: center; gap: var(--ha-space-2, 8px); min-width: 0; }
    .rbt { font-family: var(--_font-display); font-size: clamp(var(--ha-font-size-l, 16px), 4cqi, var(--ha-font-size-xl, 20px)); font-weight: var(--ha-font-weight-bold, 700); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
    .tagc { display: flex; flex-wrap: wrap; gap: var(--ha-space-2, 8px); }
    .row.fold { grid-template-columns: 44px minmax(0, 1fr) auto auto; }
    .ar.gl { display: grid; place-items: center; background: var(--_chip-bg); color: var(--_muted); } .ar.gl .i { width: 60%; height: 60%; }
    .empty .fc { margin-top: var(--ha-space-2, 8px); }
    /* v0.7 Discover */
    .disc { display: flex; flex-direction: column; gap: clamp(var(--ha-space-4, 16px), 4cqi, var(--ha-space-6, 24px)); }
    .drow { display: flex; flex-direction: column; gap: var(--ha-space-2, 8px); min-height: 120px; content-visibility: auto; contain-intrinsic-size: auto 260px; }
    .drow h3 { font-size: var(--ha-font-size-s, 12px); color: var(--_muted); }
    .hs { display: grid; grid-auto-flow: column; grid-auto-columns: clamp(var(--_tmin, var(--_tile-min)), 30cqi, calc(3.5 * var(--_touch-min))); gap: clamp(var(--ha-space-2, 8px), 2.5cqi, var(--ha-space-4, 16px)); overflow-x: auto; scrollbar-width: none; overscroll-behavior-x: contain;
      scroll-snap-type: x proximity; touch-action: pan-x pan-y; padding-bottom: 2px; }
    .hs::-webkit-scrollbar { display: none; }
    .hs .tile { scroll-snap-align: start; }
    .hs.skel .ar { background: var(--_chip-bg) !important; } .hs.skel b { background: var(--_chip-bg); border-radius: var(--ha-border-radius-md, 8px); width: 70%; }
    .rowerr { display: flex; align-items: center; gap: var(--ha-space-2, 8px); } .rowerr .fc { min-height: var(--_touch-min); }
    /* 0.9.1: Continue listening progress readable on any artwork: the theme colour fill on a card-surface track with a card-surface rim and a hairline, sizes from theme spacing */
    .rp { position: absolute; left: var(--ha-space-1, 4px); right: var(--ha-space-1, 4px); bottom: var(--ha-space-1, 4px); height: var(--ha-space-2, 8px); box-sizing: border-box;
      border-radius: var(--ha-border-radius-pill, 9999px); background: var(--ha-card-background, var(--card-background-color, var(--_bg)));
      border: var(--ha-border-width-md, 2px) solid var(--ha-card-background, var(--card-background-color, var(--_bg))); box-shadow: 0 0 0 var(--ha-border-width-sm, 1px) var(--_surface-border); overflow: hidden; }
    .rp i { display: block; height: 100%; border-radius: inherit; background: var(--_active); }
    .tw:has(.rp) .pv { bottom: calc(2 * var(--ha-space-1, 4px) + var(--ha-space-2, 8px)); } /* the source badge sits just above the progress bar */
    /* #117 kept as a container query on the card's own width (a content choice): a narrow row drops its provider badge and
       uses 40px art so the title keeps its room; every size above it is fluid */
    @container np (max-width: 520px) {
      .row { grid-template-columns: 40px minmax(0, 1fr) auto auto; gap: var(--ha-space-2, 8px); } .row .pv { display: none; } .row .du { font-size: var(--ha-font-size-s, 12px); } .th { width: 40px; height: 40px; }
    }
  `];
}
defineElement('jb-browse', JbBrowse);
