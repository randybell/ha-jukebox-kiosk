import type { JukeboxCardConfig } from './types';

export interface GridOptions {
  columns: number;
  min_columns: number;
  rows: number | 'auto';
  min_rows: number;
}

/** Count enabled top-level sections for dashboard grid sizing and masonry height estimation. */
export function enabledSectionIds(config?: Partial<JukeboxCardConfig>): string[] {
  const c = config ?? {};
  const separate = c.library_layout === 'separate';
  const ids: string[] = [];
  if (c.show_now_playing !== false) ids.push('now');
  if (c.show_speakers !== false) ids.push('speakers');
  if (c.show_library !== false) ids.push('browse');
  if (c.show_search !== false && (separate || c.show_library === false)) ids.push('search');
  if (c.show_queue !== false) ids.push('queue');
  if (c.show_keyboard === true) ids.push('keyboard');
  return ids;
}

/** True when only the Header section is enabled (standalone Header card). */
export function isOnlyHeader(config?: Partial<JukeboxCardConfig>): boolean {
  const c = config ?? {};
  return c.show_header !== false && enabledSectionIds(c).length === 0;
}

/**
 * Home Assistant Sections grid options.
 * Never forces `columns: 'full'`, so cards can be placed side-by-side or resized freely on Sections dashboards.
 * Standalone Header cards default to 12 columns x 1 row; full multi-section cards default to 12 x 8; single-section cards default to 6 x 6.
 */
export function cardGridOptions(config?: Partial<JukeboxCardConfig>): GridOptions {
  if (isOnlyHeader(config)) {
    return { columns: 12, min_columns: 4, rows: 1, min_rows: 1 };
  }
  const ids = enabledSectionIds(config);
  if (ids.length === 1 && ids[0] === 'keyboard') {
    return { columns: 12, min_columns: 6, rows: 'auto', min_rows: 5 };
  }
  if (ids.length === 1) {
    return { columns: 6, min_columns: 4, rows: 6, min_rows: 4 };
  }
  return { columns: 12, min_columns: 4, rows: 8, min_rows: 4 };
}

/** Home Assistant Masonry dashboard height estimate (~50px per unit). */
export function cardSizeEstimate(config?: Partial<JukeboxCardConfig>): number {
  if (isOnlyHeader(config)) return 1;
  const ids = enabledSectionIds(config);
  if (ids.length === 1 && ids[0] === 'keyboard') return 4;
  if (ids.length === 1) return 6;
  return 12;
}
