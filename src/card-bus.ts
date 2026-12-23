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
  /** KD-13: the <jukebox-card> that holds this search/filter box */
  owner?: object;
  /** KD-13: which section this box belongs to */
  kind?: () => 'library' | 'search' | 'queue';
  /** KD-13: the owning card uses keyboard: 'card' */
  cardKb?: () => boolean;
  /** KD-13: this section is the one showing on its card */
  shown?: () => boolean;
  /** KD-13: the Library list embedded in the combined Library tab (never a target of its own) */
  embedded?: () => boolean;
  /** KD-13: Escape on this section would do something other than clear its typed text (close a menu, confirm, detail or
   *  sheet, or step back), so Escape keeps its existing behavior */
  escapeBusy?: () => boolean;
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
  setKbSearchHost(card, false);
  escapeGuards.delete(card);
  const ci = contentOrder.indexOf(card);
  if (ci >= 0) contentOrder.splice(ci, 1);
  if (lastContentCard === card) lastContentCard = null;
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

/**
 * True when the Keyboard card would have sent a physical Enter or Space to a search/filter target before its search box became
 * the only search box: an active ready target, or else the first ready one (a shown Search, an open Library filter, an open
 * Queue search). Used so Enter and Space on a focused control keep going where they went before that change.
 */
export function legacyKbTargetReady(): boolean {
  return resolveKbTarget() !== undefined;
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
  if (kbSearchBoxOn()) {
    const t = resolveKbSearchTarget();
    return t?.getState ? t.getState() : null;
  }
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
  if (kbSearchBoxOn()) {
    const t = resolveKbSearchTarget();
    if (!t) return false;
    t.onKey(detail);
    return true;
  }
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

/**
 * KD-13: while the Keyboard card's search box is the only search box, Escape clears the text in that box (the Library, Search
 * or Queue section it follows), whichever card was tapped last, including the Keyboard card itself. Runs in the capture phase
 * at module load, after the pop-up keyboard's own Escape. It leaves Escape alone when a pop-up, sheet, confirm, station
 * question, Speakers question, screensaver or Stage is open on any card, when the followed section's own Escape would close
 * or step back from something, and when that box is empty, so existing Escape behavior stays.
 */
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !kbSearchBoxOn() || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    for (const [card, guard] of escapeGuards) if (mounted.has(card) && guard()) return;
    const t = resolveKbSearchTarget();
    if (!t || t.escapeBusy?.()) return;
    if (!t.getState?.().query) return;
    t.onKey({ type: 'clear' });
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}

/** For unit tests only. */
export function resetCardBus(): void {
  mounted.clear();
  activeCard = null;
  kbTargets.clear();
  activeKbTarget = null;
  kbSearchHosts.clear();
  lastContentCard = null;
  contentOrder.length = 0;
}


// ---------- KD-13: the Keyboard card's search box is the only search box ----------
/** Keyboard cards (or cards with a Keyboard tab) whose "Show search box above keyboard" is on. */
const kbSearchHosts = new Set<object>();
/** Per content card: the last Library / Search / Queue section it showed (used while it shows Speakers or Now Playing). */
const lastSection = new WeakMap<object, 'library' | 'search' | 'queue'>();
/** The content card last tapped; the Keyboard card's own taps do not change it. */
let lastContentCard: object | null = null;
const contentOrder: object[] = [];
/** Mounted cards that say whether Escape would close one of their own pop-ups, sheets or full-screen views. */
const escapeGuards = new Map<object, () => boolean>();
export function setCardEscapeGuard(card: object, guard: (() => boolean) | null): void {
  if (guard) escapeGuards.set(card, guard); else escapeGuards.delete(card);
}

export function setKbSearchHost(card: object, on: boolean): void {
  const before = kbSearchHosts.size > 0;
  if (on) kbSearchHosts.add(card); else kbSearchHosts.delete(card);
  if (before !== (kbSearchHosts.size > 0) && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    // views listen for target changes to re-render; activated stays false so no pop-up keyboard opens
    window.dispatchEvent(new CustomEvent<KbTargetChangeDetail>(KB_TARGET_CHANGE_EVENT, { detail: { targetId: activeKbTarget, activated: false } }));
    notifyKbStateChange();
  }
}

/** True when a Keyboard card on the page has its search box above the keyboard turned on. */
export function kbSearchBoxOn(): boolean {
  return kbSearchHosts.size > 0;
}

function ownerOf(node: unknown): object | null {
  let cur: any = node;
  while (cur) {
    if (typeof cur.tagName === 'string' && cur.tagName === 'JUKEBOX-CARD') return cur;
    cur = cur.parentNode ?? cur.host ?? null;
  }
  return null;
}

function cardTargets(card: object): KeyboardTarget[] {
  const out: KeyboardTarget[] = [];
  for (const t of kbTargets.values()) {
    if (t.embedded?.()) continue;
    if (!t.cardKb?.()) continue;
    const owner = t.owner ?? ownerOf(t.id);
    if (owner === card) out.push(t);
  }
  return out;
}

function isContentCard(card: object): boolean {
  for (const t of kbTargets.values()) if ((t.owner ?? ownerOf(t.id)) === card) return true;
  return false;
}

/** Called on every card tap/focus. Remembers the last tapped card that holds Library, Search or Queue. */
export function noteCardInteraction(card: object): void {
  if (isContentCard(card)) lastContentCard = card;
}

function pickContentCard(): object | null {
  if (lastContentCard && mounted.has(lastContentCard) && cardTargets(lastContentCard).length) return lastContentCard;
  if (activeCard && cardTargets(activeCard).length) return activeCard;
  for (const c of contentOrder) if (mounted.has(c) && cardTargets(c).length) return c;
  for (const c of mounted) if (cardTargets(c).length) return c;
  return null;
}

/**
 * The search/filter the Keyboard card's search box types into:
 * the Library, Search or Queue section showing on the other card; while that card shows Speakers or Now Playing,
 * the Library or Search section it showed last (Library first if none), without switching its tab.
 */
export function resolveKbSearchTarget(): KeyboardTarget | undefined {
  const card = pickContentCard();
  if (!card) return undefined;
  const ts = cardTargets(card);
  const shown = ts.find((t) => t.shown?.());
  if (shown) {
    const k = shown.kind?.();
    if (k) lastSection.set(card, k);
    return shown;
  }
  const last = lastSection.get(card);
  if (last === 'library' || last === 'search') {
    const t = ts.find((x) => x.kind?.() === last);
    if (t) return t;
  }
  return ts.find((x) => x.kind?.() === 'library') ?? ts.find((x) => x.kind?.() === 'search');
}

/** True when this search/filter box is on a card that uses the Keyboard card and a Keyboard card shows its search box. */
export function hideOwnSearchBox(target: object): boolean {
  if (!kbSearchBoxOn()) return false;
  const t = kbTargets.get(target);
  return !!t?.cardKb?.();
}

export function noteTargetOwner(target: object, owner: object | null): void {
  const t = kbTargets.get(target);
  if (t && owner) t.owner = owner;
  if (owner && !contentOrder.includes(owner)) contentOrder.push(owner);
}

/** The <jukebox-card> holding a view (views sit in the card's shadow root; the embedded Library sits one level deeper). */
export function ownerCardOf(node: unknown): object | null {
  return ownerOf(node);
}


/**
 * True when Enter or Space on this key press would activate the focused control (a button, a link, or a role that acts like a
 * button). Such a press belongs to that control, as it did before the Keyboard card's search box became the only search box,
 * so the search box must not take it. Letters, numbers and Backspace are never affected.
 */
export function keyActivatesFocusedControl(e: KeyboardEvent): boolean {
  if (e.key !== 'Enter' && e.key !== ' ') return false;
  const path = e.composedPath() as EventTarget[];
  let el = path.find((n): n is HTMLElement => n instanceof HTMLElement) ?? null;
  if (!el || el === document.body || el === document.documentElement) {
    let a: Element | null = document.activeElement;
    while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
    el = a instanceof HTMLElement ? a : null;
  }
  if (!el || el === document.body || el === document.documentElement) return false;
  for (let n: Element | null = el; n; n = n.parentElement ?? ((n.getRootNode() as ShadowRoot).host as Element | undefined) ?? null) {
    if ((n as HTMLButtonElement).disabled) continue;
    const tag = n.tagName;
    const role = (n.getAttribute('role') ?? '').toLowerCase();
    const type = tag === 'INPUT' ? ((n as HTMLInputElement).type || 'text').toLowerCase() : '';
    const enterAndSpace = tag === 'BUTTON' || tag === 'SUMMARY'
      || (tag === 'INPUT' && ['button', 'submit', 'reset', 'image'].includes(type))
      || ['button', 'tab', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'switch', 'checkbox', 'option'].includes(role);
    const enterOnly = ((tag === 'A' || tag === 'AREA') && n.hasAttribute('href')) || role === 'link';
    const spaceOnly = tag === 'INPUT' && ['checkbox', 'radio'].includes(type);
    if (enterAndSpace || (e.key === 'Enter' && enterOnly) || (e.key === ' ' && spaceOnly)) return true;
    // only the focused element and the control it sits in can be activated
    if (tag === 'BUTTON' || tag === 'A') break;
  }
  return false;
}

/**
 * KD-13: physical keyboard while the Keyboard card's search box is the only search box. Capture phase, registered at module
 * load so it runs before the views' own hardware-key listeners: the key goes once to the section the box follows, and the
 * views never see it (no double typing). Keys typed into a real text field, or with Ctrl/Alt/Meta, are left alone.
 */
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (!kbSearchBoxOn() || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const path = e.composedPath() as HTMLElement[];
    if (path.some((n) => n instanceof HTMLElement && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName)))) return;
    if (keyActivatesFocusedControl(e)) return;
    let detail: KeyDetail | null = null;
    if (e.key === 'Backspace') detail = { type: 'backspace' };
    else if (e.key === 'Enter') detail = { type: 'enter' };
    else if (e.key.length === 1 && /[\p{L}\p{N}\p{P}\p{S} ]/u.test(e.key)) detail = { type: 'char', value: e.key.toUpperCase() };
    if (!detail) return;
    if (!sendKeyboardCardKey(detail)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}
