import { LitElement, html, css, nothing } from 'lit';
import { tokens, base } from './styles';
import { mediaStyles, artTpl, noFocus, fire, confirmTpl, type MenuAction } from './shared';
import { icon, playerIcon } from './icons';
import type { JukeboxCardConfig, MaItem } from './types';
import type { PlayTarget } from './speakers/targets';
import { defineElement } from './define';
import { hasMoreInfo, type InfoLine } from './song-info';
import { FavController, heartType } from './heart';

/** What a view asks the card to show (event `jukebox-sheet`). `close` lets the view clear its own state (row highlight). */
/** `info` (0.7.12, songs only): adds More Info just before Cancel; grayed when the list is empty. More Info shows the song info panel in this sheet, with a Favorite control. */
/** `playOn` (SOW 30 Nov 2026): true only for library item pop-ups (Library, Search, item pages), where the Play on row belongs. */
export interface HoldSheet { item: { name: string; artIcon?: string } & Partial<MaItem>; sub: string; actions: MenuAction[]; close: () => void; info?: InfoLine[]; playOn?: boolean }

/**
 * 0.7.10: the large, centered press-and-hold sheet (search rows, artist Albums rows, Library tiles). A dimmed backdrop over the middle band (the host lives in main.np, like the other hold pop-ups);
 * the item's art and name on top; one big full-width button per choice (≥ 64 px); Cancel set apart. A tap on the backdrop, Cancel or Esc
 * (card-level, see onKeyCap) closes it. Choices are a normal tap; the finger-lift right after the hold is swallowed (swallowNextClick).
 *
 * 0.7.12: one shared scale for buttons, text and pictures (the scale that fits the
 * tallest hold pop-up). Each pop-up is as tall as its content, capped at a shared maximum that fits between the top bar and the
 * bottom tab bar (measured from the card layout). Cancel follows the last choice; buttons are not stretched.
 */
export class JbHoldSheet extends LitElement {
  static properties = { state: { attribute: false }, config: { attribute: false }, allowedTargets: { attribute: false }, selectedTarget: { attribute: false }, open: { type: Boolean, reflect: true }, overlay: { type: Boolean, reflect: true }, _info: { state: true }, _busy: { state: true }, _list: { state: true }, _ask: { state: true } };
  state: HoldSheet | null = null;
  config?: JukeboxCardConfig;
  /** SOW (hooks for the Play on row, shown only when state.playOn): the card's players, and the selected one's id.
   *  A Play on pick asks first (the shared confirm, Cancel / Play now). Play now fires `jukebox-select-target` {id},
   *  closes this pop-up and plays the item there the same way its Play now does; Cancel (or Esc, or a tap outside) changes nothing. */
  allowedTargets: PlayTarget[] = [];
  selectedTarget = '';
  open = false;
  /** Viewport-fixed overlay mode (used by standalone Header cards so the pop-up is never clipped by a 1-row card). */
  overlay = false;
  private _info = false;
  private _busy = false;
  /** the Play on list is open (inside this same pop-up, in place of the choices) */
  private _list = false;
  /** the player picked in the Play on list, while its confirm is up */
  private _ask: PlayTarget | null = null;
  private hearts = new FavController(this);
  private _ro?: ResizeObserver;
  private _fitRaf = 0;
  /** SOW 30 Nov 2026: the shared size fits 7 choices before Cancel (a song's 6 choices plus the Play on row; the Queue hold has 6).
   *  Every pop-up uses this one count, so they all keep one maximum height and scale. */
  private static readonly MAX_ACTIONS = 7;
  /** Packed height of a 7-choice sheet at scale 1, once measured from a real 7-choice open (or extrapolated until then). */
  private static queueRefH: number | null = null;
  protected willUpdate(ch: Map<string, unknown>) { this.open = !!this.state; if (ch.has('state')) { this._info = false; this._list = false; this._ask = null; } }
  protected updated(ch: Map<string, unknown>) {
    if (ch.has('state') || ch.has('_info') || ch.has('_list') || ch.has('open')) this.scheduleFit();
  }
  connectedCallback() {
    super.connectedCallback();
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this.scheduleFit());
      this._ro.observe(this);
    }
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    this._ro?.disconnect();
    this._ro = undefined;
    if (this._fitRaf) cancelAnimationFrame(this._fitRaf);
  }
  private scheduleFit() {
    if (this._fitRaf) cancelAnimationFrame(this._fitRaf);
    this._fitRaf = requestAnimationFrame(() => { this._fitRaf = 0; this.fit(); });
  }
  /**
   * Shared scale from the 7-choice layout (7 choices + Cancel). Height stays content-sized.
   * Available height is the band between the card's top bar and bottom tab bar (the same --_hs-gap margin top and bottom).
   * The sheet stays centered on the card; if it would cover a bar, it is shifted into the band.
   */
  private fit() {
    const sh = this.renderRoot.querySelector('.sh') as HTMLElement | null;
    if (!sh || !this.state) return;
    const cancel = sh.querySelector('.it.cancel') as HTMLElement | null;
    const its = sh.querySelector('.its') as HTMLElement | null;
    const hd = sh.querySelector('.hd') as HTMLElement | null;

    // Band between .top and .tabs when the host is the card; inside main.np or overlay mode the host already is the available band.
    const card = this.overlay ? null : (this.parentElement as HTMLElement | null);
    const topEl = card?.querySelector('.top') as HTMLElement | null;
    const tabsEl = card?.querySelector('.tabs') as HTMLElement | null;
    // #121 the margin to the bars is the CSS token --_hs-gap (read back, not repeated here)
    const m = parseFloat(getComputedStyle(this).getPropertyValue('--_hs-gap')) || 0;
    let bandTop = m, bandBot = Math.max(0, this.clientHeight - m), avail = Math.max(0, this.clientHeight - 2 * m);
    if (card && topEl && tabsEl) {
      const cr = card.getBoundingClientRect();
      bandTop = topEl.getBoundingClientRect().bottom - cr.top + m;
      bandBot = tabsEl.getBoundingClientRect().top - cr.top - m;
      avail = Math.max(0, bandBot - bandTop);
    }
    // never taller than the ceiling every other pop-up uses (min(100%, --_popup-max-h), measured from the .pmh probe)
    const shared = (this.renderRoot.querySelector('.pmh') as HTMLElement | null)?.offsetHeight ?? 0;
    if (shared > 0) avail = Math.min(avail, shared);
    this.style.paddingTop = '';
    this.style.paddingBottom = '';

    // Measure the 7-choice reference at scale 1 (height auto, Cancel in normal flow).
    sh.style.setProperty('--_hs-s', '1');
    sh.style.height = 'auto';
    sh.style.maxHeight = 'none';
    // measure the reference with the choices at their full height (a whole-row cut from the last fit would shrink it)
    const prevActs = sh.matches('.pinned') ? (sh.querySelector('.its:not(.list)') as HTMLElement | null) : null;
    if (prevActs) prevActs.style.maxHeight = '';
    sh.style.transform = '';

    const cs = getComputedStyle(sh);
    const padT = parseFloat(cs.paddingTop) || 0;
    const padB = parseFloat(cs.paddingBottom) || 0;
    const borderY = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    const hdCS = hd ? getComputedStyle(hd) : null;
    const hdBlock = hd
      ? hd.getBoundingClientRect().height + (parseFloat(hdCS!.marginTop) || 0) + (parseFloat(hdCS!.marginBottom) || 0)
      : 0;
    const sample = (its?.querySelector('.it') || cancel) as HTMLElement | null;
    const btnH = sample ? sample.getBoundingClientRect().height : 0;
    const cancelH = cancel ? cancel.getBoundingClientRect().height : btnH;
    const gap = its ? (parseFloat(getComputedStyle(its).gap) || 0) : 0;
    // Cancel's own top margin at scale 1 (CSS), measured rather than repeated
    const cancelMt = cancel ? (parseFloat(getComputedStyle(cancel).marginTop) || 0) : 0;
    const max = JbHoldSheet.MAX_ACTIONS;
    // the Play on row counts as a choice; the Play on list (any length) never sets the shared reference, it scrolls past 7
    const n = (its ? its.querySelectorAll('.it').length : 0) + (sh.querySelector('.po') ? 1 : 0);
    const packed = sh.getBoundingClientRect().height;
    const fromParts = borderY + padT + padB + hdBlock + max * btnH + (max - 1) * gap + cancelMt + cancelH;
    if (n >= max && !this._list) JbHoldSheet.queueRefH = packed;
    const refH = JbHoldSheet.queueRefH ?? fromParts;

    let s = refH > avail && avail > 0 ? avail / refH : 1;
    // Buttons never go below the touch minimum (CSS clamps them with max()). When the plain scale would take them below it, only the
    // rest of the sheet (art, text, gaps, padding) shrinks further so the 7-button reference still fits; below half size the sheet scrolls.
    const touch = parseFloat(getComputedStyle(sh).getPropertyValue('--_touch-min')) || 48;
    const nRef = max + 1;
    if (avail > 0 && btnH * s < touch) {
      const rest = refH - nRef * btnH;
      s = Math.min(touch / btnH, Math.max(0.5, rest > 0 ? (avail - nRef * touch) / rest : 1));
    }

    sh.style.setProperty('--_hs-s', String(s));
    // Content height; shared maximum is the measured band between the bars.
    sh.style.height = 'auto';
    sh.style.maxHeight = `${avail}px`;
    // The Play on list shows whole rows only (like the Speakers / Zones list): its height is cut down to the rows that fit, so
    // no row is ever cut and, with the theme's scrollbar and whole-row snapping, it is clear there are more below.
    const list = sh.querySelector('.its.list') as HTMLElement | null;
    if (list) {
      list.style.maxHeight = '';
      const row = list.querySelector('.it') as HTMLElement | null;
      if (row && list.scrollHeight > list.clientHeight + 1) {
        const rowH = row.getBoundingClientRect().height;
        const g = parseFloat(getComputedStyle(list).rowGap) || 0;
        const k = Math.max(1, Math.floor((list.clientHeight + g) / (rowH + g)));
        list.style.maxHeight = `${k * rowH + (k - 1) * g}px`;
      }
    }
    // The scrolling choices of a library item pop-up (Cancel pinned below them) show whole rows only, the same way: when they
    // don't fit, the list is cut down to the rows that fit, so no row is cut at the top or the bottom, at rest or scrolled down.
    const acts = list ? null : (sh.matches('.pinned') ? its : null);
    if (acts) {
      acts.style.maxHeight = '';
      const row = acts.querySelector('.it') as HTMLElement | null;
      if (row && acts.scrollHeight > acts.clientHeight + 1) {
        const rowH = row.getBoundingClientRect().height;
        const g = parseFloat(getComputedStyle(acts).rowGap) || 0;
        const k = Math.max(1, Math.floor((acts.clientHeight + g) / (rowH + g)));
        acts.style.maxHeight = `${k * rowH + (k - 1) * g}px`;
      }
    }

    // Keep card-centered layout; only shift if the sheet would cover .top or .tabs.
    const cr = card?.getBoundingClientRect();
    if (cr) {
      const r = sh.getBoundingClientRect();
      const topLim = cr.top + bandTop;
      const botLim = cr.top + bandBot;
      let dy = 0;
      if (r.top < topLim) dy = topLim - r.top;
      else if (r.bottom > botLim) dy = botLim - r.bottom;
      sh.style.transform = dy ? `translateY(${dy}px)` : '';
    }
  }
  close() { const s = this.state; if (!s) return; this.state = null; s.close(); }
  /** Esc (card-level): the Play on confirm first, like the other confirms (#51: the topmost thing), then the pop-up */
  escape() { if (this._ask) { this._ask = null; return; } this.close(); }
  /** the item's Play now (its no-question shortcut `now` when it has one); every Play on pick asks first either way */
  private playNow() { return this.state?.actions.find((a) => a.id === 'replace' && !a.disabled); }
  /** Play now in the Play on confirm: select the player, close the pop-up, then play once the screens follow the new player */
  private async playOn(t: PlayTarget, a: MenuAction | undefined) {
    fire(this, 'jukebox-select-target', { id: t.id });
    this.close();
    const host = (this.getRootNode() as ShadowRoot).host as LitElement | undefined;
    await host?.updateComplete;
    await new Promise((r) => setTimeout(r, 0));
    if (a) (a.now ?? a.run)();
  }
  private pick(a: MenuAction) { if (a.disabled) return; if (a.id === 'more' && this.state?.info) { this._info = true; return; } this.close(); a.run(); }
  /** Type MA can favourite, or '' when this item can't be favourited (no write, hearts off, or not a favourite type). */
  private favKind(it: Partial<MaItem>): ReturnType<typeof heartType> {
    const fromItem = heartType(this.config, it.media_type, it);
    if (fromItem) return fromItem;
    const m = /^[a-z0-9_+-]+:\/\/([a-z_]+)\//i.exec(String(it.uri ?? ''));
    return m ? heartType(this.config, m[1], it) : '';
  }
  private canFav(it: Partial<MaItem>) { return !!it.uri && !!this.favKind(it) && !this._busy; }
  private async toggleFav() {
    const it = this.state?.item as MaItem | undefined;
    if (!it || !this.canFav(it)) return;
    const t = this.favKind(it);
    if (!t) return;
    this._busy = true;
    try { await this.hearts.toggle(it, t); }
    finally { this._busy = false; }
  }
  render() {
    const s = this.state;
    if (!s) return nothing;
    const art = s.item.artIcon
      ? html`<span class="ar big icon">${icon(s.item.artIcon)}</span>`
      : artTpl(s.item, 'big');
    const hd = html`<div class="hd">${art}<span><b>${s.item.name}</b>${s.sub ? html`<small>${s.sub}</small>` : nothing}</span></div>`;
    if (this._info && s.info && hasMoreInfo(s.info)) {
      // 0.7.12: the info panel (styled like the station sheet's details), only lines with data; Back returns to the choices.
      // Favorite is a round heart in the header (same as the detail action-row heart), right of the title/artist, so the info list is unchanged. Grayed when it can't be used (no uri, or the backend can't write it).
      const it = s.item as MaItem;
      const can = this.canFav(it);
      const on = this.hearts.isFav(it);
      const favLabel = on ? 'In favorites' : 'Add to favorites';
      const favAria = !can ? `Can't add ${it.name} to favorites` : on ? `Remove ${it.name} from favorites` : `Add ${it.name} to favorites`;
      const infoHd = html`<div class="hd">${artTpl(s.item, 'big')}<span><b>${s.item.name}</b>${s.sub ? html`<small>${s.sub}</small>` : nothing}</span>
          <button class="sbtn hfav ${on ? 'on' : ''} ${can ? '' : 'off'}" data-action="fav" tabindex="-1"
            aria-pressed=${on ? 'true' : 'false'} aria-disabled=${can ? 'false' : 'true'}
            aria-label=${favAria} title=${favLabel}
            @pointerdown=${noFocus} @click=${() => { if (can) this.toggleFav(); }}>${icon(on ? 'heart' : 'heartline')}</button></div>`;
      return html`<div class="bk" data-action="backdrop" @click=${() => this.close()}></div>
        <div class="sh info" role="dialog" aria-modal="true" aria-label="${s.item.name} details">${infoHd}
          <dl class="meta">${s.info.map((l) => html`<div class="f" data-field=${l.k}><dt>${l.label}</dt><dd>${l.v}</dd></div>`)}</dl>
          <button class="it cancel" data-action="back" tabindex="-1" @pointerdown=${noFocus} @click=${() => { this._info = false; }}>${icon('back')}<span>Back</span></button>
        </div><div class="pmh" aria-hidden="true"></div>`;
    }
    const more: MenuAction[] = s.info ? [{ id: 'more', icon: 'more', label: 'More Info', disabled: !hasMoreInfo(s.info), run: () => {} }] : [];
    // SOW 30 Nov 2026: Play on, the top choice of a library item pop-up: speaker icon, "Play on:", the selected player's
    // name, and a chevron into the list. The list opens in this same pop-up in place of the choices; a tap on the row
    // again goes back to the choices. Shown only when the view asks for it and Music Assistant's player list is in.
    const sel = s.playOn ? this.allowedTargets.find((t) => t.id === this.selectedTarget) : undefined;
    const list = !!sel && this._list;
    const po = sel ? html`<button class="po ${list ? 'open' : ''}" data-action="play-on" tabindex="-1" aria-haspopup="menu" aria-expanded=${list ? 'true' : 'false'}
        aria-label="Play on: ${sel.name}${list ? ', close the list' : ', choose a player'}" @pointerdown=${noFocus} @click=${() => { this._list = !this._list; }}>
        ${icon(playerIcon(sel.type))}<span class="pot"><span class="pol">Play on:</span> <span class="pon">${sel.name}</span></span>${icon(list ? 'chevup' : 'open', 'i pc')}</button>` : nothing;
    const choices = list
      ? html`<div class="its list" role="menu" aria-label="Play on">${this.allowedTargets.map((t) => { const on = t.id === sel!.id; return html`<button class="it pick ${on ? 'on' : ''}" data-action="play-on-pick" data-target=${t.id}
          role="menuitemradio" aria-checked=${on ? 'true' : 'false'} tabindex="-1" @pointerdown=${noFocus}
          @click=${() => { this._ask = t; }}>${icon(playerIcon(t.type))}<span>${t.name}</span>${on ? icon('check', 'i ck') : nothing}</button>`; })}</div>`
      : html`<div class="its" role="menu">${[...s.actions, ...more].map((a) => html`<button class="it ${a.disabled ? 'off' : ''} ${a.id === 'target-na' ? 'na' : ''}" data-action=${a.id} role="menuitem" tabindex="-1" aria-disabled=${a.disabled ? 'true' : 'false'} @pointerdown=${noFocus}
          @click=${() => this.pick(a)}>${icon(a.icon)}${a.id === 'target-na' && a.label.endsWith(' · Not Available')
            ? html`<span><span class="pn">${a.label.slice(0, -' · Not Available'.length)}</span><span class="where"> · Not Available</span></span>`
            : html`<span>${a.label}</span>`}</button>`)}</div>`;
    return html`<div class="bk" data-action="backdrop" @click=${() => this.close()}></div>
      <div class="sh ${this._ask ? 'asking' : ''} ${s.playOn ? 'pinned' : ''}" role="dialog" aria-modal="true" aria-label="${s.item.name} options" aria-hidden=${this._ask ? 'true' : 'false'}>
        ${hd}
        ${po}
        ${choices}
        <button class="it cancel" data-action="cancel" tabindex="-1" @pointerdown=${noFocus} @click=${() => this.close()}>${icon('close')}<span>Cancel</span></button>
      </div><div class="pmh" aria-hidden="true"></div>${this.askTpl()}`;
  }
  /** the Play on confirm: the card's shared confirm (same component and look as Replace the current queue), over this pop-up */
  private askTpl() {
    const s = this.state, t = this._ask, a = this.playNow();
    if (!s || !t) return nothing;
    return confirmTpl({ kind: 'playon', item: s.item as MaItem, target: t.name, run: () => { void this.playOn(t, a); } }, () => { this._ask = null; });
  }
  static styles = [tokens, base, mediaStyles, css`
    /* Host fills its parent (main.np, same placement as the other hold pop-ups); fit() caps height to the band between the bars. */
    :host { --_hs-gap: var(--ha-space-2, 8px); position: absolute; inset: 0; z-index: 45; display: none; box-sizing: border-box; font-family: var(--_font-body); color: var(--_fg); container-type: size; }
    :host([open]) { display: grid; place-items: center; }
    :host([overlay]) { position: fixed; inset: 0; z-index: 95; }
    /* probe for the shared pop-up ceiling (read by fit()) */
    .pmh { position: absolute; top: 0; left: 0; width: 0; height: min(100%, var(--_popup-max-h)); visibility: hidden; pointer-events: none; }
    .bk { position: absolute; inset: 0; background: var(--_scrim); -webkit-backdrop-filter: var(--_scrim-filter); backdrop-filter: var(--_scrim-filter); }
    .sh { position: relative; width: min(520px, calc(100% - 32px)); max-height: min(100%, var(--_popup-max-h)); box-sizing: border-box;
      padding: calc(var(--ha-space-4, 16px) * var(--_hs-s, 1)) calc(var(--ha-space-4, 16px) * var(--_hs-s, 1)) calc(var(--ha-space-4, 16px) * var(--_hs-s, 1));
      display: flex; flex-direction: column; border-radius: var(--_dialog-radius); background: var(--_dialog-bg); border: var(--_card-border-width, 1px) solid var(--_card-border-color, var(--_surface-border)); box-shadow: var(--_dialog-shadow); overflow: auto; }
    .hd { display: flex; align-items: center; gap: calc(var(--ha-space-4, 16px) * var(--_hs-s, 1)); padding: 0 calc(var(--ha-space-1, 4px) * var(--_hs-s, 1)) calc(var(--ha-space-3, 12px) * var(--_hs-s, 1)); border-bottom: var(--ha-border-width-sm, 1px) solid var(--_divider); margin-bottom: calc(var(--ha-space-2, 8px) * var(--_hs-s, 1)); min-width: 0; flex: none; }
    .hd .ar.big { width: calc(72px * var(--_hs-s, 1)); height: calc(72px * var(--_hs-s, 1)); flex: none; border-radius: calc(var(--ha-border-radius-lg, 12px) * var(--_hs-s, 1)); overflow: hidden; display: grid; place-items: center; }
    .hd .ar.big img { width: 100%; height: 100%; object-fit: cover; }
    /* speaker (and other) hold items with no picture: same art box, the card's icon instead of the flat primary fill */
    .hd .ar.big.icon { background: var(--_chip-bg); color: var(--_fg); }
    .hd .ar.big.icon .i { width: 50%; height: 50%; }
    .hd span { display: flex; flex-direction: column; gap: calc(var(--ha-space-1, 4px) * var(--_hs-s, 1)); min-width: 0; flex: 1; }
    /* the title and the line under it shrink with the shared scale but never below HA's body sizes (l, then m), so they stay readable */
    .hd b { font-size: max(var(--ha-font-size-l, 16px), calc(var(--ha-font-size-2xl, 24px) * var(--_hs-s, 1))); font-weight: var(--ha-font-weight-bold, 700); line-height: var(--ha-line-height-condensed, 1.2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .hd small { font-size: max(var(--ha-font-size-m, 14px), calc(var(--ha-font-size-l, 16px) * var(--_hs-s, 1))); color: var(--_muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .its { display: flex; flex-direction: column; gap: calc(var(--ha-space-2, 8px) * var(--_hs-s, 1)); flex: none; }
    .it { display: flex; align-items: center; gap: calc(var(--ha-space-4, 16px) * var(--_hs-s, 1)); width: 100%; min-height: max(var(--_touch-min), calc(64px * var(--_hs-s, 1))); padding: 0 calc(var(--ha-space-5, 20px) * var(--_hs-s, 1)); box-sizing: border-box; border-radius: calc(var(--ha-border-radius-xl, 16px) * var(--_hs-s, 1));
      background: var(--_chip-bg); border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); color: var(--_fg); font-size: max(var(--ha-font-size-m, 14px), calc(var(--ha-font-size-xl, 20px) * var(--_hs-s, 1))); font-weight: var(--ha-font-weight-bold, 700); text-align: left; flex: none; }
    .it:active { background: var(--_chip-sel); }
    /* Play on row: the same button as a choice, set apart from the choices below by the choice gap */
    /* the Play on row's height is HA's spacing token --ha-space-16 at the shared scale, never under the touch minimum */
    .po { display: flex; align-items: center; gap: calc(var(--ha-space-4, 16px) * var(--_hs-s, 1)); width: 100%; min-height: max(var(--_touch-min), calc(var(--ha-space-16, 64px) * var(--_hs-s, 1))); padding: 0 calc(var(--ha-space-5, 20px) * var(--_hs-s, 1)); box-sizing: border-box; border-radius: calc(var(--ha-border-radius-xl, 16px) * var(--_hs-s, 1));
      background: var(--_chip-bg); border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); color: var(--_fg); font-size: max(var(--ha-font-size-m, 14px), calc(var(--ha-font-size-xl, 20px) * var(--_hs-s, 1))); font-weight: var(--ha-font-weight-bold, 700); text-align: left; flex: none;
      margin-bottom: calc(var(--ha-space-2, 8px) * var(--_hs-s, 1)); min-width: 0; }
    .po:active { background: var(--_chip-sel); }
    .po.open { border-color: var(--_active); }
    .po .i { width: max(var(--_icon), calc(var(--_icon) * 30 / 24 * var(--_hs-s, 1))); height: max(var(--_icon), calc(var(--_icon) * 30 / 24 * var(--_hs-s, 1))); flex: none; }
    .po .i.pc { width: var(--_icon); height: var(--_icon); color: var(--_muted); }
    .po .pot { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .po .pol { font-weight: var(--ha-font-weight-medium, 500); color: var(--_muted); }
    /* Play on list: the selected player in the active color with a check, like Music Assistant's list */
    /* a long Play on list scrolls between the Play on row and Cancel, so Cancel always shows. Like the Speakers / Zones list: HA's
       theme scrollbar shows there is more, rows snap whole, and fit() sizes the list to whole rows so none is cut */
    .its.list { flex: 0 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
      scroll-snap-type: y mandatory;
      scrollbar-width: thin;
      scrollbar-color: var(--scrollbar-thumb-color, var(--divider-color, rgba(0, 0, 0, 0.12))) transparent; }
    .its.list::-webkit-scrollbar { width: var(--ha-scrollbar-width, var(--ha-space-2, 8px)); }
    .its.list::-webkit-scrollbar-track { background: transparent; }
    .its.list::-webkit-scrollbar-thumb { border-radius: var(--ha-border-radius-sm, 4px); background: var(--scrollbar-thumb-color, var(--divider-color, rgba(0, 0, 0, 0.12))); }
    .its.list .it { flex: none; scroll-snap-align: start; }
    /* Library item pop-up: the header stays at the top and Cancel at the bottom; the choices between them scroll when they don't fit */
    .sh.pinned { overflow: hidden; }
    .sh.pinned .its:not(.list) { flex: 0 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
      scroll-snap-type: y mandatory;
      scrollbar-width: thin;
      scrollbar-color: var(--scrollbar-thumb-color, var(--divider-color, rgba(0, 0, 0, 0.12))) transparent; }
    .sh.pinned .its:not(.list)::-webkit-scrollbar { width: var(--ha-scrollbar-width, var(--ha-space-2, 8px)); }
    .sh.pinned .its:not(.list)::-webkit-scrollbar-track { background: transparent; }
    .sh.pinned .its:not(.list)::-webkit-scrollbar-thumb { border-radius: var(--ha-border-radius-sm, 4px); background: var(--scrollbar-thumb-color, var(--divider-color, rgba(0, 0, 0, 0.12))); }
    .sh.pinned .its:not(.list) .it { scroll-snap-align: start; }
    .it.pick span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .it.pick.on { color: var(--_active); border-color: var(--_active); }
    .it.pick .ck { color: var(--_active); }
    .it .i { width: max(var(--_icon), calc(var(--_icon) * 30 / 24 * var(--_hs-s, 1))); height: max(var(--_icon), calc(var(--_icon) * 30 / 24 * var(--_hs-s, 1))); flex: none; }
    .it.off { color: var(--_disabled); cursor: default; }
    .it.off:active { background: var(--_chip-bg); }
    /* A Not Available row in More: the same theme text colours as the header pill and the Speakers
       tab row. Other disabled choices stay --disabled-text-color. */
    .it.off.na { color: var(--_fg); }
    .it.off.na .where { color: var(--_muted); }
    .it.off.na .i { color: var(--_disabled); }
    /* Same round heart as the detail action-row .sbtn.hfav; lives in the More Info header, not in the info list. */
    .hd .sbtn.hfav { flex: none; align-self: center; display: inline-flex; align-items: center; justify-content: center; padding: 0; aspect-ratio: 1;
      min-height: var(--_touch-min); min-width: var(--_touch-min); box-sizing: border-box; border-radius: var(--ha-border-radius-pill, 9999px);
      border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); color: var(--_inactive); }
    .hd .sbtn.hfav.on { color: var(--_active); border-color: currentColor; }
    .hd .sbtn.hfav.off { color: var(--_disabled); cursor: default; }
    .hd .sbtn.hfav .i { width: calc(var(--_icon) * 22 / 24); height: calc(var(--_icon) * 22 / 24); flex: none; }
    .meta { margin: calc(var(--ha-space-1, 4px) * var(--_hs-s, 1)) calc(var(--ha-space-1, 4px) * var(--_hs-s, 1)) 0; display: grid; grid-template-columns: 1fr 1fr; gap: calc(var(--ha-space-4, 16px) * var(--_hs-s, 1)) calc(var(--ha-space-6, 24px) * var(--_hs-s, 1)); flex: none; }
    .f { display: flex; flex-direction: column; gap: calc(2px * var(--_hs-s, 1)); min-width: 0; }
    .f dt { font-size: calc(var(--ha-font-size-m, 14px) * var(--_hs-s, 1)); color: var(--_inactive); }
    .f dd { margin: 0; font-size: calc(var(--ha-font-size-xl, 20px) * var(--_hs-s, 1)); font-weight: var(--ha-font-weight-bold, 700); overflow-wrap: anywhere; }
    /* while the Play on confirm asks, it is the only pop-up on screen (one shared look, one dim): the list waits hidden under it */
    .sh.asking { visibility: hidden; }
    .scrim.dim { background: transparent; -webkit-backdrop-filter: none; backdrop-filter: none; }
    .it.cancel { margin-top: calc(var(--ha-space-4, 16px) * var(--_hs-s, 1)); background: transparent; border: calc(var(--ha-border-width-md, 2px) * var(--_hs-s, 1)) solid var(--_surface-border); color: var(--_muted); justify-content: center; }
  `];
}
defineElement('jb-hold-sheet', JbHoldSheet);
