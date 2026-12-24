import { LitElement, html, css } from 'lit';
import type { HomeAssistant, JukeboxCardConfig, RoomConfig, TabId } from './types';
import { defineElement } from './define';
import { CATEGORIES, DEFAULT_CATEGORIES } from './search-categories';
import { LIBRARY_ROWS, DEFAULT_ROWS, rowName } from './discover';
import { RADIO_MODES, MODE_LABEL } from './radio-browse';
import { TILES, configuredTiles, LIBRARY_CATS, DEFAULT_LIBRARY_CATEGORIES, libraryCategories, libraryTabLabel, searchTabOn, tabLabel, DEFAULT_TAB_ORDER, DEFAULT_TAB_LABELS, orderedTabIds, DEFAULT_LIBRARY_COLUMNS, LIBRARY_COLUMNS_MIN, LIBRARY_COLUMNS_MAX, EDITOR_VIEW_SECTIONS, editorViewValue, collectLibraryViews } from './library-home';
import { speakersTabOn } from './speakers-tab';
import { isOnlyHeader } from './grid-options';

/**
 * Visual editor built on HA's <ha-form>. YAML remains the reference (see README).
 * Rooms are edited as an entity multi-select; custom room names/icons set in YAML are preserved.
 * Sections are ha-form "expandable" groups with flatten: true, so the saved config stays flat.
 * Wording rule: every label and choice is plain on-screen text (no internal names, codes or version numbers).
 */
export const SAVER_PRESETS = [0, 1, 5, 10, 15, 30, 60];
export const SAVER_MAX = 1440;
const saverLabel = (m: number) => (m === 0 ? 'Off' : m === 60 ? '1 hour' : `${m} minute${m === 1 ? '' : 's'}`);

/** screensaver_minutes as an editor value: presets plus whatever (valid) custom value the config already has */
export function saverOptions(current?: number) {
  const opts = SAVER_PRESETS.map((m) => ({ value: String(m), label: saverLabel(m) }));
  if (typeof current === 'number' && Number.isFinite(current) && !SAVER_PRESETS.includes(current))
    opts.push({ value: String(current), label: `${current} minutes (custom)` });
  return opts;
}
/** select/custom text → whole minutes 0..1440; anything unusable falls back to the default 10 */
export function parseSaver(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').trim().replace(/\s*(min(utes?)?|m)$/i, ''));
  if (!Number.isFinite(n)) return 10;
  return Math.max(0, Math.min(SAVER_MAX, Math.round(n)));
}

/** v0.7 Discover row options: MA's library rows plus any custom ids (e.g. provider:id) already in the config */
export function discoverOptions(current?: unknown) {
  const ids: string[] = [...LIBRARY_ROWS];
  if (Array.isArray(current)) for (const x of current) if (typeof x === 'string' && x.trim() && !ids.includes(x.trim())) ids.push(x.trim());
  return ids.map((id) => ({ value: id, label: id.includes(':') ? `${rowName(id.slice(id.indexOf(':') + 1))} (${id.slice(0, id.indexOf(':'))})` : rowName(id) }));
}
const sameList = (a: unknown, b: readonly string[]) => Array.isArray(a) && a.length === b.length && a.every((x, i) => x === b[i]);

/** Start tab choices: the bottom-bar names (Search only exists as its own tab in the separate layout).
 *  Speakers / Zones is offered only when the card would show that tab (the same speakersTabOn check). */
export function startTabOptions(c: Partial<JukeboxCardConfig> = {}, hass?: HomeAssistant) {
  const onlySpk = c.show_speakers !== false
    && c.show_now_playing === false
    && c.show_library === false
    && c.show_queue === false
    && c.show_search === false
    && c.show_keyboard !== true;
  const all: Record<TabId, { value: TabId; label: string } | null> = {
    now: c.show_now_playing !== false ? { value: 'now', label: tabLabel(c, 'now') } : null,
    speakers: c.show_speakers !== false && (onlySpk || speakersTabOn(c as JukeboxCardConfig, hass)) ? { value: 'speakers', label: tabLabel(c, 'speakers') } : null,
    browse: c.show_library !== false ? { value: 'browse', label: libraryTabLabel(c) } : null,
    search: searchTabOn(c) ? { value: 'search', label: tabLabel(c, 'search') } : null,
    queue: c.show_queue !== false ? { value: 'queue', label: tabLabel(c, 'queue') } : null,
    keyboard: c.show_keyboard === true ? { value: 'keyboard', label: tabLabel(c, 'keyboard') } : null,
  };
  return orderedTabIds(c).map((id) => all[id]).filter((o): o is { value: TabId; label: string } => o !== null);
}
/** The section switch behind each bottom tab, and whether that tab is on by default. */
const TAB_SWITCH: Record<TabId, { key: 'show_now_playing' | 'show_speakers' | 'show_library' | 'show_search' | 'show_queue' | 'show_keyboard'; on: boolean }> = {
  now: { key: 'show_now_playing', on: true },
  speakers: { key: 'show_speakers', on: true },
  browse: { key: 'show_library', on: true },
  search: { key: 'show_search', on: true },
  queue: { key: 'show_queue', on: true },
  keyboard: { key: 'show_keyboard', on: false },
};
const isTabId = (x: unknown): x is TabId => (DEFAULT_TAB_ORDER as readonly unknown[]).includes(x);
/** Section tabs switched on (Search counts by its own switch, also when it is the search box inside Library), in the configured order. */
export function enabledSectionTabs(c: Partial<JukeboxCardConfig> = {}): TabId[] {
  return orderedTabIds(c).filter((id) => { const sw = TAB_SWITCH[id]; return sw.on ? (c as any)[sw.key] !== false : (c as any)[sw.key] === true; });
}
/** The Start tab the editor shows when none is saved: the first enabled tab in the configured order. */
export function shownStartTab(c: Partial<JukeboxCardConfig> = {}, hass?: HomeAssistant): string {
  return startTabOptions(c, hass)[0]?.value ?? 'now';
}
const sel = (options: Array<{ value: string; label: string }>) => ({ select: { options, mode: 'dropdown' } });
/** HA's entity picker limited to Music Assistant players: the same rule as ma-player.ts (entity registry platform
 *  music_assistant); HA's selector `integration` filter checks exactly that (frontend src/data/selector.ts filterSelectorEntities). */
const maPlayers = (multiple = false) => ({ entity: { filter: { domain: 'media_player', integration: 'music_assistant' }, ...(multiple ? { multiple: true } : {}) } });
const kioskMediaPlayers = () => ({ entity: { filter: { domain: 'media_player', integration: 'jukebox_kiosk' } } });

export function editorSchema(c: Partial<JukeboxCardConfig> = {}, hass?: HomeAssistant) {
  const compactNp = c.now_playing_layout === 'compact_narrow';
  return [
    { name: 'entity', selector: maPlayers() },
    { name: 'media_player_entity', selector: kioskMediaPlayers() },
    { name: 'rooms', selector: maPlayers(true) },
    {
      type: 'expandable', name: 'sections', title: 'Sections', icon: 'mdi:view-grid-outline', flatten: true,
      schema: [
        { name: 'show_header', selector: { boolean: {} } },
        { name: 'section_tabs', selector: { select: { multiple: true, reorder: true, mode: 'list', options: [
          { value: 'now', label: tabLabel(c, 'now') },
          { value: 'speakers', label: tabLabel(c, 'speakers') },
          { value: 'browse', label: libraryTabLabel(c) },
          { value: 'search', label: tabLabel(c, 'search') },
          { value: 'queue', label: tabLabel(c, 'queue') },
          { value: 'keyboard', label: tabLabel(c, 'keyboard') },
        ] } } },
        {
          type: 'expandable', name: 'section_names', title: 'Section names', icon: 'mdi:form-textbox', flatten: true,
          schema: DEFAULT_TAB_ORDER.map((id) => ({ name: `tab_label_${id}`, selector: { text: {} } })),
        },
      ],
    },
    {
      type: 'expandable', name: 'header_controls', title: 'Header', icon: 'mdi:page-layout-header', flatten: true,
      schema: [
        { name: 'header_show_icon', selector: { boolean: {} } },
        { name: 'header_icon', selector: { icon: {} } },
        { name: 'header_show_title', selector: { boolean: {} } },
        { name: 'title', selector: { text: {} } },
        { name: 'header_show_players', selector: { boolean: {} } },
        { name: 'header_show_source', selector: { boolean: {} } },
        { name: 'header_show_autoplay', selector: { boolean: {} } },
        { name: 'header_show_volume', selector: { boolean: {} } },
        { name: 'header_volume_width', selector: { number: { min: 60, max: 400, step: 1, mode: 'box', unit_of_measurement: 'px' } } },
        { name: 'header_show_clock', selector: { boolean: {} } },
      ],
    },
    {
      type: 'expandable', name: 'now_playing_controls', title: 'Now Playing', icon: 'mdi:music-circle-outline', flatten: true,
      schema: [
        { name: 'now_playing_layout', selector: { select: { options: [{ value: 'full', label: 'Full' }, { value: 'compact_narrow', label: 'Compact Narrow Card' }], mode: 'list' } } },
        // Compact Narrow Card has no Music source or Autoplay: both show off and unavailable (HA's own disabled switch) while it is chosen
        { name: 'now_playing_show_source', selector: { boolean: {} }, ...(compactNp ? { disabled: true } : {}) },
        { name: 'now_playing_show_autoplay', selector: { boolean: {} }, ...(compactNp ? { disabled: true } : {}) },
        { name: 'now_playing_show_volume', selector: { boolean: {} } },
        // Compact Narrow Card has no "Playing on" pill: shown off and unavailable while it is chosen
        { name: 'now_playing_show_playing_on', selector: { boolean: {} }, ...(compactNp ? { disabled: true } : {}) },
      ],
    },
    {
      type: 'expandable', name: 'queue_controls', title: 'Queue', icon: 'mdi:playlist-music', flatten: true,
      schema: [
        { name: 'queue_show_autoplay', selector: { boolean: {} } },
      ],
    },
    {
      type: 'expandable', name: 'display', title: 'Display', icon: 'mdi:monitor', flatten: true, expanded: true,
      schema: [
        { name: 'default_tab', selector: sel(startTabOptions(c, hass)) },
        { name: 'screensaver_minutes', selector: { select: { options: saverOptions(c.screensaver_minutes), mode: 'dropdown', custom_value: true } } },
        { name: 'screensaver_lyrics', selector: { boolean: {} } },
      ],
    },
    {
      type: 'expandable', name: 'speakers', title: 'Speakers', icon: 'mdi:speaker-multiple', flatten: true,
      schema: [
        // "How speakers work" is gone (every card works the way "Choose speakers" did), so Groups to play on is always shown, first
        { name: 'targets', selector: maPlayers(true) },
        { name: 'grouping', selector: sel([{ value: 'admins', label: 'Admins' }, { value: 'everyone', label: 'Everyone' }, { value: 'nobody', label: 'Nobody' }]) },
        { name: 'grouping_users', selector: { text: {} } },
        { name: 'guest_access', selector: sel([{ value: 'volume', label: 'Can change the volume and mute' }, { value: 'none', label: 'Can only look' }]) },
        { name: 'leader_drop', selector: sel([
          { value: 'allow', label: 'Allow: the music keeps playing on the other speakers after a short pause' },
          { value: 'block', label: "Don't allow: drop the other speakers first" }]) },
        { name: 'confirm_drop', selector: { boolean: {} } },
        { name: 'sync_player_across_dashboard', selector: { boolean: {} } },
      ],
    },
    {
      type: 'expandable', name: 'lyrics', title: 'Lyrics', icon: 'mdi:text-box-outline', flatten: true,
      schema: [
        { name: 'show_lyrics', selector: { boolean: {} } },
        { name: 'lyrics_seek', selector: { boolean: {} } },
        { name: 'lyrics_offset_ms', selector: { number: { min: -5000, max: 5000, step: 100, mode: 'box', unit_of_measurement: 'ms' } } },
      ],
    },
    {
      type: 'expandable', name: 'advanced', title: 'Search', icon: 'mdi:magnify', flatten: true,
      schema: [
        { name: 'limit', selector: { number: { min: 1, max: 25, mode: 'box' } } },
        { name: 'search_categories', selector: { select: { multiple: true, reorder: true, mode: 'list', options: CATEGORIES.map((x) => ({ value: x.key, label: x.label })) } } },
        { name: 'search_default_category', selector: sel([{ value: 'all', label: 'All' }, ...CATEGORIES.map((x) => ({ value: x.key, label: x.label }))]) },
        { name: 'search_sources', selector: { boolean: {} } },
        { name: 'search_filters', selector: { boolean: {} } },
        { name: 'library_first', selector: { boolean: {} } },
      ],
    },
    {
      type: 'expandable', name: 'keyboard_settings', title: 'Keyboard', icon: 'mdi:keyboard', flatten: true,
      schema: [
        { name: 'keyboard', selector: sel([{ value: 'on_screen', label: 'On-screen keyboard' }, { value: 'system', label: 'System keyboard' }, { value: 'card', label: 'Use the keyboard card' }]) },
        { name: 'keyboard_display', selector: sel([{ value: 'always', label: 'Always on screen' }, { value: 'popup', label: 'Pop up on tap' }]) },
      ],
    },
    {
      type: 'expandable', name: 'library', title: 'Library', icon: 'mdi:view-grid-outline', flatten: true,
      schema: [
        { name: 'library_layout', selector: sel([
          { value: 'combined', label: 'One Library tab with the search box and category buttons' },
          { value: 'separate', label: 'Separate Library and Search tabs' }]) },
        { name: 'library_show_search', selector: { boolean: {} } },
        { name: 'library_categories', selector: { select: { multiple: true, reorder: true, mode: 'list', options: LIBRARY_CATS.map((x) => ({ value: x.id, label: DEFAULT_LIBRARY_CATEGORIES.includes(x.id) ? x.label : `${x.label} (optional)` })) } } },
        ...EDITOR_VIEW_SECTIONS.map((s) => ({ name: `view_${s.id}`, selector: sel([{ value: 'rows', label: 'Rows' }, { value: 'tiles', label: 'Tiles' }]) })),
        { name: 'library_columns', selector: { number: { min: LIBRARY_COLUMNS_MIN, max: LIBRARY_COLUMNS_MAX, step: 1, mode: 'box' } } },
        { name: 'library_home', selector: { boolean: {} } },
        { name: 'library_tiles', selector: { select: { multiple: true, reorder: true, mode: 'list', options: TILES.map((t) => ({ value: t.id, label: t.optIn ? `${t.label} (optional)` : t.label })) } } },
        { name: 'browse_limit', selector: { number: { min: 10, max: 500, mode: 'box' } } },
        { name: 'discover', selector: { select: { multiple: true, reorder: true, mode: 'list', custom_value: true, options: discoverOptions(c.discover) } } },
        { name: 'radio_browse', selector: { select: { multiple: true, reorder: true, mode: 'list', options: RADIO_MODES.map((m) => ({ value: m, label: MODE_LABEL[m] })) } } },
        { name: 'radio_country', selector: { text: {} } },
        { name: 'radio_favorites_only', selector: { boolean: {} } },
      ],
    },
  ];
}
export const LABELS: Record<string, string> = {
  entity: 'Player',
  media_player_entity: 'Media Player Entity',
  rooms: 'Speaker volume sliders',
  show_header: 'Header',
  show_now_playing: 'Now Playing',
  show_speakers: 'Speakers / Zones',
  show_library: 'Library',
  show_search: 'Search',
  show_queue: 'Queue',
  show_keyboard: 'Keyboard',
  section_tabs: 'Section tabs (in this order)',
  header_show_icon: 'Icon',
  header_icon: 'Custom icon (empty = default disc)',
  header_show_title: 'Title',
  title: 'Title text (empty = Jukebox)',
  header_show_players: 'Player pills',
  header_show_source: 'Music source',
  header_show_autoplay: 'Autoplay',
  header_show_volume: 'Master volume',
  header_volume_width: 'Volume slider width (empty = default)',
  header_show_clock: 'Clock',
  now_playing_layout: 'Now Playing layout',
  now_playing_show_source: 'Music source',
  now_playing_show_autoplay: 'Autoplay',
  now_playing_show_volume: 'Master volume',
  now_playing_show_playing_on: 'Playing on',
  queue_show_autoplay: 'Autoplay',
  default_tab: 'Start tab',
  screensaver_minutes: 'Screensaver after (pick, or type minutes up to 1440)',
  screensaver_lyrics: 'Lyrics on the screensaver',
  targets: 'Groups to play on (empty = every player Music Assistant shows)',
  grouping: 'Who may change speakers',
  grouping_users: 'Also allow these people (names, separated by commas)',
  guest_access: 'Everyone else',
  leader_drop: 'Removing the main speaker from a group',
  confirm_drop: 'Ask before dropping speakers or adding a speaker from another group (off = a short message instead)',
  sync_player_across_dashboard: 'Sync selected speaker across dashboard',
  show_lyrics: 'Lyrics (on the album art, full screen and the screensaver)',
  lyrics_seek: 'Press and hold a lyrics line to jump there',
  lyrics_offset_ms: 'Lyrics timing (+ shows lines sooner)',
  limit: 'Search results per type',
  search_categories: 'Search categories (in this order)',
  search_default_category: 'Search opens on',
  search_sources: 'Source buttons under the search box (All, Library and each music service)',
  search_filters: 'Search filters ("Search in" on artist pages, Library filter, Clear filters)',
  library_first: 'Show your library first in search results',
  keyboard: 'Keyboard type',
  keyboard_display: 'Keyboard display mode',
  library_show_search: 'Show search box',
  library_layout: 'Library layout',
  ...Object.fromEntries(DEFAULT_TAB_ORDER.map((id) => [`tab_label_${id}`, `${DEFAULT_TAB_LABELS[id]} (empty = ${DEFAULT_TAB_LABELS[id]})`])),
  library_categories: 'Library category buttons (in this order)',
  library_columns: 'Tiles across',
  // #146: one plain question per section (Show <section> as), using the section names from EDITOR_VIEW_SECTIONS; the choices are Rows and Tiles
  ...Object.fromEntries(EDITOR_VIEW_SECTIONS.map((s) => [`view_${s.id}`, `Show ${s.label} as`])),
  library_home: 'Separate tabs only: open the Library tab on big shortcut tiles',
  library_tiles: 'Separate tabs only: Library tiles (in this order)',
  browse_limit: 'Items per Library page',
  discover: 'Discover rows in the Library (none = off)',
  radio_browse: 'Radio: browse stations by (none = off)',
  radio_country: 'Radio country code (for example us; empty = your Home Assistant country)',
  radio_favorites_only: 'Radio: only show favourite stations',
};
/** defaults shown for unset options, never written back unless the user changes them */
export const SHOWN_DEFAULTS = {
  show_header: true, show_now_playing: true, show_speakers: true, show_library: true, show_search: true, show_queue: true, show_keyboard: false,
  header_show_source: false, header_show_autoplay: false, header_show_volume: false,
  header_show_icon: true, header_show_title: true, header_show_players: true, header_show_clock: true,
  now_playing_layout: 'full',
  now_playing_show_source: true, now_playing_show_autoplay: true, now_playing_show_volume: true, now_playing_show_playing_on: false,
  default_tab: 'now',
  show_lyrics: true, screensaver_lyrics: true, lyrics_seek: true,
  radio_favorites_only: false, library_home: false, library_columns: DEFAULT_LIBRARY_COLUMNS, library_layout: 'combined', search_sources: true, search_filters: true, library_first: true, keyboard: 'on_screen', keyboard_display: 'always', library_show_search: true, queue_show_autoplay: true, grouping: 'admins', guest_access: 'volume', leader_drop: 'allow', confirm_drop: false, sync_player_across_dashboard: false,
};
const COMPACT_NP_OFF = ['now_playing_show_source', 'now_playing_show_autoplay', 'now_playing_show_playing_on'] as const;
const roomEntity = (r: RoomConfig | string) => (typeof r === 'string' ? r : r.entity);

/** Header volume slider width as saved: whole px 60..400; empty or not a number = undefined (the key goes, default width) */
export function clampHeaderVolumeWidth(raw: unknown): number | undefined {
  const n = typeof raw === 'number' || (typeof raw === 'string' && raw.trim() !== '') ? Math.round(Number(raw)) : NaN;
  return Number.isFinite(n) ? Math.max(60, Math.min(400, n)) : undefined;
}

export class JukeboxCardEditor extends LitElement {
  static properties = { hass: { attribute: false }, _config: { state: true } };
  hass?: HomeAssistant;
  private _config?: JukeboxCardConfig;
  // Section names as typed, spaces included. The saved tab_labels are trimmed, so while a name is being typed the box shows
  // what was typed instead of the trimmed saved name (otherwise a space between words disappears on the next keystroke).
  private _tabLabelDraft: Partial<Record<TabId, string>> = {};
  // The header title as typed, spaces included (same idea as the section names): the saved title is trimmed, so while it is
  // being typed the box shows what was typed instead of the trimmed saved title.
  private _titleDraft?: string;
  // The header volume slider width as typed. The saved width is clamped to 60..400, so while it is being typed the box shows
  // what was typed (otherwise "2" on the way to "200" would jump to 60, and the next "0" would make 600 and jump to 400).
  private _volumeWidthDraft?: number | string;
  setConfig(c: JukeboxCardConfig) {
    // same width as typed (clamped): keep what is being typed; a different width (YAML edit, reset, another card) drops it
    if (this._volumeWidthDraft !== undefined && c?.header_volume_width !== clampHeaderVolumeWidth(this._volumeWidthDraft)) this._volumeWidthDraft = undefined;
    // same title as typed (spaces aside): keep what is being typed; a different title (YAML edit, another card) drops it
    if (this._titleDraft !== undefined && this._titleDraft.trim() !== String(c?.title ?? '').trim()) this._titleDraft = undefined;
    this._tabLabelDraft ??= {}; // editors made without the constructor (tests) have no draft map yet
    const tl = c?.tab_labels && typeof c.tab_labels === 'object' && !Array.isArray(c.tab_labels) ? c.tab_labels : undefined;
    for (const id of DEFAULT_TAB_ORDER) {
      if (!(id in this._tabLabelDraft)) continue;
      const saved = tl?.[id] ?? (id === 'browse' ? c?.library_label : '') ?? '';
      // same name as typed (spaces aside): keep what is being typed; a different name (YAML edit, another card) drops it
      if (this._tabLabelDraft[id]!.trim() !== String(saved ?? '').trim()) delete this._tabLabelDraft[id];
    }
    this._config = c;
  }
  /** form data → config: rooms keep their YAML names/icons, minutes become a number, untouched shown defaults are not written */
  toConfig(value: Record<string, unknown>): JukeboxCardConfig {
    const v = { ...value } as any;
    const formDefaultTab = v.default_tab; // as the form sent it, before shown defaults are dropped
    const prev = new Map((this._config?.rooms ?? []).map((r) => [roomEntity(r), r] as const));
    if (Array.isArray(v.rooms)) v.rooms = (v.rooms as Array<RoomConfig | string>).map((r) => {
      const id = roomEntity(r); const old = prev.get(id);
      return typeof old === 'object' ? old : { entity: id };
    });
    if (v.screensaver_minutes === undefined || v.screensaver_minutes === '') delete v.screensaver_minutes;
    else v.screensaver_minutes = parseSaver(v.screensaver_minutes);
    if (Array.isArray(v.rooms) && !v.rooms.length && this._config?.rooms === undefined) delete v.rooms;
    if (v.screensaver_minutes === 10 && this._config?.screensaver_minutes === undefined) delete v.screensaver_minutes;
    const onlyHdr = isOnlyHeader(v);
    for (const [k, d] of Object.entries(SHOWN_DEFAULTS)) {
      const def = k === 'sync_player_across_dashboard' && onlyHdr ? true : d;
      if (v[k] === def && (this._config as any)?.[k] === undefined) delete v[k];
    }
    // targets keep their YAML names/members, like rooms
    const prevT = new Map((this._config?.targets ?? []).map((t) => [typeof t === 'string' ? t : t.entity, t] as const));
    if (Array.isArray(v.targets)) v.targets = (v.targets as any[]).map((t) => { const id = typeof t === 'string' ? t : t.entity; const old = prevT.get(id); return typeof old === 'object' ? old : id; });
    if (Array.isArray(v.targets) && !v.targets.length && this._config?.targets === undefined) delete v.targets;
    if (typeof v.grouping_users === 'string') {
      const list = v.grouping_users.split(',').map((x: string) => x.trim()).filter(Boolean);
      if (list.length) v.grouping_users = list; else delete v.grouping_users;
    }
    // v0.7 lists: empty = off (key removed); the shown defaults are not written back unless changed; `true` kept when still "all"
    const prevC = this._config as any;
    // Section tabs: one check-and-drag list (a form-only field). Checked tabs map back to their switches; the dragged order is saved
    // as tab_order only when it differs from the default order (or an order was already saved).
    if (Array.isArray(v.section_tabs)) {
      const picked: TabId[] = [];
      for (const x of v.section_tabs) if (isTabId(x) && !picked.includes(x)) picked.push(x);
      for (const id of DEFAULT_TAB_ORDER) {
        const { key, on } = TAB_SWITCH[id];
        const checked = picked.includes(id);
        if (checked === on) { if (prevC?.[key] === undefined) delete v[key]; else v[key] = checked; }
        else v[key] = checked;
      }
      const defRel = DEFAULT_TAB_ORDER.filter((id) => picked.includes(id));
      if (sameList(picked, defRel) && prevC?.tab_order === undefined) delete v.tab_order;
      else v.tab_order = picked;
      // no saved Start tab: the form shows the first enabled tab (before this change). Leaving it there, or picking the new first
      // enabled tab, does not save a Start tab, so the card keeps opening on the first enabled tab in the order.
      if (prevC?.default_tab === undefined) {
        const before = shownStartTab(prevC ?? {}, this.hass);
        const after = shownStartTab({ ...(prevC ?? {}), ...v }, this.hass);
        if (formDefaultTab === undefined || formDefaultTab === before || formDefaultTab === after) delete v.default_tab;
        else v.default_tab = formDefaultTab;
      }
    }
    delete v.section_tabs;
    if ('search_categories' in v) {
      if (!Array.isArray(v.search_categories) || !v.search_categories.length || (prevC?.search_categories === undefined && sameList(v.search_categories, DEFAULT_CATEGORIES))) delete v.search_categories;
    }
    if (v.search_default_category === 'all' && prevC?.search_default_category === undefined) delete v.search_default_category;
    if ('discover' in v) {
      if (!Array.isArray(v.discover) || !v.discover.length) delete v.discover;
      else { v.discover = [...new Set((v.discover as string[]).map((x) => String(x).trim()).filter(Boolean))]; if (prevC?.discover === true && sameList(v.discover, DEFAULT_ROWS)) v.discover = true; }
    }
    if ('radio_browse' in v) {
      if (!Array.isArray(v.radio_browse) || !v.radio_browse.length) delete v.radio_browse;
      else if (prevC?.radio_browse === true && sameList(v.radio_browse, RADIO_MODES)) v.radio_browse = true;
    }
    if ('library_categories' in v) {
      if (!Array.isArray(v.library_categories) || !v.library_categories.length) delete v.library_categories;
      else {
        v.library_categories = [...new Set((v.library_categories as string[]).map(String))];
        if (prevC?.library_categories === undefined && sameList(v.library_categories, DEFAULT_LIBRARY_CATEGORIES)) delete v.library_categories;
      }
    }
    if ('library_tiles' in v) {
      // ids from the form; entries that had a YAML label keep it; the shown defaults are not written back
      const prevL = new Map((Array.isArray(prevC?.library_tiles) ? prevC.library_tiles : []).filter((x: any) => x && typeof x === 'object').map((x: any) => [x.tile, x] as const));
      if (!Array.isArray(v.library_tiles) || !v.library_tiles.length) delete v.library_tiles;
      else {
        const ids = [...new Set((v.library_tiles as string[]).map(String))];
        if (prevC?.library_tiles === undefined && sameList(ids, configuredTiles(prevC ?? {}).map((t) => t.id))) delete v.library_tiles;
        else v.library_tiles = ids.map((id) => prevL.get(id) ?? id);
      }
    }
    if (v.media_player_entity !== undefined && !String(v.media_player_entity ?? '').trim()) delete v.media_player_entity;
    // Section names: the form-only tab_label_<id> fields become tab_labels (only non-empty names; the key goes when none is set).
    // A Library name saved the old way (library_label) moves into tab_labels.browse, so clearing it restores "Library".
    if (DEFAULT_TAB_ORDER.some((id) => 'tab_label_' + id in v)) {
      const labels: Partial<Record<TabId, string>> = {};
      for (const id of DEFAULT_TAB_ORDER) {
        const t = String(v['tab_label_' + id] ?? '').trim();
        if (t) labels[id] = t;
        delete v['tab_label_' + id];
      }
      delete v.library_label;
      if (Object.keys(labels).length) v.tab_labels = labels; else delete v.tab_labels;
    } else if (v.library_label !== undefined && !String(v.library_label ?? '').trim()) delete v.library_label;
    // kept while typing; the card ignores anything but two letters (then HA's country is used)
    if (v.radio_country !== undefined) { const cc = String(v.radio_country ?? '').trim(); if (!cc) delete v.radio_country; else v.radio_country = /^[a-z]{2}$/i.test(cc) ? cc.toLowerCase() : cc; }
    // Tiles across: whole numbers 1..8 (the card clamps too); not a number = the key is dropped (the card uses 3)
    if (v.library_columns !== undefined) {
      const n = Math.round(Number(v.library_columns));
      if (Number.isFinite(n) && v.library_columns !== null && v.library_columns !== '') v.library_columns = Math.max(LIBRARY_COLUMNS_MIN, Math.min(LIBRARY_COLUMNS_MAX, n)); else delete v.library_columns;
    }
    const views = collectLibraryViews(v, prevC);
    for (const s of EDITOR_VIEW_SECTIONS) delete v[`view_${s.id}`];
    // Leave leftover library_view alone in saved configs (do not copy or delete it).
    if (prevC && Object.prototype.hasOwnProperty.call(prevC, 'library_view')) v.library_view = prevC.library_view;
    else delete v.library_view;
    delete v.library_views;
    if (views) v.library_views = views;
    if (v.lyrics_offset_ms !== undefined) {
      const n = Math.round(Number(v.lyrics_offset_ms));
      if (Number.isFinite(n)) v.lyrics_offset_ms = Math.max(-5000, Math.min(5000, n)); else delete v.lyrics_offset_ms;
    }
    // Header title: saved trimmed; blank = the key goes (the header shows Jukebox)
    if ('title' in v) { const t = String(v.title ?? '').trim(); if (t) v.title = t; else delete v.title; }
    // Header custom icon: saved trimmed; blank = the key goes (the default disc icon)
    if ('header_icon' in v) { const t = String(v.header_icon ?? '').trim(); if (t) v.header_icon = t; else delete v.header_icon; }
    // Header volume slider width: whole px 60..400 (the card clamps too); empty or not a number = the key goes (default width)
    if ('header_volume_width' in v) {
      const n = clampHeaderVolumeWidth(v.header_volume_width);
      if (n !== undefined) v.header_volume_width = n; else delete v.header_volume_width;
    }
    delete v.coerce_repeat_one; // the option is gone (#139): an old YAML value is ignored and not written back
    delete v.show_action_icons; // the option is gone (#85): an old YAML value is ignored and not written back
    delete v.keyboard_show_search; // the option is gone: an old YAML value is ignored and not written back
    // While Compact Narrow Card is saved, Music source and Autoplay are shown off and unavailable: keep their saved Full values,
    // also when switching back to Full (the form then still sends the shown "off").
    if (prevC?.now_playing_layout === 'compact_narrow') for (const k of COMPACT_NP_OFF) {
      if (prevC[k] === undefined) delete v[k]; else v[k] = prevC[k];
    }
    return v as JukeboxCardConfig;
  }
  private changed(e: CustomEvent) {
    const fv = e.detail.value as Record<string, unknown>;
    this._tabLabelDraft ??= {};
    for (const id of DEFAULT_TAB_ORDER) if ('tab_label_' + id in fv) this._tabLabelDraft[id] = String(fv['tab_label_' + id] ?? '');
    if ('title' in fv) this._titleDraft = String(fv.title ?? '');
    if ('header_volume_width' in fv) {
      const w = fv.header_volume_width;
      this._volumeWidthDraft = w === undefined || w === null || w === '' ? undefined : (w as number | string);
    }
    const config = this.toConfig(e.detail.value);
    this._config = config;
    this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
  }
  /** what ha-form displays */
  formData() {
    const c = this._config ?? ({} as JukeboxCardConfig);
    const m = c.screensaver_minutes;
    const out: Record<string, unknown> = { ...SHOWN_DEFAULTS, ...(isOnlyHeader(c) ? { sync_player_across_dashboard: true } : {}), ...c, rooms: (c.rooms ?? []).map(roomEntity), screensaver_minutes: String(typeof m === 'number' ? m : 10) };
    if (c.targets) out.targets = c.targets.map((t) => (typeof t === 'string' ? t : t.entity));
    if (c.grouping_users) out.grouping_users = c.grouping_users.join(', ');
    out.search_categories = Array.isArray(c.search_categories) ? c.search_categories : [...DEFAULT_CATEGORIES];
    out.search_default_category = c.search_default_category ?? 'all';
    out.discover = c.discover === true ? [...DEFAULT_ROWS] : Array.isArray(c.discover) ? c.discover : [];
    out.library_tiles = configuredTiles(c).map((t) => t.id);
    out.library_categories = libraryCategories(c);
    for (const s of EDITOR_VIEW_SECTIONS) out[`view_${s.id}`] = editorViewValue(c, s.id);
    delete out.library_view;
    delete out.library_views;
    out.radio_browse = c.radio_browse === true ? [...RADIO_MODES] : Array.isArray(c.radio_browse) ? c.radio_browse : [];
    if (c.now_playing_layout === 'compact_narrow') for (const k of COMPACT_NP_OFF) out[k] = false;
    out.section_tabs = enabledSectionTabs(c);
    const savedLabels = c.tab_labels && typeof c.tab_labels === 'object' && !Array.isArray(c.tab_labels) ? c.tab_labels : undefined;
    for (const id of DEFAULT_TAB_ORDER) {
      const saved = savedLabels?.[id];
      const t = saved !== undefined && saved !== null ? String(saved) : id === 'browse' ? String(c.library_label ?? '') : '';
      // always present (blank when unset), so a later edit never mistakes "no name" for "field missing"
      out['tab_label_' + id] = this._tabLabelDraft && id in this._tabLabelDraft ? this._tabLabelDraft[id]! : t.trim() ? t : '';
    }
    delete out.tab_labels;
    if (this._titleDraft !== undefined) out.title = this._titleDraft;
    if (this._volumeWidthDraft !== undefined) out.header_volume_width = this._volumeWidthDraft;
    const tabOpts = startTabOptions(c, this.hass);
    if (c.default_tab === undefined) out.default_tab = shownStartTab(c, this.hass);
    else if (tabOpts.length && !tabOpts.some((o) => o.value === out.default_tab)) out.default_tab = tabOpts[0].value;
    return out;
  }
  render() {
    if (!this._config) return html``;
    if (!customElements.get('ha-form'))
      return html`<p>Edit this card in YAML. See the README for every option.</p>`;
    return html`<ha-form .hass=${this.hass} .data=${this.formData()} .schema=${editorSchema(this._config, this.hass)}
      .computeLabel=${(s: any) => LABELS[s.name] ?? s.title ?? s.name} @value-changed=${this.changed}></ha-form>`;
  }
  static styles = css`p { padding: var(--ha-space-2, 8px) 0; }`;
}
defineElement('jukebox-card-editor', JukeboxCardEditor);
