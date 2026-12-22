/**
 * Phase 1.2: Multi-card coordination on a Home Assistant dashboard.
 * - Tracks mounted <jukebox-card> instances and which one was last interacted with / focused so global
 *   hardware keyboard listeners act only on the active card (single-card pages behave identically to before).
 * - Broadcasts and matches page-level speaker selection events when sync_player_across_dashboard is enabled.
 */
export const SPEAKER_SYNC_EVENT = 'jukebox-card-speaker-sync';

export interface SpeakerSyncDetail {
  source: object;
  entity: string;
  playerId: string;
}

const mounted = new Set<object>();
let activeCard: object | null = null;

export function registerCard(card: object): void {
  mounted.add(card);
  if (mounted.size === 1 || !activeCard) activeCard = card;
}

export function unregisterCard(card: object): void {
  mounted.delete(card);
  if (activeCard === card) {
    activeCard = mounted.size ? mounted.values().next().value ?? null : null;
  }
}

export function markCardActive(card: object): void {
  if (mounted.has(card)) activeCard = card;
}

export function mountedCardCount(): number {
  return mounted.size;
}

/** True when this card should handle global hardware keyboard shortcuts (always true on a single-card page). */
export function isCardActive(card: object): boolean {
  return mounted.size <= 1 || activeCard === card;
}

/** Walk up DOM + ShadowRoot hosts to find the owning <jukebox-card> and check whether it is active. */
export function isElementInActiveCard(el: Node | null): boolean {
  if (mounted.size <= 1) return true;
  let cur: Node | null = el;
  while (cur) {
    if (mounted.has(cur)) return activeCard === cur;
    cur = cur.parentNode ?? (cur as ShadowRoot).host ?? null;
  }
  return true;
}

export function broadcastSpeakerSync(source: object, entity: string, playerId: string): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  const detail: SpeakerSyncDetail = { source, entity, playerId };
  window.dispatchEvent(new CustomEvent<SpeakerSyncDetail>(SPEAKER_SYNC_EVENT, { detail }));
}

export function matchSyncTarget<T extends { id: string; entity: string }>(
  allowed: ReadonlyArray<T>,
  detail: Partial<SpeakerSyncDetail> | null | undefined,
): T | undefined {
  if (!detail) return undefined;
  if (detail.playerId) {
    const byId = allowed.find((t) => t.id === detail.playerId);
    if (byId) return byId;
  }
  if (detail.entity) {
    return allowed.find((t) => t.entity === detail.entity);
  }
  return undefined;
}

/** For unit tests only. */
export function resetCardBus(): void {
  mounted.clear();
  activeCard = null;
}
