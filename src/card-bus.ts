import type { KeyDetail } from './keyboard';

/**
 * Phase 1.2 & 1.4: Multi-card coordination on a Home Assistant dashboard.
 * - Tracks mounted <jukebox-card> instances and which one was last interacted with / focused so global
 *   hardware keyboard listeners act only on the active card (single-card pages behave identically to before).
 * - Broadcasts and matches page-level speaker selection events when sync_player_across_dashboard is enabled.
 * - Tracks card-linked search/filter targets (keyboard: 'card') so a standalone Keyboard card types into
 *   whichever search box on the page was tapped last, with active highlighting and popup-on-tap support.
 */
export const SPEAKER_SYNC_EVENT = 'jukebox-card-speaker-sync';
export const KB_TARGET_CHANGE_EVENT = 'jukebox-card-kb-target';
export const KB_STATE_CHANGE_EVENT = 'jukebox-card-kb-state';

export interface SpeakerSyncDetail {
  source: object;
  entity: string;
  playerId: string;
}

export interface KbTargetChangeDetail {
  targetId: object | null;
  activated: boolean;
}

export interface KbTargetState {
  query: string;
  placeholder: string;
  label: string;
}

export interface KeyboardTarget {
  id: object;
  onKey(detail: KeyDetail): void;
  isReady?(): boolean;
  getState?(): KbTargetState;
}

const mounted = new Set<object>();
let activeCard: object | null = null;

const kbTargets = new Map<object, KeyboardTarget>();
let activeKbTarget: object | null = null;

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

export function notifyKbStateChange(id?: object): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent(KB_STATE_CHANGE_EVENT, { detail: { targetId: id ?? activeKbTarget } }));
}

function fireKbTargetChange(activated: boolean): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  window.dispatchEvent(new CustomEvent<KbTargetChangeDetail>(KB_TARGET_CHANGE_EVENT, {
    detail: { targetId: activeKbTarget, activated },
  }));
  notifyKbStateChange(activeKbTarget ?? undefined);
}

export function registerKbTarget(target: KeyboardTarget): void {
  kbTargets.set(target.id, target);
  notifyKbStateChange(target.id);
}

export function unregisterKbTarget(id: object): void {
  kbTargets.delete(id);
  if (activeKbTarget === id) {
    activeKbTarget = null;
    fireKbTargetChange(false);
  } else {
    notifyKbStateChange();
  }
}

export function activateKbTarget(id: object): void {
  if (!kbTargets.has(id)) return;
  activeKbTarget = id;
  fireKbTargetChange(true);
}

export function deactivateKbTarget(id?: object): void {
  if (id !== undefined && activeKbTarget !== id) return;
  if (activeKbTarget === null) return;
  activeKbTarget = null;
  fireKbTargetChange(false);
}

/** Resolve the currently active ready target, or the first ready registered target (for auto-binding). */
function resolveKbTarget(): KeyboardTarget | undefined {
  let target = activeKbTarget ? kbTargets.get(activeKbTarget) : undefined;
  if (target && target.isReady && !target.isReady()) target = undefined;
  if (!target) {
    for (const candidate of kbTargets.values()) {
      if (!candidate.isReady || candidate.isReady()) {
        target = candidate;
        break;
      }
    }
  }
  return target;
}

/** Read the live query/placeholder/label of the active (or first ready) card-linked search/filter target. */
export function getActiveKbState(): KbTargetState | null {
  const target = resolveKbTarget();
  return target?.getState ? target.getState() : null;
}

export function getActiveKbTarget(): object | null {
  return activeKbTarget;
}

export function isActiveKbTarget(id: object): boolean {
  return activeKbTarget === id;
}

/**
 * Route a key press from a standalone Keyboard card to the currently active card-linked search/filter target.
 * If no target is active yet, auto-targets the first ready card-linked search/filter input on the page, or no-ops cleanly.
 */
export function sendKeyboardCardKey(detail: KeyDetail): boolean {
  let target = activeKbTarget ? kbTargets.get(activeKbTarget) : undefined;
  if (target && target.isReady && !target.isReady()) {
    target = undefined;
  }
  if (!target) {
    for (const candidate of kbTargets.values()) {
      if (!candidate.isReady || candidate.isReady()) {
        target = candidate;
        activeKbTarget = candidate.id;
        fireKbTargetChange(true);
        break;
      }
    }
  }
  if (!target) return false;
  target.onKey(detail);
  return true;
}


/** Phase 1.5: the open pop-up Keyboard card, if any. Escape closes it first, whichever card was tapped last, and does nothing
 *  else on that press (the search box under it keeps its words). Listened for at module load so this runs before the cards' and
 *  views' own capture listeners. */
let popupKbClose: (() => void) | null = null;
export function setPopupKeyboardClose(close: (() => void) | null): void { popupKbClose = close; }
export function clearPopupKeyboardClose(close: () => void): void { if (popupKbClose === close) popupKbClose = null; }
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !popupKbClose) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const close = popupKbClose;
    popupKbClose = null;
    close();
  }, true);
}

/** For unit tests only. */
export function resetCardBus(): void {
  mounted.clear();
  activeCard = null;
  kbTargets.clear();
  activeKbTarget = null;
}
