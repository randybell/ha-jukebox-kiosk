/**
 * Kiosk backend: the bundled jukebox_kiosk integration's WebSocket API.
 *   jukebox_kiosk/capabilities          -> caps for this HA user (permission classes)
 *   jukebox_kiosk/ma {command, args}    -> one allowlisted MA command (the server checks class + entity permission)
 *   jukebox_kiosk/queue_items           -> queue window in the QueueItem shape, plus queue id / indexes / total
 *   jukebox_kiosk/item_tracks           -> server-paged track lists (page is 1-based on the wire)
 *   jukebox_kiosk/item_albums           -> an artist's albums, newest release first (capability artist_albums)
 *   jukebox_kiosk/favorite_current, jukebox_kiosk/unfavorite_current
 *   jukebox_kiosk/subscribe_live        -> #103 MA's players and queues: snapshot, then numbered changes; 2.5 also each
 *                                          player's active queue (the card's queue follows it; subscribe_queue is no
 *                                          longer used by the card)
 *   jukebox_kiosk/active_queue          -> #100 the entity's active queue by Music Assistant's rule (or null)
 *   jukebox_kiosk/subscribe_ma_status   -> 2.4 {connected}: Home Assistant's Music Assistant connection, now and on change
 */
import type { HomeAssistant } from '../types';
import type { LiveMsg } from '../speakers/live';
import { AUTOPLAY_MODES, BackendError, Emitter, lookupMaEntry, NO_EXT, NO_QUEUE, type AutoplayMode, type AutoplayOptions, type Caps, type ExtCaps, type MaBackend, type QueueAction, type QueueWindow, type TrackListType, type TrackPage } from './types';

export const KIOSK_DOMAIN = 'jukebox_kiosk';
export const KIOSK_PAGE_SIZE = 100;
/** caps until the server answers: optimistic (the server enforces permissions anyway) */
const OPTIMISTIC: Caps = {
  send: true, queue: true, queuePlay: true, queueEdit: true, undo: true, queueBuffer: true,
  trackLists: true, podcastEpisodes: true, artistAlbums: true, lyrics: true, speakers: true, unfavorite: true,
  // shown only once the server lists it (a guest without the library class never sees a heart flash in)
  libraryWrite: false,
  // #103: an integration older than the card has no subscribe_live; asked for only once the server lists it
  live: false,
  // 2.4: likewise subscribe_ma_status (nothing is shown as offline until the server can say so)
  maStatus: false,
};
export function capsFromServer(f: Record<string, unknown> | undefined): Caps {
  const b = (k: string, d = false) => (f && typeof f[k] === 'boolean' ? (f[k] as boolean) : d);
  return {
    send: b('ma_commands', true), queue: b('queue', true), queuePlay: b('queue_play'), queueEdit: b('queue_edit'),
    undo: b('undo'), queueBuffer: b('queue', true), trackLists: b('track_lists'), podcastEpisodes: b('podcast_episodes'),
    artistAlbums: b('artist_albums'),
    lyrics: b('lyrics'), speakers: b('speakers'), unfavorite: b('unfavorite'),
    libraryWrite: b('library_write'), live: b('live_feed'), maStatus: b('ma_status'),
  };
}
/**
 * v0.7 flags. Server keys: genres, radio_browse, discover, resume. A 0.6.0 server already sends
 * genre_overview (same permission class), so genres falls back to it; the others stay off until the server says so.
 */
export function extFromServer(f: Record<string, unknown> | undefined): ExtCaps {
  const b = (k: string, d = false) => (f && typeof f[k] === 'boolean' ? (f[k] as boolean) : d);
  return { genres: b('genres', b('genre_overview')), radioBrowse: b('radio_browse'), discover: b('discover'), resume: b('resume'), autoplay: b('autoplay'), autoplayMode: b('autoplay_mode'), searchProviders: b('search_providers') };
}
const code = (e: any): string => String(e?.code ?? '');

export class KioskBackend implements MaBackend {
  readonly kind = 'kiosk' as const;
  caps: Caps = { ...OPTIMISTIC };
  /** v0.7 features stay hidden until the server lists them (nothing flashes in and out) */
  ext: ExtCaps = { ...NO_EXT };
  info: any = undefined;
  /** the integration's ma_entry_id; when it is loaded but doesn't report one, the same automatic lookup as without it */
  get maEntry(): string { return typeof this.info?.ma_entry_id === 'string' && this.info.ma_entry_id ? this.info.ma_entry_id : this.fallbackEntry; }
  private fallbackEntry = '';
  ready: Promise<void>;
  private em = new Emitter();
  constructor(private hassRef: () => HomeAssistant | undefined) {
    this.ready = this.loadCaps();
  }
  onChange(fn: () => void) { return this.em.on(fn); }
  private get hass() { const h = this.hassRef(); if (!h) throw new BackendError('failed', 'no hass'); return h; }
  private async ws<T = any>(msg: Record<string, unknown>): Promise<T> {
    const hass = this.hass;
    const call = hass.callWS ?? ((m: any) => hass.connection!.sendMessagePromise(m));
    if (!hass.callWS && !hass.connection) throw new BackendError('failed', 'no websocket');
    try { return await call.call(hass, { ...msg, type: `${KIOSK_DOMAIN}/${msg.type}` }) as T; }
    catch (e: any) {
      if (code(e) === 'unauthorized') throw new BackendError('unauthorized', String(e?.message ?? 'Not allowed'));
      throw e;
    }
  }
  private async loadCaps() {
    // hass arrives after construction; wait a tick for the card to set it
    for (let i = 0; i < 50 && !this.hassRef(); i++) await new Promise((r) => setTimeout(r, 100));
    try {
      this.info = await this.ws({ type: 'capabilities' });
      this.caps = capsFromServer(this.info?.features);
      this.ext = extFromServer(this.info?.features);
    } catch (e) {
      console.warn('[jukebox-card] jukebox_kiosk/capabilities failed', e);
      // keep optimistic caps; each call reports its own error. The entry can still be found the automatic way.
      this.fallbackEntry = await lookupMaEntry(this.hassRef());
      if (this.fallbackEntry) this.em.emit();
      return;
    }
    if (!this.maEntry) this.fallbackEntry = await lookupMaEntry(this.hassRef());
    this.em.emit();
  }
  send(command: string, data: Record<string, unknown> = {}) {
    return this.ws({ type: 'ma', command, args: data });
  }
  /** 0.7.2: jukebox_kiosk/search_providers ({providers: [{instance_id, domain, name}]}) */
  searchProviders() { return this.ws<any>({ type: 'search_providers' }); }
  async queueWindow(entity: string, limitAfter: number): Promise<QueueWindow> {
    const r = await this.ws<any>({ type: 'queue_items', entity_id: entity, limit_before: 1, limit_after: limitAfter });
    return {
      items: Array.isArray(r?.items) ? r.items : [],
      queueId: typeof r?.queue_id === 'string' && r.queue_id ? r.queue_id : undefined,
      noQueue: r?.no_queue === true || undefined,
      currentIndex: typeof r?.current_index === 'number' ? r.current_index : undefined,
      bufferIndex: typeof r?.index_in_buffer === 'number' ? r.index_in_buffer : undefined,
      total: typeof r?.total === 'number' ? r.total : undefined,
      currentItemId: r?.current_item_id != null ? String(r.current_item_id) : undefined,
      autoplay: typeof r?.autoplay === 'boolean' ? r.autoplay : undefined,
      dynamic: typeof r?.dynamic === 'boolean' ? r.dynamic : undefined,
      active: typeof r?.active === 'boolean' ? r.active : undefined,
      currentMediaType: typeof r?.current_media_type === 'string' ? r.current_media_type : undefined,
      repeat: r?.repeat_mode === 'off' || r?.repeat_mode === 'one' || r?.repeat_mode === 'all' ? r.repeat_mode : undefined,
    };
  }
  async queueAction(entity: string, action: QueueAction, queueItemId: string, queueId?: string) {
    // #100: only the queue the last window named (the server's active-queue rule); never HA's active_queue guess
    const qid = queueId;
    if (!qid) throw new BackendError('failed', NO_QUEUE);
    switch (action) {
      case 'play': return this.send('player_queues/play_index', { queue_id: qid, index: queueItemId });
      case 'up': return this.send('player_queues/move_item', { queue_id: qid, queue_item_id: queueItemId, pos_shift: -1 });
      case 'down': return this.send('player_queues/move_item', { queue_id: qid, queue_item_id: queueItemId, pos_shift: 1 });
      case 'next': return this.send('player_queues/move_item', { queue_id: qid, queue_item_id: queueItemId, pos_shift: 0 });
      case 'remove': return this.send('player_queues/delete_item', { queue_id: qid, item_id_or_index: queueItemId });
    }
  }
  async itemTracks(_type: TrackListType, uri: string, page: number): Promise<TrackPage> {
    const r = await this.ws<any>({ type: 'item_tracks', uri, page: page + 1, page_size: KIOSK_PAGE_SIZE });
    const rows = Array.isArray(r?.tracks) ? r.tracks : Array.isArray(r?.episodes) ? r.episodes : [];
    return { tracks: rows, more: !!r?.more, total: typeof r?.total === 'number' ? r.total : undefined };
  }
  async itemAlbums(uri: string): Promise<any[]> {
    const r = await this.ws<any>({ type: 'item_albums', uri });
    return Array.isArray(r?.albums) ? r.albums : [];
  }
  favoriteCurrent(entity: string) {
    return this.ws({ type: 'favorite_current', entity_id: entity });
  }
  unfavoriteCurrent(entity: string) {
    return this.ws({ type: 'unfavorite_current', entity_id: entity });
  }
  setAutoplay(entity: string, enabled: boolean) {
    return this.ws({ type: 'set_autoplay', entity_id: entity, enabled });
  }
  async autoplayOptions(entity: string): Promise<AutoplayOptions> {
    const r = await this.ws<any>({ type: 'autoplay_options', entity_id: entity });
    const isMode = (m: unknown): m is AutoplayMode => AUTOPLAY_MODES.includes(m as AutoplayMode);
    const pl = (p: any) => (p && typeof p.uri === 'string' ? { uri: p.uri, name: String(p.name || p.uri) } : null);
    return {
      mode: isMode(r?.mode) ? r.mode : 'auto',
      followsDefault: !!r?.follows_default,
      playlist: pl(r?.playlist),
      modes: (Array.isArray(r?.modes) ? r.modes : []).filter((m: any) => isMode(m?.mode)).map((m: any) => ({ mode: m.mode, available: m.available !== false })),
      playlists: (Array.isArray(r?.playlists) ? r.playlists : []).map(pl).filter(Boolean),
    };
  }
  setAutoplayMode(entity: string, mode: AutoplayMode, playlist?: string) {
    return this.ws({ type: 'set_autoplay_mode', entity_id: entity, mode, ...(mode === 'playlist' && playlist ? { playlist } : {}) });
  }
  async playerIds() {
    const r = await this.ws<any>({ type: 'player_ids' });
    const raw = r?.players && typeof r.players === 'object' ? r.players : {};
    return new Map(Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1]));
  }
  /** #100: jukebox_kiosk/active_queue → the entity's active queue id, or null */
  async activeQueue(entity: string): Promise<string | null> {
    const r = await this.ws<any>({ type: 'active_queue', entity_id: entity });
    return typeof r?.queue_id === 'string' && r.queue_id ? r.queue_id : null;
  }
  /** #103: jukebox_kiosk/subscribe_live (snapshot, then MA's pushed player and queue changes, each with seq) */
  async subscribeLive(cb: (msg: LiveMsg) => void) {
    const conn = this.hass.connection;
    if (!conn?.subscribeMessage) throw new BackendError('unsupported', 'no websocket subscriptions');
    const unsub = await conn.subscribeMessage(cb, { type: `${KIOSK_DOMAIN}/subscribe_live` });
    return () => { void Promise.resolve(unsub()).catch(() => undefined); };
  }
  /** 2.4: jukebox_kiosk/subscribe_ma_status ({connected} at once, then on every change) */
  async subscribeMaStatus(cb: (ev: { connected: boolean }) => void) {
    const conn = this.hass.connection;
    if (!conn?.subscribeMessage) throw new BackendError('unsupported', 'no websocket subscriptions');
    const unsub = await conn.subscribeMessage(cb, { type: `${KIOSK_DOMAIN}/subscribe_ma_status` });
    return () => { void Promise.resolve(unsub()).catch(() => undefined); };
  }
  // #156 sleep timer off (kept for a standalone player):
  // sleepTimerGet(entity: string) {
    // return this.ws({ type: 'sleep_timer_get', entity_id: entity });
  // }
  // sleepTimerSet(entity: string, seconds: number) {
    // return this.ws({ type: 'sleep_timer_set', entity_id: entity, seconds });
  // }
  // sleepTimerClear(entity: string) {
    // return this.ws({ type: 'sleep_timer_clear', entity_id: entity });
  // }
  // async subscribeSleepTimer(entity: string, cb: (ev: { expires_at?: number | null; player_id?: string }) => void) {
    // const conn = this.hass.connection;
    // if (!conn?.subscribeMessage) throw new BackendError('unsupported', 'no websocket subscriptions');
    // const unsub = await conn.subscribeMessage(cb, { type: `${KIOSK_DOMAIN}/subscribe_sleep_timer`, entity_id: entity });
    // return () => { void Promise.resolve(unsub()).catch(() => undefined); };
  // }
}
