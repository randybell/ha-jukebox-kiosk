import { LitElement, html, css, nothing } from 'lit';
import { tokens, base } from './styles';
import { icon } from './icons';
import { mediaStyles, noFocus } from './shared';
import { defineElement } from './define';
import type { QueueModel, QueueSnapshot } from './queue-model';
import type { AutoplayMode, AutoplayOptions } from './backend/types';

/** Neutral labels: Autoplay only continues this queue when it runs out. Same as the Queue screen. */
const AP_MODE: Record<AutoplayMode, { label: string; desc: string }> = {
  auto: { label: 'Automatic', desc: 'Similar music when it can, otherwise from your library' },
  similar: { label: 'Similar music', desc: 'Tracks like the ones in this queue' },
  library: { label: 'My library', desc: 'A mix from your music library' },
  playlist: { label: 'A playlist', desc: 'Choose one of your playlists' },
};
interface ApSheet { opts?: AutoplayOptions; view: 'modes' | 'playlists'; busy: string; error: string }

/**
 * The "Autoplay from" pop-up opened by a hold on the Autoplay pill in the Header or on Now Playing.
 * Same pop-up as the Queue screen (same look, same maximum height, Cancel on the bottom row).
 */
export class JbAutoplaySheet extends LitElement {
  static properties = {
    queue: { attribute: false }, snap: { attribute: false }, overlay: { type: Boolean, reflect: true }, open: { type: Boolean, reflect: true }, _ap: { state: true },
  };
  queue?: QueueModel;
  snap?: QueueSnapshot;
  /** Viewport-fixed overlay mode (standalone Header cards, so the pop-up is never clipped by a 1-row card). */
  overlay = false;
  open = false;
  /** Shows the same toast as the Queue screen. */
  toast: (t: string) => void = () => {};
  private _ap: ApSheet | null = null;

  get isOpen() { return !!this._ap; }
  close() { this._ap = null; this.open = false; }

  async show() {
    if (!this.queue) return;
    const sheet: ApSheet = { view: 'modes', busy: 'load', error: '' };
    this._ap = sheet; this.open = true;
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
      this.close();
      this.toast(`Autoplay from: ${mode === 'playlist' ? playlist!.name : AP_MODE[mode].label}`);
      this.queue?.refreshSoon(800);
    } catch {
      if (this._ap) this._ap = { ...this._ap, busy: '', error: "Couldn't change the Autoplay setting" };
    }
  }

  render() {
    const ap = this._ap;
    if (!ap) return nothing;
    const close = () => this.close();
    const o = ap.opts, on = this.snap?.autoplay === true;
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

  static styles = [tokens, base, mediaStyles, css`
    :host { position: absolute; inset: 0; z-index: 46; display: none; place-items: center; font-family: var(--_font-body); color: var(--_fg); }
    :host([open]) { display: grid; }
    :host([overlay]) { position: fixed; inset: 0; z-index: 96; }
    /* Autoplay from pop-up: the same look as the card's other pop-ups (jb-hold-sheet): title over a divider, bold 64px rows, a Cancel (or Back) row at the bottom */
    .aps { position: relative; z-index: 9; width: min(520px, calc(100% - 32px)); max-height: min(100%, var(--_popup-max-h)); box-sizing: border-box;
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

  `];
}
defineElement('jb-autoplay-sheet', JbAutoplaySheet);
