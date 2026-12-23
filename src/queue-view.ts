import { LitElement, html, css, nothing, type PropertyValues } from 'lit';
import { tokens, base, kbPopupStyles } from './styles';
import { songInfo } from './song-info';
import { icon } from './icons';
import { combinedOn, libraryTabLabel, libraryViewFor, tilesAcrossStyle } from './library-home';
import { mediaStyles, noFocus, fire, artTpl, provTpl, PressController, swallowNextClick, confirmTpl, isRadioUri, syncPopupLayer, type ConfirmState, type MenuAction } from './shared';
import './keyboard';
import type { KeyDetail } from './keyboard';
import { QueueBusy, type QueueItem, type QueueModel, type QueueSnapshot, type RemovedRow } from './queue-model';
/** MA refused or ignored a change on a played / buffered track (live 2.10.9: 500 "<n> is already played/buffered", delete ignored) */
import type { HomeAssistant, JukeboxCardConfig, MaItem } from './types';
import { NO_QUEUE, type AutoplayMode, type AutoplayOptions } from './backend/types';

/** Neutral labels: Autoplay only continues this queue when it runs out. */
const AP_MODE: Record<AutoplayMode, { label: string; desc: string }> = {
  auto: { label: 'Automatic', desc: 'Similar music when it can, otherwise from your library' },
  similar: { label: 'Similar music', desc: 'Tracks like the ones in this queue' },
  library: { label: 'My library', desc: 'A mix from your music library' },
  playlist: { label: 'A playlist', desc: 'Choose one of your playlists' },
};
interface ApSheet { opts?: AutoplayOptions; view: 'modes' | 'playlists'; busy: string; error: string }
const AP_HOLD_MS = 500;
import { defineElement } from './define';
import { isElementInActiveCard, KB_TARGET_CHANGE_EVENT, registerKbTarget, unregisterKbTarget, activateKbTarget, deactivateKbTarget, isActiveKbTarget, notifyKbStateChange, setPopupKeyboardClose, clearPopupKeyboardClose, kbSearchBoxOn, hideOwnSearchBox, noteTargetOwner, ownerCardOf } from './card-bus';
import { TEST_HOOKS } from './test-hooks';
import { autoplayControlMode } from './autoplay';

const asArt = (q: QueueItem) => ({ name: q.media_title || '?', image: q.media_image });
/** Queue row as a MaItem for the hold sheet (More Info favorite needs the uri and type). */
function asSheetItem(q: QueueItem): MaItem {
  const uri = q.media_content_id ?? '';
  const m = /^[a-z0-9_+-]+:\/\/([a-z_]+)\//i.exec(uri);
  return {
    name: q.media_title || '?',
    image: q.media_image,
    uri,
    favorite: q.favorite,
    media_type: m?.[1] || 'track',
    ...(q.media_album_name ? { album: { name: q.media_album_name } } : {}),
    ...(q.media_artist ? { artists: [{ name: q.media_artist }] } : {}),
  };
}

export class JbQueue extends LitElement {
  static properties = {
    hass: { attribute: false }, config: { attribute: false }, queue: { attribute: false }, active: { type: Boolean },
    _snap: { state: true }, _toast: { state: true }, _confirm: { state: true }, _undo: { state: true }, _ap: { state: true }, _search: { state: true }, _q: { state: true }, _kbPopOpen: { state: true },
  };
  hass?: HomeAssistant;
  config!: JukeboxCardConfig;
  queue?: QueueModel;
  active = false;
  private _snap?: QueueSnapshot;
  /** Search inside the queue: the on-screen keyboard stays open while this is on */
  private _search = false;
  private _q = '';
  private _kbPopOpen = false;
  private _toast = '';
  /** queue-row Play now waits here for Cancel / Play now (same dialog as Replace queue) */
  private _confirm: ConfirmState | null = null;
  /** 'Removed <title>. Undo' for about 5 s after a row Remove */
  private _undo: RemovedRow | null = null;
  /** Autoplay from pop-up (a hold on the Autoplay pill) */
  private _ap: ApSheet | null = null;
  private _apHold?: number;
  private _apHeld = false;
  private _undoTimer?: number;
  private _toastTimer?: number;
  private _unsub?: () => void;
  private press = new PressController<QueueItem>(this, (it) => this.tapSheet(it), (it) => this.holdSheet(it));
  /** 0.7.13 (issue #78): a tap on a song row opens the same pop-up as a hold on it (a tap did nothing before). The tap's own click is swallowed
   *  so it cannot land on a choice that opened under the finger. */
  private tapSheet(it: QueueItem) { if (isRadioUri(it.media_content_id)) return; /* a station in the queue: tap stays as it was (nothing) */ swallowNextClick(); this.press.held = it.queue_item_id; this.holdSheet(it); }

  protected shouldUpdate(ch: PropertyValues) { return !(ch.size === 1 && ch.has('hass')); }
  protected willUpdate(ch: PropertyValues) {
    if (ch.has('config')) this.soleEnded();
    if (ch.has('queue')) { this._unsub?.(); this._unsub = this.queue?.subscribe((s) => (this._snap = s)) as any; }
    if (ch.has('active') && this.active) this.queue?.refreshSoon(0);
    if (ch.has('active') && !this.active && this._kbPopOpen) this.closePopupKb();
    if (ch.has('active') || ch.has('config')) notifyKbStateChange(this);
  }
  /** KD-13: when the Keyboard card's search box stops being the only search box, a queue filter typed there ends with it and
   *  the Queue is no longer filtered; drop that stored text so the next "Search queue" tap starts empty as usual. Text typed in
   *  the Queue's own open search stays. */
  private _soleOn = false;
  private soleEnded() {
    const sole = this.cardKb() && kbSearchBoxOn();
    if (this._soleOn && !sole && !this._search && this._q) this.setQueueQuery('');
    this._soleOn = sole;
  }
  private onKbTargetChange = () => { this.soleEnded(); this.requestUpdate(); };
  protected updated() {
    if (this._kbPopOpen) syncPopupLayer(this.renderRoot);
  }
  private closePopupKb = () => { this._kbPopOpen = false; this.removeAttribute('kb-popup-open'); clearPopupKeyboardClose(this.closePopupKb); };
  private openPopupKb() { this._kbPopOpen = true; this.setAttribute('kb-popup-open', ''); setPopupKeyboardClose(this.closePopupKb); }
  private setQueueQuery(q: string) {
    this._q = q.slice(0, 60).replace(/^\s+/, '');
    notifyKbStateChange(this);
  }
  connectedCallback() {
    super.connectedCallback();
    this._soleOn = this.cardKb() && kbSearchBoxOn();
    window.addEventListener('keydown', this.onHwKey, true);
    registerKbTarget({
      id: this,
      onKey: (d) => this.applySearchKey(d),
      isReady: () => this.cardKb() && this._search && this.active,
      getState: () => ({ query: this._q, placeholder: 'Type to search the queue…', label: 'Search the queue' }),
      kind: () => 'queue' as const,
      cardKb: () => this.cardKb(),
      shown: () => this.active,
      escapeBusy: () => !!this._ap || !!this._confirm || this._search,
    });
    noteTargetOwner(this, ownerCardOf(this));
    window.addEventListener(KB_TARGET_CHANGE_EVENT, this.onKbTargetChange);
  }
  disconnectedCallback() {
    clearPopupKeyboardClose(this.closePopupKb);
    this._kbPopOpen = false;
    unregisterKbTarget(this);
    window.removeEventListener(KB_TARGET_CHANGE_EVENT, this.onKbTargetChange);
    super.disconnectedCallback();
    window.removeEventListener('keydown', this.onHwKey, true);
    this._unsub?.(); this._unsub = undefined;
  }

  private toast(t: string) { this._toast = t; window.clearTimeout(this._toastTimer); this._toastTimer = window.setTimeout(() => (this._toast = ''), 2200); }
  private async run(p: Promise<any> | undefined, ok: string) {
    this.press.release();
    try { await p; if (ok) this.toast(ok); } catch (e) { this.toast(e instanceof QueueBusy ? e.message : 'Queue action failed'); }
  }
  /** Autoplay pill: the same show/hide rules as the Now Playing button (`autoplayControlMode`).
   *  A tap turns Autoplay on or off; with the autoplay_mode feature a hold on the pill opens the Autoplay from pop-up.
   *  A self-refilling (dynamic) queue shows a clear on indicator that cannot be tapped or held. */
  private autoplayTpl(s: QueueSnapshot | undefined) {
    // the Queue settings switch (queue_show_autoplay, default on) hides the pill
    if (this.config?.queue_show_autoplay === false) return nothing;
    const mode = autoplayControlMode(!!this.config?._backend?.ext?.autoplay, s, s?.repeat);
    if (mode === 'hide') return nothing;
    const on = s?.autoplay === true, modes = this.apModes, locked = mode === 'locked';
    const hold = modes && !locked ? {
      down: () => { this._apHeld = false; window.clearTimeout(this._apHold); this._apHold = window.setTimeout(() => { this._apHeld = true; this.openAp(); }, AP_HOLD_MS); },
      up: () => window.clearTimeout(this._apHold),
    } : { down: () => undefined, up: () => undefined };
    const title = mode === 'locked' ? 'This queue already keeps playing'
      : on ? 'Autoplay is on: more music is added when the queue runs out' : 'Autoplay is off';
    const shownOn = locked || on;
    return html`<span class="apg"><button class="ap ${shownOn ? 'on' : ''}" data-action="autoplay" tabindex="-1" aria-haspopup=${modes && !locked ? 'dialog' : nothing}
      aria-pressed=${shownOn ? 'true' : 'false'}
      aria-disabled=${locked ? 'true' : nothing}
      title=${title}
      @pointerdown=${(e: PointerEvent) => { noFocus(e); hold.down(); }} @pointerup=${hold.up} @pointerleave=${hold.up} @pointercancel=${hold.up}
      @contextmenu=${(e: Event) => e.preventDefault()}
      @click=${() => { if (locked || this._apHeld) { this._apHeld = false; return; } this.toggleAutoplay(!on); }}>${icon('autoplay', 'i xs')}Autoplay</button></span>`;
  }
  private get apModes() { return !!this.config?._backend?.ext?.autoplayMode && !!this.queue?.backend?.autoplayOptions; }
  private async toggleAutoplay(on: boolean) {
    try { await this.queue?.setAutoplay(on); this.toast(on ? 'Autoplay on' : 'Autoplay off'); }
    catch { this.toast("Couldn't change Autoplay"); }
  }
  private async openAp() {
    if (!this.queue) return;
    const sheet: ApSheet = { view: 'modes', busy: 'load', error: '' };
    this._ap = sheet;
    try { const opts = await this.queue.autoplayOptions(); if (this._ap === sheet) this._ap = { ...sheet, opts, busy: '' }; }
    catch { if (this._ap === sheet) this._ap = { ...sheet, busy: '', error: "Couldn't read the Autoplay settings" }; }
  }
  private async pickAp(mode: AutoplayMode, playlist?: { uri: string; name: string }) {
    const ap = this._ap;
    if (!ap?.opts || ap.busy) return;
    if (mode === 'playlist' && !playlist) { this._ap = { ...ap, view: 'playlists', error: '' }; return; }
    this._ap = { ...ap, busy: playlist?.uri ?? mode, error: '' };
    try {
      await this.queue!.setAutoplayMode(mode, playlist?.uri);
      this._ap = null;
      this.toast(`Autoplay from: ${mode === 'playlist' ? playlist!.name : AP_MODE[mode].label}`);
      this.queue?.refreshSoon(800);
    } catch {
      if (this._ap) this._ap = { ...this._ap, busy: '', error: "Couldn't change the Autoplay setting" };
    }
  }
  private apSheetTpl() {
    const ap = this._ap;
    if (!ap) return nothing;
    const close = () => (this._ap = null);
    const o = ap.opts, on = this._snap?.autoplay === true;
    const radio = (sel: boolean, busy: boolean) => html`<span class="rb ${sel ? 'sel' : ''}">${busy ? html`<span class="spin"></span>` : sel ? html`<span class="dot"></span>` : nothing}</span>`;
    const body = !o ? html`<div class="aps-msg">${ap.error || 'Loading…'}</div>`
      : ap.view === 'playlists' ? html`
        <div class="aps-list" role="radiogroup" aria-label="Playlists">
          ${o.playlists.length ? o.playlists.map((p) => {
            const sel = o.mode === 'playlist' && o.playlist?.uri === p.uri;
            return html`<button class="apo" role="radio" aria-checked=${sel ? 'true' : 'false'} data-playlist=${p.uri} tabindex="-1" ?disabled=${!!ap.busy}
              @pointerdown=${noFocus} @click=${() => this.pickAp('playlist', p)}>${radio(sel, ap.busy === p.uri)}${icon('plist', 'i pi')}<span><b>${p.name}</b></span></button>`;
          }) : html`<div class="aps-msg">No playlists in your library yet</div>`}
        </div>`
      : html`
        <div class="aps-list" role="radiogroup" aria-label="Autoplay from">
          ${o.modes.filter((m) => m.available).map(({ mode }) => {
            const sel = o.mode === mode;
            const desc = mode === 'playlist' && o.mode === 'playlist' && o.playlist ? o.playlist.name : AP_MODE[mode].desc;
            return html`<button class="apo" role="radio" aria-checked=${sel ? 'true' : 'false'} data-mode=${mode} tabindex="-1" ?disabled=${!!ap.busy}
              @pointerdown=${noFocus} @click=${() => this.pickAp(mode)}>${radio(sel, ap.busy === mode)}<span><b>${AP_MODE[mode].label}</b><small>${desc}</small></span>
              ${mode === 'playlist' ? icon('open', 'i go') : nothing}</button>`;
          })}
        </div>
        <p class="aps-note">${o.followsDefault ? "Using Music Assistant's default for this speaker. " : ''}${on ? 'Used when the queue runs out.' : 'Autoplay is off. This is used when you turn it on.'}</p>`;
    return html`<div class="scrim dim" @pointerdown=${(e: PointerEvent) => { e.preventDefault(); close(); }}></div>
      <div class="aps" role="dialog" aria-modal="true" aria-labelledby="aps-t" data-view=${ap.view}>
        <div class="aps-h"><b id="aps-t">${ap.view === 'playlists' ? 'Choose a playlist' : 'Autoplay from'}</b></div>
        ${body}
        ${o && ap.error ? html`<div class="aps-err" role="alert">${ap.error}</div>` : nothing}
        ${ap.view === 'playlists'
          ? html`<button class="apx" data-action="ap-back" tabindex="-1" @pointerdown=${noFocus} @click=${() => (this._ap = { ...ap, view: 'modes', error: '' })}>${icon('back')}<span>Back</span></button>`
          : html`<button class="apx" data-action="ap-close" tabindex="-1" @pointerdown=${noFocus} @click=${close}>${icon('close')}<span>Cancel</span></button>`}
      </div>`;
  }
  /** Play now icon: confirm first (it stops the current song for everyone), then player_queues/play_index */
  private askPlayNow(it: QueueItem) {
    this.press.release();
    this._confirm = { kind: 'jump', item: { ...asArt(it), uri: it.media_content_id ?? '' } as MaItem,
      run: () => this.run(this.queue?.playNow(it.queue_item_id), `Playing ${it.media_title}`) };
  }
  /** Remove icon: no dialog; the row goes at once and Undo puts it back */
  private async removeRow(it: QueueItem) {
    this.press.release();
    const r = this.queue?.removedInfo(it.queue_item_id);
    if (!r) return;
    if (this.caps && !this.caps.undo) { this.run(this.queue!.removeRow(it.queue_item_id), `Removed ${it.media_title}`); return; }
    window.clearTimeout(this._undoTimer); this._toast = ''; this._undo = r;
    this._undoTimer = window.setTimeout(() => (this._undo = null), TEST_HOOKS ? Number((window as any).__jbQueueUndoMs ?? 5000) : 5000);
    try { await this.queue!.removeRow(it.queue_item_id); } catch (e) {
      if (this._undo === r) { window.clearTimeout(this._undoTimer); this._undo = null; }
      this.toast(e instanceof QueueBusy ? e.message : `Couldn't remove ${it.media_title}`);
    }
  }
  private async undo() {
    const r = this._undo; window.clearTimeout(this._undoTimer); this._undo = null;
    if (!r || !this.queue) return;
    try {
      const where = await this.queue.undoRemove(r);
      this.toast(where === 'ok' ? `${r.title} is back` : `${r.title} is back, at the end of the queue (couldn't restore its place)`);
    } catch { this.toast(`Couldn't undo: ${r.title} wasn't added back`); }
  }
  private onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && this.escape()) e.stopPropagation(); };
  /** #51 Esc (also from the card): the topmost of Autoplay sheet, confirm, then Queue search closes */
  escape() {
    if (this._ap) this._ap = null;
    else if (this._confirm) this._confirm = null;
    else if (this._search) { this._search = false; this.closePopupKb(); this.setQueueQuery(''); if (this.cardKb()) deactivateKbTarget(this); }
    // KD-13: while the Keyboard card's search box is the only search box and follows the Queue, Esc clears the queue filter,
    // as it clears the Search text
    else if (this.active && this.cardKb() && kbSearchBoxOn() && this._q) this.setQueueQuery('');
    else return false;
    return true;
  }
  /** Hardware keyboard while Queue search is open (same rule as Library search): letters go into the search and are stopped here, so Home
   *  Assistant's own shortcuts (e, c, d, a, m, ? open its search bar / Assist / My link) never see them. Esc is left to the card (escape()). */
  private onHwKey = (e: KeyboardEvent) => {
    if (!this._search || !this.active || !isElementInActiveCard(this) || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const path = e.composedPath() as HTMLElement[];
    if (path.some((n) => n instanceof HTMLElement && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName)))) return;
    if (e.key === 'Backspace') this.setQueueQuery(this._q.slice(0, -1));
    else if (e.key.length === 1 && /[\p{L}\p{N}\p{P}\p{S} ]/u.test(e.key)) this.setQueueQuery(this._q + e.key.toUpperCase());
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  /** `keyboard: system`: no built-in keyboard anywhere; the queue search box is a real text field typed into with the device's own keyboard */
  private sysKb() { return this.config?.keyboard === 'system'; }
  private cardKb() { return this.config?.keyboard === 'card'; }
  private popupKb() { return !this.sysKb() && !this.cardKb() && this.config?.keyboard_display === 'popup'; }
  private noInlineKb() { return this.sysKb() || this.cardKb() || this.popupKb(); }
  private onSysInput = (e: Event) => {
    const el = e.target as HTMLInputElement;
    // same rules as the on-screen keys: at most 60 characters, no leading spaces
    this.setQueueQuery(el.value);
    if (el.value !== this._q) el.value = this._q;
  };
  private onSysKey = (e: KeyboardEvent) => {
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    // Escape: keep the browser from clearing the field itself; the queue's own Escape handling (onKey / the card) closes the search
    if (e.key === 'Escape') e.preventDefault();
    else if (e.key === 'Enter') e.preventDefault();
  };
  private applySearchKey(d: KeyDetail) {
    if (d.type === 'char') this.setQueueQuery(this._q + d.value);
    else if (d.type === 'backspace') this.setQueueQuery(this._q.slice(0, -1));
    else if (d.type === 'clear') this.setQueueQuery('');
    else if (d.type === 'hide' && this.popupKb()) this.closePopupKb();
  }
  private onSearchKey = (e: CustomEvent<KeyDetail>) => { this.applySearchKey(e.detail); };
  private play(it: QueueItem) { this.run(this.queue?.play(it.queue_item_id), `Playing ${it.media_title}`); }
  /** Press-and-hold (and tap) on a row: the card's large centered pop-up (jb-hold-sheet). Same six choices as before, plus Cancel; ones this song can't use are grayed and do nothing. */
  private holdSheet(it: QueueItem) {
    // 0.7.12: always the same five choices (+ Cancel) in the same order; ones this song can't use are grayed out and do nothing
    const can = new Map(this.actions(it).map((a) => [a.id, a]));
    const all: Array<[string, string, string]> = [['play', 'play', 'Play Now'], ['next', 'qnext', 'Play Next'], ['up', 'up', 'Move up'], ['down', 'down', 'Move down'], ['remove', 'trash', 'Remove']];
    // Enable/gray matches 804e479: the row buttons decided too (Move up/down followed the arrows; Play Next / Remove
    // stayed usable for an admin when queue_edit was off because those row buttons followed queue_play, not queue_edit).
    const s = this._snap, q = this.queue;
    const idx = s?.items.findIndex((x) => x.queue_item_id === it.queue_item_id) ?? -1;
    const lk = q?.locked ?? -1;
    const cur = s?.current ?? -1;
    const nextLen = cur >= 0 ? (s?.items.length ?? 0) - cur - 1 : (s?.items.length ?? 0);
    const nb = cur >= 0 ? Math.max(0, Math.min(nextLen, lk - cur)) : 0;
    const kind = idx === cur ? 'now' : idx < cur ? 'past' : 'next';
    const buf = kind === 'next' && idx < cur + 1 + nb;
    const isFirstNext = idx === cur + 1 + nb;
    const isLast = !!s && idx === s.items.length - 1;
    const radio = isRadioUri(it.media_content_id);
    const jumps = this.jumps();
    // Same exists/enabled rules as the 804e479 row buttons (search rows had no Move up/down buttons).
    const btn = (id: string): { exists: boolean; enabled: boolean } => {
      if (id === 'play') return { exists: true, enabled: jumps && kind !== 'now' };
      if (id === 'next') return { exists: !radio, enabled: !radio && jumps && kind === 'next' && !buf && !isFirstNext };
      if (id === 'remove') return { exists: true, enabled: jumps && kind === 'next' && !buf };
      if (id === 'up' || id === 'down') {
        const exists = !this._search && kind === 'next' && this.edits;
        return { exists, enabled: exists && !(id === 'up' ? isFirstNext || buf : isLast || buf) };
      }
      return { exists: false, enabled: false };
    };
    const runBtn = (id: string) => {
      const qid = it.queue_item_id;
      if (id === 'play') this.askPlayNow(it);
      else if (id === 'next') this.run(q!.playNext(qid), `${it.media_title} plays next`);
      else if (id === 'up') this.run(q!.up(qid), '');
      else if (id === 'down') this.run(q!.down(qid), '');
      else if (id === 'remove') this.removeRow(it);
    };
    // Up Next song 1 = index locked+1 (already next). Guests keep working Play Next on song 2+ (v0.7.11); only song 1 is grayed.
    const actions: MenuAction[] = all.map(([id, ic, label]) => {
      const a = can.get(id), b = btn(id);
      if ((id === 'up' || id === 'down') && b.exists && !b.enabled) return { id, icon: ic, label, run: () => {}, disabled: true };
      if (id === 'next' && idx <= lk + 1) return { id, icon: ic, label, run: () => {}, disabled: true };
      if (a) return a;
      if (b.exists && b.enabled) return { id, icon: ic, label, run: () => runBtn(id) };
      return { id, icon: ic, label, run: () => {}, disabled: true };
    });
    // 0.7.12: More Info (song info) before Cancel, grayed when MA sent nothing beyond the title; not for radio stations in the queue
    const info = isRadioUri(it.media_content_id) ? undefined : songInfo(it, this.hass);
    fire(this, 'jukebox-sheet', { item: asSheetItem(it), sub: it.media_artist ?? '', actions, info, close: () => this.press.release() });
  }
  /** backend feature flags (undefined = 0.5.x behaviour: everything on) */
  private get caps() { return this.config?._backend?.caps; }
  private get edits() { return this.caps?.queueEdit ?? true; }
  private actions(it: QueueItem): MenuAction[] {
    const all = this.actionsAll(it), edits = this.edits, play = this.caps?.queuePlay ?? true;
    return all.filter((a) => (a.id === 'play' ? play : edits));
  }
  private actionsAll(it: QueueItem): MenuAction[] {
    const q = this.queue!; const id = it.queue_item_id;
    const radio = isRadioUri(it.media_content_id);
    if (this.jumps()) {
      // the pop-up: Play Now asks first, Remove offers Undo; rows up to lk can't use Play Next / move / remove
      // rows up to `lk` belong to MA (played, playing, or in the player's buffer): no Play next / move / remove there
      // radio stations: no Play Next (stations replace the queue when played from Library/Search)
      const s = this._snap, i = s?.items.findIndex((x) => x.queue_item_id === id) ?? -1, cur = s?.current ?? -1, lk = q.locked;
      const last = !!s && i === s.items.length - 1;
      return [
        ...(i !== cur ? [{ id: 'play', icon: 'play', label: 'Play Now', run: () => this.askPlayNow(it) }] : []),
        ...(!radio && i > lk + 1 ? [{ id: 'next', icon: 'qnext', label: 'Play Next', run: () => this.run(q.playNext(id), `${it.media_title} plays next`) }] : []),
        ...(i > lk + 1 ? [{ id: 'up', icon: 'up', label: 'Move up', run: () => this.run(q.up(id), '') }] : []),
        ...(i > lk && !last ? [{ id: 'down', icon: 'down', label: 'Move down', run: () => this.run(q.down(id), '') }] : []),
        ...(i > lk ? [{ id: 'remove', icon: 'trash', label: 'Remove', run: () => { this.removeRow(it); } }] : []),
      ];
    }
    const locked = q.isLocked(id);
    return [
      { id: 'play', icon: 'play', label: 'Play Now', run: () => this.play(it) },
      ...(locked ? [] : [
        ...(!radio ? [{ id: 'next', icon: 'qnext', label: 'Play Next', run: () => this.run(q.next(id), `${it.media_title} plays next`) }] : []),
        { id: 'up', icon: 'up', label: 'Move up', run: () => this.run(q.up(id), '') },
        { id: 'down', icon: 'down', label: 'Move down', run: () => this.run(q.down(id), '') },
        { id: 'remove', icon: 'trash', label: 'Remove', run: () => this.run(q.remove(id), `Removed ${it.media_title}`) },
      ]),
    ];
  }

  private jumps() { return !!this.config && (this.caps?.queuePlay ?? true); }
  private row(it: QueueItem, kind: 'now' | 'next' | 'past', n: number, buf = false, search = false) {
    const p = this.press.handlers(it.queue_item_id, it);
    // #72 (0.7.12): search-result rows get the same press-and-hold handlers as normal Queue rows
    // buf: an Up next row MA already handed to the player (index_in_buffer)
    if (search) return html`<div class="qr sr ${kind} ${buf ? 'buf' : ''} ${this.press.held === it.queue_item_id ? 'held' : ''}" data-id=${it.queue_item_id}
        @pointerdown=${p.down} @pointermove=${p.move} @pointerup=${p.up} @pointercancel=${p.cancel} @pointerleave=${p.cancel}
        @contextmenu=${(e: Event) => e.preventDefault()}>
      <span class="n">${kind === 'now' ? icon('eq', 'i eqi') : kind === 'past' ? '' : n}</span>
      ${artTpl(asArt(it), 'th')}
      <div class="rt"><b>${it.media_title}</b><small>${[it.media_artist, it.media_album_name].filter(Boolean).join(' · ')}</small></div>
    </div>`;
    return html`<div class="qr ${kind} ${buf ? 'buf' : ''} ${this.press.held === it.queue_item_id ? 'held' : ''}" data-id=${it.queue_item_id}
        @pointerdown=${p.down} @pointermove=${p.move} @pointerup=${p.up} @pointercancel=${p.cancel} @pointerleave=${p.cancel}
        @contextmenu=${(e: Event) => e.preventDefault()}>
      <span class="n">${kind === 'now' ? icon('eq', 'i eqi') : kind === 'past' ? '' : n}</span>
      ${artTpl(asArt(it), 'th')}
      <div class="rt"><b>${it.media_title}</b><small>${[it.media_artist, it.media_album_name].filter(Boolean).join(' · ')}</small></div>
      ${provTpl(it.media_content_id)}
    </div>`;
  }

  /** #146 Queue tile: cover with a number badge (Up next). Played and playing songs are tiles in the same grid (played dimmed, playing highlighted). Same tap and hold as the row. */
  private tile(it: QueueItem, kind: 'now' | 'next' | 'past', n: number, buf = false) {
    const p = this.press.handlers(it.queue_item_id, it);
    return html`<div class="qt ${kind} ${buf ? 'buf' : ''} ${this.press.held === it.queue_item_id ? 'held' : ''}" data-id=${it.queue_item_id}
        @pointerdown=${p.down} @pointermove=${p.move} @pointerup=${p.up} @pointercancel=${p.cancel} @pointerleave=${p.cancel}
        @contextmenu=${(e: Event) => e.preventDefault()}>
      <div class="tw">${artTpl(asArt(it), 'big')}
        ${kind === 'next' ? html`<span class="qn">${n}</span>` : nothing}</div>
      <div class="qtt">${kind === 'now' ? html`<span class="qeq">${icon('eq', 'i eqi')}</span>` : nothing}<b>${it.media_title}</b><small>${[it.media_artist, it.media_album_name].filter(Boolean).join(' · ')}</small></div>
    </div>`;
  }

  render() {
    const s = this._snap;
    const items = s?.items ?? [];
    const cur = s?.current ?? -1;
    const now = cur >= 0 ? items[cur] : undefined;
    const next = cur >= 0 ? items.slice(cur + 1) : items;
    const past = cur > 0 ? items.slice(0, cur) : [];
    const remaining = this.queue?.remaining ?? next.length;
    // Up next rows already in the player's buffer (MA index_in_buffer > current_index): locked; the first movable row follows
    const nb = cur >= 0 ? Math.max(0, Math.min(next.length, (this.queue?.locked ?? cur) - cur)) : 0;
    const ql = this._q.toLowerCase();
    // KD-13: with the Keyboard card's search box as the only search box, typed text searches the queue without opening Queue search
    const sole = this.cardKb() && kbSearchBoxOn();
    const searching = this._search || (sole && !!this._q);
    const found = searching ? items.map((it, i) => ({ it, i })).filter(({ it }) => !ql || [it.media_title, it.media_artist, it.media_album_name].some((x) => String(x ?? '').toLowerCase().includes(ql))) : [];
    return html`<div class="qx ${searching ? 'searching' : ''}" @keydown=${this.onKey}>
      <div class="head"><h2>Queue</h2><span class="cnt">${remaining ? `${remaining} up next` : ''}</span>
        ${s?.loading ? html`<span class="live busy"></span>` : nothing}
        <button class="qsearch ${this._search ? 'on' : ''}" data-action="queue-search" tabindex="-1" aria-pressed=${this._search ? 'true' : 'false'} @pointerdown=${noFocus}
          @click=${() => { if (this.cardKb() && kbSearchBoxOn()) return; this._search = !this._search; if (!this._search) this.closePopupKb(); this.setQueueQuery(''); if (this.cardKb()) { if (this._search) activateKbTarget(this); else deactivateKbTarget(this); } }}>${this._search ? 'Close' : html`${icon('search', 'i xs')}Search queue`}</button>
        ${this.autoplayTpl(s)}</div>
      ${searching ? html`<div class=${this.noInlineKb() ? 'qsx qs-sys' : 'qsx'}>
        <div class="qsbar">${sole ? nothing : this.sysKb() ? html`<div class="qsq">${icon('search', 'i xs')}
          <input class="qs" type="search" aria-label="Search the queue" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"
            maxlength="60" .value=${this._q} placeholder="Search this queue…" data-query=${this._q} @input=${this.onSysInput} @keydown=${this.onSysKey} /></div>`
        : html`<div class="qsq ${this.cardKb() && isActiveKbTarget(this) ? 'kb-targeted' : ''}" role="searchbox" aria-label="Search the queue" aria-readonly="true" data-query=${this._q} @pointerdown=${this.cardKb() ? (e: PointerEvent) => { e.preventDefault(); activateKbTarget(this); } : this.popupKb() ? (e: PointerEvent) => { e.preventDefault(); this.openPopupKb(); } : nothing} @click=${this.cardKb() ? () => activateKbTarget(this) : this.popupKb() ? () => this.openPopupKb() : nothing}>${icon('search', 'i xs')}
          ${this._q ? html`<span>${this._q}</span>` : html`<span class="ph">Search this queue…</span>`}</div>`}
          <small>${found.length} match${found.length === 1 ? '' : 'es'}</small></div>
        ${this.noInlineKb() ? nothing : html`<jb-keyboard class="qkbd" .collapsible=${false} @jb-key=${this.onSearchKey}></jb-keyboard>`}

        <div class="scroll panel qres" aria-label="Queue search results">
          ${found.length ? found.map(({ it, i }) => this.row(it, i === cur ? 'now' : i < cur ? 'past' : 'next', i > cur ? i - cur : 0, i > cur && i <= cur + nb, true))
            : html`<div class="empty"><b>No matching tracks</b><span>Try fewer letters.</span></div>`}
        </div></div>` : html`<div class="scroll panel" @scroll=${() => this.press.scrolled()}>
        ${s?.error ? html`<div class="empty"><b>Queue unavailable</b><span>${s.error}</span></div>`
          : !items.length ? html`<div class="empty" data-empty=${s?.at && s.noQueue ? 'no-queue' : nothing}><b>${!s?.at ? 'Loading queue…' : s.noQueue ? NO_QUEUE : s.loading ? 'Loading queue…' : 'The queue is empty'}</b><span>${combinedOn(this.config) ? `Add music from ${libraryTabLabel(this.config)}.` : `Add music from Search or ${libraryTabLabel(this.config)}.`}</span></div>`
          : libraryViewFor(this.config, 'queue') === 'tiles' ? html`<div class="qg" data-layout="tiles" style=${tilesAcrossStyle(this.config)}>
              ${past.map((it) => this.tile(it, 'past', 0))}
              ${now ? html`<h3 class="eyebrow">Now playing</h3>${this.tile(now, 'now', 0)}` : nothing}
              ${next.length ? html`<h3 class="eyebrow">Up next</h3>${next.map((it, i) => this.tile(it, 'next', i + 1, i < nb))}` : html`<div class="end">End of queue</div>`}
              ${remaining > next.length ? html`<div class="end">+ ${remaining - next.length} more in Music Assistant</div>` : nothing}</div>`
          : html`
            ${past.map((it) => this.row(it, 'past', 0))}
            ${now ? html`<h3 class="eyebrow">Now playing</h3>${this.row(now, 'now', 0)}` : nothing}
            ${next.length ? html`<h3 class="eyebrow">Up next</h3>${next.map((it, i) => this.row(it, 'next', i + 1, i < nb))}` : html`<div class="end">End of queue</div>`}
            ${remaining > next.length ? html`<div class="end">+ ${remaining - next.length} more in Music Assistant</div>` : nothing}`}
      </div>`}
      ${this._undo ? html`<div class="undo" role="status"><span>Removed ${this._undo.title}.</span>
        <button class="ub" data-action="undo" tabindex="-1" @pointerdown=${noFocus} @click=${() => this.undo()}>Undo</button></div>` : nothing}
      ${confirmTpl(this._confirm, () => (this._confirm = null))}
      ${this.apSheetTpl()}
      ${this._toast ? html`<div class="toast" role="status">${this._toast}</div>` : nothing}
    </div>
    ${this.popupKb() && this._kbPopOpen && this._search ? html`<div class="kb-popup-layer" popover="manual"><div class="kb-popup-scrim" @pointerdown=${(e: PointerEvent) => { e.preventDefault(); this.closePopupKb(); }}></div>
      <div class="kb-popup-sheet" data-kb-popup="open"><div class="kb-popup-body"><jb-keyboard .collapsible=${true} @jb-key=${this.onSearchKey}></jb-keyboard></div></div></div>` : nothing}`;
  }

  static styles = [tokens, base, mediaStyles, kbPopupStyles, css`
    :host { display: block; height: 100%; min-height: 0; color: var(--_fg); font-family: var(--_font-body); }
    .qx { position: relative; height: 100%; display: flex; flex-direction: column; gap: var(--ha-space-3, 12px); padding: clamp(var(--ha-space-3, 12px), 3cqi, var(--ha-space-4, 16px)) var(--_pad) clamp(var(--ha-space-2, 8px), 3cqi, var(--ha-space-4, 16px)); width: 100%; }
    /* #117: the header wraps (Autoplay goes to its own line) instead of squeezing "13 up next" into a column or pushing Autoplay off the card */
    .head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--ha-space-2, 8px) var(--ha-space-3, 12px); }
    .cnt { white-space: nowrap; }
    .qsearch { white-space: nowrap; }
    h2 { font-family: var(--_font-display); font-size: clamp(var(--ha-font-size-2xl, 24px), 5cqi, var(--ha-font-size-3xl, 28px)); font-weight: var(--ha-font-weight-bold, 700); }
    .cnt { font-size: var(--ha-font-size-m, 14px); color: var(--_muted); }
    .ap { margin-left: auto; align-self: center; display: inline-flex; align-items: center; gap: var(--ha-space-2, 8px); min-height: var(--_touch-min); padding: 0 var(--ha-space-4, 16px); border-radius: var(--ha-border-radius-pill, 9999px);
      border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); background: var(--_chip-bg); color: var(--_muted); font: inherit; font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-bold, 700); cursor: pointer; }
    .ap.on { background: var(--_active); color: var(--_on-accent); border-color: var(--_active); } /* same active treatment as Now Playing .apb.on */
    .ap[aria-disabled="true"] { cursor: default; } /* locked: looks on, not tappable; :disabled would grey the on colours */
    .apg { margin-left: auto; align-self: center; display: inline-flex; }
    .apg .ap { margin-left: 0; }
    /* Autoplay from pop-up: the same look as the card's other pop-ups (jb-hold-sheet): title over a divider, bold 64px rows, a Cancel (or Back) row at the bottom */
    .aps { position: absolute; z-index: 9; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(520px, calc(100% - 32px)); max-height: min(100%, var(--_popup-max-h)); box-sizing: border-box;
      padding: var(--ha-space-4, 16px); border-radius: var(--_dialog-radius); background: var(--_dialog-bg); border: var(--_card-border-width, 1px) solid var(--_card-border-color, var(--_surface-border)); box-shadow: var(--_dialog-shadow); display: flex; flex-direction: column; gap: var(--ha-space-2, 8px); overflow: auto; font-family: var(--_font-body); color: var(--_fg); }
    .aps-h { display: flex; align-items: center; min-height: var(--_touch-min); padding: 0 var(--ha-space-1, 4px) var(--ha-space-3, 12px); border-bottom: var(--ha-border-width-sm, 1px) solid var(--_divider); flex: none; }
    .aps-h b { flex: 1; min-width: 0; font-size: var(--ha-font-size-2xl, 24px); font-weight: var(--ha-font-weight-bold, 700); line-height: var(--ha-line-height-condensed, 1.2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .aps-list { display: flex; flex-direction: column; gap: var(--ha-space-2, 8px); overflow-y: auto; min-height: 0; scrollbar-width: none; }
    .apo { display: flex; align-items: center; gap: var(--ha-space-4, 16px); width: 100%; min-height: 64px; padding: var(--ha-space-2, 8px) var(--ha-space-5, 20px); box-sizing: border-box; border-radius: var(--ha-border-radius-xl, 16px);
      background: var(--_chip-bg); border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); text-align: left; color: var(--_fg); font: inherit; flex: none; }
    .apo:active { background: var(--_chip-sel); }
    .apo:disabled { color: var(--_disabled); }
    .apo[aria-checked="true"] { background: var(--_chip-sel); }
    .apo span:not(.rb):not(.dot):not(.spin) { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .apo b { font-size: var(--ha-font-size-xl, 20px); font-weight: var(--ha-font-weight-bold, 700); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .apo small { font-size: var(--ha-font-size-m, 14px); color: var(--_muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .apo .go { width: 22px; height: 22px; color: var(--_inactive); }
    .apo .pi { width: 24px; height: 24px; color: var(--_muted); }
    .rb { flex: none; width: 22px; height: 22px; border-radius: var(--ha-border-radius-circle, 50%); border: var(--ha-border-width-md, 2px) solid var(--_inactive); display: grid; place-items: center; }
    .rb.sel { border-color: var(--_active); }
    .dot { width: 10px; height: 10px; border-radius: var(--ha-border-radius-circle, 50%); background: var(--_active); }
    .spin { width: 14px; height: 14px; border-radius: var(--ha-border-radius-circle, 50%); border: var(--ha-border-width-md, 2px) solid var(--_chip-sel); border-top-color: var(--_fg); animation: spin 700ms linear infinite; }
    @keyframes spin { to { transform: rotate(360deg) } }
    .aps-note { font-size: var(--ha-font-size-m, 14px); color: var(--_muted); padding: 0 var(--ha-space-2, 8px); }
    .aps-msg { color: var(--_muted); font-size: var(--ha-font-size-m, 14px); padding: var(--ha-space-4, 16px) var(--ha-space-2, 8px); text-align: center; }
    .aps-err { color: var(--error-color); font-size: var(--ha-font-size-m, 14px); padding: 0 var(--ha-space-2, 8px); }
    .apx { display: flex; align-items: center; justify-content: center; gap: var(--ha-space-4, 16px); width: 100%; min-height: 64px; margin-top: var(--ha-space-2, 8px); padding: 0 var(--ha-space-5, 20px); box-sizing: border-box; flex: none;
      border-radius: var(--ha-border-radius-xl, 16px); background: transparent; border: var(--ha-border-width-md, 2px) solid var(--_surface-border); color: var(--_muted); font: inherit; font-size: var(--ha-font-size-xl, 20px); font-weight: var(--ha-font-weight-bold, 700); }
    .apx:active { background: var(--_chip-sel); }
    .apx .i { width: calc(var(--_icon) * 30 / 24); height: calc(var(--_icon) * 30 / 24); flex: none; }
    .live { width: 7px; height: 7px; border-radius: var(--ha-border-radius-circle, 50%); background: var(--_active); align-self: center; animation: pulse 800ms ease-in-out infinite alternate; }
    @keyframes pulse { from { opacity: 1 } to { opacity: .35 } }
    @media (prefers-reduced-motion: reduce) { .spin, .live { animation: none; } }
    .scroll { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; overscroll-behavior: contain; padding: var(--ha-space-2, 8px) clamp(var(--ha-space-2, 8px), 2cqi, var(--ha-space-3, 12px)) clamp(var(--ha-space-4, 16px), 4cqi, var(--ha-space-5, 20px)); display: flex; flex-direction: column; touch-action: pan-y; }
    .scroll::-webkit-scrollbar { display: none; }
    /* the list sits directly on the HA card surface: no second fill */
    .scroll.panel { background: transparent; }
    h3.eyebrow { font-size: var(--ha-font-size-s, 12px); color: var(--_inactive); margin: var(--ha-space-3, 12px) var(--ha-space-2, 8px) var(--ha-space-2, 8px); }
    h3.eyebrow:first-child { margin-top: 2px; }
    .qr { display: grid; grid-template-columns: 28px 48px minmax(0, 1fr) auto; align-items: center; gap: var(--ha-space-3, 12px); min-height: 72px; padding: var(--ha-space-2, 8px) var(--ha-space-2, 8px); border-radius: var(--ha-border-radius-lg, 12px); }
    .qg { display: grid; gap: clamp(var(--ha-space-2, 8px), 2.5cqi, var(--ha-space-4, 16px)); grid-template-columns: repeat(var(--_cols, 3), minmax(0, 1fr)); }
    .qg > h3.eyebrow, .qg > .end { grid-column: 1 / -1; }
    .qg > h3.eyebrow { margin: var(--ha-space-1, 4px) var(--ha-space-2, 8px) 0; }
    /* #146 Queue tiles: the Library tile look (theme radius, spacing and colours); a number badge on Up next covers */
    .qt { display: flex; flex-direction: column; gap: var(--ha-space-1, 4px); min-width: 0; padding: var(--ha-space-1, 4px); border-radius: var(--ha-border-radius-lg, 12px); cursor: pointer; }
    .qt .tw { position: relative; }
    .qt .big { width: 100%; height: auto; aspect-ratio: 1; border-radius: var(--ha-border-radius-md, 8px); }
    .qt .qtt { display: flex; flex-direction: column; min-width: 0; }
    .qt b { font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-bold, 700); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: var(--ha-space-1, 4px); }
    .qt small { font-size: var(--ha-font-size-s, 12px); color: var(--_muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .qn { position: absolute; left: var(--ha-space-1, 4px); top: var(--ha-space-1, 4px); min-width: var(--ha-space-7, 28px); height: var(--ha-space-7, 28px); padding: 0 var(--ha-space-2, 8px); box-sizing: border-box;
      border-radius: var(--ha-border-radius-pill, 9999px); display: grid; place-items: center; font-size: var(--ha-font-size-s, 12px); font-weight: var(--ha-font-weight-bold, 700); font-variant-numeric: tabular-nums;
      background: var(--ha-card-background, var(--card-background-color, var(--_bg))); color: var(--_fg); border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); }
    /* played and playing songs are normal tiles in the same grid (Tiles across honoured): playing highlighted with the theme accent, played dimmed */
    .qt.now { background: var(--_active); color: var(--_on-accent); }
    .qt.now .qtt { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--ha-space-2, 8px); align-items: center; }
    .qt.now .qeq { grid-row: 1 / span 2; display: grid; place-items: center; }
    .qt.now .qeq .i { width: var(--_icon); height: var(--_icon); }
    .qt.now small { color: color-mix(in srgb, var(--_on-accent) 70%, transparent); } /* a tint of the on-primary text colour, as the playing row */
    .qt.past { opacity: var(--_dim); }
    .qt.held { background: var(--_chip-sel); box-shadow: 0 0 0 var(--ha-border-width-md, 2px) var(--_active); }
    .qr + .qr { border-top: var(--ha-border-width-sm, 1px) solid var(--_divider); }
    .qr .th { width: 48px; height: 48px; }
    .n { font-size: var(--ha-font-size-m, 14px); color: var(--_inactive); text-align: center; font-variant-numeric: tabular-nums; }
    .eqi { width: 20px; height: 20px; margin: auto; color: var(--_on-accent); }
    .rt { min-width: 0; display: flex; flex-direction: column; }
    .rt b { font-size: var(--ha-font-size-l, 16px); font-weight: var(--ha-font-weight-bold, 700); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .rt small { font-size: var(--ha-font-size-m, 14px); color: var(--_muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .qr.now { background: var(--_active); color: var(--_on-accent); border-top-color: transparent; }
    .qr.now + .qr, h3 + .qr { border-top-color: transparent; }
    .qr.now .rt small { color: color-mix(in srgb, var(--_on-accent) 70%, transparent); } /* a tint of the on-primary text colour */
    .qr.now .pv { color: var(--_on-accent); border-color: color-mix(in srgb, var(--_on-accent) 40%, transparent); background: color-mix(in srgb, var(--_on-accent) 12%, transparent); }
    .qr.past { opacity: var(--_dim); }
    .qr.held { background: var(--_chip-sel); box-shadow: inset 0 0 0 var(--ha-border-width-md, 2px) var(--_active); }
    .qsearch { align-self: center; display: inline-flex; align-items: center; gap: var(--ha-space-2, 8px); min-height: var(--_touch-min); padding: 0 var(--ha-space-4, 16px); border-radius: var(--ha-border-radius-pill, 9999px);
      border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); color: var(--_fg); font: inherit; font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-bold, 700); }
    .qsearch.on { background: var(--_chip-sel); color: var(--_fg); border-color: transparent; }
    .qsx { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(360px, 38%) minmax(0, 1fr); grid-template-rows: auto 1fr; gap: var(--ha-space-2, 8px) var(--ha-space-4, 16px);
      grid-template-areas: "q res" "kb res"; }
    /* in a short fixed grid cell the search keys stay 48 px tall, so Queue search scrolls inside the card when it is taller */
    :host-context([data-grid-cell]) .qx { overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; }
    :host-context([data-grid-cell]) .qx::-webkit-scrollbar { display: none; }
    /* the keyboard starts right under the search box (not at the bottom of a long results list); when it is taller than the card, Queue search scrolls */
    :host-context([data-grid-cell]) .qkbd { align-self: start; }
    .qsbar { grid-area: q; display: flex; flex-direction: column; gap: var(--ha-space-1, 4px); }
    .qsq.kb-targeted { border-color: var(--primary-color, var(--_active)); outline: 2px solid var(--primary-color, var(--_active)); outline-offset: -1px; }
    .qsq { display: flex; align-items: center; gap: var(--ha-space-2, 8px); min-height: 48px; padding: 0 var(--ha-space-4, 16px); border-radius: var(--ha-border-radius-xl, 16px); background: var(--_input-bg); color: var(--_input-ink); border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); font-size: var(--ha-font-size-l, 16px); font-weight: var(--ha-font-weight-bold, 700); }
    .qsq .ph { color: var(--_input-label); font-weight: var(--ha-font-weight-medium, 500); }
    /* keyboard: system: the real text field uses the same look as the readonly search box (theme colours and fonts only) */
    .qsq input.qs { flex: 1; min-width: 0; align-self: stretch; padding: 0; margin: 0; border: none; outline: none; background: transparent; color: inherit;
      font: inherit; text-overflow: ellipsis; user-select: text; -webkit-user-select: text; -webkit-appearance: none; appearance: none; }
    .qsq input.qs::placeholder { color: var(--_input-label); font-weight: var(--ha-font-weight-medium, 500); opacity: 1; }
    .qsq input.qs::-webkit-search-cancel-button, .qsq input.qs::-webkit-search-decoration { -webkit-appearance: none; appearance: none; display: none; }
    /* keyboard: system: the built-in keyboard is gone, so its space goes too: the search bar on top, the results fill the rest */
    .qsx.qs-sys { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); grid-template-areas: "q" "res"; }
    .qsbar small { color: var(--_muted); font-size: var(--ha-font-size-m, 14px); padding-left: var(--ha-space-1, 4px); }
    .qkbd { grid-area: kb; align-self: end; --kh: 42px; --kgap: 6px; --kfs: var(--ha-font-size-2xl, 24px); }
    .qres { grid-area: res; }
    .qr.sr { grid-template-columns: 22px 44px minmax(0, 1fr); cursor: default; }
    .undo { position: absolute; left: 50%; transform: translateX(-50%); width: min(520px, calc(100% - 2 * var(--ha-space-4, 16px))); bottom: var(--ha-space-4, 16px); z-index: 5; display: flex; align-items: center; gap: var(--ha-space-3, 12px);
      padding: var(--_undo-pad) var(--_undo-pad) var(--_undo-pad) var(--ha-space-4, 16px); border-radius: var(--ha-border-radius-sm, 4px); background: var(--ha-color-neutral-10); color: var(--ha-color-on-neutral-loud); box-shadow: var(--wa-shadow-l, var(--ha-box-shadow-l, none)); font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-medium, 500); } /* ha-toast */
    .undo span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .ub { height: var(--_undo-btn); padding: 0 var(--ha-space-5, 20px); border-radius: var(--ha-border-radius-pill, 9999px); background: var(--_active); color: var(--_on-accent); font-weight: var(--ha-font-weight-bold, 700); font-size: var(--ha-font-size-m, 14px); }
    /* #121 the toast sits right above Undo: Undo's bottom offset plus its height (button and padding) */
    :host { --_undo-pad: var(--ha-space-2, 8px); --_undo-btn: var(--_touch-min); }
    .undo ~ .toast { --_toast-bottom: calc(var(--ha-space-4, 16px) + 2 * var(--_undo-pad) + var(--_undo-btn)); }
    .end { text-align: center; color: var(--_inactive); font-size: var(--ha-font-size-m, 14px); padding: var(--ha-space-4, 16px); }
    /* #117: the paddings and title above are fluid now; kept as a container query on the card's own width (structural): a narrow queue
       row uses smaller number and art columns and drops the preview, Search queue stacks its keyboard under the results, and the
       Autoplay style sheet becomes a bottom sheet. Queue rows have no buttons (#85); every action is in the hold pop-up. */
    @container np (max-width: 520px) {
      .qr { grid-template-columns: 20px 42px minmax(0, 1fr) auto; gap: var(--ha-space-2, 8px); padding: 0 var(--ha-space-1, 4px); }
      .qr .pv { display: none; } .qr .th { width: 42px; height: 42px; }
      .rt b { font-size: var(--ha-font-size-m, 14px); }
      .qsx { grid-template-columns: 1fr; grid-template-rows: auto minmax(0, 1fr) auto; grid-template-areas: "q" "res" "kb"; }
      .qsx.qs-sys { grid-template-rows: auto minmax(0, 1fr); grid-template-areas: "q" "res"; }
      .qr.sr { grid-template-columns: 0 40px minmax(0, 1fr); }
      /* the style sheet becomes a bottom sheet */
      .aps { top: auto; bottom: 0; transform: translateX(-50%); width: 100%; border-radius: var(--_dialog-radius) var(--_dialog-radius) 0 0; border-width: var(--_card-border-width, 1px) 0 0; max-height: min(100%, var(--_popup-max-h)); padding-bottom: var(--ha-space-5, 20px); }
    }
  `];
}
defineElement('jb-queue', JbQueue);
