import { LitElement, html, css } from 'lit';
import type { HomeAssistant, JukeboxCardConfig, RoomConfig, TabId } from './types';
import { defineElement } from './define';
import { CATEGORIES, DEFAULT_CATEGORIES } from './search-categories';
import { LIBRARY_ROWS, DEFAULT_ROWS, rowName } from './discover';
import { RADIO_MODES, MODE_LABEL } from './radio-browse';
import { TILES, configuredTiles, LIBRARY_CATS, DEFAULT_LIBRARY_CATEGORIES, libraryCategories, libraryTabLabel, searchTabOn, tabLabel, DEFAULT_TAB_ORDER, DEFAULT_TAB_LABELS, orderedTabIds, DEFAULT_LIBRARY_COLUMNS, LIBRARY_COLUMNS_MIN, LIBRARY_COLUMNS_MAX, EDITOR_VIEW_SECTIONS, editorViewValue, collectLibraryViews } from './library-home';
import { speakersTabOn } from './speakers-tab';
import { isOnlyHeader } from './grid-options';
import { buildNowPlayingUrl, copyText, defaultNowPlayingPlayer, NP_GET, NP_SET, NOW_PLAYING_DESCRIPTION } from './now-playing-url';

/**
 * Visual editor built on HA's <ha-form>, <ha-switch>, and <ha-icon>. YAML remains the reference (see README).
 * Rooms are edited as an entity multi-select; custom room names/icons set in YAML are preserved.
 * Wording rule: every label and choice is plain on-screen text (no internal names, codes or version numbers).
 */
export const SAVER_PRESETS = [1, 5, 10, 15, 30, 60];
export const SAVER_MAX = 1440;
const saverLabel = (m: number) => (m === 0 ? 'Off' : m === 60 ? '1 hour' : `${m} minute${m === 1 ? '' : 's'}`);

/** screensaver_minutes as an editor value: presets plus whatever (valid) positive custom value the config already has */
export function saverOptions(current?: number) {
  const opts = SAVER_PRESETS.map((m) => ({ value: String(m), label: saverLabel(m) }));
  if (typeof current === 'number' && Number.isFinite(current) && current > 0 && !SAVER_PRESETS.includes(current))
    opts.push({ value: String(current), label: `${current} minutes (custom)` });
  return opts;
}
/** select/custom text -> whole minutes 0..1440; anything unusable falls back to the default 10 (0 kept for YAML compatibility) */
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
export const TAB_SWITCH: Record<TabId, { key: 'show_now_playing' | 'show_speakers' | 'show_library' | 'show_search' | 'show_queue' | 'show_keyboard'; on: boolean }> = {
  now: { key: 'show_now_playing', on: true },
  speakers: { key: 'show_speakers', on: true },
  browse: { key: 'show_library', on: true },
  search: { key: 'show_search', on: true },
  queue: { key: 'show_queue', on: true },
  keyboard: { key: 'show_keyboard', on: false },
};
const TAB_META: Record<TabId, { schemaName: string; title: string; icon: string }> = {
  now: { schemaName: 'now_playing_controls', title: 'Now Playing', icon: 'mdi:music-circle-outline' },
  speakers: { schemaName: 'speakers', title: 'Speakers', icon: 'mdi:speaker-multiple' },
  browse: { schemaName: 'library', title: 'Library', icon: 'mdi:view-grid-outline' },
  search: { schemaName: 'advanced', title: 'Search', icon: 'mdi:magnify' },
  queue: { schemaName: 'queue_controls', title: 'Queue', icon: 'mdi:playlist-music' },
  keyboard: { schemaName: 'keyboard_settings', title: 'Keyboard', icon: 'mdi:keyboard' },
};

const isTabId = (x: unknown): x is TabId => (DEFAULT_TAB_ORDER as readonly unknown[]).includes(x);
const isTabEnabled = (c: Partial<JukeboxCardConfig>, id: TabId) => {
  const sw = TAB_SWITCH[id];
  return sw.on ? (c as any)[sw.key] !== false : (c as any)[sw.key] === true;
};

/** Section tabs switched on (Search counts by its own switch, also when it is the search box inside Library), in the configured order. */
export function enabledSectionTabs(c: Partial<JukeboxCardConfig> = {}): TabId[] {
  return orderedTabIds(c).filter((id) => isTabEnabled(c, id));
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

export function topSchema(c: Partial<JukeboxCardConfig> = {}, hass?: HomeAssistant) {
  return [
    { name: 'entity', selector: maPlayers() },
    { name: 'default_tab', selector: sel(startTabOptions(c, hass)) },
  ];
}

export function headerSchema(c: Partial<JukeboxCardConfig> = {}) {
  const showIcon = c.header_show_icon !== false;
  const showTitle = c.header_show_title !== false;
  const showVolume = c.header_show_volume === true;
  return [
    { name: 'header_show_icon', selector: { boolean: {} } },
    ...(showIcon ? [{ name: 'header_icon', selector: { icon: {} } }] : []),
    { name: 'header_show_title', selector: { boolean: {} } },
    ...(showTitle ? [{ name: 'title', selector: { text: {} } }] : []),
    { name: 'header_show_players', selector: { boolean: {} } },
    { name: 'header_show_source', selector: { boolean: {} } },
    { name: 'header_show_autoplay', selector: { boolean: {} } },
    { name: 'header_show_volume', selector: { boolean: {} } },
    ...(showVolume ? [{ name: 'header_volume_width', selector: { number: { min: 60, max: 400, step: 1, mode: 'box', unit_of_measurement: 'px' } } }] : []),
    { name: 'header_show_clock', selector: { boolean: {} } },
  ];
}

export function tabSectionSchema(id: TabId, c: Partial<JukeboxCardConfig> = {}) {
  const labelField = { name: `tab_label_${id}`, selector: { text: {} } };
  if (id === 'now') {
    const compactNp = c.now_playing_layout === 'compact_narrow';
    return [
      labelField,
      { name: 'now_playing_layout', selector: { select: { options: [{ value: 'full', label: 'Full' }, { value: 'compact_narrow', label: 'Compact Narrow Card' }], mode: 'list' } } },
      // Compact Narrow Card has no Music source, Autoplay, or Playing on: shown off and unavailable while it is chosen
      { name: 'now_playing_show_source', selector: { boolean: {} }, ...(compactNp ? { disabled: true } : {}) },
      { name: 'now_playing_show_autoplay', selector: { boolean: {} }, ...(compactNp ? { disabled: true } : {}) },
      { name: 'now_playing_show_volume', selector: { boolean: {} } },
      { name: 'now_playing_show_playing_on', selector: { boolean: {} }, ...(compactNp ? { disabled: true } : {}) },
      {
        type: 'expandable', name: 'lyrics', title: 'Lyrics', icon: 'mdi:text-box-outline', flatten: true,
        schema: [
          { name: 'show_lyrics', selector: { boolean: {} } },
          { name: 'lyrics_seek', selector: { boolean: {} } },
          { name: 'lyrics_offset_ms', selector: { number: { min: -5000, max: 5000, step: 100, mode: 'box', unit_of_measurement: 'ms' } } },
        ],
      },
    ];
  }
  if (id === 'speakers') {
    return [
      labelField,
      { name: 'rooms', selector: maPlayers(true) },
      { name: 'targets', selector: maPlayers(true) },
      { name: 'grouping', selector: sel([{ value: 'admins', label: 'Admins' }, { value: 'everyone', label: 'Everyone' }, { value: 'nobody', label: 'Nobody' }]) },
      { name: 'grouping_users', selector: { text: {} } },
      { name: 'guest_access', selector: sel([{ value: 'volume', label: 'Can change the volume and mute' }, { value: 'none', label: 'Can only look' }]) },
      { name: 'leader_drop', selector: sel([
        { value: 'allow', label: 'Allow: the music keeps playing on the other speakers after a short pause' },
        { value: 'block', label: "Don't allow: drop the other speakers first" }]) },
      { name: 'confirm_drop', selector: { boolean: {} } },
    ];
  }
  if (id === 'browse') {
    return [
      labelField,
      { name: 'library_layout', selector: sel([
        { value: 'combined', label: 'One Library tab with the search box and category buttons' },
        { value: 'separate', label: 'Separate Library and Search tabs' }]) },
      { name: 'library_show_search', selector: { boolean: {} } },
      { name: 'library_categories', selector: { select: { multiple: true, reorder: true, mode: 'list', options: LIBRARY_CATS.map((x) => ({ value: x.id, label: DEFAULT_LIBRARY_CATEGORIES.includes(x.id) ? x.label : `${x.label} (optional)` })) } } },
      { name: 'library_columns', selector: { number: { min: LIBRARY_COLUMNS_MIN, max: LIBRARY_COLUMNS_MAX, step: 1, mode: 'box' } } },
      { name: 'library_home', selector: { boolean: {} } },
      { name: 'library_tiles', selector: { select: { multiple: true, reorder: true, mode: 'list', options: TILES.map((t) => ({ value: t.id, label: t.optIn ? `${t.label} (optional)` : t.label })) } } },
      { name: 'browse_limit', selector: { number: { min: 10, max: 500, mode: 'box' } } },
      { name: 'discover', selector: { select: { multiple: true, reorder: true, mode: 'list', custom_value: true, options: discoverOptions(c.discover) } } },
      {
        type: 'expandable', name: 'library_views_group', title: 'Views (Rows / Tiles)', icon: 'mdi:view-list-outline', flatten: true,
        schema: EDITOR_VIEW_SECTIONS.map((s) => ({ name: `view_${s.id}`, selector: sel([{ value: 'rows', label: 'Rows' }, { value: 'tiles', label: 'Tiles' }]) })),
      },
      {
        type: 'expandable', name: 'library_radio_group', title: 'Radio', icon: 'mdi:radio', flatten: true,
        schema: [
          { name: 'radio_browse', selector: { select: { multiple: true, reorder: true, mode: 'list', options: RADIO_MODES.map((m) => ({ value: m, label: MODE_LABEL[m] })) } } },
          { name: 'radio_country', selector: { text: {} } },
          { name: 'radio_favorites_only', selector: { boolean: {} } },
        ],
      },
    ];
  }
  if (id === 'search') {
    return [
      labelField,
      { name: 'limit', selector: { number: { min: 1, max: 25, mode: 'box' } } },
      { name: 'search_categories', selector: { select: { multiple: true, reorder: true, mode: 'list', options: CATEGORIES.map((x) => ({ value: x.key, label: x.label })) } } },
      { name: 'search_default_category', selector: sel([{ value: 'all', label: 'All' }, ...CATEGORIES.map((x) => ({ value: x.key, label: x.label }))]) },
      { name: 'search_sources', selector: { boolean: {} } },
      { name: 'search_filters', selector: { boolean: {} } },
      { name: 'library_first', selector: { boolean: {} } },
    ];
  }
  if (id === 'queue') {
    return [
      labelField,
      { name: 'queue_show_autoplay', selector: { boolean: {} } },
    ];
  }
  return [
    labelField,
    { name: 'keyboard', selector: sel([{ value: 'on_screen', label: 'On-screen keyboard' }, { value: 'system', label: 'System keyboard' }, { value: 'card', label: 'Use the keyboard card' }]) },
    { name: 'keyboard_display', selector: sel([{ value: 'always', label: 'Always on screen' }, { value: 'popup', label: 'Pop up on tap' }]) },
  ];
}

/** Fixed Multi-card section (bottom of the editor): dashboard sync and the optional Media Player Proxy. */
export function multiCardSchema() {
  return [
    { name: 'sync_player_across_dashboard', selector: { boolean: {} } },
    { name: 'media_player_entity', selector: kioskMediaPlayers() },
  ];
}

/** Fixed Card height section (very bottom of the editor, below Multi-card): optional Rows, saved as Home Assistant's grid_options.rows. */
export function cardHeightSchema() {
  return [
    { name: 'grid_rows', selector: { number: { min: 1, max: 30, step: 1, mode: 'box' } } },
  ];
}

/** Note shown under the Rows field in the Card height section. */
export const CARD_HEIGHT_NOTE = "Optional. Home Assistant's Layout tab stops at 8 rows. Enter a number here (1–30) to set a taller height without editing YAML. Leave blank to use Home Assistant's normal Layout tab sizing.";

export const GRID_ROWS_MIN = 1;
export const GRID_ROWS_MAX = 30;

/** Rows as shown in the Card height field: a saved numeric grid_options.rows, otherwise blank ('auto' and unset show blank). */
export function gridRowsFormData(c?: Partial<JukeboxCardConfig>): { grid_rows: number | undefined } {
  const rows = c?.grid_options?.rows;
  return { grid_rows: typeof rows === 'number' ? rows : undefined };
}

/** Card height Rows field -> config. The field is virtual: `grid_rows` is never written. Blank removes grid_options.rows
 *  (and grid_options itself when nothing else is left); a number is rounded and kept within 1..30. Other grid_options keys stay. */
export function applyGridRows(c: JukeboxCardConfig, val: unknown): JukeboxCardConfig {
  const next = { ...c } as any;
  delete next.grid_rows;
  const go = c.grid_options && typeof c.grid_options === 'object' ? c.grid_options : undefined;
  const blank = val === '' || val === undefined || val === null || (typeof val === 'string' && val.trim() === '') || Number.isNaN(Number(val));
  if (blank) {
    if (go) {
      const { rows: _rows, ...rest } = go as Record<string, unknown>;
      if (Object.keys(rest).length) next.grid_options = rest;
      else delete next.grid_options;
    }
    return next as JukeboxCardConfig;
  }
  next.grid_options = { ...(go ?? {}), rows: Math.min(GRID_ROWS_MAX, Math.max(GRID_ROWS_MIN, Math.round(Number(val)))) };
  return next as JukeboxCardConfig;
}

/** Note shown at the top of the expanded Multi-card section. */
export const MULTI_CARD_INTRO = 'Optional. Use these settings when you split Jukebox across multiple cards on a dashboard, or want other media cards and automations to follow the speaker selected here.';

/** Helper text shown under the Multi-card fields (HA ha-form computeHelper). */
export const HELPERS: Record<string, string> = {
  sync_player_across_dashboard: 'Turn on for each Jukebox card on the same dashboard so switching speakers on one card switches them all.',
  media_player_entity: 'Optional. A proxy media player that always mirrors whichever speaker is active on this card, so other media cards or automations can follow what is playing. You must create one first: go to Settings → Devices & services → Jukebox Kiosk, click Add media player, give it a unique name, then select it here (and use it as the media player entity on your other cards).',
};

export function screensaverSchema(c: Partial<JukeboxCardConfig> = {}) {
  return [
    { name: 'screensaver_minutes', selector: { select: { options: saverOptions(c.screensaver_minutes), mode: 'dropdown', custom_value: true } } },
    { name: 'screensaver_lyrics', selector: { boolean: {} } },
    { name: 'screensaver_fullscreen', selector: { boolean: {} } },
  ];
}

/** Complete structured schema of the editor: top fields, fixed Header, draggable tabs in configured order, fixed Screensaver, fixed Multi-card. */
export function editorSchema(c: Partial<JukeboxCardConfig> = {}, hass?: HomeAssistant) {
  return [
    ...topSchema(c, hass),
    {
      type: 'expandable', name: 'header_controls', title: 'Header', icon: 'mdi:page-layout-header', flatten: true, fixed: true,
      switchKey: 'show_header',
      schema: headerSchema(c),
    },
    ...orderedTabIds(c).map((id) => ({
      type: 'expandable',
      name: TAB_META[id].schemaName,
      tabId: id,
      title: TAB_META[id].title,
      icon: TAB_META[id].icon,
      flatten: true,
      draggable: true,
      switchKey: TAB_SWITCH[id].key,
      schema: tabSectionSchema(id, c),
    })),
    {
      type: 'expandable', name: 'screensaver', title: 'Screensaver', icon: 'mdi:television-play', flatten: true, fixed: true,
      schema: screensaverSchema(c),
    },
    {
      type: 'expandable', name: 'multi_card', title: 'Multi-card', icon: 'mdi:view-dashboard-outline', flatten: true, fixed: true,
      schema: multiCardSchema(),
    },
  ];
}

function collectSchemaKeys(schema: any[], out = new Set<string>()): Set<string> {
  for (const s of schema) {
    if (s.type === 'expandable' && Array.isArray(s.schema)) collectSchemaKeys(s.schema, out);
    else if (s.name) out.add(s.name);
  }
  return out;
}

export const LABELS: Record<string, string> = {
  entity: 'Player',
  media_player_entity: 'Media Player Proxy (optional)',
  rooms: 'Speaker volume sliders',
  show_header: 'Header',
  show_now_playing: 'Now Playing',
  show_speakers: 'Speakers / Zones',
  show_library: 'Library',
  show_search: 'Search',
  show_queue: 'Queue',
  show_keyboard: 'Keyboard',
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
  screensaver_fullscreen: 'Cover full screen (whole dashboard)',
  targets: 'Groups to play on (empty = every player Music Assistant shows)',
  grouping: 'Who may change speakers',
  grouping_users: 'Also allow these people (names, separated by commas)',
  guest_access: 'Everyone else',
  leader_drop: 'Removing the main speaker from a group',
  confirm_drop: 'Ask before dropping speakers or adding a speaker from another group (off = a short message instead)',
  sync_player_across_dashboard: 'Sync selected speaker across dashboard',
  grid_rows: 'Rows (optional)',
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
  ...Object.fromEntries(DEFAULT_TAB_ORDER.map((id) => [`tab_label_${id}`, `Tab name (empty = ${DEFAULT_TAB_LABELS[id]})`])),
  library_categories: 'Library category buttons (in this order)',
  library_columns: 'Tiles across',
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
  show_lyrics: true, screensaver_lyrics: true, screensaver_fullscreen: false, lyrics_seek: true,
  radio_favorites_only: false, library_home: false, library_columns: DEFAULT_LIBRARY_COLUMNS, library_layout: 'combined', search_sources: true, search_filters: true, library_first: true, keyboard: 'on_screen', keyboard_display: 'always', library_show_search: true, queue_show_autoplay: true, grouping: 'admins', guest_access: 'volume', leader_drop: 'allow', confirm_drop: false, sync_player_across_dashboard: false,
};
const COMPACT_NP_OFF = ['now_playing_show_source', 'now_playing_show_autoplay', 'now_playing_show_playing_on'] as const;
const roomEntity = (r: RoomConfig | string) => (typeof r === 'string' ? r : r.entity);

/** Header volume slider width as saved: whole px 60..400; empty or not a number = undefined (the key goes, default width) */
export function clampHeaderVolumeWidth(raw: unknown): number | undefined {
  const n = typeof raw === 'number' || (typeof raw === 'string' && raw.trim() !== '') ? Math.round(Number(raw)) : NaN;
  return Number.isFinite(n) ? Math.max(60, Math.min(400, n)) : undefined;
}

type SectionKey = 'header' | 'screensaver' | 'multi_card' | 'card_height' | 'now_playing_url' | TabId;

/** Player picker for the Now Playing URL: Music Assistant players and Jukebox proxy media players. */
const nowPlayingPlayerSelector = () => ({ entity: { filter: [
  { domain: 'media_player', integration: 'music_assistant' },
  { domain: 'media_player', integration: 'jukebox_kiosk' },
] } });
const NP_LABELS: Record<string, string> = { np_player: 'Player' };
/** How often the open section re-reads the on/off setting, so a change in Configure shows up here. */
const NP_POLL_MS = 5000;

export class JukeboxCardEditor extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
    _expanded: { state: true },
    _dragId: { state: true },
    _dragOverIdx: { state: true },
    _npEnabled: { state: true },
    _npState: { state: true },
    _npBusy: { state: true },
    _npError: { state: true },
    _npPlayer: { state: true },
    _npLyrics: { state: true },
    _npCopied: { state: true },
    _npCopyFailed: { state: true },
  };
  hass?: HomeAssistant;
  private _config?: JukeboxCardConfig;
  private _expanded?: Set<SectionKey>;
  private _dragId?: TabId;
  private _dragFromIdx?: number;
  private _dragOverIdx?: number;
  private _lastSaverMinutes?: number;
  // Section names as typed, spaces included. The saved tab_labels are trimmed, so while a name is being typed the box shows
  // what was typed instead of the trimmed saved name (otherwise a space between words disappears on the next keystroke).
  private _tabLabelDraft: Partial<Record<TabId, string>> = {};
  // The header title as typed, spaces included (same idea as the section names): the saved title is trimmed, so while it is
  // being typed the box shows what was typed instead of the trimmed saved title.
  private _titleDraft?: string;
  // The header volume slider width as typed. The saved width is clamped to 60..400, so while it is being typed the box shows
  // what was typed (otherwise "2" on the way to "200" would jump to 60, and the next "0" would make 600 and jump to 400).
  private _volumeWidthDraft?: number | string;
  // Now Playing URL section: editor-only state, never saved into the card config.
  private _npEnabled?: boolean;
  /** loading: not read yet; ready; unavailable: older integration without the command, or read failed */
  private _npState: 'loading' | 'ready' | 'unavailable' = 'loading';
  private _npBusy = false;
  private _npError?: string;
  /** player picked in this section; undefined = follow the card's player */
  private _npPlayer?: string;
  private _npLyrics = false;
  private _npCopied = false;
  private _npCopyFailed = false;
  private _npCopiedTimer?: number;
  private _npPoll?: number;
  private _npReading = false;

  private _computeLabel = (s: any) => LABELS[s.name] ?? NP_LABELS[s.name] ?? s.title ?? s.name;

  private _onWinMove = (ev: PointerEvent) => {
    if (!this._dragId || this._dragFromIdx === undefined) return;
    const panels = [...this.renderRoot.querySelectorAll<HTMLElement>('.tab-stack > .panel[data-tab]')];
    if (!panels.length) return;
    const fromIdx = this._dragFromIdx;
    let toIdx = fromIdx;
    for (let i = 0; i < panels.length; i++) {
      const r = panels[i].getBoundingClientRect();
      const mid = r.top + r.height / 2;
      if (i < fromIdx && ev.clientY < mid) { toIdx = i; break; }
      if (i > fromIdx && ev.clientY > mid) toIdx = i;
    }
    if (toIdx !== this._dragOverIdx) this._dragOverIdx = toIdx;
  };

  private _onWinUp = () => {
    const fromIdx = this._dragFromIdx;
    const toIdx = this._dragOverIdx;
    this._clearDrag();
    if (fromIdx !== undefined && toIdx !== undefined && fromIdx !== toIdx) {
      this.reorderTab(fromIdx, toIdx);
    }
  };

  private _clearDrag() {
    this._dragId = undefined;
    this._dragFromIdx = undefined;
    this._dragOverIdx = undefined;
    window.removeEventListener('pointermove', this._onWinMove);
    window.removeEventListener('pointerup', this._onWinUp);
    window.removeEventListener('pointercancel', this._onWinUp);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._clearDrag();
    this._npStopPoll();
    window.clearTimeout(this._npCopiedTimer);
  }

  protected updated(changed: Map<string, unknown>) {
    if (changed.has('hass') && this.hass && this._npState === 'loading' && !this._npReading) void this._npRead();
  }

  setConfig(c: JukeboxCardConfig) {
    // remember last positive screensaver timeout so toggling off -> on restores it
    if (typeof c?.screensaver_minutes === 'number' && c.screensaver_minutes > 0) this._lastSaverMinutes = c.screensaver_minutes;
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
    this._expanded ??= new Set();
    if (c?.show_header === false) this._expanded.delete('header');
    if (c?.screensaver_minutes === 0) this._expanded.delete('screensaver');
    for (const id of DEFAULT_TAB_ORDER) if (!isTabEnabled(c ?? {}, id)) this._expanded.delete(id);
    this._config = c;
  }

  /** form data -> config: rooms keep their YAML names/icons, minutes become a number, untouched shown defaults are not written */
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
    // Clean any saved tab_order (dedupe, drop unknown ids); omit if it matches the default order and none was saved.
    if (Array.isArray(v.tab_order)) {
      const cleaned: TabId[] = [];
      for (const x of v.tab_order) if (isTabId(x) && !cleaned.includes(x)) cleaned.push(x);
      if (!cleaned.length || (sameList(cleaned, DEFAULT_TAB_ORDER) && prevC?.tab_order === undefined)) delete v.tab_order;
      else v.tab_order = cleaned;
    }
    delete v.section_tabs;
    // No saved Start tab: the form shows the first enabled tab (before this change). Leaving it there, or picking the new first
    // enabled tab, does not save a Start tab, so the card keeps opening on the first enabled tab in the order.
    if (prevC?.default_tab === undefined) {
      const before = shownStartTab(prevC ?? {}, this.hass);
      const after = shownStartTab({ ...(prevC ?? {}), ...v }, this.hass);
      if (formDefaultTab === undefined || formDefaultTab === before || formDefaultTab === after) delete v.default_tab;
      else v.default_tab = formDefaultTab;
    }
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
    delete v.grid_rows; // Card height field is virtual: rows are saved only as grid_options.rows
    delete v.coerce_repeat_one; // the option is gone (#139): an old YAML value is ignored and not written back
    delete v.show_action_icons; // the option is gone (#85): an old YAML value is ignored and not written back
    delete v.keyboard_show_search; // the option is gone: an old YAML value is ignored and not written back
    // While Compact Narrow Card is saved, Music source, Autoplay, and Playing on are shown off and unavailable: keep their saved Full values,
    // also when switching back to Full (the form then still sends the shown "off").
    if (prevC?.now_playing_layout === 'compact_narrow') for (const k of COMPACT_NP_OFF) {
      if (prevC[k] === undefined) delete v[k]; else v[k] = prevC[k];
    }
    return v as JukeboxCardConfig;
  }

  private _applyFormValue(fv: Record<string, unknown>) {
    this._tabLabelDraft ??= {};
    for (const id of DEFAULT_TAB_ORDER) if ('tab_label_' + id in fv) this._tabLabelDraft[id] = String(fv['tab_label_' + id] ?? '');
    if ('title' in fv) this._titleDraft = String(fv.title ?? '');
    if ('header_volume_width' in fv) {
      const w = fv.header_volume_width;
      this._volumeWidthDraft = w === undefined || w === null || w === '' ? undefined : (w as number | string);
    }
    const config = this.toConfig(fv);
    this._config = config;
    this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
  }

  private changed(e: CustomEvent) {
    this._applyFormValue(e.detail.value as Record<string, unknown>);
  }

  private _sectionChanged(schema: any[], e: CustomEvent) {
    const fv = (e.detail?.value ?? {}) as Record<string, unknown>;
    const keys = collectSchemaKeys(schema);
    const merged = { ...this.formData() };
    for (const k of keys) {
      if (k in fv) merged[k] = fv[k];
      else delete merged[k];
    }
    for (const [k, val] of Object.entries(fv)) if (!keys.has(k)) merged[k] = val;
    this._applyFormValue(merged);
  }

  toggleExpand(section: SectionKey) {
    const next = new Set(this._expanded);
    if (next.has(section)) next.delete(section);
    else next.add(section);
    this._expanded = next;
    if (section === 'now_playing_url') {
      if (next.has(section)) { void this._npRead(); this._npStartPoll(); }
      else this._npStopPoll();
    }
  }

  toggleSection(section: SectionKey, on: boolean) {
    if (!on && this._expanded?.has(section)) {
      const next = new Set(this._expanded);
      next.delete(section);
      this._expanded = next;
    }
    if (section === 'header') {
      this._applyFormValue({ ...this.formData(), show_header: on });
      return;
    }
    if (section === 'screensaver') {
      const cur = this._config?.screensaver_minutes;
      if (!on) {
        if (typeof cur === 'number' && cur > 0) this._lastSaverMinutes = cur;
        else if (cur === undefined) this._lastSaverMinutes = 10;
        this._applyFormValue({ ...this.formData(), screensaver_minutes: '0' });
      } else {
        const restore = this._lastSaverMinutes && this._lastSaverMinutes > 0 ? this._lastSaverMinutes : 10;
        this._applyFormValue({ ...this.formData(), screensaver_minutes: String(restore) });
      }
      return;
    }
    if (section === "multi_card") return; // Multi-card has no visibility switch
    if (section === 'card_height') return; // Card height has no visibility switch
    if (section === 'now_playing_url') return; // Now Playing URL has no visibility switch
    const key = TAB_SWITCH[section].key;
    this._applyFormValue({ ...this.formData(), [key]: on });
  }

  reorderTab(fromIdx: number, toIdx: number) {
    const order = orderedTabIds(this._config ?? {});
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= order.length || toIdx >= order.length || fromIdx === toIdx) return;
    const next = [...order];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    const fv = { ...this.formData(), tab_order: next };
    const config = this.toConfig(fv);
    if (sameList(next, DEFAULT_TAB_ORDER)) delete (config as any).tab_order;
    this._config = config;
    this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
  }

  private _onDragStart(e: PointerEvent, id: TabId) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const order = orderedTabIds(this._config ?? {});
    const fromIdx = order.indexOf(id);
    if (fromIdx < 0) return;
    try { (e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId); } catch {}
    this._dragId = id;
    this._dragFromIdx = fromIdx;
    this._dragOverIdx = fromIdx;
    window.addEventListener('pointermove', this._onWinMove);
    window.addEventListener('pointerup', this._onWinUp);
    window.addEventListener('pointercancel', this._onWinUp);
  }

  private _onDragKey(e: KeyboardEvent, id: TabId) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    e.stopPropagation();
    const order = orderedTabIds(this._config ?? {});
    const idx = order.indexOf(id);
    const next = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
    if (next < 0 || next >= order.length) return;
    this.reorderTab(idx, next);
    this.updateComplete.then(() => {
      const btn = this.renderRoot.querySelector<HTMLElement>(`.panel[data-tab="${id}"] .drag`);
      btn?.focus();
    });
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

  private _renderPanel(opts: {
    key: SectionKey;
    title: string;
    icon: string;
    on: boolean;
    schema: any[];
    data: Record<string, unknown>;
    tabId?: TabId;
    idx?: number;
  }) {
    const { key, title, icon, on, schema, data, tabId, idx } = opts;
    const expanded = on && !!this._expanded?.has(key);
    const isDragging = tabId !== undefined && this._dragId === tabId;
    let dropCls = '';
    if (tabId !== undefined && this._dragId && this._dragOverIdx !== undefined && this._dragFromIdx !== undefined && idx === this._dragOverIdx && idx !== this._dragFromIdx) {
      dropCls = idx < this._dragFromIdx ? 'drop-before' : 'drop-after';
    }
    return html`
      <div class="panel ${on ? '' : 'off'} ${isDragging ? 'dragging' : ''} ${dropCls}" data-section=${key} data-tab=${tabId ?? ''}>
        <div class="head" @click=${() => { if (on) this.toggleExpand(key); }}>
          ${tabId ? html`
            <button type="button" class="drag"
              aria-label=${`Reorder ${title}`}
              title="Drag or use arrow keys to reorder"
              @pointerdown=${(e: PointerEvent) => this._onDragStart(e, tabId)}
              @keydown=${(e: KeyboardEvent) => this._onDragKey(e, tabId)}
              @click=${(e: Event) => e.stopPropagation()}>
              <ha-icon icon="mdi:drag"></ha-icon>
            </button>` : html`<span class="drag-spacer" aria-hidden="true"></span>`}
          <ha-icon class="ico" .icon=${icon}></ha-icon>
          <button type="button" class="title-btn"
            ?disabled=${!on}
            aria-expanded=${expanded ? 'true' : 'false'}
            @click=${(e: Event) => { e.stopPropagation(); if (on) this.toggleExpand(key); }}>
            ${title}
          </button>
          <ha-switch
            .checked=${on}
            aria-label=${`Show ${title}`}
            @click=${(e: Event) => e.stopPropagation()}
            @change=${(e: Event) => this.toggleSection(key, !!(e.target as HTMLInputElement).checked)}>
          </ha-switch>
          <span class="chev ${!on ? 'hidden' : expanded ? 'up' : ''}" aria-hidden="true">
            <ha-icon icon="mdi:chevron-down"></ha-icon>
          </span>
        </div>
        ${expanded ? html`
          <div class="content">
            <ha-form
              .hass=${this.hass}
              .data=${data}
              .schema=${schema}
              .computeLabel=${this._computeLabel}
              @value-changed=${(e: CustomEvent) => this._sectionChanged(schema, e)}>
            </ha-form>
          </div>` : ''}
      </div>`;
  }

  /** Fixed Multi-card panel: same look as the other panels, always enabled, no drag handle and no visibility switch. */
  private _renderMultiCard(data: Record<string, unknown>) {
    const key: SectionKey = 'multi_card';
    const expanded = !!this._expanded?.has(key);
    const schema = multiCardSchema();
    const syncSchema = schema.filter((f) => f.name === 'sync_player_across_dashboard');
    const proxySchema = schema.filter((f) => f.name === 'media_player_entity');
    return html`
      <div class="panel" data-section=${key} data-tab="">
        <div class="head" @click=${() => this.toggleExpand(key)}>
          <span class="drag-spacer" aria-hidden="true"></span>
          <ha-icon class="ico" icon="mdi:view-dashboard-outline"></ha-icon>
          <button type="button" class="title-btn"
            aria-expanded=${expanded ? 'true' : 'false'}
            @click=${(e: Event) => { e.stopPropagation(); this.toggleExpand(key); }}>
            Multi-card
          </button>
          <span class="chev ${expanded ? 'up' : ''}" aria-hidden="true">
            <ha-icon icon="mdi:chevron-down"></ha-icon>
          </span>
        </div>
        ${expanded ? html`
          <div class="content">
            <p class="mc-note">${MULTI_CARD_INTRO}</p>
            <ha-form
              .hass=${this.hass}
              .data=${data}
              .schema=${syncSchema}
              .computeLabel=${this._computeLabel}
              @value-changed=${(e: CustomEvent) => this._sectionChanged(syncSchema, e)}>
            </ha-form>
            <p class="mc-note" data-note="sync_player_across_dashboard">${HELPERS.sync_player_across_dashboard}</p>
            <ha-form
              .hass=${this.hass}
              .data=${data}
              .schema=${proxySchema}
              .computeLabel=${this._computeLabel}
              @value-changed=${(e: CustomEvent) => this._sectionChanged(proxySchema, e)}>
            </ha-form>
            <p class="mc-note" data-note="media_player_entity">Optional. A proxy media player that always mirrors whichever speaker is active on this card, so other media cards or automations can follow what is playing. You must create one first: go to <strong>Settings → Devices &amp; services → Jukebox Kiosk</strong>, click <strong>Add media player</strong>, give it a <strong>unique name</strong>, then select it here (and use it as the media player entity on your other cards).</p>
          </div>` : ''}
      </div>`;
  }

  render() {
    if (!this._config) return html``;
    if (!customElements.get('ha-form'))
      return html`<p>Edit this card in YAML. See the README for every option.</p>`;
    const c = this._config;
    const data = this.formData();
    const tSchema = topSchema(c, this.hass);
    const hSchema = headerSchema(c);
    const sSchema = screensaverSchema(c);
    const tabIds = orderedTabIds(c);
    const headerOn = c.show_header !== false;
    const saverOn = c.screensaver_minutes !== 0;

    return html`
      <div class="ed-root">
        <ha-form
          .hass=${this.hass}
          .data=${data}
          .schema=${tSchema}
          .computeLabel=${this._computeLabel}
          @value-changed=${(e: CustomEvent) => this._sectionChanged(tSchema, e)}>
        </ha-form>

        <div class="group-label">Fixed features</div>
        ${this._renderPanel({ key: 'header', title: 'Header', icon: 'mdi:page-layout-header', on: headerOn, schema: hSchema, data })}

        <div class="group-label">Tabs (drag to reorder)</div>
        <div class="tab-stack">
          ${tabIds.map((id, idx) => this._renderPanel({
            key: id,
            tabId: id,
            idx,
            title: TAB_META[id].title,
            icon: TAB_META[id].icon,
            on: isTabEnabled(c, id),
            schema: tabSectionSchema(id, c),
            data,
          }))}
        </div>

        ${this._renderPanel({ key: 'screensaver', title: 'Screensaver', icon: 'mdi:television-play', on: saverOn, schema: sSchema, data })}

        ${this._renderMultiCard(data)}

        ${this._renderCardHeight()}

        ${this._renderNowPlayingUrl()}
      </div>`;
  }

  /** Card height Rows field changed: map the virtual grid_rows value onto grid_options.rows. */
  private _cardHeightChanged(e: CustomEvent) {
    const config = applyGridRows(this._config ?? ({ type: 'custom:jukebox-card' } as JukeboxCardConfig), e.detail?.value?.grid_rows);
    this._config = config;
    this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
  }

  /** Fixed Card height panel: same look as Multi-card, always enabled, no drag handle and no visibility switch. */
  private _renderCardHeight() {
    const key: SectionKey = 'card_height';
    const expanded = !!this._expanded?.has(key);
    const schema = cardHeightSchema();
    return html`
      <div class="panel" data-section=${key} data-tab="">
        <div class="head" @click=${() => this.toggleExpand(key)}>
          <span class="drag-spacer" aria-hidden="true"></span>
          <ha-icon class="ico" icon="mdi:arrow-expand-vertical"></ha-icon>
          <button type="button" class="title-btn"
            aria-expanded=${expanded ? 'true' : 'false'}
            @click=${(e: Event) => { e.stopPropagation(); this.toggleExpand(key); }}>
            Card height
          </button>
          <span class="chev ${expanded ? 'up' : ''}" aria-hidden="true">
            <ha-icon icon="mdi:chevron-down"></ha-icon>
          </span>
        </div>
        ${expanded ? html`
          <div class="content">
            <ha-form
              .hass=${this.hass}
              .data=${gridRowsFormData(this._config)}
              .schema=${schema}
              .computeLabel=${this._computeLabel}
              @value-changed=${(e: CustomEvent) => this._cardHeightChanged(e)}>
            </ha-form>
            <p class="mc-note" data-note="grid_rows">${CARD_HEIGHT_NOTE}</p>
          </div>` : ''}
      </div>`;
  }

  // ---------------------------------------------------------------- Now Playing URL (editor-only)

  private _npCall<T = any>(msg: Record<string, unknown>): Promise<T> {
    const h = this.hass;
    if (typeof h?.callWS === 'function') return h.callWS<T>(msg);
    if (typeof h?.connection?.sendMessagePromise === 'function') return h.connection.sendMessagePromise<T>(msg);
    return Promise.reject(new Error('no connection'));
  }

  private async _npRead() {
    if (!this.hass || this._npReading || this._npBusy) return;
    this._npReading = true;
    try {
      const r = await this._npCall<{ enabled?: boolean }>({ type: NP_GET });
      this._npEnabled = r?.enabled === true;
      this._npState = 'ready';
    } catch {
      // Older integration without this command, or the integration is not loaded: keep the rest of the section usable.
      if (this._npState !== 'ready') this._npState = 'unavailable';
    } finally {
      this._npReading = false;
    }
  }

  private _npStartPoll() {
    this._npStopPoll();
    this._npPoll = window.setInterval(() => { if (this._expanded?.has('now_playing_url')) void this._npRead(); }, NP_POLL_MS);
  }

  private _npStopPoll() {
    if (this._npPoll !== undefined) window.clearInterval(this._npPoll);
    this._npPoll = undefined;
  }

  private async _npToggle(on: boolean) {
    if (!this.hass?.user?.is_admin || this._npBusy || this._npState !== 'ready') return;
    const before = this._npEnabled;
    this._npBusy = true;
    this._npError = undefined;
    this._npEnabled = on;
    try {
      const r = await this._npCall<{ enabled?: boolean }>({ type: NP_SET, enabled: on });
      this._npEnabled = r?.enabled === true;
    } catch {
      this._npEnabled = before;
      this._npError = 'Could not change Now Playing URL. Try again.';
    } finally {
      this._npBusy = false;
    }
  }

  private _npCurrentPlayer(): string {
    return this._npPlayer ?? defaultNowPlayingPlayer(this._config?.entity, this.hass);
  }

  private _npUrl(): string {
    return buildNowPlayingUrl(window.location.origin, this._npCurrentPlayer(), { lyrics: this._npLyrics });
  }

  private _npPlayerChanged(e: CustomEvent) {
    e.stopPropagation();
    const v = (e.detail?.value ?? {}) as Record<string, unknown>;
    if (!('np_player' in v)) return;
    const p = typeof v.np_player === 'string' ? v.np_player.trim() : '';
    // cleared: go back to the card's player
    this._npPlayer = p || undefined;
  }

  private async _npCopy() {
    const ok = await copyText(this._npUrl());
    this._npCopied = ok;
    this._npCopyFailed = !ok;
    window.clearTimeout(this._npCopiedTimer);
    this._npCopiedTimer = window.setTimeout(() => { this._npCopied = false; this._npCopyFailed = false; }, 2000);
  }

  /** Fixed Now Playing URL panel at the bottom: same look as Multi-card and Card height, no visibility switch. */
  private _renderNowPlayingUrl() {
    const key: SectionKey = 'now_playing_url';
    const expanded = !!this._expanded?.has(key);
    const admin = this.hass?.user?.is_admin === true;
    const ready = this._npState === 'ready';
    const on = this._npEnabled === true;
    const player = this._npCurrentPlayer();
    const url = this._npUrl();
    const schema = [{ name: 'np_player', selector: nowPlayingPlayerSelector() }];
    return html`
      <div class="panel" data-section=${key} data-tab="">
        <div class="head" @click=${() => this.toggleExpand(key)}>
          <span class="drag-spacer" aria-hidden="true"></span>
          <ha-icon class="ico" icon="mdi:cast"></ha-icon>
          <button type="button" class="title-btn"
            aria-expanded=${expanded ? 'true' : 'false'}
            @click=${(e: Event) => { e.stopPropagation(); this.toggleExpand(key); }}>
            Now Playing URL
          </button>
          <span class="chev ${expanded ? 'up' : ''}" aria-hidden="true">
            <ha-icon icon="mdi:chevron-down"></ha-icon>
          </span>
        </div>
        ${expanded ? html`
          <div class="content np">
            <p class="mc-note" data-note="now_playing_url">${NOW_PLAYING_DESCRIPTION}</p>

            <div class="np-row" data-np="enable">
              <span class="np-label" id="np-enable-label">Enable Now Playing URL</span>
              ${ready && admin ? html`
                <ha-switch
                  .checked=${on}
                  .disabled=${this._npBusy}
                  ?disabled=${this._npBusy}
                  aria-labelledby="np-enable-label"
                  @click=${(e: Event) => e.stopPropagation()}
                  @change=${(e: Event) => { const t = e.target as HTMLInputElement & { disabled?: boolean }; if (this._npBusy) return; this._npToggle(!on); }}>
                </ha-switch>` : ready ? html`
                <span class="np-status" data-np-status>${on ? 'On' : 'Off'}</span>` : html`
                <span class="np-status" data-np-status>${this._npState === 'loading' ? '' : 'Not available'}</span>`}
            </div>
            ${ready && !admin ? html`<p class="np-help" data-np-note="readonly">Only an admin can change this.</p>` : ''}
            ${this._npState === 'unavailable' ? html`<p class="np-help" data-np-note="unavailable">This setting can't be read here. You can see or change it under Settings → Devices &amp; services → Jukebox Kiosk → Configure.</p>` : ''}
            ${this._npError ? html`<p class="np-help np-error" data-np-note="error" role="alert">${this._npError}</p>` : ''}

            <div data-np="player">
              <ha-form
                @value-changed=${(e: CustomEvent) => this._npPlayerChanged(e)}
                .hass=${this.hass}
                .data=${{ np_player: player }}
                .schema=${schema}
                .computeLabel=${this._computeLabel}>
              </ha-form>
            </div>

            <div class="np-row" data-np="lyrics">
              <span class="np-label" id="np-lyrics-label">Show lyrics</span>
              <ha-switch
                .checked=${this._npLyrics}
                aria-labelledby="np-lyrics-label"
                @click=${(e: Event) => e.stopPropagation()}
                @change=${() => { this._npLyrics = !this._npLyrics; }}>
              </ha-switch>
            </div>

            <div class="np-url-row" data-np="url">
              <textarea class="np-url" rows="2" readonly .value=${url} aria-label="Now Playing URL"
                @focus=${(e: Event) => (e.target as HTMLTextAreaElement).select()}></textarea>
              <button type="button" class="np-copy" @click=${() => this._npCopy()}>Copy</button>
            </div>
            <p class="np-help np-copied" data-np-note="copied" aria-live="polite">${this._npCopied ? 'Copied' : this._npCopyFailed ? 'Could not copy. Select the address and copy it yourself.' : ''}</p>
          </div>` : ''}
      </div>`;
  }

  static styles = css`
    p { padding: var(--ha-space-2, 8px) 0; }
    .mc-note {
      margin: var(--ha-space-2, 8px) 0 var(--ha-space-3, 12px);
      padding: 10px 12px;
      border-left: 3px solid var(--primary-color);
      border-radius: var(--ha-card-border-radius, 8px);
      background: var(--secondary-background-color, var(--primary-background-color));
      color: var(--primary-text-color);
      font-family: var(--ha-font-family-body, var(--paper-font-common-base_-_font-family, inherit));
      font-size: var(--ha-font-size-l, 16px);
      line-height: 1.55;
    }
    .content > .mc-note:first-child { margin-top: 0; }
    .mc-note:last-child { margin-bottom: 0; }
    .mc-note strong {
      font-weight: var(--ha-font-weight-medium, 600);
      color: var(--primary-text-color);
    }
    .ed-root {
      display: flex;
      flex-direction: column;
      gap: var(--ha-space-4, 16px);
      color: var(--primary-text-color);
    }
    .group-label {
      font-size: var(--ha-font-size-s, 12px);
      font-weight: 500;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--secondary-text-color);
      padding: 0 var(--ha-space-1, 4px);
      margin-bottom: calc(var(--ha-space-2, 8px) * -1);
    }
    .tab-stack {
      display: flex;
      flex-direction: column;
      gap: var(--ha-space-2, 8px);
    }
    .panel {
      position: relative;
      border: 1px solid var(--outline-color, var(--divider-color));
      border-radius: var(--ha-border-radius-md, 8px);
      background: var(--ha-card-background, var(--card-background-color));
      transition: opacity 0.15s ease;
    }
    .panel.dragging {
      opacity: 0.5;
      border-color: var(--primary-color);
    }
    .panel.drop-before::before,
    .panel.drop-after::after {
      content: '';
      position: absolute;
      left: var(--ha-space-2, 8px);
      right: var(--ha-space-2, 8px);
      height: 2px;
      background: var(--primary-color);
      border-radius: 1px;
      pointer-events: none;
    }
    .panel.drop-before::before { top: -5px; }
    .panel.drop-after::after { bottom: -5px; }
    .head {
      min-height: 48px;
      display: flex;
      align-items: center;
      padding: 0 var(--ha-space-2, 8px);
      gap: 0;
      cursor: pointer;
      user-select: none;
    }
    .panel.off .head {
      cursor: default;
    }
    .drag, .drag-spacer {
      width: 32px;
      height: 40px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex: none;
      margin-left: calc(var(--ha-space-1, 4px) * -1);
    }
    .drag {
      appearance: none;
      background: transparent;
      border: 0;
      padding: 0;
      color: var(--secondary-text-color);
      cursor: grab;
      touch-action: none;
      border-radius: var(--ha-border-radius-sm, 4px);
    }
    .drag:active { cursor: grabbing; }
    .drag:focus-visible, .title-btn:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: -2px;
    }
    .ico {
      width: 24px;
      height: 24px;
      margin: 0 var(--ha-space-3, 12px) 0 var(--ha-space-2, 8px);
      color: var(--secondary-text-color);
      flex: none;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .title-btn {
      appearance: none;
      background: transparent;
      border: 0;
      padding: var(--ha-space-2, 8px) 0;
      flex: 1;
      min-width: 0;
      text-align: left;
      font: inherit;
      font-weight: 500;
      font-size: var(--ha-font-size-m, 16px);
      color: var(--primary-text-color);
      cursor: pointer;
      border-radius: var(--ha-border-radius-sm, 4px);
    }
    .panel.off .title-btn,
    .panel.off .ico {
      color: var(--disabled-text-color);
      cursor: default;
    }
    .chev {
      width: 40px;
      height: 40px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--secondary-text-color);
      flex: none;
      margin-left: var(--ha-space-1, 4px);
      transition: transform 0.15s ease;
    }
    .chev.up { transform: rotate(180deg); }
    .chev.hidden { visibility: hidden; }

    .np-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--ha-space-3, 12px);
      min-height: 48px;
      padding: var(--ha-space-2, 8px) 0;
    }
    .np-label {
      flex: 1;
      min-width: 0;
      color: var(--primary-text-color);
      font-size: var(--ha-font-size-m, 16px);
    }
    .np-status {
      color: var(--secondary-text-color);
      font-size: var(--ha-font-size-m, 16px);
    }
    .np-help {
      margin: 0 0 var(--ha-space-2, 8px);
      padding: 0;
      color: var(--secondary-text-color);
      font-size: var(--ha-font-size-s, 12px);
    }
    .np-help:empty { display: none; }
    .np-error { color: var(--error-color); }
    .np-url-row {
      display: flex;
      align-items: center;
      gap: var(--ha-space-2, 8px);
      padding: var(--ha-space-2, 8px) 0;
    }
    .np-url {
      flex: 1;
      resize: none;
      overflow-wrap: anywhere;
      word-break: break-all;
      min-width: 0;
      box-sizing: border-box;
      padding: var(--ha-space-2, 8px);
      font: inherit;
      font-size: var(--ha-font-size-m, 16px);
      color: var(--primary-text-color);
      background: var(--primary-background-color, var(--card-background-color));
      border: 1px solid var(--outline-color, var(--divider-color));
      border-radius: var(--ha-border-radius-sm, 4px);
    }
    .np-copy {
      appearance: none;
      flex: none;
      min-height: 40px;
      padding: 0 var(--ha-space-4, 16px);
      font: inherit;
      font-weight: 500;
      color: var(--primary-color);
      background: transparent;
      border: 1px solid var(--primary-color);
      border-radius: var(--ha-border-radius-sm, 4px);
      cursor: pointer;
    }
    .np-copy:focus-visible, .np-url:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 1px;
    }
    .content {
      padding: var(--ha-space-2, 8px) var(--ha-space-3, 12px) var(--ha-space-3, 12px);
      border-top: 1px solid var(--outline-color, var(--divider-color));
    }
  `;
}
defineElement('jukebox-card-editor', JukeboxCardEditor);
