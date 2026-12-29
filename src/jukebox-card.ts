import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { tokens, base, kbPopupStyles } from './styles';
import { fullSaverStyles } from './fullscreen-saver-styles';
import { icon, playerIcon } from './icons';
import './search-view';
import './now-view';
import './browse-view';
import './queue-view';
import './editor';
import './lyrics/lyrics-view';
import { LyricsStore } from './lyrics/store';
import { SAVER_LYRICS_STATUS, prefersReducedMotion, renderScreensaver, screensaverStyles } from './screensaver';
import { QueueModel, type QueueSnapshot } from './queue-model';
import { roomsOf, nowArt, songKey, artReady, isRadioUri, fire, syncPopupLayer } from './shared';
import './speakers-view';
import { speakersTabOn } from './speakers-tab';
import {
  SPEAKER_SYNC_EVENT,
  KB_TARGET_CHANGE_EVENT,
  type SpeakerSyncDetail,
  type KbTargetChangeDetail,
  registerCard,
  unregisterCard,
  markCardActive,
  isCardActive,
  broadcastSpeakerSync,
  matchSyncTarget,
  sendKeyboardCardKey,
  setPopupKeyboardClose,
  clearPopupKeyboardClose,
} from './card-bus';
import './station-sheet';
import './station-confirm';
import type { JbSpeakers } from './speakers-view';
import { SpeakerStore } from './speakers/ma';
import { QueueFollow } from './speakers/queue-follow';
import { allowedTargets, activeTargets, pickTarget, noPlayerFromList, configuredList, otherPickKeepsCard, maUnavailable, maActive, type PlayTarget } from './speakers/targets';
import type { LiveMsg } from './speakers/live';
import { alwaysChoose, canGroup, canVolume, targetsOf, targetMa, isActive, liveCount, pillMembers, pillPrefix, pillName, playStateOf } from './speakers/model';
import type { HomeAssistant, JukeboxCardConfig, MaItem, TabId } from './types';
import { isMaPlayer, registryReady } from './ma-player';
import { formatTime, formatDateWeekdayDay, startMinuteClock } from './datetime';
import { pickBackend, createBackend, MA_OFFLINE, type MaBackend } from './backend';
import { MaStatus } from './ma-status';
import { defineElement } from './define';
import { tabLabel, combinedOn, combinedSearchOn, searchTabOn, orderedTabIds } from './library-home';
import { cardGridOptions, cardSizeEstimate, isOnlyHeader } from './grid-options';
import { FavStore } from './favorites';
import './hold-sheet';
import './keyboard';
import type { KeyDetail } from './keyboard';
import { volDown, volFlush, setVolDown, onVolState, connected, sendVolume, sendMute } from './vol-send';
import { providerLabel } from './providers';
import { autoplayControlMode, AutoplayHold, isRepeatLocked, AUTOPLAY_REPEAT_MSG } from './autoplay';
import './autoplay-sheet';
import type { JbAutoplaySheet } from './autoplay-sheet';
import { throttle } from './slider';
import './slider';
import type { HoldSheet, JbHoldSheet } from './hold-sheet';

export const VERSION = '2.0.0-dev.11';
const TABS: Array<{ id: TabId; label: string; icon: string }> = [
  { id: 'now', label: 'Now Playing', icon: 'disc' },
  { id: 'speakers', label: 'Speakers / Zones', icon: 'speaker' },
  { id: 'browse', label: 'Browse', icon: 'browse' },
  { id: 'search', label: 'Search', icon: 'search' },
  { id: 'queue', label: 'Queue', icon: 'queue' },
  { id: 'keyboard', label: 'Keyboard', icon: 'keyboard' },
];
const CHILDREN = ['jb-now', 'jb-browse', 'jb-search', 'jb-queue', 'jb-speakers', 'jb-station'];
/** dynamic mode: the group this device plays on, remembered per device */
const TARGET_KEY = 'jukebox-card:target:v1';
/** Phase 1.5: a card with Sync selected speaker across dashboard off keeps its own remembered speaker. Its key is the shared key plus a
 *  fingerprint of the card's setup (Player, speakers, Groups to play on, the section switches) and the card's place among the
 *  cards on the page with the same setup, in page order (shadow roots included), so two identical cards stay apart and each card
 *  finds its own key again after a reload. */
function targetFingerprint(c: Partial<JukeboxCardConfig>): string {
  const rooms = (c.rooms ?? []).map((r: any) => (typeof r === 'string' ? r : r?.entity ?? ''));
  const on = (v: unknown, d: boolean) => (v === undefined ? d : v !== false);
  return JSON.stringify([c.entity ?? '', rooms, c.targets ?? null, on(c.show_now_playing, true), on(c.show_speakers, true),
    on(c.show_library, true), on(c.show_search, true), on(c.show_queue, true), c.show_keyboard === true]);
}
/** every <jukebox-card> on the page in tree order, looking inside shadow roots (Home Assistant dashboards) */
function allJukeboxCards(root: Document | ShadowRoot = document): JukeboxCard[] {
  const out: JukeboxCard[] = [];
  const walk = (node: Document | ShadowRoot | Element) => {
    for (const el of Array.from(node.children)) {
      if (el.localName === 'jukebox-card') out.push(el as JukeboxCard);
      if (el.shadowRoot) walk(el.shadowRoot);
      walk(el);
    }
  };
  walk(root);
  return out;
}
const bool = (v: unknown) => v === undefined || typeof v === 'boolean';
/** Header volume slider width: a number or numeric text, rounded and kept within 60..400 px; anything else = the default width. */
export const headerVolumeWidth = (v: unknown): number | undefined => {
  if (typeof v !== 'number' && !(typeof v === 'string' && v.trim() !== '')) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(60, Math.min(400, Math.round(n))) : undefined;
};
const num = (v: unknown, lo: number, hi: number) => v === undefined || (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi);
/** The Jukebox card whose full-screen screensaver is open on this page (only one at a time). */
const FULL_SAVER_OWNER = Symbol.for('jukebox-card.fullscreen-screensaver');
const fullSaverOwner = (): JukeboxCard | undefined => (window as any)[FULL_SAVER_OWNER] as JukeboxCard | undefined;

/** Screensaver status line for lyrics states that have nothing to show (shown only when screensaver lyrics are on). */
/**
 * #120 screen-size numbers for the `scale: auto` option (types.ts `scale`). The card is laid out for a DESIGN_W x DESIGN_H box; on a screen at
 * least SCALE_FROM times that box (both ways) the whole card is zoomed up, in SCALE_STEP steps, never past SCALE_MAX. `scale: <number>` skips this.
 */
const DESIGN_W = 1420, DESIGN_H = 800;
const SCALE_FROM = 1.15, SCALE_MAX = 1.8, SCALE_STEP = 0.05;
/** Fit-to-panel: never shorter than this (px). Below it the card keeps this height and the page scrolls, as a regular card would. */
const FIT_MIN = 320;
/** Short-viewport compaction thresholds for the fitted card height (px). */
const SHORT_H = 700, TINY_H = 560;

/** 0.5.0 speaker keys; throws like the rest of setConfig */
function validateSpeakers(c: JukeboxCardConfig) {
  const oneOf = (k: keyof JukeboxCardConfig, vals: string[]) => {
    if (c[k] !== undefined && !vals.includes(c[k] as string)) throw new Error(`jukebox-card: ${String(k)} must be one of ${vals.join(', ')}.`);
  };
  oneOf('grouping', ['admins', 'everyone', 'nobody']);
  oneOf('guest_access', ['volume', 'none']);
  oneOf('leader_drop', ['block', 'allow']);
  if (!bool(c.confirm_drop)) throw new Error('jukebox-card: confirm_drop must be true or false.');
  if (c.grouping_users !== undefined && (!Array.isArray(c.grouping_users) || !c.grouping_users.every((u) => typeof u === 'string')))
    throw new Error('jukebox-card: grouping_users must be a list of user names or ids.');
  if (c.targets !== undefined) {
    if (!Array.isArray(c.targets)) throw new Error('jukebox-card: targets must be a list of {entity, name, members}.');
    for (const t of c.targets) {
      const e = typeof t === 'string' ? t : t?.entity;
      if (typeof e !== 'string' || !e.startsWith('media_player.')) throw new Error(`jukebox-card: each target needs a media_player entity (got ${JSON.stringify(t)}).`);
      if (typeof t === 'object' && t.members !== undefined && (!Array.isArray(t.members) || !t.members.every((m) => typeof m === 'string' && m.startsWith('media_player.'))))
        throw new Error(`jukebox-card: target ${e}: members must be media_player entities.`);
    }
  }
}

export class JukeboxCard extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
    _tab: { state: true },
    _now: { state: true },
    _qcount: { state: true },
    _saver: { state: true },
    _qart: { state: true },
    _stage: { state: true }, _stAsk: { state: true }, _sheet: { state: true }, _stageOut: { state: true },
    _station: { state: true },
    _apToast: { state: true },
    _spkEl: { state: true },
    _maOff: { state: true },
  };
  hass?: HomeAssistant;
  private _config!: JukeboxCardConfig;
  private _tab: TabId = 'now';
  private _initTab?: TabId;
  private _needsInitTab = false;
  private _now = new Date();
  private _clockStop?: () => void;
  private _qcount = 0;
  private _qsnap?: QueueSnapshot;
  /** Header Autoplay pill: hold opens the Autoplay from pop-up */
  private _apHold = new AutoplayHold(() => this.openAutoplaySheet());
  /** Toast for Autoplay changes made from the Header pill (same words as the Queue screen) */
  private _apToast = '';
  private _apToastTimer?: number;
  /** The queue player the open Autoplay from pop-up was opened for (it closes when the active speaker changes). */
  private _apSheetFor?: string;
  private _hdrVol = new Map<string, { v: number; t: number }>();
  private _hdrMute = new Map<string, { v: boolean; t: number }>();
  private _hdrSenders = new Map<string, ReturnType<typeof throttle<[number]>>>();
  private hdrHeld<T>(m: Map<string, { v: T; t: number }>, key: string, actual: T, eq: (a: T, b: T) => boolean): T {
    const p = m.get(key);
    if (!p) return actual;
    if (Date.now() - p.t > 4000 || eq(actual, p.v)) { m.delete(key); return actual; }
    return p.v;
  }
  private hdrVolOf(id: string): number {
    const a = Number(this.hass?.states[id]?.attributes?.volume_level ?? 0);
    return this.hdrHeld(this._hdrVol, id, a, (x, y) => Math.abs(x - y) < 0.011);
  }
  private hdrMutedOf(id: string): boolean {
    return this.hdrHeld(this._hdrMute, id, !!this.hass?.states[id]?.attributes?.is_volume_muted, (x, y) => x === y);
  }
  private hdrVolSender(id: string) {
    let s = this._hdrSenders.get(id);
    if (!s) {
      s = throttle((v: number) => { sendVolume(this.hass, id, v).catch((err) => { console.warn('[jukebox-card] media_player.volume_set failed', err); }); }, 200);
      this._hdrSenders.set(id, s);
    }
    return s;
  }
  private onHdrVolInput(id: string, e: CustomEvent) {
    const v = e.detail.value;
    this._hdrVol.set(id, { v, t: Date.now() });
    const el = this.renderRoot.querySelector('.hdr-vol .hvv') as HTMLElement | null;
    if (el) el.dataset.v = `${Math.round(v * 100)}%`;
    this.hdrVolSender(id)(v);
  }
  private onHdrVolChange(id: string, e: CustomEvent) {
    const v = e.detail.value;
    this._hdrVol.set(id, { v, t: Date.now() });
    this.hdrVolSender(id).flush(v);
    this.requestUpdate();
  }
  private toggleHdrMute(id: string) {
    const v = !this.hdrMutedOf(id);
    this._hdrMute.set(id, { v, t: Date.now() });
    this.requestUpdate();
    sendMute(this.hass, id, v).catch((err) => { console.warn('[jukebox-card] media_player.volume_mute failed', err); });
  }
  /** current queue item's (https) image, the art fallback when the player has no relative entity_picture(_local) */
  private _qart = '';
  /** '' | 'on' | 'waking' */
  private _saver = '';
  private _idleTimer?: number;
  private queue = new QueueModel();
  private _ro?: ResizeObserver;
  private _rm?: MediaQueryList;
  private onMotion = () => this.requestUpdate();
  private _qunsub?: () => void;
  /** one lyrics lookup per track, shared by the art overlay, Stage and the screensaver */
  readonly lyrics = new LyricsStore();
  private _stage = false;
  /** 0.7.9 #37: the open station confirm */
  private _stAsk: { item: MaItem; resolve: (ok: boolean) => void } | null = null;
  private _kbPopOpen = false;
  /** 0.7.10: the large press-and-hold sheet (rows and Library tiles), shown over the whole card */
  private _sheet: HoldSheet | null = null;
  private onSheet = (e: CustomEvent) => { const d = e.detail as HoldSheet; this._sheet = { ...d, close: () => { this._sheet = null; d.close(); } }; };
  private _lunsub?: () => void;
  private _lstatus = '';
  private _stageNative = false;
  /** 0.7.8: Stage has no controls; a plain tap (≤ 10 px, ≤ 500 ms, no scroll / long-press seek since, not within 250 ms of a scroll) closes it */
  /** the shared view is fading out of Stage */
  private _stageOut = false;
  /** fitted height (px) written to --_fit-h; 0 = not measured yet */
  private _fitH = 0;
  /** standalone Keyboard card: the host's inline height was set from the height: config */
  private _kbHostH = false;
  private _fitRaf = 0;
  private _fitTrail = 0;
  private _fitTimer?: number;
  private _fitRo?: ResizeObserver;
  /** config with defaults, before the selected player is applied */
  private _base!: JukeboxCardConfig;
  /** the card's player list, worked out again only when the feed's players, the registry ids or the list setting change */
  private _tcache?: { key: unknown[]; allowed: PlayTarget[] };
  /** what the header last rendered for the player list (id, name, state of each) */
  private _tsig = '';
  /**
   * SOW 30 Nov 2026 (hook for the screens): this card's players, from Music Assistant's live feed: Groups to play on, or
   * when that is empty every player Music Assistant shows. Sorted by name. Empty until the live feed is in.
   */
  get allowedTargets(): PlayTarget[] {
    const s = this.speakers, key = [s.live.ready, s.players, s.ids, this._base?.targets];
    if (!this._tcache || key.some((k, i) => k !== this._tcache!.key[i]))
      this._tcache = { key, allowed: s.live.ready && this._base ? allowedTargets(this._base, s.players, s.ids) : [] };
    return this._tcache.allowed;
  }
  /** SOW (hook for the screens): the players on allowedTargets that are playing or paused, in the same order. */
  get activeTargets(): PlayTarget[] {
    const c = this.allowedTargets;
    if (this._acache?.from !== c) this._acache = { from: c, active: activeTargets(c) };
    return this._acache.active;
  }
  private _acache?: { from: PlayTarget[]; active: PlayTarget[] };
  /**
   * jad26 (2 Dec 2026: "if any speaker is not available, it should say not available"): with Groups to play on set and
   * Music Assistant's live feed in, the configured speakers that are not available, in name order. Each keeps a pill that reads
   * "Not Available" and can't be selected or played on (it is never on allowedTargets). Not available: missing from Home
   * Assistant, not a Music Assistant player, or Music Assistant says so (maUnavailable: not in its list, available:false,
   * enabled:false, type source, hidden). Home Assistant's state 'unavailable' is not used. A busy speaker that is not hidden
   * is available (it is off the list only while busy, as before). Empty before the live feed is in.
   */
  get unavailableTargets(): { entity: string; name: string }[] {
    const b = this._base, h = this.hass, s = this.speakers;
    if (!b || !h || !s.live.ready || !configuredList(b)) return [];
    const on = new Set(this.allowedTargets.map((x) => x.entity)), seen = new Set<string>(), out: { entity: string; name: string }[] = [];
    for (const t of b.targets!) {
      const e = typeof t === 'string' ? t : t?.entity;
      if (!e || seen.has(e) || on.has(e)) continue;
      seen.add(e);
      if (!this.speakerGone(e)) continue;
      const id = s.ids.get(e);
      const name = (id ? s.players.get(id)?.name : undefined) || (typeof t === 'object' ? t.name : undefined) || pillName(e, h);
      out.push({ entity: e, name });
    }
    return out.sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: 'base' }));
  }
  /** jad26: one configured speaker is not available (see unavailableTargets). Nothing is judged before the live feed is in. */
  private speakerGone(e: string): boolean {
    const h = this.hass, s = this.speakers;
    if (!h || !s.live.ready) return false;
    if (Object.keys(h.states).length && !h.states[e]) return true;
    if (registryReady(h) && !isMaPlayer(h, e)) return true;
    const id = s.ids.get(e);
    return !!id && maUnavailable(s.players.get(id));
  }
  /** the player list's id, name and state, and whether the live feed is in, so a set Groups to play on that stays empty after the feed arrives still retargets */
  private targetsSig() { return `${this.speakers.live.ready ? '1' : '0'}${this.playerGone() ? 'g' : 'o'}\u0003` + this.allowedTargets.map((t) => `${t.id}\u0001${t.name}\u0001${t.state}`).join('\u0002') + '\u0004' + this.unavailableTargets.map((t) => `${t.entity}\u0001${t.name}`).join('\u0002'); }
  /** station sheet (0.6.3): the station a tap opened, and the tab it was opened on (switching tabs closes it) */
  private _station: { item: MaItem; tab: TabId } | null = null;
  /** the Speakers / Zones element, handed to Now Playing for regrouping (Play / Pause lock) */
  private _spkEl?: HTMLElement;
  /** 0.7.10 volume while HA is disconnected: status + flush on reconnect (see vol-send.ts) */
  private _vunsub?: () => void;
  private _conn?: HomeAssistant['connection'];
  /** HA's websocket is back: send kept volume, and (2.4) read everything fresh, since changes made while it was down were missed */
  private onConnReady = () => { volFlush(this.hass); this.freshReload(); this.requestUpdate(); };
  private onConnDown = () => setVolDown(true);
  private watchConn() {
    const c = this.hass?.connection;
    if (c === this._conn) return;
    this._conn?.removeEventListener?.('ready', this.onConnReady); this._conn?.removeEventListener?.('disconnected', this.onConnDown);
    this._conn = c;
    c?.addEventListener?.('ready', this.onConnReady); c?.addEventListener?.('disconnected', this.onConnDown);
  }
  private _sunsub?: () => void;
  private _pn = -1;
  /** last Music Assistant/Home Assistant play state shown on the pill and screensaver */
  private _pstate = '';
  /** 2.4: Home Assistant's Music Assistant connection (kiosk integration); the notice and the fresh reload follow it */
  readonly ma = new MaStatus();
  /** 2.4: Music Assistant is offline: one notice in the header, speaker and queue controls greyed out */
  private _maOff = false;
  private _munsub?: () => void;
  /** Music Assistant's players and queues from the live feed, while the card is on the page (2.5: every speaker_mode,
   *  one path; nothing is polled). The Queue screen follows its speaker's queue from the same feed (queue-follow.ts). */
  readonly speakers = new SpeakerStore();
  /** 2.5: which queue the card's speaker plays, from the live feed */
  private readonly _follow = new QueueFollow();
  private _funsub?: () => void;
  /** v0.7 hearts: one favourites store for every view (passed down as config._favs) */
  readonly favs = new FavStore();
  /** Music Assistant backend (kiosk / native), shared by queue, lyrics, speakers and the views */
  backend?: MaBackend;
  private _bkey = '';
  private _bunsub?: () => void;

  static getConfigElement() { return document.createElement('jukebox-card-editor'); }
  /** A new card starts with no speaker: the entity is picked in the editor, which lists only Music Assistant
   *  players. Until then setConfig refuses the config and Home Assistant shows its standard configuration error. */
  static getStubConfig(): Partial<JukeboxCardConfig> {
    return {};
  }

  setConfig(config: JukeboxCardConfig) {
    if (!config) throw new Error('Invalid configuration');
    if (!num(config.limit, 1, 50)) throw new Error('jukebox-card: limit must be between 1 and 50.');
    if (!num(config.browse_limit, 1, 500)) throw new Error('jukebox-card: browse_limit must be between 1 and 500.');
    if (!num(config.queue_limit, 1, 1000)) throw new Error('jukebox-card: queue_limit must be between 1 and 1000.');
    if (!num(config.screensaver_minutes, 0, 1440)) throw new Error('jukebox-card: screensaver_minutes must be between 0 (off) and 1440.');
    if (config.rooms !== undefined) {
      if (!Array.isArray(config.rooms)) throw new Error('jukebox-card: rooms must be a list of {name, entity} (one entry per speaker).');
      for (const r of config.rooms) {
        const e = typeof r === 'string' ? r : r?.entity;
        if (typeof e !== 'string' || !e.startsWith('media_player.')) throw new Error(`jukebox-card: each speaker needs a media_player entity (got ${JSON.stringify(r)}).`);
      }
    }
    for (const k of ['show_lyrics', 'screensaver_lyrics', 'screensaver_fullscreen', 'lyrics_seek', 'show_header', 'header_show_source', 'header_show_autoplay', 'header_show_volume', 'now_playing_show_source', 'now_playing_show_autoplay', 'now_playing_show_volume', 'now_playing_show_playing_on', 'show_now_playing', 'show_speakers', 'show_library', 'show_search', 'show_queue', 'queue_show_autoplay', 'show_keyboard', 'library_show_search', 'sync_player_across_dashboard', 'header_show_icon', 'header_show_title', 'header_show_players', 'header_show_clock'] as const)
      if (!bool(config[k])) throw new Error(`jukebox-card: ${k} must be true or false.`);
    if (config.header_icon !== undefined && typeof config.header_icon !== 'string') throw new Error('jukebox-card: header_icon must be an icon name.');
    if (config.now_playing_layout !== undefined && !['full', 'compact_narrow'].includes(config.now_playing_layout)) throw new Error('jukebox-card: now_playing_layout must be one of full, compact_narrow.');
    if (!num(config.lyrics_offset_ms, -5000, 5000)) throw new Error('jukebox-card: lyrics_offset_ms must be between -5000 and 5000.');
    const onlyKb = this.isOnlyKeyboard(config);
    if (!onlyKb && (!config.entity || config.entity.split('.')[0] !== 'media_player')) {
      throw new Error('Specify an entity from within the media_player domain');
    }
    if (config.media_player_entity !== undefined && (typeof config.media_player_entity !== 'string' || !config.media_player_entity.startsWith('media_player.'))) {
      throw new Error('jukebox-card: media_player_entity must be a media_player entity.');
    }
    if (config.keyboard !== undefined && !['on_screen', 'system', 'card'].includes(config.keyboard)) throw new Error('jukebox-card: keyboard must be one of on_screen, system, card.');
    if (config.keyboard_display !== undefined && !['always', 'popup'].includes(config.keyboard_display)) throw new Error('jukebox-card: keyboard_display must be one of always, popup.');
    const anySection = config.show_header !== false
      || config.show_now_playing !== false
      || config.show_speakers !== false
      || config.show_library !== false
      || config.show_queue !== false
      || config.show_search !== false
      || config.show_keyboard === true;
    if (!anySection) throw new Error('jukebox-card: At least one section must be enabled.');
    if (config.tab_order !== undefined && !Array.isArray(config.tab_order)) throw new Error('jukebox-card: tab_order must be a list of section tabs.');
    if (config.tab_labels !== undefined && (typeof config.tab_labels !== 'object' || config.tab_labels === null || Array.isArray(config.tab_labels))) throw new Error('jukebox-card: tab_labels must be a set of section tab names.');
    validateSpeakers(config);
    const first = !this._config;
    const wasFullSaver = this._config?.screensaver_fullscreen === true;
    // "Volume only" (speaker_mode: fixed) is gone: every card works the way "Choose speakers" does. An old
    // speaker_mode is ignored (alwaysChoose), nothing is migrated.
    this._base = alwaysChoose({
      limit: 8,
      screensaver_minutes: 10, ...config, _favs: this.favs, _stationGuard: this.stationGuard,
    });
    this._config = this.effective();
    // 0.7.2 combined Library tab: default_tab: search opens the Library tab ready to type (back-compat)
    const enabledTabs = this.tabs();
    const dt = config.default_tab === 'search' && combinedOn(this._config) && this._config.show_library !== false ? 'browse' : config.default_tab;
    if (first) {
      this._initTab = dt;
      this._needsInitTab = !this.hass;
    }
    // no Start tab: open on the first enabled tab in the configured order (this._tab defaults to 'now')
    if (first && !dt) this._tab = enabledTabs[0]?.id ?? 'now';
    // a saved Start tab that is turned off: open on the first enabled tab in the configured order
    if (first && dt && !enabledTabs.some((t) => t.id === dt)) this._tab = enabledTabs[0]?.id ?? 'now';
    if (first && dt && enabledTabs.some((t) => t.id === dt)) {
      this._tab = dt;
      if (config.default_tab === 'search' && dt === 'browse') this.updateComplete.then(() => this.libHost()?.focusSearch?.());
    }
    if (this._tab === 'search' && combinedOn(this._config) && this._config.show_library !== false) this._tab = 'browse';
    if (!enabledTabs.some((t) => t.id === this._tab)) this._tab = enabledTabs[0]?.id ?? 'now';
    this.lyrics.enabled = this._config.show_lyrics !== false;
    this.syncBackend(true);
    this.queue.readsBuffer = () => !!this._config;
    this.queue.entity = this.player();
    this.queue.limitAfter = this._config.queue_limit ?? 200;
    // Toggling "Cover full screen" while a screensaver is open closes it, so it never stays half card-only / half full screen.
    if (this._saver && wasFullSaver !== (this._config.screensaver_fullscreen === true)) this.closeSaverNow();
    else if (this._saver && fullSaverOwner() === this && (!this.fullSaverWanted() || !this.canRenderSaver())) this.closeSaverNow();
    this.armIdle();
    this.syncWindowActivity();
    // #161: a live change to `scale` (card editor) applies now, not at the next resize
    this.updateScale();
  }
  /**
   * Pick and (re)create the backend when its kind changes: `backend` in the YAML, or auto (kiosk when the
   * jukebox_kiosk integration is loaded, else native). Auto is re-checked
   * whenever hass changes, since hass.config.components arrives after setConfig.
   */
  private syncBackend(force = false) {
    if (!this._base) return;
    const kind = pickBackend(this.hass), key = kind;
    if (key !== this._bkey || !this.backend) {
      this._bkey = key;
      this._bunsub?.(); this._follow.reset();
      const be = createBackend(kind, () => this.hass);
      this.backend = be;
      this.queue.backend = be; this.lyrics.backend = be; this.speakers.backend = be;
      this._bunsub = be.onChange(() => this.applyCaps());
      force = true;
    }
    if (force) this.applyCaps(false);
  }
  /** caps changed (server answered, or a new backend): new config object so the views re-read the feature flags */
  private applyCaps(refresh = true) {
    if (!this._base) return;
    this._base = { ...this._base, _backend: this.backend, _queue: this.queue };
    this._config = this.effective();
    this.dataset.backend = this.backend?.kind ?? '';
    if (this._tab === 'search' && combinedOn(this._config) && this._config.show_library !== false) this._tab = 'browse';
    if (!this.tabs().some((t) => t.id === this._tab)) this._tab = this.tabs()[0]?.id ?? 'now';
    this.queue.configForRemove = this._config;
    // #105: row actions go to the speaker's queue as the live feed has it now
    this.queue.liveQueueId = () => (this.feedDrivesQueue() ? this.speakers.live.activeQueue(this.playerId()) : undefined);
    if (refresh && this.hass) this.queue.refreshSoon(0);
    this.speakers.syncLive(); // #103: the server may only now say it has the live feed
    this.syncMa(); // 2.4: likewise the Music Assistant status
    this.requestUpdate();
  }
  /** 2.4: follow the integration's Music Assistant status while the card is on the page */
  private syncMa() {
    if (this.isConnected) this.ma.sync(this.backend, this.hass); else this.ma.stop();
  }
  /** 2.4: Music Assistant went away (notice on, Speakers panel closed: its controls are greyed out) or came back (fresh reload) */
  private onMaStatus = (back: boolean) => {
    this._maOff = !this.ma.online;
    this.queue.setOffline(this._maOff);
    if (back) this.freshReload();
  };
  /**
   * 2.4 fresh reload, when Music Assistant comes back or the card's own Home Assistant connection does: anything could
   * have changed meanwhile, so nothing old is trusted. The speaker is resolved again (registry ids; dynamic mode's saved
   * target), the queue is read again (the server works the active queue out again on the new connection), and the group
   * configs and player list are read again. The live feed and queue push bring their own fresh state (the integration
   * moves them to the new Music Assistant client; Home Assistant's websocket resubscribes them after a reconnect).
   */
  private freshReload() {
    if (!this._base || !this.hass) return;
    this.retarget();
    this.queue.entity = this.player();
    this.queue.refreshSoon(0);
    this.speakers.reload();
    if (this.lyrics.state.status === 'error') this.lyrics.retry();
  }
  /** the card's speaker's Music Assistant player id (HA's entity registry, through the integration) */
  private playerId(): string | undefined { const p = this.player(); return p ? this.speakers.ids.get(p) : undefined; }
  /**
   * 2.5: the live feed drives the queue once its snapshot carries the active queues and the card's speaker has its Music
   * Assistant id (queue-follow.ts). Until then, and with no feed at all (the native backend, which has no Music
   * Assistant access, or an integration without the live feed), Home Assistant state changes do, as they always have
   * for the native backend.
   */
  private feedDrivesQueue() { return QueueFollow.active(this.speakers.live, this.playerId()); }
  /** 2.5: each live message: read the queue again when its speaker's queue moved or changed (replaces subscribe_queue) */
  private onFeed = (m: LiveMsg) => { if (this._follow.apply(m, this.speakers.live, this.playerId())) this.queue.refreshSoon(); };
  /**
   * The config with the selected player as its entity. With Music Assistant's live feed in (SOW 30 Nov 2026): the
   * selected player on the card's list (pickTarget: the one selected now, else this screen's last pick, else the Player setting, else the first
   * playing or paused one, else the first one). When the live feed is in and Groups to play on is set, but none of those
   * is a playable Music Assistant player: no players (not an empty list). The first configured entity is used so the card
   * shows its existing missing / not-a-Music-Assistant-player warning; there is no fallback to the Player setting.
   * Without the feed, or when Groups to play on is empty (every player Music Assistant shows) and the live list is still
   * empty: this screen's last pick when it is one of the card's players, else the Player setting (as before).
   */
  /** Dashboard speaker sync: opt-in on normal cards, enabled by default on standalone Header cards unless explicitly false. */
  private syncEnabled(c?: Partial<JukeboxCardConfig>): boolean {
    if (!c) return false;
    return isOnlyHeader(c) ? c.sync_player_across_dashboard !== false : c.sync_player_across_dashboard === true;
  }
  /** Phase 1.5: the localStorage key this card remembers its selected speaker in (see targetFingerprint). */
  private targetKey(): string {
    const b = this._base;
    if (!b || this.syncEnabled(b)) return TARGET_KEY;
    // a card alone on its page keeps using the shared key, exactly as before (nothing else on the page can leak into it)
    if (!this.isConnected || allJukeboxCards().length <= 1) return TARGET_KEY;
    const fp = targetFingerprint(b);
    let ordinal = 0;
    if (this.isConnected) {
      const same = allJukeboxCards().filter((c) => {
        const cb = (c as any)._base as JukeboxCardConfig | undefined;
        return cb && !this.syncEnabled(cb) && targetFingerprint(cb) === fp;
      });
      const i = same.indexOf(this);
      if (i > 0) ordinal = i;
    }
    let h = 5381;
    for (let i = 0; i < fp.length; i++) h = ((h * 33) ^ fp.charCodeAt(i)) >>> 0;
    return `${TARGET_KEY}:card:${h.toString(36)}:${ordinal}`;
  }
  /** the speaker this card remembered: its own key; a card alone on its page also reads the key saved by earlier versions */
  private readSavedTarget(): string {
    const key = this.targetKey();
    try {
      const own = localStorage.getItem(key);
      if (own !== null) return own;
      if (key !== TARGET_KEY && this.isConnected && allJukeboxCards().length <= 1) return localStorage.getItem(TARGET_KEY) ?? '';
      return '';
    } catch { return ''; }
  }
  private writeSavedTarget(t: string) {
    const key = this.targetKey();
    try {
      localStorage.setItem(key, t);
      // a card alone on its page also keeps the shared key current, so turning sync on later starts from its own pick
      if (key !== TARGET_KEY && allJukeboxCards().length <= 1) localStorage.setItem(TARGET_KEY, t);
    } catch { /* private mode */ }
  }
  private _lastProxyActive?: string;
  private _proxySeeded = false;
  /** Active speaker/group reported by the configured Jukebox Kiosk Media Player Entity, if any. */
  private proxyActiveEntity(h = this.hass, b = this._base): string | undefined {
    const mpe = b?.media_player_entity;
    if (!mpe || !h?.states) return undefined;
    const active = h.states[mpe]?.attributes?.active_entity_id;
    return typeof active === 'string' && active ? active : undefined;
  }
  /** Speaker or speaker group this card asked its Media Player Entity to switch to, until Home Assistant confirms it. */
  private _pendingProxyTarget: string | null = null;
  private _pendingProxySeq = 0;
  private _pendingProxyTimer?: number;
  /** how long a switch waits for Home Assistant to confirm before the card follows the Media Player Entity again */
  private static readonly PROXY_PENDING_MS = 5000;
  private clearPendingProxy() {
    this._pendingProxyTarget = null;
    if (this._pendingProxyTimer !== undefined) { window.clearTimeout(this._pendingProxyTimer); this._pendingProxyTimer = undefined; }
  }
  /** A pending switch ended without confirmation: follow the Media Player Entity's real active speaker again. */
  private resyncFromMediaPlayerEntity() {
    this.syncFromMediaPlayerEntity();
    if (this._base) this.retarget();
    this.requestUpdate();
  }
  /** Notify the configured Jukebox Kiosk Media Player Entity when this card selects a speaker or speaker group. */
  private notifyMediaPlayerEntity(targetEntity: string) {
    const mpe = this._base?.media_player_entity;
    const h = this.hass;
    if (!mpe || !h || !targetEntity) return;
    this._lastProxyActive = targetEntity;
    const msg = {
      type: 'jukebox_kiosk/set_active_speaker',
      media_player_entity_id: mpe,
      target_entity_id: targetEntity,
    };
    let send: Promise<unknown> | undefined;
    if (typeof h.callWS === 'function') send = h.callWS(msg);
    else if (typeof h.connection?.sendMessagePromise === 'function') send = h.connection.sendMessagePromise(msg);
    if (!send) return;
    // Hold the pick while the switch is in flight, so hass updates that still carry the old active_entity_id
    // don't snap the card back to the old speaker.
    const seq = ++this._pendingProxySeq;
    this._pendingProxyTarget = targetEntity;
    if (this._pendingProxyTimer !== undefined) window.clearTimeout(this._pendingProxyTimer);
    this._pendingProxyTimer = window.setTimeout(() => {
      if (seq !== this._pendingProxySeq) return;
      this._pendingProxyTimer = undefined;
      this._pendingProxyTarget = null;
      this.resyncFromMediaPlayerEntity();
    }, JukeboxCard.PROXY_PENDING_MS);
    send.then(
      () => {
        // The reply can arrive before Home Assistant pushes the new state; keep holding until the state confirms it
        // (or the timeout ends the wait), unless the state already shows it.
        if (seq !== this._pendingProxySeq || !this._pendingProxyTarget) return;
        if (this.proxyActiveEntity() === this._pendingProxyTarget) this.clearPendingProxy();
      },
      (err) => {
        if (seq !== this._pendingProxySeq) return;
        this.clearPendingProxy();
        console.warn('[jukebox-card] jukebox_kiosk/set_active_speaker failed', err);
        this.resyncFromMediaPlayerEntity();
      },
    );
  }
  /** Keep this card in sync with its configured Jukebox Kiosk Media Player Entity. */
  private syncFromMediaPlayerEntity() {
    const mpe = this._base?.media_player_entity;
    const h = this.hass;
    if (!mpe || !h?.states) return;
    const st = h.states[mpe];
    if (!st) return;
    const active = this.proxyActiveEntity(h, this._base);
    if (this._pendingProxyTarget) {
      // A switch this card sent is still waiting for Home Assistant: only the confirmation ends the wait.
      if (active !== this._pendingProxyTarget) return;
      this.clearPendingProxy();
    }
    if (active) {
      this._proxySeeded = true;
      if (active === this._lastProxyActive && this._config?.entity === active) return;
      this._lastProxyActive = active;
      const allowed = this.allowedTargets;
      if (allowed.length) {
        const match = allowed.find((x) => x.entity === active);
        if (!match) return;
        if (this._selId === match.id && this._config?.entity === match.entity) return;
        this._selId = match.id;
        this.retarget();
        return;
      }
      this.retarget();
      return;
    }
    if (!this._proxySeeded && st.attributes && Object.prototype.hasOwnProperty.call(st.attributes, 'active_entity_id') && !st.attributes.active_entity_id) {
      const cur = this.player();
      if (cur && isMaPlayer(h, cur)) {
        this._proxySeeded = true;
        this.notifyMediaPlayerEntity(cur);
      }
    }
  }
  private effective(): JukeboxCardConfig {
    const b = this._base, h = this.hass;
    const t = b.media_player_entity ? (this._pendingProxyTarget ?? this.proxyActiveEntity(h, b) ?? '') : this.readSavedTarget();
    const allowed = this.allowedTargets;
    // jad26: Groups to play on is empty and the Player setting is gone (see playerGone). Unless another usable pick keeps the card
    // working (Q1, otherPickKeepsCard), the card stays on the Player and reads "Not Available": it never switches to another player.
    if (this.playerGone()) {
      const pick = (this._selId ? allowed.find((x) => x.id === this._selId) : undefined) ?? (t ? allowed.find((x) => x.entity === t) : undefined);
      if (!pick || !otherPickKeepsCard(pick)) {
        this._selId = undefined;
        return { ...b, entity: b.entity, _guard: this.guard };
      }
    }
    if (allowed.length) {
      const sel = pickTarget(allowed, t || undefined, this._selId, b.entity)!;
      this._selId = sel.id;
      return { ...b, entity: sel.entity, _targetName: sel.name, _guard: this.guard };
    }
    this._selId = undefined;
    const none = noPlayerFromList(b, allowed, this.speakers.live.ready);
    if (none) return { ...b, entity: none, _guard: this.guard };
    // #99: only a Music Assistant player can win, so nothing is used until Home Assistant's registry says what t is
    const ok = !!t && isMaPlayer(h, t) && (b.targets?.length ? targetsOf(b, h).some((x) => x.entity === t) : true)
      // a saved target that HA no longer has (renamed / deleted group) must not win over the configured one
      && (!!h!.states[t] || t === b.entity);
    const entity = ok ? t : b.entity;
    // Even when no player is on the visible list, keep Music Assistant's name for the entity in use (same source as
    // groupName / nameOf). Home Assistant's name is used only until the live feed has that player.
    const _targetName = this.maName(entity);
    return { ...b, entity, ...(_targetName ? { _targetName } : {}), _guard: this.guard };
  }
  /**
   * jad26: with Groups to play on empty, the Player setting is the configured speaker. Once the live feed is in, it is gone when
   * Music Assistant says so (maUnavailable), or when it is missing from Home Assistant entirely (no entity to use), or Home
   * Assistant's registry says it is not a Music Assistant player. Home Assistant's state 'unavailable' is never used. Nothing is
   * judged before the live feed is in (the card renders as before until then).
   */
  private playerGone(): boolean {
    const b = this._base, h = this.hass, s = this.speakers;
    if (!b?.entity || !h || !s.live.ready || configuredList(b)) return false;
    return this.speakerGone(b.entity);
  }
  private _gone = false;
  private _nasig = '';
  /** Music Assistant's name for a player once the live feed lists it; undefined until then. While Music Assistant is
   *  offline the feed is not ready, but the last player list stays, so the name it last gave this player is kept. */
  private maName(entity: string | undefined): string | undefined {
    if (!entity || (!this.speakers.live.ready && !this.speakers.players.size)) return undefined;
    const id = this.speakers.ids.get(entity);
    const name = id ? this.speakers.players.get(id)?.name : undefined;
    return name || undefined;
  }
  /** SOW (hook for the screens): the selected player's Music Assistant id; '' until the live feed is in */
  get selectedTarget(): string { return this._selId && this.allowedTargets.some((x) => x.id === this._selId) ? this._selId : ''; }
  /** the selected player (Music Assistant id), kept while it stays on the card's list; picked again when it leaves */
  private _selId?: string;
  /** follow effective() when what it picks changes (the registry or the live feed arrives, the selected player leaves the list) */
  private retarget() {
    this._gone = this.playerGone();
    const e = this.effective();
    if (e.entity === this._config.entity && e._targetName === this._config._targetName) return;
    const moved = e.entity !== this._config.entity;
    this._config = e;
    if (!moved) return;
    this.queue.entity = this.player();
    this.queue.refreshSoon(0);
  }
  /** #99: the card's own entity, or '' when Home Assistant's registry says it is not a Music Assistant player, or when
   *  Groups to play on is set and none of those is a playable Music Assistant player (the card then shows only Home
   *  Assistant's warning, and nothing else runs). */
  private player(): string {
    const e = this._config?.entity ?? '';
    if (registryReady(this.hass) && !isMaPlayer(this.hass, e)) return '';
    if (this._base && noPlayerFromList(this._base, this.allowedTargets, this.speakers.live.ready)) return '';
    if (this._base && e === this._base.entity && this.playerGone()) return ''; // jad26: Groups empty, the Player is gone
    return e;
  }
  /** Move the card to another group (from the Speakers panel). Allowed users only; remembered per device. */
  private onTarget = (e: CustomEvent) => {
    const t = e.detail?.entity as string | undefined;
    if (!t || this._base?.speaker_mode !== 'dynamic' || !canGroup(this._base, this.hass?.user) || t === this._config.entity) return;
    if (!this._base?.media_player_entity) this.writeSavedTarget(t);
    this._selId = this.allowedTargets.find((x) => x.entity === t)?.id;
    this._config = this.effective();
    this.queue.entity = this.player();
    this.queue.refreshSoon(0);
    this.notifyMediaPlayerEntity(t);
    if (this.syncEnabled(this._base)) broadcastSpeakerSync(this, t, this._selId ?? '');
  };
  /**
   * SOW (hook for the screens): `jukebox-select-target` {id}, fired by a pill, a More row or a Play on row. Selects that
   * player on the card's list (an id not on it is ignored), remembers it on this device, and every tab and the queue
   * follow it. Anyone using the card may select; nothing is closed here (a Play on pick closes its own pop-up, after its confirm).
   */
  private onSelectTarget = (e: CustomEvent) => {
    const t = this.allowedTargets.find((x) => x.id === e.detail?.id);
    if (!t) return;
    if (!this._base?.media_player_entity) this.writeSavedTarget(t.entity);
    this._selId = t.id;
    if (this._base) this.retarget();
    this.requestUpdate();
    this.notifyMediaPlayerEntity(t.entity);
    if (this.syncEnabled(this._base)) broadcastSpeakerSync(this, t.entity, t.id);
  };
  private onSpeakerSync = (e: CustomEvent<SpeakerSyncDetail>) => {
    if (!this.syncEnabled(this._base)) return;
    const d = e.detail;
    if (!d || d.source === this) return;
    const match = matchSyncTarget(this.allowedTargets, d);
    if (!match) return;
    if (this._selId === match.id && this._config?.entity === match.entity) return;
    this._selId = match.id;
    this.retarget();
    this.requestUpdate();
    // A card linked to a Media Player Entity tells it about the change, unless the change came through that same
    // Media Player Entity already (then it would only repeat the same switch back and forth).
    const mpe = this._base?.media_player_entity;
    if (mpe && this.proxyActiveEntity() !== match.entity && this._pendingProxyTarget !== match.entity) this.notifyMediaPlayerEntity(match.entity);
  };
  private onCardActivate = () => markCardActive(this);
  /** the Speakers button on Now Playing: opens the Speakers / Zones tab (there is no Speakers pop-up any more) */
  private onSpeakers = (e: CustomEvent) => { if (e.detail?.open !== false) this.showSpeakers(); };
  private showSpeakers() { if (!this.tabs().some((t) => t.id === 'speakers')) return; this.closeSheet(); this._tab = 'speakers'; }
  private onStation = (e: CustomEvent) => { if (e.detail?.item) this._station = { item: e.detail.item, tab: this._tab }; };
  private onStationClose = () => { this._station = null; };
  /** 0.7.9 #37: a live station replaces the queue. Queue with songs (anything but stations): ask Replace / Cancel. Empty: play. */
  private stationGuard = async (it: MaItem): Promise<boolean> => {
    // the selected player's queue (after Play on switched players, the old player's snapshot is not the one to ask about)
    const s = await this.queue.snapNow();
    const songs = !s || s.items.some((x) => !isRadioUri(x.media_content_id)) || (!s.items.length && (s.total ?? 0) > 0);
    if (!songs) return true;
    this._stAsk?.resolve(false);
    return new Promise((resolve) => { this._stAsk = { item: it, resolve }; });
  };
  private stAnswer(ok: boolean) { const a = this._stAsk; this._stAsk = null; a?.resolve(ok); }
  /** Start guard (dynamic mode): starting an idle group takes speakers from other groups: say which, and ask. */
  private guard = async (entity: string): Promise<boolean> => {
    const st = this.hass?.states[entity]?.state;
    if (st === 'playing' || st === 'paused') return true;
    if (!this.speakers.available) return true;
    // 2.5: the player list the live feed keeps (nothing is read; at most its first snapshot is waited for)
    if (!(await this.speakers.ready())) return true;
    await this.speakers.loadConfigs(); // the group's default speakers (config/players/get), when MA lets us read them
    const players = this.speakers.players;
    const ma = targetMa(entity, this.speakers.ids);
    if (!ma || isActive(players.get(ma))) return true;
    const el = this.renderRoot.querySelector('jb-speakers') as JbSpeakers | null;
    if (!el) return true;
    const { lines } = el.startTakeovers(entity, players);
    if (!lines.length) return true;
    // Music Assistant's name for the player being started (the same source as groupName / nameOf / mapRooms).
    // Home Assistant's name only when Music Assistant does not list it.
    const name = players.get(ma)?.name
      || (this.hass?.states[entity]?.attributes?.friendly_name as string)
      || entity;
    return el.ask({ title: `Start ${name}?`, sub: 'Speakers playing elsewhere switch over.', lines, ok: 'Start' });
  };

  /** visible tabs: Now Playing, Speakers / Zones (only with more than one speaker in the config), Library (plus Search in the separate layout), Queue */
  private isKeyboardContentOnly(c?: Partial<JukeboxCardConfig>): boolean {
    if (!c || c.show_keyboard !== true) return false;
    return c.show_now_playing === false
      && c.show_speakers === false
      && c.show_library === false
      && c.show_queue === false
      && c.show_search === false;
  }
  private isOnlyKeyboard(c?: Partial<JukeboxCardConfig>): boolean {
    if (!this.isKeyboardContentOnly(c)) return false;
    return c!.keyboard_display === 'popup' || c!.show_header !== true;
  }
  private onKbTarget = (e: CustomEvent<KbTargetChangeDetail>) => {
    if (this._config?.show_keyboard === true && this._config?.keyboard_display === 'popup' && e.detail?.activated) {
      this._kbPopOpen = true; this.requestUpdate();
    }
  };
  private onStandaloneKey = (e: CustomEvent<KeyDetail>) => {
    if (e.detail?.type === 'hide') { this._kbPopOpen = false; this.requestUpdate(); return; }
    sendKeyboardCardKey(e.detail);
  };
  private tabs() {
    const c = this._config;
    const onlySpk = c?.show_speakers !== false
      && c?.show_now_playing === false
      && c?.show_library === false
      && c?.show_queue === false
      && c?.show_search === false
      && c?.show_keyboard !== true;
    const order = orderedTabIds(c);
    return [...TABS]
      .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
      .map((t) => ({ ...t, label: tabLabel(c, t.id) }))
      .filter((t) => {
        if (t.id === 'now') return c?.show_now_playing !== false;
        if (t.id === 'speakers') return c?.show_speakers !== false && (onlySpk || speakersTabOn(c, this.hass));
        if (t.id === 'browse') return c?.show_library !== false;
        if (t.id === 'search') return searchTabOn(c);
        if (t.id === 'queue') return c?.show_queue !== false;
        if (t.id === 'keyboard') return c?.show_keyboard === true;
        return true;
      });
  }
  /** 0.7.2: the combined Library tab (jb-search with the library list inside), or null in the separate layout */
  private libHost(): any { return combinedSearchOn(this._config) ? this.renderRoot?.querySelector('jb-search[combined]') : null; }
  /** the Library list: inside the combined tab, or the separate Library tab */
  private libBrowse(): any { const h = this.libHost(); return h ? h.browse : this.renderRoot?.querySelector('jb-browse'); }
  getCardSize() { return cardSizeEstimate(this._base ?? this._config); }
  getGridOptions() { return cardGridOptions(this._base ?? this._config); }

  connectedCallback() {
    super.connectedCallback();
    // #107: the clock (top bar and screensaver) updates exactly on each minute boundary
    this._clockStop?.(); this._now = new Date();
    this._clockStop = startMinuteClock((now) => (this._now = now));
    // Belt and braces: if anything editable ever takes focus inside the card, drop it so no OS keyboard opens.
    this.renderRoot?.addEventListener?.('focusin', this.onFocusIn as EventListener);
    this._lunsub ??= this.lyrics.subscribe((st) => { if (st.status !== this._lstatus) { this._lstatus = st.status; this.requestUpdate(); } });
    this._sunsub ??= this.speakers.onChange(() => { const n = this.pillCount(); const e = this._config?.entity; const st = playStateOf(this.speakers, e, this.hass?.states[e ?? '']?.state) ?? ''; const ts = this.targetsSig(); if (ts !== this._tsig && this._base && this.hass) this.retarget(); if (n !== this._pn || st !== this._pstate || ts !== this._tsig) { this._pn = n; this._pstate = st; this._tsig = ts; this.requestUpdate(); } }) as any;
    this._funsub ??= this.speakers.onMessage(this.onFeed) as any;
    this.speakers.start(); // the live feed itself starts once hass has a connection and the server lists it
    this._qunsub = this.queue.subscribe((s) => { this._qsnap = s; this._qcount = this.queue.remaining; this._qart = this.art(); this.requestUpdate(); }) as any;
    registerCard(this);
    this.addEventListener('pointerdown', this.onCardActivate, { capture: true });
    this.addEventListener('focusin', this.onCardActivate, { capture: true });
    window.addEventListener(SPEAKER_SYNC_EVENT, this.onSpeakerSync as EventListener);
    window.addEventListener(KB_TARGET_CHANGE_EVENT, this.onKbTarget as EventListener);
    this.addEventListener('pointerdown', this.onActivity, { capture: true });
    this.addEventListener('keydown', this.onActivity, { capture: true });
    this.addEventListener('jukebox-played', this.onPlayed as EventListener);
    this.addEventListener('jukebox-queue-removed', this.onPlayed as EventListener);
    this.addEventListener('jukebox-nav', this.onNav as EventListener);
    this.addEventListener('jukebox-favorites-changed', this.onFavs as EventListener);
    this.addEventListener('jukebox-status', this.onStatus as EventListener);
    this.addEventListener('jukebox-open', this.onOpen as EventListener);
    this.addEventListener('jukebox-stage', this.onStage as EventListener);
    this.addEventListener('jukebox-target', this.onTarget as EventListener);
    this.addEventListener('jukebox-select-target', this.onSelectTarget as EventListener);
    this.addEventListener('jukebox-speakers', this.onSpeakers as EventListener);
    this.addEventListener('jukebox-station', this.onStation as EventListener);
    this.addEventListener('jukebox-sheet', this.onSheet as EventListener);
    this._vunsub ??= onVolState(() => this.requestUpdate());
    this._munsub ??= this.ma.onChange(this.onMaStatus);
    if (this.hass) this.syncMa();
    this.addEventListener('jukebox-station-close', this.onStationClose as EventListener);
    this.addEventListener('jukebox-autoplay-options', this.onAutoplayOptions as EventListener);
    document.addEventListener('fullscreenchange', this.onFsChange);
    document.addEventListener('webkitfullscreenchange', this.onFsChange);
    window.addEventListener('keydown', this.onKeyCap, true);
    window.addEventListener('keydown', this.onKey);
    this.armIdle();
    this.syncWindowActivity();
    if (this.hass) this.queue.refreshSoon(0);
    this._rm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    this._rm?.addEventListener?.('change', this.onMotion);
    window.addEventListener('resize', this.scheduleFit);
    window.addEventListener('orientationchange', this.scheduleFit);
    window.addEventListener('location-changed', this.scheduleFit);
    window.visualViewport?.addEventListener('resize', this.scheduleFit);
    document.addEventListener('fullscreenchange', this.scheduleFit);
    if ('ResizeObserver' in window) {
      // #160: the large-screen zoom follows the card's size. Made here, not once in firstUpdated, because Home Assistant takes the
      // card off the page and puts it back (view switch, edit mode); the observer's first report refits the zoom on the way back.
      this._ro?.disconnect();
      this._ro = new ResizeObserver(() => { this.updateScale(); });
      this._ro.observe(this);
      // page layout changes that move the card without resizing it (HA toolbar shown/hidden, sidebar, cards above it)
      this._fitRo = new ResizeObserver(this.scheduleFit);
      this._fitRo.observe(document.documentElement);
      if (this.parentElement) this._fitRo.observe(this.parentElement);
      // every card mode: a fixed-height container can sit above an auto-height wrapper (HA hui-card inside a Sections
      // cell, also across a Shadow DOM boundary), so watch the ancestors too and refit as soon as the container is resized
      for (let el = this.parentOrHost(this.parentElement); el && el !== document.body; el = this.parentOrHost(el)) this._fitRo.observe(el);
    }
    // cheap safety net for offset changes no observer reports (e.g. a kiosk-mode plugin hiding the toolbar): one rect read every 2 s
    this._fitTimer = window.setInterval(this.scheduleFit, 2000);
    this.scheduleFit();
  }
  disconnectedCallback() {
    this.clearPendingProxy(); this._pendingProxySeq++;
    this._vunsub?.(); this._vunsub = undefined;
    this._conn?.removeEventListener?.('ready', this.onConnReady); this._conn?.removeEventListener?.('disconnected', this.onConnDown); this._conn = undefined;
    super.disconnectedCallback();
    this._clockStop?.(); this._clockStop = undefined; window.clearTimeout(this._idleTimer);
    this.dropWindowActivity();
    this.hideFullSaverLayer();
    this.releaseFullSaver();
    this.setFullSaverKeys(false);
    this.clearFullClickGuard();
    this._apHold.clear(); window.clearTimeout(this._apToastTimer);
    this._qunsub?.();
    this._sunsub?.(); this._sunsub = undefined;
    this._lunsub?.(); this._lunsub = undefined;
    this.ma.stop(); this._munsub?.(); this._munsub = undefined;
    this.speakers.close(); this._funsub?.(); this._funsub = undefined; this._follow.reset();
    unregisterCard(this);
    clearPopupKeyboardClose(this.closeKbPopup);
    this.removeEventListener('pointerdown', this.onCardActivate, { capture: true });
    this.removeEventListener('focusin', this.onCardActivate, { capture: true });
    window.removeEventListener(SPEAKER_SYNC_EVENT, this.onSpeakerSync as EventListener);
    window.removeEventListener(KB_TARGET_CHANGE_EVENT, this.onKbTarget as EventListener);
    this.removeEventListener('pointerdown', this.onActivity, { capture: true });
    this.removeEventListener('keydown', this.onActivity, { capture: true });
    this.removeEventListener('jukebox-played', this.onPlayed as EventListener);
    this.removeEventListener('jukebox-nav', this.onNav as EventListener);
    this.removeEventListener('jukebox-favorites-changed', this.onFavs as EventListener);
    this.removeEventListener('jukebox-status', this.onStatus as EventListener);
    this.removeEventListener('jukebox-open', this.onOpen as EventListener);
    this.removeEventListener('jukebox-stage', this.onStage as EventListener);
    this.removeEventListener('jukebox-target', this.onTarget as EventListener);
    this.removeEventListener('jukebox-select-target', this.onSelectTarget as EventListener);
    this.removeEventListener('jukebox-speakers', this.onSpeakers as EventListener);
    this.removeEventListener('jukebox-station', this.onStation as EventListener);
    this.removeEventListener('jukebox-sheet', this.onSheet as EventListener);
    this.removeEventListener('jukebox-station-close', this.onStationClose as EventListener);
    this.removeEventListener('jukebox-autoplay-options', this.onAutoplayOptions as EventListener);
    document.removeEventListener('fullscreenchange', this.onFsChange);
    document.removeEventListener('webkitfullscreenchange', this.onFsChange);
    window.removeEventListener('keydown', this.onKeyCap, true);
    window.removeEventListener('keydown', this.onKey);
    if (this._stage) this.closeStage();
    this._rm?.removeEventListener?.('change', this.onMotion);
    this._ro?.disconnect(); this._ro = undefined;
    window.removeEventListener('resize', this.scheduleFit);
    window.removeEventListener('orientationchange', this.scheduleFit);
    window.removeEventListener('location-changed', this.scheduleFit);
    window.visualViewport?.removeEventListener('resize', this.scheduleFit);
    document.removeEventListener('fullscreenchange', this.scheduleFit);
    this._fitRo?.disconnect(); this._fitRo = undefined;
    window.clearInterval(this._fitTimer); cancelAnimationFrame(this._fitRaf); this._fitRaf = 0;
  }
  // ---------- fit to the available panel height ----------
  private scheduleFit = () => {
    if (this._fitRaf) return;
    this._fitRaf = requestAnimationFrame(() => { this._fitRaf = 0; this.fit(); });
  };
  /**
   * Size the card to the space that is really left below it, in CSS px (so it is right at any browser zoom):
   * viewport height − the host's top in the document (HA toolbar, safe-area padding, cards above). 100dvh alone
   * overflowed by the toolbar height in a normal HA dashboard and pushed the tab bar below the fold.
   */
  /**
   * Detect when the card sits inside a height-constrained container (such as a Home Assistant Sections grid cell
   * or a multi-card dashboard slot) rather than an auto-height full-screen/panel view.
   */
  private boundedHeight(vh: number): number {
    if (this.style.height && this.style.height !== 'auto' && this.clientHeight > 0) return this.clientHeight;
    const p = this.parentElement;
    if (!p || p === document.body || p === document.documentElement || p.id === 'ha-view') return 0;
    const ph = p.clientHeight;
    if (ph <= 0) return 0;
    const cs = getComputedStyle(p);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const innerH = Math.max(0, Math.floor(ph - padY));
    if (innerH <= 0) return 0;
    if (p.style.height && p.style.height !== 'auto') return innerH;
    if (cs.overflowY !== 'visible' && innerH < vh) return innerH;
    if (innerH < vh - 1) return innerH;
    return 0;
  }
  /**
   * Standalone Keyboard card (always on screen): the height an ancestor really imposes, or 0 when nothing does and the
   * card hugs its keys. Unlike boundedHeight(), an auto-height wrapper (HA hui-card in masonry, or in a Sections cell with
   * rows: auto) is not "bounded" just because it is shorter than the screen: its height comes from the card itself.
   * An ancestor imposes a height when its own height is set (px, or a percentage / stretch that resolves against a
   * fixed parent, e.g. a Sections cell with a row count, or a sized dashboard slot).
   */
  /** parent element, or the Shadow DOM host when the element is a top-level child of a shadow root */
  private parentOrHost(el: HTMLElement | null): HTMLElement | null {
    if (!el) return null;
    if (el.parentElement) return el.parentElement;
    const root = el.getRootNode();
    return root instanceof ShadowRoot ? (root.host as HTMLElement) : null;
  }
  private kbImposedHeight(): number {
    if (this.style.height && this.style.height !== 'auto' && this.clientHeight > 0) return this.clientHeight;
    let probe: HTMLDivElement | undefined;
    try {
      for (let el = this.parentElement; el && el !== document.body && el !== document.documentElement && el.id !== 'ha-view'; el = this.parentOrHost(el)) {
        const spec = typeof (el as any).computedStyleMap === 'function'
          ? String((el as any).computedStyleMap().get('height') ?? 'auto')
          : (el.style.height && el.style.height !== 'auto' ? el.style.height : 'auto');
        if (spec === 'auto' || spec === 'max-content' || spec === 'min-content' || spec === 'fit-content') continue;
        let definite = true;
        if (spec.endsWith('%')) {
          // a percentage height only resolves when the parent has a fixed height; otherwise it acts like auto
          probe ??= Object.assign(document.createElement('div'), { ariaHidden: 'true' });
          probe.style.cssText = 'height:100%;visibility:hidden;pointer-events:none;width:0;margin:0;padding:0;border:0;';
          el.appendChild(probe);
          definite = probe.getBoundingClientRect().height > 0;
          probe.remove();
        }
        if (!definite) continue;
        const cs = getComputedStyle(el);
        const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
        const innerH = Math.max(0, Math.floor(el.clientHeight - padY));
        if (innerH > 0) return innerH;
      }
    } finally {
      probe?.remove();
    }
    return 0;
  }
  /** Standalone Keyboard card in always-on mode with no imposed height: hug the keys. */
  private fitKbAuto() {
    this.toggleAttribute('data-kb-auto', true);
    this.removeAttribute('data-header-auto');
    this.removeAttribute('data-grid-cell');
    if (this._fitH === -1) return;
    this._fitH = -1;
    this.style.removeProperty('--_fit-h');
    delete this.dataset.fitH;
    delete this.dataset.fit;
  }
  /** Standalone Header card with no imposed height: hug the single header row tightly. */
  private fitHeaderAuto() {
    this.toggleAttribute('data-header-auto', true);
    this.removeAttribute('data-kb-auto');
    this.removeAttribute('data-grid-cell');
    if (this._fitH === -1) return;
    this._fitH = -1;
    this.style.removeProperty('--_fit-h');
    delete this.dataset.fitH;
    delete this.dataset.fit;
  }
  fit() {
    if (!this.isConnected || !this._config) return;
    const compactKb = this.isOnlyKeyboard(this._config) && this._config.keyboard_display !== 'popup';
    const compactHdr = isOnlyHeader(this._config);
    if (compactKb || compactHdr) {
      const d0 = document as any;
      const fs0 = d0.fullscreenElement ?? d0.webkitFullscreenElement;
      // height: in the config sizes the card itself; the host follows it (inline, so it wins over the fitted height)
      if (this._config.height) { this.style.height = this._config.height; this._kbHostH = true; }
      else if (this._kbHostH) { this.style.height = ''; this._kbHostH = false; }
      const imposed = this._config.height ? 0 : (fs0 === this ? 0 : this.kbImposedHeight());
      this.toggleAttribute('data-grid-cell', imposed > 0);
      if (!this._config.height && imposed <= 0 && fs0 !== this) {
        if (compactHdr) this.fitHeaderAuto(); else this.fitKbAuto();
        return;
      }
      this.removeAttribute('data-kb-auto');
      this.removeAttribute('data-header-auto');
      if (imposed > 0) {
        const h = Math.max(1, Math.floor(imposed));
        if (h === this._fitH) return;
        this._fitH = h;
        this.style.setProperty('--_fit-h', `${h}px`);
        this.dataset.fitH = String(h);
        const size = h < TINY_H ? 'tiny' : h < SHORT_H ? 'short' : '';
        if (size) this.dataset.fit = size; else delete this.dataset.fit;
        return;
      }
      // height: set in the config (or full screen): the usual fit below; the host follows the configured height
    } else {
      this.removeAttribute('data-kb-auto');
      this.removeAttribute('data-header-auto');
      if (this._kbHostH) { this.style.height = ''; this._kbHostH = false; }
    }
    const d = document as any;
    const fs = d.fullscreenElement ?? d.webkitFullscreenElement;
    const vv = window.visualViewport;
    const de = document.documentElement;
    // layout viewport height; the visual viewport only when unzoomed (pinch-zoom must not shrink the card)
    let vh = Math.min(window.innerHeight, de.clientHeight || window.innerHeight);
    if (vv && Math.abs(vv.scale - 1) < 0.01) vh = Math.min(vh, vv.height);
    let h: number;
    // a fixed-height container (HA Sections cell with a row count, a sized dashboard slot) above an auto-height wrapper
    // imposes the card's height; the wrapper itself is as tall as the card, so it never counts
    const imposed = fs === this || this._config.height ? 0 : this.kbImposedHeight();
    // a card held to a fixed grid cell (HA Sections rows) keeps built-in keyboard keys at the 48 px touch size; see --_kh-floor
    this.toggleAttribute('data-grid-cell', imposed > 0);
    const ch = fs === this ? 0 : (imposed > 0 ? imposed : this.boundedHeight(vh));
    if (fs === this) h = vh;
    else if (ch > 0) h = ch;
    else {
      const top = Math.max(0, this.getBoundingClientRect().top + (window.scrollY || 0));
      h = vh - top;
      if (h < FIT_MIN) {
        // a regular card far down a masonry/sections view: one screen tall minus HA's toolbar (its own CSS var), not the space left
        const hdr = parseFloat(getComputedStyle(this).getPropertyValue('--header-height')) || 0;
        h = vh - hdr;
      } else {
        // trailing padding below the card (e.g. HA view padding-bottom) would still make the page scroll: take it off too.
        // Only measurable while the page overflows, so remember it (no oscillation once the card fits).
        if (de.scrollHeight > vh + 0.5) {
          const below = de.scrollHeight - (top + this.offsetHeight);
          if (below >= 0 && below <= 48) this._fitTrail = Math.ceil(below);
        }
        h -= this._fitTrail;
      }
    }
    // a grid cell with a row count is used exactly, even when it is shorter than 160px, so the card never spills into the next cell
    h = Math.max(imposed > 0 ? 1 : (ch > 0 ? 160 : FIT_MIN), Math.floor(h));
    if (h === this._fitH) return;
    this._fitH = h;
    this.style.setProperty('--_fit-h', `${h}px`);
    this.dataset.fitH = String(h);
    const size = h < TINY_H ? 'tiny' : h < SHORT_H ? 'short' : '';
    if (size) this.dataset.fit = size; else delete this.dataset.fit;
  }
  protected firstUpdated() {
    this.renderRoot.addEventListener('focusin', this.onFocusIn as EventListener);
    const np = this.renderRoot.querySelector('main.np');
    this.updateScale();
  }
  private closeKbPopup = () => { this._kbPopOpen = false; this.requestUpdate(); };
  protected updated() {
    // the active speaker changed while the Autoplay from pop-up was open: it showed the old speaker's Autoplay settings, so close it
    if (this._apSheetFor !== undefined && this.queue.entity !== this._apSheetFor) { const sh = this.apSheet(); if (sh?.isOpen) sh.close(); this._apSheetFor = undefined; }
    if (this._kbPopOpen) syncPopupLayer(this.renderRoot);
    // The owner can no longer show the screensaver (player gone / Not Available, keyboard-only or header-only card):
    // close it and release ownership so another Jukebox card on this dashboard can open its own.
    if (this._saver && fullSaverOwner() === this && (!this.fullSaverWanted() || !this.canRenderSaver())) { this.closeSaverNow(); this.armIdle(); }
    this.syncFullSaverLayer();
    if (this._kbPopOpen && this.isConnected) setPopupKeyboardClose(this.closeKbPopup); else clearPopupKeyboardClose(this.closeKbPopup);
    const spkNode = (this.renderRoot.querySelector('jb-speakers') as HTMLElement | null) ?? undefined; if (spkNode !== this._spkEl) this._spkEl = spkNode;
    this.watchPills();
    this.fitPills();
  }
  /**
   * SOW 30 Nov 2026 (screens): the header's row of player pills. The pills to show: the playing or paused players on the
   * card's list (activeTargets), plus the selected one even when it has stopped, in the list's order (by name). Empty
   * until Music Assistant's live feed is in; then the header shows today's single pill.
   */
  private pillTargets(): PlayTarget[] {
    const sel = this.selectedTarget;
    return sel ? this.allowedTargets.filter((t) => t.id === sel || maActive(t.state)) : [];
  }
  /** the pills that did not fit on the one row (ids, in the list's order); More lists them */
  private _pillsOver: string[] = [];
  private _pillsRo?: ResizeObserver;
  private _pillsEl?: Element;
  private _pillsRaf = 0;
  private _pillsMo?: MutationObserver;
  private refitPills = () => { cancelAnimationFrame(this._pillsRaf); this._pillsRaf = requestAnimationFrame(() => this.fitPills()); };
  private watchPills() {
    const el = this.renderRoot.querySelector('.pills') ?? undefined;
    if (el === this._pillsEl) return;
    this._pillsRo?.disconnect(); this._pillsMo?.disconnect(); this._pillsEl = el;
    if (el && typeof ResizeObserver !== 'undefined') {
      this._pillsRo = new ResizeObserver(this.refitPills);
      this._pillsRo.observe(el);
    }
    // Phase 2.4: pill text can change (a renamed player, a speaker count, a late font) without the row resizing: refit then too
    if (el && typeof MutationObserver !== 'undefined') {
      this._pillsMo = new MutationObserver(this.refitPills);
      this._pillsMo.observe(el, { childList: true, characterData: true, subtree: true });
    }
    if (el && typeof document !== 'undefined' && document.fonts?.ready) document.fonts.ready.then(this.refitPills);
  }
  /**
   * One row only: the pills wrap inside a one-pill-high row; any that wrap off it are hidden and listed under More.
   * The selected pill always stays on the row (the last other pills give way first), and More itself must fit too.
   * Measured from the laid-out row (no set widths), so it follows the theme's fonts and the card's width.
   */
  private fitPills() {
    const row = this.renderRoot.querySelector('.pills') as HTMLElement | null;
    if (!row) { this._pillsOver = []; return; }
    const pills = [...row.querySelectorAll('.pill[data-target]')] as HTMLElement[];
    const more = row.querySelector('.pmore') as HTMLElement | null;
    row.removeAttribute('data-nowrap');
    for (const b of pills) b.removeAttribute('data-over');
    more?.removeAttribute('data-on');
    if (!pills.length) { this._pillsOver = []; return; }
    // Phase 2.4: the row never wraps (flex-wrap: nowrap), so a pill that does not fit runs past the row's right edge
    // instead of dropping to a hidden second line. More can therefore never land below the header, even when a pill's
    // text changes without the row itself resizing (which a ResizeObserver on the row would not see).
    const rowRight = row.getBoundingClientRect().right;
    const past = (el: HTMLElement) => el.getBoundingClientRect().right > rowRight + 1;
    // the selected pill gives way (flex-shrink) before anything runs past the edge, so it counts as not fitting once it is
    // narrower than its content or its speaker name is cut
    const selNow = pills.find((b) => b.classList.contains('sel'));
    const selPn = selNow?.querySelector('.pn') as HTMLElement | null;
    const off = (el: HTMLElement) => past(el)
      || (el === selNow && (el.scrollWidth > el.clientWidth + 1 || (!!selPn && selPn.scrollWidth > selPn.clientWidth + 1)));
    const over = new Set(pills.filter((b) => off(b) && !b.classList.contains('sel')));
    for (const b of over) b.setAttribute('data-over', '');
    const sel = pills.find((b) => b.classList.contains('sel'));
    const visibleOthers = () => pills.filter((b) => !over.has(b) && b !== sel);
    const hideLast = () => { const v = visibleOthers().pop(); if (!v) return false; over.add(v); v.setAttribute('data-over', ''); return true; };
    if (over.size) more?.setAttribute('data-on', '');
    while ((sel && off(sel)) || (over.size && more && off(more))) {
      if (!hideLast()) break;
      more?.setAttribute('data-on', '');
    }
    this.fitSelCount(row);
    this._pillsOver = pills.filter((b) => over.has(b)).map((b) => b.dataset.target!);
    if (more) more.setAttribute('aria-label', `More players: ${this._pillsOver.length}`);
  }
  /**
   * Phase 2.4: the selected pill keeps its speaker name on one line. When the "· N speakers" count (or a prefix) no longer
   * fits beside the whole name, the count is left out (data-tight) instead of being squeezed in or wrapped away, and the
   * freed room goes to the name. Measured, so it follows the text, the theme's fonts and the available width.
   */
  private fitSelCount(row: HTMLElement) {
    const sel = row.querySelector('.pill.sel') as HTMLElement | null;
    if (!sel) return;
    sel.removeAttribute('data-tight');
    const pn = sel.querySelector('.pn') as HTMLElement | null;
    if (!pn || !sel.querySelector('b, .pl')) return;
    if (pn.scrollWidth > pn.clientWidth + 1) sel.setAttribute('data-tight', '');
  }
  /** More: the players that did not fit, in the shared pop-up (same look, height and scrolling as the others) */
  private openMorePills() {
    const byId = new Map(this.allowedTargets.map((t) => [t.id, t] as const));
    const list = this._pillsOver.map((id) => byId.get(id)).filter((t): t is PlayTarget => !!t);
    // jad26: a speaker that is not available is listed grayed out ("Not Available") and does nothing
    const na = this.unavailableTargets.filter((t) => this._pillsOver.includes(`na:${t.entity}`));
    if (!list.length && !na.length) return;
    this._sheet = {
      item: { name: 'More players', artIcon: 'speaker' }, sub: '',
      actions: [...list.map((t) => ({ id: 'target', icon: playerIcon(t.type), label: t.name, run: () => fire(this, 'jukebox-select-target', { id: t.id }) })),
        ...na.map((t) => ({ id: 'target-na', icon: playerIcon('player'), label: `${t.name} · Not Available`, disabled: true, run: () => {} }))],
      close: () => { this._sheet = null; },
    };
  }
  /** Now-playing art for the screensaver and full screen (see playerArtSources: never an absolute entity_picture;
   *  #147: a source that failed for this song is skipped, then the queue picture, then '' for the no-art look). */
  private art() {
    const id = this._config?.entity ?? '';
    const ent = id ? this.hass?.states[id] : undefined;
    return nowArt(id, ent?.attributes, this.queue.currentItem);
  }
  /** Large-screen scale: the layout is designed around ~1280x800; on bigger panels zoom it so art/text grow instead of spreading thin. */
  private _scale = 1;
  private updateScale() {
    const c = this._config; if (!c) return;
    const w = this.clientWidth, h = this.clientHeight;
    let z = 1;
    if (typeof c.scale === 'number' && c.scale > 0) z = c.scale;
    else if (w && h) { const auto = Math.min(w / DESIGN_W, h / DESIGN_H); z = auto >= SCALE_FROM ? Math.min(SCALE_MAX, Math.round(auto / SCALE_STEP) / Math.round(1 / SCALE_STEP)) : 1; }
    if (z === this._scale) return;
    this._scale = z;
    this.style.setProperty('--_z', String(z));
    this.dataset.scale = String(z);
  }

  // ---------- screensaver ----------
  private armIdle() {
    window.clearTimeout(this._idleTimer);
    const m = this._config?.screensaver_minutes ?? 10;
    if (!m || !this.isConnected) return;
    this._idleTimer = window.setTimeout(() => {
      // The player may not have loaded yet: wait for another idle period without opening the screensaver or claiming it.
      if (!this.canRenderSaver()) { this.armIdle(); return; }
      // Full screen: another Jukebox card on this dashboard already covers the screen, so wait for the next idle period.
      if (this.fullSaverWanted() && !this.inEditorPreview() && !this.claimFullSaver()) { this.armIdle(); return; }
      this._saver = 'on'; this.idleReset();
    }, m * 60_000);
  }

  // ---------- full-screen (whole dashboard) screensaver ----------
  /** Window events that count as activity anywhere on the dashboard while the full-screen screensaver is on. */
  private static readonly WIN_ACTIVITY = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
  private static readonly WIN_ACTIVITY_OPTS: AddEventListenerOptions = { passive: true, capture: true };
  private _winActivity = false;
  private _fullKeys = false;
  private _fullLayer?: HTMLElement;
  /** the full-screen screensaver is configured and the screensaver itself is on; independent of whether the player has loaded */
  private fullSaverWanted() {
    const c = this._config;
    return !!c && c.screensaver_fullscreen === true && (c.screensaver_minutes ?? 10) !== 0 && !isOnlyHeader(c) && !this.isOnlyKeyboard(c) && !this.inEditorPreview();
  }
  /** render() shows the screensaver only on the normal card: not on a header-only or keyboard-only card, and not while the
   *  card reads "Not Available" (same early returns as render()). */
  private canRenderSaver() {
    const c = this._config;
    if (!c || isOnlyHeader(c) || this.isOnlyKeyboard(c)) return false;
    const eid = c.entity;
    if (this.hass && eid && (!this.hass.states[eid] || !this.player())) return false;
    return true;
  }
  /** Close an open screensaver at once (no fade): hide the full-screen popover, release ownership, clear the state. */
  private closeSaverNow() {
    this.hideFullSaverLayer();
    this._saver = '';
    this.releaseFullSaver();
    this.setFullSaverKeys(false);
  }
  /** Home Assistant's card editor preview: the full-screen screensaver never opens there (the card-only one still can). */
  private inEditorPreview() {
    for (let n: Node | null = this; n; ) {
      if (n instanceof Element && n.localName === 'hui-card-preview') return true;
      const root = n.getRootNode();
      n = n.parentNode ?? (root instanceof ShadowRoot ? root.host : null);
    }
    return false;
  }
  /** this card shows its screensaver over the whole dashboard */
  private fullSaverShown() {
    return !!this._saver && this.fullSaverWanted() && this.canRenderSaver() && !this.inEditorPreview() && fullSaverOwner() === this;
  }
  private claimFullSaver() {
    const cur = fullSaverOwner();
    if (cur && cur !== this && cur.isConnected) return false;
    (window as any)[FULL_SAVER_OWNER] = this;
    return true;
  }
  private releaseFullSaver() {
    if ((window as any)[FULL_SAVER_OWNER] === this) (window as any)[FULL_SAVER_OWNER] = undefined;
  }
  private onWindowActivity = () => { if (!this._saver) this.armIdle(); };
  private syncWindowActivity() {
    const want = this.isConnected && this.fullSaverWanted();
    if (want === this._winActivity) return;
    for (const ev of JukeboxCard.WIN_ACTIVITY) {
      if (want) window.addEventListener(ev, this.onWindowActivity, JukeboxCard.WIN_ACTIVITY_OPTS);
      else window.removeEventListener(ev, this.onWindowActivity, JukeboxCard.WIN_ACTIVITY_OPTS);
    }
    this._winActivity = want;
  }
  private dropWindowActivity() {
    if (!this._winActivity) return;
    for (const ev of JukeboxCard.WIN_ACTIVITY) window.removeEventListener(ev, this.onWindowActivity, JukeboxCard.WIN_ACTIVITY_OPTS);
    this._winActivity = false;
  }
  /** A physical key while the full-screen screensaver is open closes it and does nothing underneath. */
  private onFullSaverKey = (e: KeyboardEvent) => {
    if (this._saver !== 'on' || !this.fullSaverShown()) return;
    if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.ambClose(e, 'saver');
  };
  private setFullSaverKeys(on: boolean) {
    if (on === this._fullKeys) return;
    if (on) window.addEventListener('keydown', this.onFullSaverKey, true);
    else window.removeEventListener('keydown', this.onFullSaverKey, true);
    this._fullKeys = on;
  }
  /** Promote the full-screen layer to the browser top layer; without the Popover API it falls back to a fixed layer. */
  private syncFullSaverLayer() {
    const el = this.renderRoot?.querySelector('.sv-full-layer') as (HTMLElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    this.setFullSaverKeys(!!el && this._saver === 'on' && this.fullSaverShown());
    if (!el) { this._fullLayer = undefined; return; }
    this._fullLayer = el;
    if (typeof el.showPopover !== 'function') { el.classList.add('sv-full-fallback'); return; }
    try { if (!el.matches(':popover-open')) el.showPopover(); }
    catch { el.removeAttribute('popover'); el.classList.add('sv-full-fallback'); }
  }
  private hideFullSaverLayer() {
    const el = this._fullLayer as (HTMLElement & { hidePopover?: () => void }) | undefined;
    this._fullLayer = undefined;
    if (el && typeof el.hidePopover === 'function') { try { if (el.matches(':popover-open')) el.hidePopover(); } catch { /* already gone */ } }
  }
  /** Q60: the idle reset clears the Search scope and the Library filters (idle_clear_filters: false keeps them) */
  idleReset() {
    if (this._config?.idle_clear_filters === false) return;
    (this.renderRoot.querySelector('jb-search') as any)?.idleReset?.(); // combined: also the library filters, the words and the source
    if (!this.libHost()) (this.renderRoot.querySelector('jb-browse') as any)?.idleReset?.();
  }
  private onActivity = () => { if (!this._saver) this.armIdle(); };

  // ---------- child events ----------
  private onPlayed = () => this.queue.refreshSoon(800);

  // ---------- Autoplay pills in the Header and on Now Playing (same behavior as the Queue screen) ----------
  private apToast(t: string) { this._apToast = t; window.clearTimeout(this._apToastTimer); this._apToastTimer = window.setTimeout(() => (this._apToast = ''), 2200); }
  private async toggleHdrAutoplay(on: boolean) {
    try { await this.queue.setAutoplay(on); this.apToast(on ? 'Autoplay on' : 'Autoplay off'); }
    catch { this.apToast("Couldn't change Autoplay"); }
  }
  private apSheetTpl(overlay: boolean) {
    return html`<jb-autoplay-sheet ?overlay=${overlay} .snap=${this._qsnap}></jb-autoplay-sheet>${this._apToast ? html`<div class="toast ap-toast ${overlay ? 'overlay' : ''}" role="status">${this._apToast}</div>` : nothing}`;
  }
  private apSheet(): JbAutoplaySheet | null { return (this.renderRoot as ShadowRoot | null)?.querySelector('jb-autoplay-sheet') ?? null; }
  private openAutoplaySheet() {
    const sh = this.apSheet();
    if (!sh || this._maOff) return;
    sh.queue = this.queue; sh.snap = this._qsnap; sh.toast = (t) => this.apToast(t);
    this._apSheetFor = this.queue.entity;
    void sh.show();
  }
  private onAutoplayOptions = () => this.openAutoplaySheet();
  /** The hold pop-up's Cancel path (same as Cancel or Esc): no action is sent. */
  private closeSheet() { ((this.renderRoot as ShadowRoot).querySelector('jb-hold-sheet') as JbHoldSheet | null)?.close(); }
  /** tablist keyboard support (roving tabindex): ←/→/Home/End select a tab and move the focus ring with it */
  private onTabKey = (e: KeyboardEvent) => {
    const ids = this.tabs().map((t) => t.id), n = ids.length;
    let i = ids.indexOf(this._tab);
    if (e.key === 'ArrowRight') i = (i + 1) % n; else if (e.key === 'ArrowLeft') i = (i - 1 + n) % n;
    else if (e.key === 'Home') i = 0; else if (e.key === 'End') i = n - 1; else return;
    e.preventDefault();
    this.closeSheet();
    this._tab = ids[i];
    this.updateComplete.then(() => (this.renderRoot.querySelector(`.tab[data-tab="${ids[i]}"]`) as HTMLElement | null)?.focus());
  };
  /** A heart anywhere (0.6.2 radio, v0.7 every item): the shared store shows it everywhere; Library reloads that list next time. */
  private onFavs = (e: CustomEvent) => {
    if (e.detail?.uri && typeof e.detail.favorite === 'boolean') this.favs.set(e.detail.uri, e.detail.favorite);
    this.libBrowse()?.favoritesChanged?.(e.detail?.media_type);
    // Search drops its cached results, so a later search carries the new favourite
    if (e.detail?.uri) (this.renderRoot.querySelector('jb-search') as any)?.favoriteChanged?.(e.detail.uri, !!e.detail.favorite);
  };
  /** v0.7: one top-right status chip for the whole card (the Speakers chip); hearts report here, never a centre popup */
  lastStatus: { text: string; kind: string } | null = null;
  private onStatus = (e: CustomEvent) => {
    const text = String(e.detail?.text ?? ''), kind = e.detail?.kind === 'error' ? 'error' : 'info';
    if (!text) return;
    e.stopPropagation();
    this.lastStatus = { text, kind };
    (this.renderRoot.querySelector('jb-speakers') as JbSpeakers | null)?.notify(text, kind);
  };
  private onNav = (e: CustomEvent) => {
    let t = e.detail?.tab;
    // 0.7.2 combined: "search" is the Library tab's search box
    const comb = t === 'search' && combinedSearchOn(this._config);
    if (comb) t = 'browse';
    if (!this.tabs().some((x) => x.id === t)) return;
    this._tab = t;
    // v0.7 Library home: the Search tile (and Genres) open Search ready to type, optionally on a category chip
    const cat = e.detail?.category === 'genres' ? 'genre' : e.detail?.category;
    // #46: a genre tapped in the separate Library tab filters the Search tab by it
    const genre = e.detail?.genre;
    if (genre) { this.updateComplete.then(() => ((comb ? this.libHost() : this.renderRoot.querySelector('jb-search')) as any)?.applyGenre?.(genre)); return; }
    if (comb) this.updateComplete.then(() => this.libHost()?.focusSearch?.(cat));
    else if (t === 'search' && e.detail?.focus) this.updateComplete.then(() => (this.renderRoot.querySelector('jb-search') as any)?.focusSearch?.(e.detail?.category));
  };

  // ---------- Stage (full-screen art + lyrics) ----------
  private onStage = (e: CustomEvent) => { if (e.detail?.open === false) this.closeStage(); else this.openStage(); };
  /** Must run synchronously inside the tap that opened it, or browsers refuse requestFullscreen. */
  openStage() {
    this._stage = true; this._stageOut = false;
    this._stageNative = false;
    const el = this as any;
    const req = el.requestFullscreen ?? el.webkitRequestFullscreen;
    const can = (document as any).fullscreenEnabled ?? (document as any).webkitFullscreenEnabled;
    if (req && can !== false) {
      try {
        this._stageNative = true;
        const r = req.call(el);
        r?.catch?.(() => { this._stageNative = false; this.dataset.stage = 'overlay'; });
      } catch { this._stageNative = false; }
    }
    this.dataset.stage = this._stageNative ? 'fullscreen' : 'overlay';
  }
  closeStage() {
    this._stage = false; this._stageOut = false;
    delete this.dataset.stage;
    const d = document as any;
    const fs = d.fullscreenElement ?? d.webkitFullscreenElement;
    this._stageNative = false;
    if (fs === this) { try { const r = (d.exitFullscreen ?? d.webkitExitFullscreen)?.call(d); r?.catch?.(() => {}); } catch { /* */ } }
  }
  private onFsChange = () => {
    const d = document as any;
    const fs = d.fullscreenElement ?? d.webkitFullscreenElement;
    // left fullscreen with Esc / the system gesture: close the Stage too
    if (!fs && this._stage && this._stageNative) { this._stageNative = false; this.closeStage(); }
  };
  /** #37: Esc on the station confirm wins over everything (capture, registered before the tabs' own key handlers) */
  private onKeyCap = (e: KeyboardEvent) => {
    // A full-screen screensaver is open on this page: the key only closes it.
    if ((window as any)[FULL_SAVER_OWNER]) return;
    if (!isCardActive(this)) return;
    if (e.key === 'Escape' && this.apSheet()?.isOpen) { e.preventDefault(); e.stopImmediatePropagation(); this.apSheet()!.close(); }
    else if (e.key === 'Escape' && this._stAsk) { e.preventDefault(); e.stopImmediatePropagation(); this.stAnswer(false); }
    else if (e.key === 'Escape' && this._sheet) { e.preventDefault(); e.stopImmediatePropagation(); ((this.renderRoot as ShadowRoot).querySelector('jb-hold-sheet') as JbHoldSheet | null)?.escape(); }
  };
  private onKey = (e: KeyboardEvent) => {
    if (!isCardActive(this)) return;
    if (e.key === 'Escape' && this._kbPopOpen) { this._kbPopOpen = false; this.requestUpdate(); e.preventDefault(); return; }
    const kbActive = this._config?.show_keyboard === true
      && (this.isOnlyKeyboard(this._config) ? (this._config.keyboard_display !== 'popup' || this._kbPopOpen) : this._tab === 'keyboard');
    if (kbActive && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
      const path = e.composedPath() as HTMLElement[];
      if (!path.some((n) => n instanceof HTMLElement && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName)))) {
        let sent = false;
        if (e.key === 'Backspace') sent = sendKeyboardCardKey({ type: 'backspace' });
        else if (e.key === 'Enter') sent = sendKeyboardCardKey({ type: 'enter' });
        else if (e.key.length === 1 && /[\p{L}\p{N}\p{P}\p{S} ]/u.test(e.key)) sent = sendKeyboardCardKey({ type: 'char', value: e.key.toUpperCase() });
        if (sent) { e.preventDefault(); e.stopPropagation(); return; }
      }
    }
    if (e.key === 'Escape' && this._saver === 'on') this.ambClose(e, 'saver');
    else if (e.key === 'Escape' && this._stage) this.ambClose(e, 'stage');
    else if (e.key === 'Escape') {
      // #51: Esc closes the topmost thing: the station sheet, Speakers, then whatever the current tab has open
      const R = this.renderRoot as ShadowRoot;
      const tabEl: any = this._tab === 'now' ? R.querySelector('jb-now') : this._tab === 'queue' ? R.querySelector('jb-queue')
        : this._tab === 'browse' && !this.libHost() ? R.querySelector('jb-browse') : null;
      if (this._station) this._station = null;
      else if ((R.querySelector('jb-speakers') as any)?.escape?.()) { /* closed */ }
      else if (!tabEl?.escape?.()) return;
      e.preventDefault();
    }
  };
  private onOpen = (e: CustomEvent) => {
    const { item, type } = e.detail ?? {};
    if (!item || !this.tabs().some((t) => t.id === 'browse')) return;
    this._tab = 'browse';
    const h = this.libHost();
    if (h) h.openDetail(item, type); else (this.renderRoot.querySelector('jb-browse') as any)?.openDetail(item, type);
  };

  protected willUpdate(changed: PropertyValues) {
    const old = changed.get('hass') as HomeAssistant | undefined;
    // the Speakers / Zones tab goes away when the config drops to one speaker: back to Now Playing
    if (this._config && this._needsInitTab && this.hass) {
      this._needsInitTab = false;
      const tabsNow = this.tabs();
      if (this._initTab && tabsNow.some((t) => t.id === this._initTab)) this._tab = this._initTab;
      else if (tabsNow.length) this._tab = tabsNow[0].id;
    }
    if (this._config && !this.tabs().some((t) => t.id === this._tab)) this._tab = this.tabs()[0]?.id ?? 'now';
    // backend first: hass.config.components decides auto, and the stores below must not start on a stale backend
    if (changed.has('hass') && this.hass && (!old || old.config !== this.hass.config || old.connection !== this.hass.connection)) this.syncBackend();
    if (changed.has('hass') && this.hass && this._base?.media_player_entity) this.syncFromMediaPlayerEntity();
    if (changed.has('hass') && this.hass && (!old || old.entities !== this.hass.entities)) { this.retarget(); this.queue.entity = this.player(); }
    // jad26: the Player came back to, or left, Home Assistant (states): follow it (Music Assistant's changes arrive through speakers.onChange)
    else if (changed.has('hass') && this.hass && this._base && this.playerGone() !== this._gone) { this.retarget(); this.queue.entity = this.player(); }
    if ((changed.has('hass') || changed.has('_config')) && this.hass && this._config) { const p = this.player(); this.lyrics.follow(this.hass, p ? this.hass.states[p] : undefined); }
    if (changed.has('hass') && this.hass) {
      this.watchConn();
      if (!connected(this.hass)) setVolDown(true); else if (volDown()) volFlush(this.hass);
      this.dropLostTarget();
      this.queue.hass = this.hass;
      this.speakers.hass = this.hass;
      this.speakers.syncLive(); // #103: starts once hass has a connection (and keeps the registry ids current)
      this.syncMa(); // 2.4: once hass has a connection
      const id = this._config.entity ?? '';
      const a = id ? this.hass.states[id] : undefined, b = id ? old?.states[id] : undefined;
      if (!old) this.queue.refreshSoon(0);
      // without the live feed driving it (see feedDrivesQueue), the queue follows Home Assistant's state changes
      else if (a !== b && !this.feedDrivesQueue() && (a?.state !== b?.state || a?.attributes?.media_content_id !== b?.attributes?.media_content_id
        || a?.attributes?.media_title !== b?.attributes?.media_title || a?.attributes?.shuffle !== b?.attributes?.shuffle)) this.queue.refreshSoon();
    }
  }
  /** dynamic mode: a remembered target missing from hass.states is forgotten once. No notice: only the name of the speaker in use shows
   *  (Music Assistant leaves out a player that is gone and shows no message about it). */
  private dropLostTarget() {
    if (this._base?.media_player_entity || this._base?.speaker_mode !== 'dynamic' || !this.hass || !Object.keys(this.hass.states).length) return;
    const t = this.readSavedTarget();
    if (!t || this.hass.states[t] || t === this._base.entity) return;
    try {
      const key = this.targetKey();
      localStorage.removeItem(key);
      if (key !== TARGET_KEY && allJukeboxCards().length <= 1) localStorage.removeItem(TARGET_KEY);
    } catch { /* */ }
    const base = this._base.entity!;
    if (this._config.entity !== base) {
      this._config = this.effective();
      this.queue.entity = this.player();
      this.queue.refreshSoon(0);
    }
  }
  /** speakers on the pill (see liveCount) */
  private pillCount(): number {
    const c = this._config, h = this.hass;
    if (!c || !h || c.speaker_mode !== 'dynamic') return 0;
    const ent = h.states[c.entity!];
    const players = this.speakers.loaded ? this.speakers.players : undefined;
    const ma = players ? targetMa(c.entity!, this.speakers.ids) : undefined;
    const g = ma ? players!.get(ma) : undefined;
    const store = g && isActive(g) ? pillMembers(g, players!) : undefined; // #101: a plain leader counts its synced speakers
    return liveCount(ent, store, roomsOf(c, h).map((r) => h.states[r.entity]));
  }
  private onFocusIn = (e: FocusEvent) => {
    const t = e.composedPath()[0] as HTMLElement;
    // keyboard: system: the search box is a real text field that must keep focus so the device's own keyboard opens
    if (this._config?.keyboard === 'system' && t instanceof HTMLElement && t.matches('input.qs')) return;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) t.blur();
  };

  protected shouldUpdate(changed: PropertyValues) {
    if (!this._config) return false;
    if (changed.size === 1 && changed.has('hass')) {
      const old = changed.get('hass') as HomeAssistant | undefined;
      const id = this._config.entity!;
      // Re-render the shell only when our player changed; the search view gets hass directly.
      for (const tag of CHILDREN) { const el = this.renderRoot?.querySelector(tag) as any; if (el) el.hass = this.hass; }
      if (!old || old.states[id] !== this.hass?.states[id]) return true;
      const mpe = this._base?.media_player_entity;
      if (mpe && old.states[mpe] !== this.hass?.states[mpe]) return true;
      // jad26: the entity registry changed (willUpdate re-targets: a Player that was not a Music Assistant player may now be one)
      if (old.entities !== this.hass?.entities) return true;
      // jad26: a configured speaker left or came back to Home Assistant: its pill reads, or stops reading, Not Available
      const na = this.unavailableTargets.map((x) => x.entity).join(' ');
      if (na !== this._nasig) { this._nasig = na; return true; }
      // 0.7.10: HA went offline / came back (volume status + flush happen in willUpdate)
      if (connected(this.hass) === volDown() || this.hass?.connection !== this._conn) return true;
      // the pill count can come from the rooms (HA leaves the group's group_members empty)
      const n = this.pillCount();
      if (n !== this._pn) { this._pn = n; return true; }
      return false;
    }
    return true;
  }

  /** #107: HA's own time format (profile language, 12/24-hour setting, time zone). */
  private timeStr() {
    try { return formatTime(this._now, this.hass); }
    catch { return this._now.toLocaleTimeString(); }
  }

  /** 0.7.8: ONE shared full-screen view for both the screensaver and Stage (identical look and behaviour; only how it
   *  opens differs). Album art fills the background (a soft blurred colour when the song has no art), the clock and date,
   *  the song info and a few sliding lyric lines drift over it (burn-in), "Tap to close" at the bottom. Nothing playing:
   *  clock and date on the theme background. A tap (or Esc) closes it; the follow-up click is swallowed so it can't hit what is underneath. */
  private renderAmbient(use: 'saver' | 'stage') {
    const c = this._config, ent = this.hass?.states[c.entity!];
    const at = ent?.attributes ?? {};
    const play = playStateOf(this.speakers, c.entity, ent?.state);
    const playing = play === 'playing' || play === 'paused';
    const pic = playing ? this.art() : undefined;
    // #147: the background has no error event: the art is loaded once per song first (until then the plain background
    // shows, as while any picture loads); a failure re-renders with the next source, or the no-art look when none is left.
    const picOk = !!pic && artReady(c.entity ?? '', songKey(at), pic, () => this.requestUpdate());
    const ls = this.lyrics.state.status;
    const lyrOn = playing && c.show_lyrics !== false && c.screensaver_lyrics !== false;
    const lyr = lyrOn && (ls === 'synced' || ls === 'plain');
    // No lyrics to show: a small, quiet status line instead, inside the drifting block so it moves with the burn-in shift.
    const status = lyrOn ? SAVER_LYRICS_STATUS[ls] : undefined;
    let date = '';
    try { date = formatDateWeekdayDay(this._now, this.hass); } catch { /* */ }
    const state = use === 'saver' ? this._saver : this._stageOut ? 'waking' : 'on';
    const title = playing ? at.media_title : undefined;
    const swallow = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
    return renderScreensaver({
      use,
      state,
      playing,
      paused: play === 'paused',
      title,
      artist: at.media_artist,
      pic,
      picOk,
      time: this.timeStr(),
      date,
      lyricsActive: lyr,
      lyrics: lyr ? html`<jb-lyrics class="sv-ly" mode="saver" .hass=${this.hass} .config=${c} .store=${this.lyrics} ?active=${state === 'on'}></jb-lyrics>` : nothing,
      lyricsStatus: ls,
      lyricsStatusText: status,
      showHint: true,
      onClose: (e: Event) => this.ambClose(e, use),
      onSwallow: swallow,
    });
  }
  /** Close the shared view (tap or Esc): fade out, keep it up ~350 ms and swallow the follow-up click for 400 ms. */
  private ambClose(e: Event | undefined, use: 'saver' | 'stage') {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    if (use === 'saver' ? this._saver !== 'on' : !this._stage || this._stageOut) return;
    const swallow = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
    this.addEventListener('click', swallow, { capture: true });
    window.setTimeout(() => this.removeEventListener('click', swallow, { capture: true }), 400);
    // Full screen: the tap or held touch may end over another card, so swallow the follow-up click on the whole page
    // until the pointer lifts and for 400 ms after that.
    if (use === 'saver' && this.fullSaverShown() && e && (e.type === 'pointerdown' || e.type === 'touchstart' || e.type === 'mousedown')) this.guardFullSaverClick();
    if (use === 'saver') { this._saver = 'waking'; window.setTimeout(() => { this.hideFullSaverLayer(); this._saver = ''; this.releaseFullSaver(); this.setFullSaverKeys(false); this.armIdle(); }, 350); }
    else { this._stageOut = true; window.setTimeout(() => this.closeStage(), 350); }
  }

  private _fullClickSwallow?: (ev: Event) => void;
  private _fullClickLift?: () => void;
  private _fullClickTimer = 0;
  private _fullClickSafety = 0;
  private guardFullSaverClick() {
    this.clearFullClickGuard();
    const swallow = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
    this._fullClickSwallow = swallow;
    window.addEventListener('click', swallow, true);
    const lift = () => {
      if (this._fullClickLift) {
        window.removeEventListener('pointerup', this._fullClickLift, true);
        window.removeEventListener('pointercancel', this._fullClickLift, true);
        this._fullClickLift = undefined;
      }
      window.clearTimeout(this._fullClickSafety);
      window.clearTimeout(this._fullClickTimer);
      this._fullClickTimer = window.setTimeout(() => this.clearFullClickGuard(), 400);
    };
    this._fullClickLift = lift;
    window.addEventListener('pointerup', lift, true);
    window.addEventListener('pointercancel', lift, true);
    // safety: if the lift never arrives, drop the guard after 5 s
    this._fullClickSafety = window.setTimeout(() => this.clearFullClickGuard(), 5000);
  }
  private clearFullClickGuard() {
    if (this._fullClickSwallow) window.removeEventListener('click', this._fullClickSwallow, true);
    if (this._fullClickLift) {
      window.removeEventListener('pointerup', this._fullClickLift, true);
      window.removeEventListener('pointercancel', this._fullClickLift, true);
    }
    window.clearTimeout(this._fullClickTimer);
    window.clearTimeout(this._fullClickSafety);
    this._fullClickSwallow = undefined;
    this._fullClickLift = undefined;
  }

  render() {
    if (!this._config) return nothing;
    const onlyKb = this.isOnlyKeyboard(this._config);
    if (onlyKb) {
      const c = this._config;
      if (c.keyboard_display === 'popup') {
        // Phase 2.6: the host stays collapsed (height 0) even while the pop-up is open: the sheet is in the browser top layer,
        // so opening it never grows this grid cell or squashes a sibling card above it.
        this.toggleAttribute('data-kb-collapsed', true);
        if (!this._kbPopOpen) return html`<div class="kb-popup-collapsed" data-kb-popup="closed"></div>`;
        return html`<div class="kb-popup-layer" popover="manual"><div class="kb-popup-scrim" @pointerdown=${(e: PointerEvent) => { e.preventDefault(); this._kbPopOpen = false; this.requestUpdate(); }}></div>
          <ha-card class="kb-popup-sheet" data-kb-popup="open"><div class="kb-popup-body"><jb-keyboard class="standalone-kb" .collapsible=${true} @jb-key=${this.onStandaloneKey}></jb-keyboard></div></ha-card></div>`;
      }
      this.removeAttribute('data-kb-collapsed');
      return html`<ha-card class="app one-tab kb-only ${prefersReducedMotion() ? 'rm' : ''}" style="${c.height ? `--_height:${c.height};` : ''}">
        <main class="np"><div class="view kb-view" data-view="keyboard"><div class="kb-stage"><jb-keyboard class="standalone-kb" .collapsible=${false} @jb-key=${this.onStandaloneKey}></jb-keyboard></div></div></main>
      </ha-card>`;
    }
    this.removeAttribute('data-kb-collapsed');
    const eid = this._config.entity;
    // 1 Dec 2026: a configured speaker that is not available (gone from Home Assistant, unavailable or hidden in Music
    // Assistant, or not a Music Assistant player: #99) reads "Not Available", in the same warning spot as before. No player id.
    // No player configured at all is a configuration error from setConfig (Home Assistant's own error card), not this.
    if (this.hass && eid && (!this.hass.states[eid] || !this.player())) {
      return html`<hui-warning>Not Available</hui-warning>`;
    }
    const ent = eid ? this.hass?.states[eid] : undefined;
    // SOW 30 Nov 2026: with Music Assistant's player list in, a row of pills (the selected one shows Music Assistant's name)
    const pills = this.pillTargets(), selId = this.selectedTarget;
    const name = pills.find((t) => t.id === selId)?.name ?? this._config._targetName ?? pillName(eid, this.hass);
    const dyn = this._config.speaker_mode === 'dynamic';
    const live = dyn ? this.pillCount() : 0;
    this._pn = live;
    const rooms = roomsOf(this._config, this.hass).length;
    // 0.6.3: the selected pill shows the group name and the speaker count. "Playing on:" is left off (it took room and added nothing).
    const play = playStateOf(this.speakers, eid, ent?.state);
    const pre = pillPrefix(play);
    const showPre = pre !== 'Playing on:';
    const inlineSpk = dyn && canGroup(this._config, this.hass?.user);
    const selT = pills.find((t) => t.id === selId);
    // a group or a single speaker (Music Assistant's type); before the player list is in, the old sound-bars mark
    const pillBody = html`${icon(selT ? playerIcon(selT.type) : 'group', 'i xs')}<span class="pt"><span class="pnm">${showPre ? html`<span class="pl">${pre}</span> ` : nothing}<span class="pn">${name}</span></span> ${dyn
      ? html`<b>· ${!ent && this.hass ? 'not found' : play === 'buffering' ? 'regrouping…' : live ? `${live} speaker${live === 1 ? '' : 's'}` : 'idle'}</b>`
      : rooms ? html`<b>· ${rooms} speaker${rooms === 1 ? '' : 's'} synced</b>` : nothing}</span>`;
    // 2.4: while Music Assistant is offline its speaker and queue controls can't work: greyed out and not tappable (inert)
    const off = this._maOff;
    const view = (id: TabId, child: unknown, grey = false) => html`<div class="view ${grey ? 'ma-off' : ''}" data-view=${id} ?hidden=${this._tab !== id} ?inert=${grey}>${child}</div>`;
    const c = this._config, h = this.hass, q = this.queue, tabs = this.tabs();
    const onlyHeader = isOnlyHeader(c);
    const showHeader = c.show_header !== false;
    const hdrAttr = ent?.attributes ?? {};
    const hdrIdle = !ent || !hdrAttr.media_title || ['off', 'idle', 'unavailable', 'standby'].includes(ent.state);
    const hdrProv = c.header_show_source === true && !hdrIdle ? providerLabel(hdrAttr.media_content_id) : '';
    const hdrApMode = c.header_show_autoplay === true ? autoplayControlMode(!!c._backend?.ext?.autoplay, this._qsnap, this._qsnap?.repeat) : 'hide';
    const hdrApOn = hdrApMode === 'locked' || this._qsnap?.autoplay === true;
    const hdrApModes = hdrApMode !== 'locked' && !!c._backend?.ext?.autoplayMode && !!this.queue.backend?.autoplayOptions;
    const hdrShowVol = c.header_show_volume === true && !!eid;
    const showIcon = c.header_show_icon !== false;
    const showTitle = c.header_show_title !== false;
    const showPlayers = c.header_show_players !== false;
    const showClock = c.header_show_clock !== false;
    const customIcon = String(c.header_icon ?? '').trim();
    const titleText = String(c.title ?? '').trim() || 'Jukebox';
    const hdrVolW = headerVolumeWidth(c.header_volume_width);
    const hdrVolOff = !ent || ent.state === 'unavailable' || ent.state === 'off' || (!!eid && this.speakerGone(eid));
    const hdrVolRo = !canVolume(c, this.hass?.user);
    const hdrMuted = eid ? this.hdrMutedOf(eid) : false;
    const hdrVol = eid ? this.hdrVolOf(eid) : 0;
    const has = (id: TabId) => tabs.some((t) => t.id === id);
    const hasNow = has('now'), hasBrowse = has('browse'), hasSearch = has('search'), hasQueue = has('queue'), hasSpk = has('speakers'), hasKb = has('keyboard');
    return html`
      <ha-card class="app ${onlyHeader ? 'hdr-only' : ''} ${!showHeader ? 'no-hdr' : ''} ${tabs.length <= 1 ? 'one-tab' : ''} ${prefersReducedMotion() ? 'rm' : ''}" style="${c.height ? `--_height:${c.height};` : ''}">
        ${showHeader ? html`<header class="top">
          ${showIcon || showTitle ? html`<div class="brand">${showIcon ? (customIcon ? html`<ha-icon class="brand-i" .icon=${customIcon}></ha-icon>` : icon('disc', 'i brand-i')) : nothing}${showTitle ? html`<span>${titleText}</span>` : nothing}</div>` : nothing}
          ${!showPlayers ? nothing : pills.length ? html`<div class="pills" role="group" aria-label="Players">${pills.map((t) => t.id === selId
              // the selected player: what it plays on and how many speakers, in the active color. A tap on
              // any pill only selects that player; nothing opens (Speakers / Zones is in the bottom bar)
              ? html`<button class="pill sel ${off ? 'ma-off' : ''}" data-target=${t.id} ?disabled=${off} title=${t.name} tabindex="-1" aria-pressed="true" aria-label="${showPre ? `${pre} ${t.name}` : t.name}, selected"
                  @pointerdown=${(e: PointerEvent) => e.preventDefault()} @click=${() => fire(this, 'jukebox-select-target', { id: t.id })}>${pillBody}</button>`
              // another playing or paused player: its name; a tap selects it
              : html`<button class="pill other ${off ? 'ma-off' : ''}" data-target=${t.id} ?disabled=${off} title=${t.name} tabindex="-1" aria-pressed="false" aria-label="${t.name}, ${t.state === 'paused' ? 'paused' : 'playing'}. Select"
                  @pointerdown=${(e: PointerEvent) => e.preventDefault()} @click=${() => fire(this, 'jukebox-select-target', { id: t.id })}>${icon(playerIcon(t.type), 'i xs')}<span class="pn">${t.name}</span></button>`)}
              ${this.unavailableTargets.map((t) => html`<button class="pill other na ma-off" data-target=${`na:${t.entity}`} data-na=${t.entity} disabled aria-disabled="true" title=${t.name} tabindex="-1"
                aria-label="${t.name}, Not Available">${icon(playerIcon('player'), 'i xs')}<span class="pn">${t.name}</span> <b>· Not Available</b></button>`)}
              <button class="pill pmore ${off ? 'ma-off' : ''}" ?disabled=${off} tabindex="-1" aria-haspopup="dialog" aria-label="More players"
                @pointerdown=${(e: PointerEvent) => e.preventDefault()} @click=${() => this.openMorePills()}>${icon('more', 'i xs')}<span>More</span></button></div>`
            // before Music Assistant's player list is in there is nothing to select: the pill only shows what the card plays on
            : html`<div class="pill status ${off ? 'ma-off' : ''}" title=${c.entity!}>${pillBody}</div>`}
          ${volDown() ? html`<span class="lost" role="status" data-status="reconnecting">Reconnecting to Home Assistant…</span>`
            : off ? html`<span class="lost" role="status" data-status="ma-offline">${MA_OFFLINE}</span>`
            : nothing}
          ${!showPlayers || !pills.length ? html`<div class="spacer"></div>` : nothing}
          ${hdrProv ? html`<span class="pv big hdr-src" data-header-source>${hdrProv}</span>` : nothing}
          ${hdrApMode !== 'hide' ? html`<button class="apb hdr-ap ${hdrApOn ? 'on' : ''} ${off ? 'ma-off' : ''}" data-header-autoplay data-state=${hdrApOn ? 'on' : 'off'} tabindex="-1"
            aria-pressed=${hdrApOn ? 'true' : 'false'} aria-disabled=${hdrApMode === 'locked' ? 'true' : nothing} aria-haspopup=${hdrApModes ? 'dialog' : nothing} ?inert=${off}
            title=${hdrApMode === 'locked' ? 'This queue already keeps playing' : hdrApOn ? 'Autoplay is on: more music is added when the queue runs out.' : 'Autoplay is off.'}
            @pointerdown=${(e: PointerEvent) => { e.preventDefault(); if (hdrApModes && !off) this._apHold.down(); }} @pointerup=${() => this._apHold.up()} @pointerleave=${() => this._apHold.up()} @pointercancel=${() => this._apHold.up()}
            @contextmenu=${(e: Event) => e.preventDefault()}
            @click=${() => { const held = this._apHold.takeHeld(); if (hdrApMode === 'locked' || held || off) return; if (isRepeatLocked(this._qsnap?.repeat)) { this.apToast(AUTOPLAY_REPEAT_MSG); return; } this.toggleHdrAutoplay(!hdrApOn); }}>${icon('autoplay', 'i xs')}Radio - Autoplay</button>` : nothing}
          ${hdrShowVol ? html`<div class="hdr-vol ${hdrMuted ? 'muted' : ''} ${hdrVolOff ? 'off' : ''} ${off ? 'ma-off' : ''}" data-header-volume ?data-custom-w=${hdrVolW !== undefined} style=${hdrVolW !== undefined ? `--_hdr-vol-w:${hdrVolW}px` : nothing} ?inert=${off}>
            <button class="hvm" tabindex="-1" aria-label="${hdrMuted ? 'Unmute' : 'Mute'} ${name}" ?disabled=${hdrVolOff || hdrVolRo || off}
              @pointerdown=${(e: PointerEvent) => e.preventDefault()} @click=${() => this.toggleHdrMute(eid!)}>${icon(hdrMuted ? 'volmute' : 'vol')}</button>
            <jb-slider class="hvs" slop="8" .value=${hdrMuted ? 0 : hdrVol} ?disabled=${hdrVolOff || hdrVolRo || off} .label=${`${name} volume`}
              @jb-input=${(e: CustomEvent) => this.onHdrVolInput(eid!, e)} @jb-change=${(e: CustomEvent) => this.onHdrVolChange(eid!, e)}></jb-slider>
            <span class="hvv" data-v=${hdrMuted ? '–' : `${Math.round(hdrVol * 100)}%`}></span>
          </div>` : nothing}
          ${showClock ? html`<div class="clock">${this.timeStr()}</div>` : nothing}
        </header>` : nothing}
        ${!onlyHeader ? html`<main class="np">
          ${hasNow ? view('now', html`<jb-now .hass=${h} .config=${c} .queue=${q} .lyrics=${this.lyrics} .spk=${inlineSpk ? this._spkEl : undefined} ?speakersTab=${hasSpk} .queueTab=${hasQueue} .store=${this.speakers} .maOffline=${off} ?active=${this._tab === 'now' && !this._saver && !this._stage}></jb-now>`) : nothing}
          ${combinedSearchOn(c)
            ? (hasBrowse ? view('browse', html`<jb-search combined .hass=${h} .config=${c} .queue=${q} ?active=${this._tab === 'browse'}></jb-search>`) : nothing)
            : html`${hasBrowse ? view('browse', html`<jb-browse .hass=${h} .config=${c} .queue=${q} ?active=${this._tab === 'browse'}></jb-browse>`) : nothing}
          ${hasSearch ? view('search', html`<jb-search .hass=${h} .config=${c} .queue=${q} ?active=${this._tab === 'search'}></jb-search>`) : nothing}`}
          ${hasQueue ? view('queue', html`<jb-queue .hass=${h} .config=${c} .queue=${q} ?active=${this._tab === 'queue'}></jb-queue>`, off) : nothing}
          ${hasKb ? view('keyboard', html`<div class="kb-stage"><jb-keyboard class="standalone-kb" .collapsible=${false} @jb-key=${this.onStandaloneKey}></jb-keyboard></div>`) : nothing}
          <!-- inside the middle: the fitted header and tab bar stay visible and tappable while the panel is open -->
          <jb-station-confirm .state=${this._stAsk ? { kind: 'station', item: this._stAsk.item, run: () => this.stAnswer(true) } : null}
            .cancel=${() => this.stAnswer(false)}></jb-station-confirm>
          <jb-station .hass=${h} .config=${c} .item=${this._station && this._station.tab === this._tab && !this._saver ? this._station.item : null}></jb-station>
          ${c.show_speakers !== false ? html`<jb-speakers class=${off ? 'ma-off' : ''} ?inert=${off} .hass=${h} .config=${c} .store=${this.speakers} ?open=${this._tab === 'speakers'} ?lift=${!!(this._station && this._station.tab === this._tab && !this._saver)} ?keep=${inlineSpk && this._tab === 'now' && !this._saver}></jb-speakers>` : nothing}
          <jb-hold-sheet .state=${this._sheet} .config=${c} .allowedTargets=${this.allowedTargets} .selectedTarget=${this.selectedTarget}></jb-hold-sheet>
        </main>` : nothing}
        ${!onlyHeader && tabs.length > 1 ? html`<nav class="tabs" role="tablist" style=${`--tabs:${tabs.length}`} @keydown=${this.onTabKey}>
          ${tabs.map((t) => html`<button class="tab ${this._tab === t.id ? 'active' : ''}" role="tab" tabindex=${this._tab === t.id ? '0' : '-1'} data-tab=${t.id}
              aria-selected=${this._tab === t.id ? 'true' : 'false'}
              @pointerdown=${(e: PointerEvent) => e.preventDefault()} @click=${() => { this.closeSheet(); if (t.id === 'browse' && this._tab === 'browse') { const lh = this.libHost(); if (lh) lh.home(); else (this.renderRoot.querySelector('jb-browse') as any)?.goHome?.(); } this._tab = t.id; }}>${icon(t.icon)}<span>${t.label}</span>${t.id === 'queue' && this._qcount
                ? html`<em class="badge">${this._qcount > 99 ? '99+' : this._qcount}</em>` : nothing}</button>`)}
        </nav>` : nothing}
        ${!onlyHeader && this._stage ? this.renderAmbient('stage') : nothing}
        ${!onlyHeader && this._saver && !this.fullSaverShown() ? this.renderAmbient('saver') : nothing}
        ${onlyHeader ? nothing : this.apSheetTpl(false)}
      </ha-card>${!onlyHeader && this._saver && this.fullSaverShown() ? html`<div class="sv-full-layer" popover="manual" data-full-saver=${this._saver}>${this.renderAmbient('saver')}</div>` : nothing}${onlyHeader ? html`<jb-hold-sheet overlay .state=${this._sheet} .config=${c} .allowedTargets=${this.allowedTargets} .selectedTarget=${this.selectedTarget}></jb-hold-sheet>${this.apSheetTpl(true)}` : nothing}`;
  }

  static styles = [tokens, base, screensaverStyles, kbPopupStyles, fullSaverStyles, css`
    /* Full-screen (whole dashboard) screensaver: a browser top-layer popover host around the same .amb view, so no card,
       grid cell or container can trap or clip it. Without the Popover API the .sv-full-fallback class keeps it fixed on top. */
    .sv-full-layer {
      position: fixed; inset: 0; width: 100vw; height: 100vh; max-width: none; max-height: none;
      margin: 0; padding: 0; border: 0; background: transparent; overflow: hidden;
    }
    .sv-full-layer.sv-full-fallback { display: block; z-index: 9999; }
    :host { display: block; height: var(--_height, var(--_fit-h, 100dvh)); min-height: 0; }
    /* standalone Keyboard or Header card that hugs its content (no height set, no fixed-height container) */
    :host([data-kb-auto]), :host([data-header-auto]) { height: auto; }
    /* held to a fixed grid cell (HA Sections rows): built-in keyboard keys never go below the 48 px touch size */
    :host([data-grid-cell]) { --_kh-floor: var(--_touch-min, 48px); }
    .app {
      /* --_fit-h: measured space below the card's top (see fit()); 100dvh only until the first measurement */
      height: calc(var(--_height, var(--_fit-h, 100vh)) / var(--_z, 1)); height: calc(var(--_height, var(--_fit-h, 100dvh)) / var(--_z, 1));
      zoom: var(--_z, 1); /* large-screen scale, set from ResizeObserver; lengths inside are multiplied, so the height is pre-divided */
      display: grid; grid-template-rows: auto minmax(0, 1fr) auto; grid-template-columns: minmax(0, 1fr);
    }
    :host([data-kb-collapsed]) { height: 0; min-height: 0; overflow: hidden; }
    .app.one-tab { grid-template-rows: auto minmax(0, 1fr); }
    .app.no-hdr { grid-template-rows: minmax(0, 1fr) auto; }
    .app.no-hdr.one-tab { grid-template-rows: minmax(0, 1fr); }
    .app.hdr-only { grid-template-rows: minmax(0, 1fr); }
    :host([data-header-auto]) .app.hdr-only { height: auto; grid-template-rows: auto; }
    .app.hdr-only .top { border-bottom: none; padding-top: var(--ha-space-1, 4px); padding-bottom: var(--ha-space-1, 4px); min-height: calc(var(--_touch-min) + 2 * var(--ha-space-1, 4px)); height: 100%; box-sizing: border-box; }
    :host([data-grid-cell]) .app.hdr-only .top { min-height: 0; }
    .app.kb-only { grid-template-rows: minmax(0, 1fr); }
    .kb-stage { height: 100%; width: 100%; box-sizing: border-box; padding: clamp(var(--ha-space-2, 8px), 2cqi, var(--ha-space-4, 16px)); display: flex; flex-direction: column; justify-content: center; gap: var(--ha-space-2, 8px); container-type: size; }
    .standalone-kb { width: 100%; --kh: clamp(var(--_touch-min, 48px), 16cqh, 68px); --kh-wide: clamp(var(--_touch-min, 48px), 17cqh, 68px); --_kh-room: calc((100cqh - 48px) / 5); --kfs: clamp(var(--ha-font-size-l, 16px), 3cqi, var(--ha-font-size-2xl, 24px)); }
    /* auto height: ha-card wraps the keyboard, even padding all around, no empty space above or below the keys */
    :host([data-kb-auto]) .app.kb-only { height: auto; }
    /* .np is a size container (its height ignores its content), so auto height switches it to inline-size */
    :host([data-kb-auto]) .app.kb-only .np { height: auto; overflow: visible; container-type: inline-size; }
    :host([data-kb-auto]) .kb-view { position: relative; inset: auto; }
    :host([data-kb-auto]) .app.kb-only .kb-stage { height: auto; container-type: inline-size; padding: var(--ha-space-3, 12px); justify-content: flex-start; }
    :host([data-kb-auto]) .standalone-kb { --kh: clamp(var(--_touch-min, 48px), 5.5cqi, 60px); --kh-wide: clamp(var(--_touch-min, 48px), 5.5cqi, 60px); --_kh-room: 100vh; }
    .kb-popup-collapsed { display: none; }
    /* Autoplay toast from the Header pill: the shared toast look; fixed over the viewport on a standalone Header card */
    .toast.ap-toast.overlay { position: fixed; }
    .app {
      position: relative; isolation: isolate; overflow: hidden;
      container: jbapp / inline-size; /* the card's own width (e.g. the ~460 px editor preview) decides the header and tab bar, not the screen's */
      /* background, color, border, radius, shadow: owned by ha-card / the HA theme */
      font-family: var(--_font-body); -webkit-font-smoothing: antialiased;
      color: var(--_fg);
      user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
    }
    .top { display: flex; align-items: center; gap: clamp(var(--ha-space-2, 8px), 2.5cqi, var(--ha-space-4, 16px)); padding: var(--ha-space-2, 8px) var(--_pad); min-height: clamp(52px, 8cqi, 60px); /* the 48px pill + 8px above and below: the header keeps its pre-#117 height */ position: relative; z-index: 2;
      background: transparent; border-bottom: var(--ha-border-width-sm, 1px) solid var(--_hairline); }
    .brand { display: flex; align-items: center; gap: var(--ha-space-2, 8px); flex: none; font-family: var(--_font-display); font-weight: var(--ha-font-weight-bold, 700); font-size: clamp(var(--ha-font-size-l, 16px), 4cqi, var(--ha-font-size-xl, 20px)); }
    .brand-i { width: calc(var(--_icon) * 28 / 24); height: calc(var(--_icon) * 28 / 24); color: var(--_active); }
    /* a custom Home Assistant icon is the same size and colour as the default disc icon */
    ha-icon.brand-i { --mdc-icon-size: calc(var(--_icon) * 28 / 24); display: inline-flex; align-items: center; justify-content: center; flex: none; }
    /* #117 fluid speaker pill: it shrinks with the header. The parts that no longer fit drop out whole, least important first
       ("· 3 speakers synced", then "Playing on:"); they wrap onto a second line that the one-line box hides, so nothing is cut in half.
       The speaker name always stays (a long one ends in "…", like every item name). No width breakpoints. */
    .pill { white-space: nowrap; display: flex; align-items: center; gap: var(--ha-space-2, 8px); padding: var(--ha-space-1, 4px) clamp(var(--ha-space-3, 12px), 2.5cqi, var(--ha-space-4, 16px));
      flex: 0 1 auto; min-width: var(--_touch-min); overflow: hidden; border-radius: var(--ha-border-radius-pill, 9999px); background: var(--_chip-bg);
      border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-medium, 500); }
    .pill .pt, .pill .pnm { display: flex; flex-wrap: wrap; align-items: center; column-gap: .3em; min-width: 0; height: 1lh; overflow: hidden; }
    .pill .pt { flex: 0 1 auto; }
    /* the words keep their reading order ("Playing on:" then the group name); the name is laid out first (order) and the row is reversed,
       so "Playing on:" is the part that wraps away when there is no room, while it still reads before the name */
    .pill .pnm { flex-direction: row-reverse; justify-content: flex-end; flex: 0 1 auto; }
    .pill .pn { order: -1; }
    .pill .pn { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .pill b { font-weight: var(--ha-font-weight-medium, 500); color: var(--_muted); }
    .pill .pl { font-weight: var(--ha-font-weight-medium, 500); color: var(--_muted); }
    .pill .pc { width: calc(var(--_icon) * 14 / 24); height: calc(var(--_icon) * 14 / 24); opacity: .7; margin-left: -2px; }
    .lost { margin-left: var(--ha-space-2, 8px); font-size: var(--ha-font-size-m, 14px); color: var(--_muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
    .pill { color: var(--_fg); min-height: var(--_touch-min); cursor: pointer; } .pill:active { background: var(--_chip-sel); }
    /* 2.4: Music Assistant is offline: its speaker and queue controls are greyed out (and inert) until it is back */
    .ma-off { opacity: var(--_dim); filter: grayscale(1); pointer-events: none; }
    .pill.ma-off { cursor: default; }
    /* A Not Available pill: not the Music Assistant offline fade. The button still carries .ma-off
       (it is disabled and does nothing), but the fade and grayscale are left off so the name and
       "Not Available" stay readable. The name keeps the same colour as the other unselected pills
       (.pill already uses --_fg). "Not Available" is --secondary-text-color (.pill b already uses
       --_muted). The icon uses --disabled-text-color, like ha-control-button:disabled. */
    .pills .pill.na { opacity: 1; filter: none; }
    .pills .pill.na b { color: var(--_muted); opacity: 1; }
    .pills .pill.na .i { color: var(--_disabled); }
    /* one speaker: no Speakers / Zones tab, so the pill is status only (not a control) */
    .pill.status { cursor: default; } .pill.status:active { background: var(--_chip-bg); }
    .spacer { flex: 1; }
    /* SOW 30 Nov 2026: the row of player pills. One row: the pills wrap inside a one-pill-high box and fitPills() hides the
       ones that wrap (listed under More). The selected pill is today's pill in the active color and may shrink like it did;
       the others keep their whole name. No set widths. */
    .pills { flex: 1 1 0; min-width: 0; display: flex; flex-wrap: nowrap; align-items: center; align-content: flex-start; gap: var(--ha-space-2, 8px);
      max-height: var(--_touch-min); overflow: hidden; }
    .pills .pill { flex: none; }
    .pills .pill.sel { flex: 0 1 auto; max-width: 100%; background: var(--_active); color: var(--_on-accent); border-color: var(--_active); }
    .pills .pill.sel .pl, .pills .pill.sel b { color: inherit; opacity: .85; }
    /* Phase 2.4: the selected pill is always one line; a count or prefix that does not fit beside the name is left out */
    .pills .pill.sel .pt, .pills .pill.sel .pnm { flex-wrap: nowrap; }
    .pills .pill.sel[data-tight] b, .pills .pill.sel[data-tight] .pl { display: none; }
    .pills .pill.sel:active { background: color-mix(in srgb, var(--_active) 80%, var(--_fg)); }
    .pills .pill.sel.status:active { background: var(--_active); }
    .pills .pill.other .pn { order: 0; }
    .pills .pill[data-over] { display: none; }
    .pills .pmore { order: 1; }
    .pills .pmore:not([data-on]) { display: none; }
    .hdr-src { flex: none; display: inline-block; width: max-content; max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-size: var(--ha-font-size-s, 12px); font-weight: var(--ha-font-weight-bold, 700); letter-spacing: .04em; text-transform: uppercase;
      padding: var(--ha-space-1, 4px) var(--ha-space-2, 8px); border-radius: var(--ha-border-radius-pill, 9999px); color: var(--_prov-fg); border: var(--ha-border-width-sm, 1px) solid var(--_prov-border); background: var(--_prov-bg); white-space: nowrap; }
    .hdr-ap { flex: none; display: inline-flex; align-items: center; min-height: var(--_touch-min); gap: var(--ha-space-2, 8px); white-space: nowrap;
      font-size: var(--ha-font-size-s, 12px); font-weight: var(--ha-font-weight-bold, 700); letter-spacing: .06em; text-transform: uppercase;
      padding: var(--ha-space-1, 4px) var(--ha-space-2, 8px); border-radius: var(--ha-border-radius-pill, 9999px); background: var(--_chip-sel); border: var(--ha-border-width-sm, 1px) solid var(--_hairline); color: var(--_muted); }
    .hdr-ap.on { background: var(--_active); color: var(--_on-accent); border-color: var(--_active); }
    .hdr-vol { flex: none; display: inline-flex; align-items: center; gap: var(--ha-space-1, 4px); min-height: var(--_touch-min); }
    .hdr-vol .hvm { width: var(--_touch-min); height: var(--_touch-min); display: grid; place-items: center; color: var(--_active); border-radius: var(--ha-border-radius-circle, 50%); flex: none; }
    .hdr-vol .hvm .i { width: calc(var(--_icon) * 20 / 24); height: calc(var(--_icon) * 20 / 24); }
    /* a custom width: the slider may shrink so a wide width never pushes the header past the card */
    .hdr-vol[data-custom-w] { flex: 0 1 auto; min-width: 0; max-width: 100%; }
    .hdr-vol[data-custom-w] .hvs { width: var(--_hdr-vol-w); max-width: 100%; flex: 0 1 auto; min-width: 0; }
    .hdr-vol .hvs { width: clamp(var(--ha-space-16, 64px), 8cqi, var(--ha-space-20, 80px)); --_slider-h: calc(var(--ha-space-2, 8px) - var(--ha-border-width-sm, 1px)); --_slider-knob: calc(var(--ha-space-6, 24px) - var(--ha-border-width-md, 2px)); --_slider-hit: var(--_touch-min); flex: none; }
    .hdr-vol .hvv { min-width: 4ch; font-size: var(--ha-font-size-s, 12px); color: var(--_muted); text-align: right; font-variant-numeric: tabular-nums; flex: none; }
    .hdr-vol .hvv::after { content: attr(data-v); }
    .hdr-vol.muted .hvs { opacity: var(--_dim); }
    .hdr-vol.off .hvm, .hdr-vol.off .hvv, .hdr-vol .hvm:disabled { color: var(--_disabled); }
    .hdr-vol.off { opacity: var(--_dim); }
    .clock { white-space: nowrap; flex: none; font-size: clamp(var(--ha-font-size-l, 16px), 3.5cqi, var(--ha-font-size-xl, 20px)); font-weight: var(--ha-font-weight-medium, 500); font-variant-numeric: tabular-nums; }
    .np { container: np / size; min-height: 0; position: relative; overflow: hidden; background: transparent; }
    /* Now Playing, Library, Search, Queue and the detail pages are plain HA card surfaces: ha-card paints the one surface (album art is a background on the screensaver only). */
    .view { position: absolute; inset: 0; z-index: 1; }
    .np:has([kb-popup-open]) { z-index: 90; overflow: visible; }
    .view:has([kb-popup-open]) { z-index: 90; }
    .view[hidden] { display: none; }
    .badge { position: absolute; top: var(--_space-1-5); left: calc(50% + var(--ha-space-2, 8px)); min-width: 20px; height: 20px; padding: 0 var(--ha-space-2, 8px); border-radius: var(--ha-border-radius-md, 8px); background: var(--_active);
      color: var(--_on-accent); font-style: normal; font-size: var(--ha-font-size-s, 12px); font-weight: var(--ha-font-weight-bold, 700); display: grid; place-items: center; font-variant-numeric: tabular-nums; }
    /* ---- Stage: the same shared view (see renderAmbient), opened from Now Playing; it sits under the screensaver ---- */
    :host(:fullscreen), :host(:-webkit-full-screen) { background: var(--_bg); }
    .amb.stage { z-index: 45; }
    /* Tab bar (0.5.0, segmented): one rounded translucent track on the theme footer, equal segments with hairline
       dividers, the active segment using the theme primary. Only colour/transform transitions (no layout, no blur). */
    .tabs { display: grid; grid-template-columns: repeat(var(--tabs, 4), minmax(0, 1fr)); gap: var(--ha-space-1, 4px);
      /* #121 the track (::before) sits --_track-out outside the tab buttons on every side, derived from the bar's own padding */
      --_tabs-pt: var(--ha-space-3, 12px); --_tabs-pb: var(--ha-space-3, 12px); --_track-out: var(--ha-space-1, 4px);
      padding: var(--_tabs-pt) calc(var(--_pad) + var(--_track-out)) calc(var(--_tabs-pb) + env(safe-area-inset-bottom)); background: transparent;
      border-top: var(--ha-border-width-sm, 1px) solid var(--_hairline); position: relative; z-index: 2; }
    .tabs::before { content: ""; position: absolute; top: calc(var(--_tabs-pt) - var(--_track-out)); left: var(--_pad); right: var(--_pad); bottom: calc(var(--_tabs-pb) - var(--_track-out) + env(safe-area-inset-bottom));
      border-radius: var(--ha-border-radius-xl, 16px); background: var(--_chip-bg); border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); pointer-events: none; }
    .tab { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--ha-space-1, 4px); min-width: 0; min-height: 58px;
      padding: var(--ha-space-1, 4px); border-radius: var(--ha-border-radius-xl, 16px); background: transparent; border: 0;
      color: var(--_muted); font-size: var(--ha-font-size-l, 16px); font-weight: var(--ha-font-weight-medium, 500); line-height: var(--ha-line-height-condensed, 1.2); letter-spacing: .01em; position: relative;
      transition: background-color var(--_t-fast) ease, color var(--_t-fast) ease, transform var(--_t-fast) ease; }
    /* #117 fluid tab labels: the size follows the card's width and a long label wraps (centred) instead of being cut */
    .tab { font-size: clamp(var(--ha-font-size-s, 12px), 2.6cqi, var(--ha-font-size-l, 16px)); letter-spacing: clamp(0px, .05cqi, .01em); }
    /* Tab labels stay on one line; a long custom name ends in … instead of wrapping or making the tab bar taller */
    .tab span { max-width: 100%; min-width: 0; white-space: nowrap; text-align: center; overflow: hidden; text-overflow: ellipsis; }
    .tab .i { width: clamp(calc(var(--_icon) * 26 / 24), 5cqi, calc(var(--_icon) * 30 / 24)); height: clamp(calc(var(--_icon) * 26 / 24), 5cqi, calc(var(--_icon) * 30 / 24)); }
    .tab + .tab::before { content: ""; position: absolute; left: -2.5px; top: 25%; bottom: 25%; width: 1px; background: var(--_hairline); transition: opacity var(--_t-fast) ease; }
    .tab.active::before, .tab.active + .tab::before, .tab:hover::before, .tab:hover + .tab::before { opacity: 0; }
    @media (hover: hover) { .tab:hover { background: var(--_chip-sel); color: var(--_fg); } }
    .tab:active { transform: scale(.97); background: var(--_chip-sel); color: var(--_fg); }
    /* selected tab: HA sidebar pattern: --sidebar-selected-icon-color text/icon on a tint of that colour at --dark-divider-opacity */
    .tab.active, .tab.active:hover, .tab.active:active { background: color-mix(in srgb, var(--sidebar-selected-icon-color, var(--primary-color, #03a9f4)) calc(var(--dark-divider-opacity, 0.12) * 100%), transparent); color: var(--sidebar-selected-icon-color, var(--primary-color, #03a9f4)); }
    .tab:focus-visible { outline: var(--ha-border-width-md, 2px) solid var(--_active); outline-offset: 3px; }
    .tab .badge { top: 4px; left: calc(50% + 6px); }
    /* 0.7.9 #58: a narrow card on a wide screen (the editor preview): the pill keeps "Playing on: <player>", the tab labels stay whole.
       0.7.12 fluid: gate and breakpoints follow the card's jbapp width, not the window. */
    .tabs { gap: clamp(2px, .5cqi, var(--ha-space-1, 4px)); }
    /* short panels (fitted height < 700 / < 560 px): tighter header and tab bar so the middle keeps the room */
    :host([data-fit]) .top { min-height: 50px; padding-top: var(--ha-space-2, 8px); padding-bottom: var(--ha-space-2, 8px); }
    :host([data-fit]) .brand { font-size: var(--ha-font-size-xl, 20px); } :host([data-fit]) .brand-i { width: var(--_icon); height: var(--_icon); } :host([data-fit]) ha-icon.brand-i { --mdc-icon-size: var(--_icon); } :host([data-fit]) .clock { font-size: var(--ha-font-size-xl, 20px); }
    :host([data-fit]) .pill { font-size: var(--ha-font-size-m, 14px); }
    :host([data-fit]) .tabs { gap: var(--ha-space-1, 4px); --_tabs-pt: var(--ha-space-2, 8px); --_tabs-pb: var(--ha-space-2, 8px); }
    :host([data-fit]) .tabs::before { border-radius: var(--ha-border-radius-xl, 16px); }
    :host([data-fit]) .tab { min-height: 50px; padding: var(--ha-space-1, 4px); gap: var(--ha-space-1, 4px); font-size: var(--ha-font-size-m, 14px); border-radius: var(--ha-border-radius-lg, 12px); } :host([data-fit]) .tab .i { width: var(--_icon); height: var(--_icon); }
    :host([data-fit]) .tab + .tab::before { left: -2px; }
    :host([data-fit=tiny]) .top { min-height: 44px; padding-top: var(--ha-space-1, 4px); padding-bottom: var(--ha-space-1, 4px); }
    /* tiny (< 560 px tall): one row, icon + label side by side; the label wraps rather than going away on a narrow card */
        :host([data-fit=tiny]) .tabs::before { border-radius: var(--ha-border-radius-xl, 16px); }
    :host([data-fit=tiny]) .tab { flex-direction: row; gap: var(--ha-space-2, 8px); min-height: var(--_touch-min); font-size: var(--ha-font-size-m, 14px); border-radius: var(--ha-border-radius-lg, 12px); }
    :host([data-fit=tiny]) .tab .i { width: calc(var(--_icon) * 22 / 24); height: calc(var(--_icon) * 22 / 24); }
    @container jbapp (max-width: 380px) {
      .top { gap: var(--ha-space-1, 4px); padding: var(--ha-space-1, 4px) var(--ha-space-2, 8px); min-height: 44px; }
      .brand span { display: none; }
      .clock { font-size: var(--ha-font-size-m, 14px); }
    }
    :host([data-fit=tiny]) .tab .badge { position: static; min-width: 18px; height: 18px; padding: 0 var(--ha-space-1, 4px); font-size: var(--ha-font-size-xs, 10px); flex: none; }
  `];
}
defineElement('jukebox-card', JukeboxCard);

(window as any).customCards = (window as any).customCards || [];
if (!(window as any).customCards.some((c: any) => c.type === 'jukebox-card'))
  (window as any).customCards.push({ type: 'jukebox-card', name: 'Jukebox Kiosk', description: 'A touchscreen Jukebox music player for Home Assistant', preview: false });
// eslint-disable-next-line no-console
console.info(`%c JUKEBOX-CARD %c ${VERSION} `, 'font-weight:700', '');
