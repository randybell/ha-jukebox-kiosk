/*! Jukebox Card v2.0.0-dev.10 (jukebox_kiosk) | MIT License | Copyright (c) 2026 Randy Bell | Includes Lit (BSD-3-Clause, Copyright Google LLC); see THIRD_PARTY_NOTICES.md */
/**
 * @license
 * Copyright 2019 Google LLC
 * SPDX-License-Identifier: BSD-3-Clause
 */
const t=globalThis,e=t.ShadowRoot&&(void 0===t.ShadyCSS||t.ShadyCSS.nativeShadow)&&"adoptedStyleSheets"in Document.prototype&&"replace"in CSSStyleSheet.prototype,i=Symbol(),s=new WeakMap;let a=class{constructor(t,e,s){if(this._$cssResult$=!0,s!==i)throw Error("CSSResult is not constructable. Use `unsafeCSS` or `css` instead.");this.cssText=t,this.t=e}get styleSheet(){let t=this.o;const i=this.t;if(e&&void 0===t){const e=void 0!==i&&1===i.length;e&&(t=s.get(i)),void 0===t&&((this.o=t=new CSSStyleSheet).replaceSync(this.cssText),e&&s.set(i,t))}return t}toString(){return this.cssText}};const r=(t,...e)=>{const s=1===t.length?t[0]:e.reduce((e,i,s)=>e+(t=>{if(!0===t._$cssResult$)return t.cssText;if("number"==typeof t)return t;throw Error("Value passed to 'css' function must be a 'css' function result: "+t+". Use 'unsafeCSS' to pass non-literal values, but take care to ensure page security.")})(i)+t[s+1],t[0]);return new a(s,t,i)},o=e?t=>t:t=>t instanceof CSSStyleSheet?(t=>{let e="";for(const i of t.cssRules)e+=i.cssText;return(t=>new a("string"==typeof t?t:t+"",void 0,i))(e)})(t):t,{is:n,defineProperty:l,getOwnPropertyDescriptor:c,getOwnPropertyNames:h,getOwnPropertySymbols:d,getPrototypeOf:p}=Object,u=globalThis,f=u.trustedTypes,m=f?f.emptyScript:"",v=u.reactiveElementPolyfillSupport,_=(t,e)=>t,g={toAttribute(t,e){switch(e){case Boolean:t=t?m:null;break;case Object:case Array:t=null==t?t:JSON.stringify(t)}return t},fromAttribute(t,e){let i=t;switch(e){case Boolean:i=null!==t;break;case Number:i=null===t?null:Number(t);break;case Object:case Array:try{i=JSON.parse(t)}catch(t){i=null}}return i}},b=(t,e)=>!n(t,e),w={attribute:!0,type:String,converter:g,reflect:!1,useDefault:!1,hasChanged:b};
/**
 * @license
 * Copyright 2017 Google LLC
 * SPDX-License-Identifier: BSD-3-Clause
 */Symbol.metadata??=Symbol("metadata"),u.litPropertyMetadata??=new WeakMap;let y=class extends HTMLElement{static addInitializer(t){this._$Ei(),(this.l??=[]).push(t)}static get observedAttributes(){return this.finalize(),this._$Eh&&[...this._$Eh.keys()]}static createProperty(t,e=w){if(e.state&&(e.attribute=!1),this._$Ei(),this.prototype.hasOwnProperty(t)&&((e=Object.create(e)).wrapped=!0),this.elementProperties.set(t,e),!e.noAccessor){const i=Symbol(),s=this.getPropertyDescriptor(t,i,e);void 0!==s&&l(this.prototype,t,s)}}static getPropertyDescriptor(t,e,i){const{get:s,set:a}=c(this.prototype,t)??{get(){return this[e]},set(t){this[e]=t}};return{get:s,set(e){const r=s?.call(this);a?.call(this,e),this.requestUpdate(t,r,i)},configurable:!0,enumerable:!0}}static getPropertyOptions(t){return this.elementProperties.get(t)??w}static _$Ei(){if(this.hasOwnProperty(_("elementProperties")))return;const t=p(this);t.finalize(),void 0!==t.l&&(this.l=[...t.l]),this.elementProperties=new Map(t.elementProperties)}static finalize(){if(this.hasOwnProperty(_("finalized")))return;if(this.finalized=!0,this._$Ei(),this.hasOwnProperty(_("properties"))){const t=this.properties,e=[...h(t),...d(t)];for(const i of e)this.createProperty(i,t[i])}const t=this[Symbol.metadata];if(null!==t){const e=litPropertyMetadata.get(t);if(void 0!==e)for(const[t,i]of e)this.elementProperties.set(t,i)}this._$Eh=new Map;for(const[t,e]of this.elementProperties){const i=this._$Eu(t,e);void 0!==i&&this._$Eh.set(i,t)}this.elementStyles=this.finalizeStyles(this.styles)}static finalizeStyles(t){const e=[];if(Array.isArray(t)){const i=new Set(t.flat(1/0).reverse());for(const t of i)e.unshift(o(t))}else void 0!==t&&e.push(o(t));return e}static _$Eu(t,e){const i=e.attribute;return!1===i?void 0:"string"==typeof i?i:"string"==typeof t?t.toLowerCase():void 0}constructor(){super(),this._$Ep=void 0,this.isUpdatePending=!1,this.hasUpdated=!1,this._$Em=null,this._$Ev()}_$Ev(){this._$ES=new Promise(t=>this.enableUpdating=t),this._$AL=new Map,this._$E_(),this.requestUpdate(),this.constructor.l?.forEach(t=>t(this))}addController(t){(this._$EO??=new Set).add(t),void 0!==this.renderRoot&&this.isConnected&&t.hostConnected?.()}removeController(t){this._$EO?.delete(t)}_$E_(){const t=new Map,e=this.constructor.elementProperties;for(const i of e.keys())this.hasOwnProperty(i)&&(t.set(i,this[i]),delete this[i]);t.size>0&&(this._$Ep=t)}createRenderRoot(){const i=this.shadowRoot??this.attachShadow(this.constructor.shadowRootOptions);return((i,s)=>{if(e)i.adoptedStyleSheets=s.map(t=>t instanceof CSSStyleSheet?t:t.styleSheet);else for(const e of s){const s=document.createElement("style"),a=t.litNonce;void 0!==a&&s.setAttribute("nonce",a),s.textContent=e.cssText,i.appendChild(s)}})(i,this.constructor.elementStyles),i}connectedCallback(){this.renderRoot??=this.createRenderRoot(),this.enableUpdating(!0),this._$EO?.forEach(t=>t.hostConnected?.())}enableUpdating(t){}disconnectedCallback(){this._$EO?.forEach(t=>t.hostDisconnected?.())}attributeChangedCallback(t,e,i){this._$AK(t,i)}_$ET(t,e){const i=this.constructor.elementProperties.get(t),s=this.constructor._$Eu(t,i);if(void 0!==s&&!0===i.reflect){const a=(void 0!==i.converter?.toAttribute?i.converter:g).toAttribute(e,i.type);this._$Em=t,null==a?this.removeAttribute(s):this.setAttribute(s,a),this._$Em=null}}_$AK(t,e){const i=this.constructor,s=i._$Eh.get(t);if(void 0!==s&&this._$Em!==s){const t=i.getPropertyOptions(s),a="function"==typeof t.converter?{fromAttribute:t.converter}:void 0!==t.converter?.fromAttribute?t.converter:g;this._$Em=s;const r=a.fromAttribute(e,t.type);this[s]=r??this._$Ej?.get(s)??r,this._$Em=null}}requestUpdate(t,e,i,s=!1,a){if(void 0!==t){const r=this.constructor;if(!1===s&&(a=this[t]),i??=r.getPropertyOptions(t),!((i.hasChanged??b)(a,e)||i.useDefault&&i.reflect&&a===this._$Ej?.get(t)&&!this.hasAttribute(r._$Eu(t,i))))return;this.C(t,e,i)}!1===this.isUpdatePending&&(this._$ES=this._$EP())}C(t,e,{useDefault:i,reflect:s,wrapped:a},r){i&&!(this._$Ej??=new Map).has(t)&&(this._$Ej.set(t,r??e??this[t]),!0!==a||void 0!==r)||(this._$AL.has(t)||(this.hasUpdated||i||(e=void 0),this._$AL.set(t,e)),!0===s&&this._$Em!==t&&(this._$Eq??=new Set).add(t))}async _$EP(){this.isUpdatePending=!0;try{await this._$ES}catch(t){Promise.reject(t)}const t=this.scheduleUpdate();return null!=t&&await t,!this.isUpdatePending}scheduleUpdate(){return this.performUpdate()}performUpdate(){if(!this.isUpdatePending)return;if(!this.hasUpdated){if(this.renderRoot??=this.createRenderRoot(),this._$Ep){for(const[t,e]of this._$Ep)this[t]=e;this._$Ep=void 0}const t=this.constructor.elementProperties;if(t.size>0)for(const[e,i]of t){const{wrapped:t}=i,s=this[e];!0!==t||this._$AL.has(e)||void 0===s||this.C(e,void 0,i,s)}}let t=!1;const e=this._$AL;try{t=this.shouldUpdate(e),t?(this.willUpdate(e),this._$EO?.forEach(t=>t.hostUpdate?.()),this.update(e)):this._$EM()}catch(e){throw t=!1,this._$EM(),e}t&&this._$AE(e)}willUpdate(t){}_$AE(t){this._$EO?.forEach(t=>t.hostUpdated?.()),this.hasUpdated||(this.hasUpdated=!0,this.firstUpdated(t)),this.updated(t)}_$EM(){this._$AL=new Map,this.isUpdatePending=!1}get updateComplete(){return this.getUpdateComplete()}getUpdateComplete(){return this._$ES}shouldUpdate(t){return!0}update(t){this._$Eq&&=this._$Eq.forEach(t=>this._$ET(t,this[t])),this._$EM()}updated(t){}firstUpdated(t){}};y.elementStyles=[],y.shadowRootOptions={mode:"open"},y[_("elementProperties")]=new Map,y[_("finalized")]=new Map,v?.({ReactiveElement:y}),(u.reactiveElementVersions??=[]).push("2.1.2");
/**
 * @license
 * Copyright 2017 Google LLC
 * SPDX-License-Identifier: BSD-3-Clause
 */
const x=globalThis,k=t=>t,$=x.trustedTypes,A=$?$.createPolicy("lit-html",{createHTML:t=>t}):void 0,S="$lit$",z=`lit$${Math.random().toFixed(9).slice(2)}$`,T="?"+z,C=`<${T}>`,E=document,M=()=>E.createComment(""),H=t=>null===t||"object"!=typeof t&&"function"!=typeof t,q=Array.isArray,P="[ \t\n\f\r]",O=/<(?:(!--|\/[^a-zA-Z])|(\/?[a-zA-Z][^>\s]*)|(\/?$))/g,U=/-->/g,N=/>/g,R=RegExp(`>|${P}(?:([^\\s"'>=/]+)(${P}*=${P}*(?:[^ \t\n\f\r"'\`<>=]|("|')|))|$)`,"g"),I=/'/g,D=/"/g,j=/^(?:script|style|textarea|title)$/i,L=(t=>(e,...i)=>({_$litType$:t,strings:e,values:i}))(1),F=Symbol.for("lit-noChange"),B=Symbol.for("lit-nothing"),K=new WeakMap,W=E.createTreeWalker(E,129);function V(t,e){if(!q(t)||!t.hasOwnProperty("raw"))throw Error("invalid template strings array");return void 0!==A?A.createHTML(e):e}const Y=(t,e)=>{const i=t.length-1,s=[];let a,r=2===e?"<svg>":3===e?"<math>":"",o=O;for(let e=0;e<i;e++){const i=t[e];let n,l,c=-1,h=0;for(;h<i.length&&(o.lastIndex=h,l=o.exec(i),null!==l);)h=o.lastIndex,o===O?"!--"===l[1]?o=U:void 0!==l[1]?o=N:void 0!==l[2]?(j.test(l[2])&&(a=RegExp("</"+l[2],"g")),o=R):void 0!==l[3]&&(o=R):o===R?">"===l[0]?(o=a??O,c=-1):void 0===l[1]?c=-2:(c=o.lastIndex-l[2].length,n=l[1],o=void 0===l[3]?R:'"'===l[3]?D:I):o===D||o===I?o=R:o===U||o===N?o=O:(o=R,a=void 0);const d=o===R&&t[e+1].startsWith("/>")?" ":"";r+=o===O?i+C:c>=0?(s.push(n),i.slice(0,c)+S+i.slice(c)+z+d):i+z+(-2===c?e:d)}return[V(t,r+(t[i]||"<?>")+(2===e?"</svg>":3===e?"</math>":"")),s]};class J{constructor({strings:t,_$litType$:e},i){let s;this.parts=[];let a=0,r=0;const o=t.length-1,n=this.parts,[l,c]=Y(t,e);if(this.el=J.createElement(l,i),W.currentNode=this.el.content,2===e||3===e){const t=this.el.content.firstChild;t.replaceWith(...t.childNodes)}for(;null!==(s=W.nextNode())&&n.length<o;){if(1===s.nodeType){if(s.hasAttributes())for(const t of s.getAttributeNames())if(t.endsWith(S)){const e=c[r++],i=s.getAttribute(t).split(z),o=/([.?@])?(.*)/.exec(e);n.push({type:1,index:a,name:o[2],strings:i,ctor:"."===o[1]?tt:"?"===o[1]?et:"@"===o[1]?it:Q}),s.removeAttribute(t)}else t.startsWith(z)&&(n.push({type:6,index:a}),s.removeAttribute(t));if(j.test(s.tagName)){const t=s.textContent.split(z),e=t.length-1;if(e>0){s.textContent=$?$.emptyScript:"";for(let i=0;i<e;i++)s.append(t[i],M()),W.nextNode(),n.push({type:2,index:++a});s.append(t[e],M())}}}else if(8===s.nodeType)if(s.data===T)n.push({type:2,index:a});else{let t=-1;for(;-1!==(t=s.data.indexOf(z,t+1));)n.push({type:7,index:a}),t+=z.length-1}a++}}static createElement(t,e){const i=E.createElement("template");return i.innerHTML=t,i}}function X(t,e,i=t,s){if(e===F)return e;let a=void 0!==s?i._$Co?.[s]:i._$Cl;const r=H(e)?void 0:e._$litDirective$;return a?.constructor!==r&&(a?._$AO?.(!1),void 0===r?a=void 0:(a=new r(t),a._$AT(t,i,s)),void 0!==s?(i._$Co??=[])[s]=a:i._$Cl=a),void 0!==a&&(e=X(t,a._$AS(t,e.values),a,s)),e}class Z{constructor(t,e){this._$AV=[],this._$AN=void 0,this._$AD=t,this._$AM=e}get parentNode(){return this._$AM.parentNode}get _$AU(){return this._$AM._$AU}u(t){const{el:{content:e},parts:i}=this._$AD,s=(t?.creationScope??E).importNode(e,!0);W.currentNode=s;let a=W.nextNode(),r=0,o=0,n=i[0];for(;void 0!==n;){if(r===n.index){let e;2===n.type?e=new G(a,a.nextSibling,this,t):1===n.type?e=new n.ctor(a,n.name,n.strings,this,t):6===n.type&&(e=new st(a,this,t)),this._$AV.push(e),n=i[++o]}r!==n?.index&&(a=W.nextNode(),r++)}return W.currentNode=E,s}p(t){let e=0;for(const i of this._$AV)void 0!==i&&(void 0!==i.strings?(i._$AI(t,i,e),e+=i.strings.length-2):i._$AI(t[e])),e++}}class G{get _$AU(){return this._$AM?._$AU??this._$Cv}constructor(t,e,i,s){this.type=2,this._$AH=B,this._$AN=void 0,this._$AA=t,this._$AB=e,this._$AM=i,this.options=s,this._$Cv=s?.isConnected??!0}get parentNode(){let t=this._$AA.parentNode;const e=this._$AM;return void 0!==e&&11===t?.nodeType&&(t=e.parentNode),t}get startNode(){return this._$AA}get endNode(){return this._$AB}_$AI(t,e=this){t=X(this,t,e),H(t)?t===B||null==t||""===t?(this._$AH!==B&&this._$AR(),this._$AH=B):t!==this._$AH&&t!==F&&this._(t):void 0!==t._$litType$?this.$(t):void 0!==t.nodeType?this.T(t):(t=>q(t)||"function"==typeof t?.[Symbol.iterator])(t)?this.k(t):this._(t)}O(t){return this._$AA.parentNode.insertBefore(t,this._$AB)}T(t){this._$AH!==t&&(this._$AR(),this._$AH=this.O(t))}_(t){this._$AH!==B&&H(this._$AH)?this._$AA.nextSibling.data=t:this.T(E.createTextNode(t)),this._$AH=t}$(t){const{values:e,_$litType$:i}=t,s="number"==typeof i?this._$AC(t):(void 0===i.el&&(i.el=J.createElement(V(i.h,i.h[0]),this.options)),i);if(this._$AH?._$AD===s)this._$AH.p(e);else{const t=new Z(s,this),i=t.u(this.options);t.p(e),this.T(i),this._$AH=t}}_$AC(t){let e=K.get(t.strings);return void 0===e&&K.set(t.strings,e=new J(t)),e}k(t){q(this._$AH)||(this._$AH=[],this._$AR());const e=this._$AH;let i,s=0;for(const a of t)s===e.length?e.push(i=new G(this.O(M()),this.O(M()),this,this.options)):i=e[s],i._$AI(a),s++;s<e.length&&(this._$AR(i&&i._$AB.nextSibling,s),e.length=s)}_$AR(t=this._$AA.nextSibling,e){for(this._$AP?.(!1,!0,e);t!==this._$AB;){const e=k(t).nextSibling;k(t).remove(),t=e}}setConnected(t){void 0===this._$AM&&(this._$Cv=t,this._$AP?.(t))}}class Q{get tagName(){return this.element.tagName}get _$AU(){return this._$AM._$AU}constructor(t,e,i,s,a){this.type=1,this._$AH=B,this._$AN=void 0,this.element=t,this.name=e,this._$AM=s,this.options=a,i.length>2||""!==i[0]||""!==i[1]?(this._$AH=Array(i.length-1).fill(new String),this.strings=i):this._$AH=B}_$AI(t,e=this,i,s){const a=this.strings;let r=!1;if(void 0===a)t=X(this,t,e,0),r=!H(t)||t!==this._$AH&&t!==F,r&&(this._$AH=t);else{const s=t;let o,n;for(t=a[0],o=0;o<a.length-1;o++)n=X(this,s[i+o],e,o),n===F&&(n=this._$AH[o]),r||=!H(n)||n!==this._$AH[o],n===B?t=B:t!==B&&(t+=(n??"")+a[o+1]),this._$AH[o]=n}r&&!s&&this.j(t)}j(t){t===B?this.element.removeAttribute(this.name):this.element.setAttribute(this.name,t??"")}}class tt extends Q{constructor(){super(...arguments),this.type=3}j(t){this.element[this.name]=t===B?void 0:t}}class et extends Q{constructor(){super(...arguments),this.type=4}j(t){this.element.toggleAttribute(this.name,!!t&&t!==B)}}class it extends Q{constructor(t,e,i,s,a){super(t,e,i,s,a),this.type=5}_$AI(t,e=this){if((t=X(this,t,e,0)??B)===F)return;const i=this._$AH,s=t===B&&i!==B||t.capture!==i.capture||t.once!==i.once||t.passive!==i.passive,a=t!==B&&(i===B||s);s&&this.element.removeEventListener(this.name,this,i),a&&this.element.addEventListener(this.name,this,t),this._$AH=t}handleEvent(t){"function"==typeof this._$AH?this._$AH.call(this.options?.host??this.element,t):this._$AH.handleEvent(t)}}class st{constructor(t,e,i){this.element=t,this.type=6,this._$AN=void 0,this._$AM=e,this.options=i}get _$AU(){return this._$AM._$AU}_$AI(t){X(this,t)}}const at=x.litHtmlPolyfillSupport;at?.(J,G),(x.litHtmlVersions??=[]).push("3.3.3");const rt=globalThis;
/**
 * @license
 * Copyright 2017 Google LLC
 * SPDX-License-Identifier: BSD-3-Clause
 */class ot extends y{constructor(){super(...arguments),this.renderOptions={host:this},this._$Do=void 0}createRenderRoot(){const t=super.createRenderRoot();return this.renderOptions.renderBefore??=t.firstChild,t}update(t){const e=this.render();this.hasUpdated||(this.renderOptions.isConnected=this.isConnected),super.update(t),this._$Do=((t,e,i)=>{const s=i?.renderBefore??e;let a=s._$litPart$;if(void 0===a){const t=i?.renderBefore??null;s._$litPart$=a=new G(e.insertBefore(M(),t),t,void 0,i??{})}return a._$AI(t),a})(e,this.renderRoot,this.renderOptions)}connectedCallback(){super.connectedCallback(),this._$Do?.setConnected(!0)}disconnectedCallback(){super.disconnectedCallback(),this._$Do?.setConnected(!1)}render(){return F}}ot._$litElement$=!0,ot.finalized=!0,rt.litElementHydrateSupport?.({LitElement:ot});const nt=rt.litElementPolyfillSupport;nt?.({LitElement:ot}),(rt.litElementVersions??=[]).push("4.2.2");const lt=r`
  :host {
    /* selected / on: HA primary + label on primary (built-in media-control / sidebar pattern). */
    --_active: var(--primary-color, #03a9f4);
    --_inactive: var(--secondary-text-color, var(--state-inactive-color, var(--disabled-text-color)));
    --_track: var(--disabled-color, var(--divider-color)); /* ha-control-slider: track = --disabled-color, fill = --primary-color */
    --_accent: var(--accent-color, var(--_active));
    --_on-accent: var(--text-primary-color, #fff); /* label on --_active */
    --_fg: var(--primary-text-color, #212121);
    --_muted: var(--secondary-text-color, #727272);
    --_bg: var(--ha-card-background, var(--card-background-color, #fff));
    --_hairline: var(--divider-color, rgba(0, 0, 0, 0.12));
    /* a panel on Now Playing: HA card surface made opaque by compositing it over the page background, like a card on a dashboard */
    --_surface-solid: linear-gradient(var(--_bg), var(--_bg)), var(--primary-background-color, #fafafa);
    /* control outline: HA chips and buttons use --outline-color */
    --_surface-border: var(--outline-color, var(--divider-color, rgba(0, 0, 0, 0.12)));
    --_divider: var(--divider-color, rgba(0, 0, 0, 0.12));
    --_prov-fg: var(--primary-text-color, #212121);
    --_prov-bg: var(--ha-assist-chip-container-color, transparent);
    --_prov-border: var(--outline-color, var(--divider-color, rgba(0, 0, 0, 0.12)));
    --_thumb-ring: 0 0 0 calc(2 * var(--ha-border-width-md, 2px)) color-mix(in srgb, var(--primary-color, #03a9f4) calc(var(--dark-divider-opacity, 0.12) * 100%), transparent);
    /* chips, keys, pills (ha-assist-chip / ha-filter-chip): idle = no fill with an outline; selected or pressed = text colour at 15% */
    --_chip-bg: var(--ha-assist-chip-container-color, transparent);
    --_chip-sel: var(--ha-filter-chip-selected-container-color, color-mix(in srgb, var(--primary-text-color, #212121) 15%, transparent));
    /* text inputs (ha-textfield): HA input fill and ink */
    --_input-bg: var(--input-fill-color, rgb(245, 245, 245));
    --_input-ink: var(--input-ink-color, var(--primary-text-color, #212121));
    --_input-label: var(--input-label-ink-color, var(--secondary-text-color, #727272));
    --_input-line: var(--input-idle-line-color, var(--divider-color));
    /* icon buttons (ha-icon-button): no fill; hover/selected = the icon colour at 10% */
    --_icon-sel: color-mix(in srgb, currentColor 10%, transparent);
    /* dialog scrim, as ha-dialog paints it: --mdc-dialog-scrim-color (none) plus the backdrop filter. HA's own default dimmer is the html-level
       --ha-dialog-scrim-backdrop-filter: brightness(68%) (resources/theme/main.globals.ts), so use that as the last fallback too: pop-ups still dim where
       the variable is not defined. A theme that sets the variable (even to none) wins. */
    --_scrim: var(--mdc-dialog-scrim-color, transparent);
    --_scrim-filter: var(--ha-dialog-scrim-backdrop-filter, var(--dialog-backdrop-filter, brightness(68%)));
    --_dialog-bg: var(--ha-dialog-surface-background, var(--mdc-theme-surface, var(--_bg)));
    /* same ceiling as ha-dialog (no phone-size fullscreen override) */
    --_popup-max-h: var(--ha-dialog-max-height, calc(var(--safe-height, 100dvh) - var(--ha-space-20, 80px)));
    --_dialog-radius: var(--ha-dialog-border-radius, var(--ha-border-radius-3xl, 24px));
    --_dialog-shadow: var(--dialog-box-shadow, var(--wa-shadow-l, var(--ha-box-shadow-l, none)));
    --_card-shadow: var(--ha-card-box-shadow, none);
    --_card-border-width: var(--ha-card-border-width, 1px);
    --_card-border-color: var(--ha-card-border-color, var(--divider-color, var(--_surface-border)));
    --_font-body: var(--ha-font-family-body, Roboto, Noto, sans-serif);
    --_font-display: var(--ha-font-family-heading, var(--ha-card-header-font-family, var(--ha-font-family-body, Roboto, Noto, sans-serif)));
    /* #115 motion: HA's duration tokens (HA itself sets them to 1 ms when the device asks for reduced motion; the media rule below does the same
       where a theme or an older HA leaves them out) */
    --_t-instant: var(--ha-animation-duration-instant, 75ms);
    --_t-fast: var(--ha-animation-duration-fast, 150ms);
    --_t-normal: var(--ha-animation-duration-normal, 250ms);
    /* #114 icons follow HA's icon size (--mdc-icon-size, 24 px by default); other icon sizes are multiples of it */
    --_icon: var(--mdc-icon-size, 24px);
    /* #113 one look for things you can't tap (HA ha-control-button / ha-icon-button: --disabled-text-color on text and icons, --disabled-color on fills)
       and one for things that are quiet but still tappable (HA's secondary opacity) */
    --_disabled: var(--disabled-text-color, #bdbdbd);
    --_disabled-fill: var(--disabled-color, #bdbdbd);
    --_dim: var(--dark-secondary-opacity, 0.54);
    /* #109 half steps of HA's 4 px spacing scale, for the few gaps that sit between two --ha-space-N tokens; they follow --ha-space-1 */
    --_space-1-5: calc(1.5 * var(--ha-space-1, 4px)); /* 6px */
    --_space-2-5: calc(2.5 * var(--ha-space-1, 4px)); /* 10px */
    --_space-3-5: calc(3.5 * var(--ha-space-1, 4px)); /* 14px */
    /* smallest tap target for any button (Material / HA touch target): buttons may shrink to fit, never below this */
    --_touch-min: 48px;
    /* 0.9.1 (#146): the narrowest a cover tile may get: two touch targets side by side on the picture plus a gap */
    --_tile-min: calc(2 * var(--_touch-min) + var(--ha-space-5, 20px));
    /* side padding follows the card's own width (container units), not the window: a half-width card gets half-width padding */
    --_pad: clamp(var(--ha-space-3, 12px), 3cqw, var(--ha-space-9, 36px));
    --_radius: var(--ha-card-border-radius, var(--ha-border-radius-lg, 12px));
    --_radius-s: var(--ha-border-radius-md, 8px);
  }
  @media (prefers-reduced-motion: reduce) {
    :host { --_t-instant: 1ms; --_t-fast: 1ms; --_t-normal: 1ms; }
  }
`,ct=r`
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  button {
    font: inherit; color: inherit; border: 0; background: none; cursor: pointer;
    -webkit-tap-highlight-color: transparent; touch-action: manipulation;
  }
  button:focus { outline: none; }
  button:focus-visible { outline: var(--ha-border-width-md, 2px) solid var(--_active); outline-offset: 2px; }
  /* #119 the one toast look (HA's ha-toast: neutral loud fill, on-neutral text, small radius, the dialog shadow token), centred above the bottom
     edge by --_toast-bottom (a view that has something at the bottom, such as Undo or a sheet, raises it) */
  .toast { position: absolute; left: 50%; bottom: var(--_toast-bottom, var(--ha-space-4, 16px)); transform: translateX(-50%); z-index: 8;
    max-width: calc(100% - 2 * var(--ha-space-4, 16px)); padding: var(--ha-space-3, 12px) var(--ha-space-4, 16px); border-radius: var(--ha-border-radius-sm, 4px);
    background: var(--ha-color-neutral-10); color: var(--ha-color-on-neutral-loud); box-shadow: var(--wa-shadow-l, var(--ha-box-shadow-l, none));
    font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-medium, 500); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
  .i { width: var(--_icon); height: var(--_icon); fill: currentColor; flex: none; display: block; }
  .i.xs { width: calc(var(--_icon) * 16 / 24); height: calc(var(--_icon) * 16 / 24); }
`;r`
  /* Phase 2.6: the pop-up keyboard lives in the browser top layer (native popover), so a small card on a multi-card
     dashboard (Sections cell, .app overflow, .np container) never traps or clips it. It stays in the component's shadow
     root, so HA theme tokens and the Lit event bindings still apply. */
  .kb-popup-layer {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    overflow: visible;
    z-index: 90;
  }
  .kb-popup-layer::backdrop { display: none; }
  .kb-popup-scrim {
    position: fixed;
    inset: 0;
    z-index: 90;
    background: var(--_scrim);
    -webkit-backdrop-filter: var(--_scrim-filter);
    backdrop-filter: var(--_scrim-filter);
  }
  .kb-popup-sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 91;
    max-height: var(--_popup-max-h);
    height: auto;
    display: flex;
    flex-direction: column;
    border-radius: var(--_dialog-radius) var(--_dialog-radius) 0 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    background: var(--_dialog-bg);
    border-top: var(--ha-border-width-sm, 1px) solid var(--_surface-border);
    box-shadow: var(--_dialog-shadow);
  }
  .kb-popup-body {
    padding: var(--ha-space-2, 8px) var(--ha-space-3, 12px) var(--ha-space-3, 12px);
    display: flex;
    flex-direction: column;
    gap: var(--ha-space-2, 8px);
    width: 100%;
    box-sizing: border-box;
  }
  .kb-popup-sheet jb-keyboard {
    width: 100%;
    --kh: var(--_touch-min);
    --kh-wide: var(--_touch-min);
    --_kh-room: 100vh;
    --kfs: clamp(var(--ha-font-size-l, 16px), 2.5cqi, var(--ha-font-size-2xl, 24px));
  }
`;const ht=[];let dt,pt;const ut=t=>!!t.get("home-assistant-main")||!!t.get("hui-view");function ft(){const t=window.customElements;t!==dt&&(dt=t,function(t){for(const[e,i]of ht)if(!t.get(e))try{t.define(e,i)}catch(t){console.warn(`jukebox-card: could not define <${e}>`,t)}}(t)),void 0!==pt&&ut(t)&&(clearInterval(pt),pt=void 0)}function mt(t,e){if(ht.push([t,e]),!window.customElements.get(t))try{window.customElements.define(t,e)}catch(e){console.warn(`jukebox-card: could not define <${t}>`,e)}if(void 0===dt&&(dt=window.customElements,!ut(dt))){const t=Date.now()+6e4;pt=setInterval(()=>{ft(),void 0!==pt&&Date.now()>t&&(clearInterval(pt),pt=void 0)},100)}}function vt(t){const e=t?.time_format;if(!e||"language"===e||"system"===e){const i="system"===e?void 0:t?.language;let s="";try{s=new Date("January 1, 2023 22:00:00").toLocaleString(i)}catch{s=new Date("January 1, 2023 22:00:00").toLocaleString()}return s.includes("10")}return"12"===e}function _t(t){const e=function(){try{const t=Intl.DateTimeFormat?.().resolvedOptions?.().timeZone;return t&&/^[A-Za-z_]+(\/[A-Za-z0-9_+\-]+)*$/.test(t)?t:void 0}catch{return}}();return"local"===(t?.locale?.time_zone??"local")&&e?e:t?.config?.time_zone||void 0}function gt(t,e,i=(t=>t?.locale?.language||t?.language||void 0)(t),s){const a=_t(t);for(const[t,s]of[[i,a],[i,void 0],[void 0,a],[void 0,void 0]])try{return new Intl.DateTimeFormat(t,{...e,...s?{timeZone:s}:{}})}catch{}return new Intl.DateTimeFormat}const bt=["linear-gradient(135deg,#ff2e7e,#ff9a3d)","linear-gradient(135deg,#3b2cff,#00d4c4)","linear-gradient(135deg,#ffd23f,#ff4f8b)","linear-gradient(135deg,#00b37e,#1e3cff)","linear-gradient(135deg,#c42fd8,#ffd23f)","linear-gradient(135deg,#ff7a3d,#7a2cff)"],wt=t=>(t=>{if(!(t&&t>0))return"";t=Math.floor(t);const e=Math.floor(t/3600),i=Math.floor(t%3600/60),s=String(t%60).padStart(2,"0");return e?`${e}:${String(i).padStart(2,"0")}:${s}`:`${i}:${s}`})(t)||"0:00";r`
  /* 0.7.8 #51: the one labeled Close button (same look and sizes as the Speakers Close pill, #50) */
  .cls { height: 48px; min-width: 88px; padding: 0 var(--ha-space-5, 20px); display: grid; place-items: center; border-radius: var(--ha-border-radius-pill, 9999px); flex: none;
    background: var(--_active); color: var(--_on-accent); font: inherit; font-size: var(--ha-font-size-l, 16px); font-weight: var(--ha-font-weight-bold, 700); white-space: nowrap; }
  .cls:active { transform: scale(.96); background: var(--_chip-sel); }
  /* no picture: media-control's no-image look, a flat --primary-color block */
  .ar { position: relative; display: block; flex: none; overflow: hidden; background: var(--primary-color, #03a9f4); box-shadow: 0 0 0 var(--ha-border-width-sm, 1px) var(--_hairline); }
  .ar img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .circ { width: 64px; height: 64px; border-radius: var(--ha-border-radius-circle, 50%); }
  .sq { width: 100px; height: 100px; border-radius: var(--ha-border-radius-md, 8px); }
  .th { width: 44px; height: 44px; border-radius: var(--ha-border-radius-md, 8px); }
  .pv { display: inline-block; width: max-content; max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-size: var(--ha-font-size-xs, 10px); font-weight: var(--ha-font-weight-bold, 700); letter-spacing: .04em; text-transform: uppercase;
    padding: 2px var(--ha-space-2, 8px); border-radius: var(--ha-border-radius-pill, 9999px); color: var(--_prov-fg); border: var(--ha-border-width-sm, 1px) solid var(--_prov-border); background: var(--_prov-bg); white-space: nowrap; }
  /* toast: ha-toast's own styling (neutral loud fill, on-neutral text, small radius, HA shadow) */
  /* .toast: one shared look in styles.ts (base) */
  .scrim { position: absolute; inset: -200px; z-index: 6; }
  .scrim.dim { background: var(--_scrim); -webkit-backdrop-filter: var(--_scrim-filter); backdrop-filter: var(--_scrim-filter); }
  .menu { position: absolute; z-index: 7; width: min(220px, 90cqi); padding: var(--ha-space-2, 8px); border-radius: var(--_dialog-radius); background: var(--_dialog-bg); border: var(--_card-border-width, 1px) solid var(--_card-border-color, var(--_surface-border)); box-shadow: var(--_dialog-shadow); max-height: var(--_popup-max-h); overflow: auto; }
  .mh { font-size: var(--ha-font-size-s, 12px); font-weight: var(--ha-font-weight-bold, 700); letter-spacing: .06em; text-transform: uppercase; color: var(--_inactive); padding: var(--ha-space-2, 8px) var(--ha-space-2, 8px) var(--ha-space-2, 8px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mi { display: flex; align-items: center; gap: var(--ha-space-3, 12px); width: 100%; min-height: var(--_touch-min); padding: 0 var(--ha-space-2, 8px); border-radius: var(--ha-border-radius-md, 8px); font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-medium, 500); color: var(--_fg); text-align: left; }
  .mi:active { background: var(--_chip-sel); }
  .mi .i { width: calc(var(--_icon) * 22 / 24); height: calc(var(--_icon) * 22 / 24); }
  .mi.cancel { color: var(--_inactive); border-top: var(--ha-border-width-sm, 1px) solid var(--_divider); border-radius: 0 0 var(--ha-border-radius-md, 8px) var(--ha-border-radius-md, 8px); margin-top: var(--ha-space-1, 4px); }
  .menu.sheet { left: 0; right: 0; bottom: 0; width: auto; border-radius: var(--_dialog-radius) var(--_dialog-radius) 0 0; padding: var(--ha-space-2, 8px) var(--ha-space-3, 12px) calc(var(--ha-space-4, 16px) + env(safe-area-inset-bottom)); max-height: min(100%, var(--_popup-max-h)); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; }
  .menu.sheet .mh { display: flex; align-items: center; gap: var(--ha-space-3, 12px); text-transform: none; letter-spacing: 0; padding: var(--ha-space-2, 8px) var(--ha-space-2, 8px) var(--ha-space-3, 12px); border-bottom: var(--ha-border-width-sm, 1px) solid var(--_divider); margin-bottom: var(--ha-space-2, 8px); }
  .menu.sheet .mh span { display: flex; flex-direction: column; min-width: 0; }
  .menu.sheet .mh b { color: var(--_fg); font-size: var(--ha-font-size-l, 16px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .menu.sheet .mh small { font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-medium, 500); color: var(--_muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .menu.sheet .mi { height: 52px; font-size: var(--ha-font-size-l, 16px); }
  /* list rows: art | title + subtitle | duration | icon buttons */
  .list { position: relative; display: flex; flex-direction: column; container: rows / inline-size; }
  .row { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto auto; align-items: center; column-gap: clamp(var(--ha-space-2, 8px), 2.5cqi, var(--ha-space-3, 12px)); min-height: 60px; padding: var(--ha-space-1, 4px) 0 var(--ha-space-1, 4px) var(--ha-space-1, 4px);
    border-radius: var(--ha-border-radius-md, 8px); user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
  .row.drill { cursor: pointer; }
  .row + .row { border-top: var(--ha-border-width-sm, 1px) solid var(--_divider); }
  .row.held, .row.sel { background: var(--_chip-sel); box-shadow: inset 0 0 0 var(--ha-border-width-md, 2px) var(--_active); }
  .row .n { text-align: center; color: var(--_inactive); font-size: var(--ha-font-size-m, 14px); font-variant-numeric: tabular-nums; }
  .ar.th.circ { border-radius: var(--ha-border-radius-circle, 50%); }
  .rt { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .rt b { font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-bold, 700); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .rt .ver { font-style: normal; font-weight: var(--ha-font-weight-medium, 500); color: var(--_muted); }
  .rt small { display: flex; align-items: center; gap: var(--ha-space-2, 8px); min-width: 0; font-size: var(--ha-font-size-m, 14px); color: var(--_muted); white-space: nowrap; overflow: hidden; }
  .rt small .st { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .rt small .pv { flex: 0 1 auto; min-width: 0; }
  .du { font-size: var(--ha-font-size-m, 14px); color: var(--_muted); text-align: right; font-variant-numeric: tabular-nums; }
  .du:empty { display: none; }
  .rt small .du2 { display: none; flex: none; font-variant-numeric: tabular-nums; }
  .ra { display: flex; flex: none; }
  .ra-b { width: 48px; height: 48px; display: grid; place-items: center; border-radius: var(--ha-border-radius-circle, 50%); color: var(--_fg); }
  .ra-b:active { background: var(--_chip-sel); }
  /* hold progress: a fill that grows over HOLD_MS on a row / tile held for its pop-up */
  .row.hp, .tile.hp, .vr.hp { background-image: linear-gradient(var(--_chip-sel), var(--_chip-sel)); background-repeat: no-repeat; background-size: 0% 100%; animation: jb-hold-r ${500}ms linear forwards; }
  @keyframes jb-hold-r { to { background-size: 100% 100%; } }
  .ra-b .i { width: var(--_icon); height: var(--_icon); }
  /* hearts (0.6.2 radio, v0.7 item-page rows): one more column */
  .ra-b.fav { flex: none; color: var(--_inactive); }
  .ra-b.fav.on { color: var(--_active); }
  .row.hasfav { grid-template-columns: 44px minmax(0, 1fr) auto auto auto; }
  /* #117 kept as a container query on the card's own width (structural): a narrow row drops the duration column and shows the time in
     the subtitle instead, with 40px art, so the title keeps its room. The heart (.ra-b.fav) keeps the 48px touch floor. */
  @container np (max-width: 520px) {
    .row { grid-template-columns: 40px minmax(0, 1fr) auto; }
    .row .du { display: none; }
    .rt small .du2 { display: inline; }
    .ar.th { width: 40px; height: 40px; }
    .ra { gap: var(--ha-space-1, 4px); }
    .ra-b { min-width: var(--_touch-min); min-height: var(--_touch-min); }
    .ra-b .i { width: calc(var(--_icon) * 18 / 24); height: calc(var(--_icon) * 18 / 24); }
    .row.hasfav { grid-template-columns: 40px minmax(0, 1fr) auto auto; }
    .row.hasfav .ra-b { width: var(--_touch-min); }
  }
  .confirm { position: absolute; z-index: 9; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(420px, calc(100% - 24px)); padding: var(--ha-space-4, 16px);
    border-radius: var(--_dialog-radius); background: var(--_dialog-bg); border: var(--_card-border-width, 1px) solid var(--_card-border-color, var(--_surface-border)); box-shadow: var(--_dialog-shadow); max-height: min(100%, var(--_popup-max-h)); display: flex; flex-direction: column; gap: var(--ha-space-3, 12px); overflow: auto; }
  .cf-h { display: flex; align-items: center; gap: var(--ha-space-3, 12px); min-width: 0; }
  .cf-h span { display: flex; flex-direction: column; min-width: 0; }
  .cf-h b { font-size: var(--ha-font-size-l, 16px); font-weight: var(--ha-font-weight-bold, 700); color: var(--_fg); }
  .cf-h small { font-size: var(--ha-font-size-m, 14px); color: var(--_muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .confirm p { font-size: var(--ha-font-size-m, 14px); color: var(--_muted); }
  .cf-a { display: flex; gap: var(--ha-space-2, 8px); justify-content: flex-end; }
  .cbtn { display: inline-flex; align-items: center; justify-content: center; gap: var(--ha-space-2, 8px); min-width: calc(var(--_touch-min) + 4 * var(--ha-space-4, 16px)); height: var(--_touch-min); padding: 0 var(--ha-space-4, 16px); border-radius: var(--ha-border-radius-pill, 9999px);
    font-size: var(--ha-font-size-m, 14px); font-weight: var(--ha-font-weight-bold, 700); color: var(--_fg); border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); }
  .cbtn > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Play on: a long player name shortens with … inside its button, and Cancel keeps its size */
  .confirm[data-kind="playon"] .cbtn { flex: none; max-width: 100%; }
  .confirm[data-kind="playon"] .cbtn.ok { flex: 0 1 auto; }
  .cbtn.ok { background: var(--_active); color: var(--_on-accent); border-color: var(--_active); }
  .cbtn .i { width: calc(var(--_icon) * 22 / 24); height: calc(var(--_icon) * 22 / 24); }
  /* the speakers and up-next panels on Now Playing: an opaque HA card surface (theme text on theme surface, never on the art shade) */
  .panel { border-radius: var(--_radius); background: var(--_surface-solid); border: var(--_card-border-width, 1px) solid var(--_card-border-color, var(--_surface-border)); box-shadow: var(--_card-shadow); }
  .eyebrow { font-size: var(--ha-font-size-s, 12px); font-weight: var(--ha-font-weight-bold, 700); letter-spacing: .12em; text-transform: uppercase; }
  .empty { margin: auto; display: flex; flex-direction: column; align-items: center; gap: var(--ha-space-2, 8px); text-align: center; color: var(--_muted); font-size: var(--ha-font-size-m, 14px); padding: var(--ha-space-6, 24px); }
  .empty b { color: var(--_fg); font-family: var(--_font-display); font-size: var(--ha-font-size-l, 16px); }
`;const yt=()=>!!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;function xt(t){const e=!!t.onClose;return L`<div class="amb ${t.use} ${t.state}"
      role=${e?"button":B}
      aria-label=${e?"Close":B}
      data-use=${t.use}
      @pointerdown=${t.onClose??B}
      @pointerup=${t.onSwallow??B}
      @click=${t.onSwallow??B}>
    ${t.playing&&t.title?t.pic?L`<div class="sv-bg" style=${t.picOk?`background-image:url("${t.pic.replace(/"/g,"%22")}")`:""}></div>`:L`<div class="sv-bg noart" style=${`background:${bt[(t=>{let e=0;for(let i=0;i<t.length;i++)e=31*e+t.charCodeAt(i)|0;return Math.abs(e)})(String(t.title))%bt.length]}`}></div>`:B}
    <div class="sv-drift ${t.lyricsActive?"has-ly":""}">
      <div class="sv-clock">${t.time}</div>
      <div class="sv-date">${t.date}</div>
      ${t.title?L`<div class="sv-np"><span><b>${t.title}</b><small>${[t.artist,t.paused?"Paused":""].filter(Boolean).join(" · ")}</small></span></div>`:B}
      ${t.lyrics??B}
      ${t.lyricsStatusText?L`<div class="sv-lys" role="status" data-status=${t.lyricsStatus??""}>${t.lyricsStatusText}</div>`:B}
    </div>
    ${!1!==t.showHint?L`<div class="sv-hint">Tap to close</div>`:B}
  </div>`}const kt=r`
  /* Screensaver / Stage: restored to e322336 look (fixed black canvas and white type). Theme rules do not apply here.
     color: #fff is set so the clock and title stay white now that the parent card uses theme body text. */
  .amb { position: absolute; inset: 0; z-index: 50; background: #000; color: #fff; overflow: hidden; cursor: none; touch-action: none; animation: svin 900ms ease both; }
  .amb.waking { animation: svout 340ms ease both; }
  @keyframes svin { from { opacity: 0 } to { opacity: 1 } }
  @keyframes svout { to { opacity: 0 } }
  .sv-bg { position: absolute; inset: -4%; background-size: cover; background-position: center; opacity: .85; filter: saturate(1.05);
    animation: kb 90s ease-in-out infinite alternate; }
  .sv-bg::after { content: ""; position: absolute; inset: 0; background: radial-gradient(90% 90% at 50% 50%, #0000 40%, #000a 100%), linear-gradient(#0000004d, #00000080); }
  .sv-bg.noart { inset: -10%; filter: blur(60px) saturate(1.2); opacity: .7; }
  @keyframes kb { from { transform: scale(1) translate(0, 0) } to { transform: scale(1.08) translate(-2%, 1.5%) } }
  .sv-drift { position: absolute; left: 8%; top: 12%; display: flex; flex-direction: column; gap: var(--ha-space-2, 8px); animation: drift 240s ease-in-out infinite alternate; }
  @keyframes drift {
    0% { transform: translate(0, 0) } 25% { transform: translate(calc(70cqw - 100%), 18cqh) } 50% { transform: translate(28cqw, calc(64cqh - 100%)) }
    75% { transform: translate(calc(78cqw - 100%), 4cqh) } 100% { transform: translate(6cqw, calc(60cqh - 100%)) } }
  .amb { container-type: size; }
  .sv-clock { font-family: var(--_font-display); font-weight: 800; font-size: calc(clamp(72px, 16cqw, 200px) * .9); line-height: .95; letter-spacing: -.03em; font-variant-numeric: tabular-nums; text-shadow: 0 4px 40px #0008; }
  .sv-date { font-size: clamp(16px, 2.4cqw, 26px); color: #ffffffc0; font-weight: 600; }
  .sv-np { display: flex; align-items: center; gap: var(--ha-space-4, 16px); margin-top: var(--ha-space-4, 16px); max-width: min(1100px, 80cqw); }
  .sv-np span { display: flex; flex-direction: column; min-width: 0; }
  .sv-np b { font-family: var(--_font-display); font-size: clamp(26px, 4.2cqw, 60px); font-weight: 800; line-height: 1.12; text-shadow: 0 2px 24px #000a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sv-np small { font-size: clamp(17px, 2.4cqw, 32px); margin-top: var(--ha-space-1, 4px); text-shadow: 0 2px 16px #000a; color: #ffffffa8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sv-hint { position: absolute; bottom: 22px; left: 0; right: 0; text-align: center; font-size: 13px; letter-spacing: .14em; text-transform: uppercase; color: #ffffff55; }
  /* reduced motion: no drift and no Ken Burns. The text block still jumps (no animation) to one of 10 spots every 60 s, so a
     static screen can't burn in. The .rm class mirrors the media query so the dev harness/tests can force it. */
  @media (prefers-reduced-motion: reduce) { .sv-drift, .sv-bg { animation: none; } .sv-drift { animation: hop 600s step-end infinite; } }
  .rm .sv-drift, .rm .sv-bg { animation: none; } .rm .sv-drift { animation: hop 600s step-end infinite; }
  .rm { --_ly-slide: 0ms; } /* inherited into jb-lyrics: the screensaver lyrics move without sliding */
  @keyframes hop { 0% { transform: translate(0, 0) } 10% { transform: translate(calc(70cqw - 100%), 18cqh) } 20% { transform: translate(28cqw, calc(64cqh - 100%)) } 30% { transform: translate(calc(78cqw - 100%), 4cqh) } 40% { transform: translate(6cqw, calc(60cqh - 100%)) } 50% { transform: translate(calc(50cqw - 50%), 30cqh) } 60% { transform: translate(calc(74cqw - 100%), calc(66cqh - 100%)) } 70% { transform: translate(12cqw, 10cqh) } 80% { transform: translate(calc(60cqw - 100%), calc(40cqh - 50%)) } 90% { transform: translate(20cqw, calc(66cqh - 100%)) } 100% { transform: translate(0, 0) } }
  .sv-drift.has-ly .sv-clock { font-size: calc(clamp(56px, 10cqw, 140px) * .9); } /* #38: the clock 10% smaller (landscape) */
  .sv-ly { margin-top: var(--ha-space-4, 16px); width: min(820px, 72cqw); }
  .sv-lys { margin-top: var(--ha-space-4, 16px); font-size: clamp(12px, 1.1cqw, 15px); font-weight: 600; letter-spacing: .04em; color: #ffffff6b; text-shadow: 0 1px 8px #000a; white-space: nowrap; }
  /* Portrait (0.8.2, #38): what is playing leads and the clock steps back. Container-based (the shared view's own box is taller
     than wide), never a phone or device size, so landscape keeps every rule above exactly. Sizes come from HA's type scale
     (5xl is its top step; the big clock is a whole multiple of it) and grow fluidly with the screen width between those steps,
     the way the keyboard letters do (--kfs). A long title may use two lines instead of being cut off. */
  @container (orientation: portrait) {
    .sv-clock { font-size: clamp(calc(var(--ha-font-size-5xl, 40px) * 1.5), 10.5cqw, calc(var(--ha-font-size-5xl, 40px) * 3)); }
    .sv-drift.has-ly .sv-clock { font-size: clamp(calc(var(--ha-font-size-5xl, 40px) * 1.25), 8.5cqw, calc(var(--ha-font-size-5xl, 40px) * 2.5)); }
    .sv-date { font-size: clamp(var(--ha-font-size-xl, 20px), 3cqw, var(--ha-font-size-3xl, 28px)); }
    .sv-np { max-width: 84cqw; }
    .sv-np b { font-size: clamp(var(--ha-font-size-5xl, 40px), 6.2cqw, calc(var(--ha-font-size-5xl, 40px) * 1.5)); line-height: 1.1;
      display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; white-space: normal; overflow-wrap: anywhere; }
    .sv-np small { font-size: clamp(var(--ha-font-size-3xl, 28px), 3.8cqw, var(--ha-font-size-5xl, 40px)); }
    .sv-lys { font-size: clamp(var(--ha-font-size-m, 14px), 1.8cqw, var(--ha-font-size-l, 16px)); }
  }
`,$t=()=>!!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;const At=6e3,St="Looking for lyrics…",zt="No lyrics found",Tt="Lyrics unavailable",Ct="Nothing playing";class Et extends ot{constructor(){super(...arguments),this.mode="overlay",this.active=!1,this._s={status:"idle",lines:[]},this._press=-1,this._flash=-1,this._chip="",this._suppressClick=!1,this._userAt=0,this._scrollAt=0,this._lastCur=-2,this._roEls=[],this.cur=-1,this.onDown=t=>{if(this._userAt=Date.now(),this._tap="mouse"===t.pointerType&&0!==t.button||this.onControl(t)||Date.now()-this._scrollAt<250?void 0:{x:t.clientX,y:t.clientY,t:Date.now(),id:t.pointerId},!this.seekable()||"mouse"===t.pointerType&&0!==t.button)return;const e=this.lineOf(t);if(!e)return;const i=Number(e.dataset.i);this._s.lines[i]&&(this._start={x:t.clientX,y:t.clientY,id:t.pointerId},this._press=i,window.clearTimeout(this._holdTimer),this._holdTimer=window.setTimeout(()=>this.fireSeek(i),550))},this.onMove=t=>{this._tap&&t.pointerId===this._tap.id&&Math.hypot(t.clientX-this._tap.x,t.clientY-this._tap.y)>10&&(this._tap=void 0),this._start&&t.pointerId===this._start.id&&Math.hypot(t.clientX-this._start.x,t.clientY-this._start.y)>10&&this.cancelPress()},this.onUp=t=>{const e=this._tap;this._tap=void 0;const i=this._suppressClick;this.cancelPress(),!e||t.pointerId!==e.id||i||Date.now()-e.t>500||Math.hypot(t.clientX-e.x,t.clientY-e.y)>10||this._scrollAt>e.t||"overlay"===this.mode&&this.dispatchEvent(new CustomEvent("jukebox-lyrics-tap",{detail:{mode:this.mode},bubbles:!0,composed:!0}))},this.onCancelTap=()=>{this._tap=void 0,this.cancelPress()},this.onScroll=()=>{Date.now()-this._userScrollAt>1500||(this._scrollAt=Date.now())},this.cancelPress=()=>{window.clearTimeout(this._holdTimer),this._start=void 0,this._press>=0&&(this._press=-1)},this.onClickCapture=t=>{this._suppressClick&&(this._suppressClick=!1,t.stopPropagation(),t.preventDefault())},this.onUserScroll=()=>{this._userAt=this._userScrollAt=Date.now()},this._userScrollAt=0}get eid(){return this.config?.entity||""}get ent(){return this.hass?.states[this.eid]}connectedCallback(){super.connectedCallback(),this.store&&!this._unsub&&(this._unsub=this.store.subscribe(t=>this._s=t))}disconnectedCallback(){super.disconnectedCallback(),this._unsub?.(),this._unsub=void 0,window.clearTimeout(this._timer),window.clearTimeout(this._holdTimer),window.clearTimeout(this._chipTimer),this._ro?.disconnect(),this._roEls=[],this._svY=void 0}willUpdate(t){t.has("store")&&(this._unsub?.(),this._unsub=this.isConnected?this.store?.subscribe(t=>this._s=t):void 0)}shouldUpdate(t){if(1===t.size&&t.has("hass")){const e=t.get("hass");return!e||!this.hass||e.states[this.eid]!==this.hass.states[this.eid]}return!0}offset(){const t=Number(this.config?.lyrics_offset_ms??500);return Number.isFinite(t)?t/1e3:0}position(t=Date.now()){const e=this.ent,i=e?.attributes?.media_position_updated_at;if(this._seekHold){if(!(i!==this._seekHold.upd||t-this._seekHold.t>4e3))return this._seekHold.v+("playing"===e?.state?(t-this._seekHold.t)/1e3:0);this._seekHold=void 0}return function(t,e,i=Date.now()){const s=t??{};let a=Number(s.media_position)||0;const r=s.media_position_updated_at;if("playing"===e&&r){const t=(i-Date.parse(r))/1e3;Number.isFinite(t)&&t>0&&(a+=t)}const o=Number(s.media_duration)||0;return o?Math.max(0,Math.min(o,a)):Math.max(0,a)}(e?.attributes,e?.state,t)}playing(){return"playing"===this.ent?.state}seekable(){const t=this._s,e=this.ent;if("synced"!==t.status||!t.track||t.track.radio||!1===this.config?.lyrics_seek)return!1;if(!((Number(e?.attributes?.media_duration)||t.track.duration)>0))return!1;const i=e?.attributes?.supported_features;return"number"!=typeof i||!(2&~i)}lineOf(t){for(const e of t.composedPath()){const t=e;if(t?.classList?.contains("ln"))return t;if(t===this)break}return null}onControl(t){for(const e of t.composedPath()){const t=e;if(t===this)break;if(t?.matches?.("button, a, input, [role=button], [data-act]"))return!0}return!1}fireSeek(t){const e=this._s.lines[t];if(this._start=void 0,this._press=-1,!e||!this.hass||!this.seekable())return;const i=Math.max(0,Math.floor(e.t));this._suppressClick=!0,window.setTimeout(()=>this._suppressClick=!1,800),this._seekHold={v:e.t,t:Date.now(),upd:this.ent?.attributes?.media_position_updated_at},this._userAt=0,this._flash=t,this._chip=`Jumped to ${wt(i)}`,window.clearTimeout(this._chipTimer),this._chipTimer=window.setTimeout(()=>{this._flash=-1,this._chip=""},1400);try{navigator.vibrate?.(12)}catch{}this.eid&&(this.hass.callService("media_player","media_seek",{seek_position:i},{entity_id:this.eid}).catch(t=>{console.warn("[jukebox-card] lyrics seek failed",t),this._seekHold=void 0,this._chip="Could not seek",this.requestUpdate()}),this.dispatchEvent(new CustomEvent("jukebox-lyrics-seek",{detail:{position:i,line:t},bubbles:!0,composed:!0})))}updated(){window.clearTimeout(this._timer);const t=this._s;if(this.dataset.status=t.status,this.dataset.cur=String(this.cur),this.observeSize(),!this.active||"synced"!==t.status&&"plain"!==t.status)return;const e=this._lastLines!==t.lines;if(this._lastLines=t.lines,"saver"===this.mode)this.slideSaver(e);else{const i=this.renderRoot.querySelector(".sc");"synced"===t.status?i&&(this.cur!==this._lastCur||e)&&Date.now()-this._userAt>At&&this.center(i,e,this.cur>this._lastCur):i&&this.plainScroll(i,e)}if(this._lastCur=this.cur,this.playing())if("synced"===t.status){const e=t.lines[this.cur+1];if(e){const t=1e3*(e.t-(this.position()+this.offset()))+30;this._timer=window.setTimeout(()=>this.requestUpdate(),Math.max(60,Math.min(15e3,t)))}}else this._timer=window.setTimeout(()=>this.updated(),2e3)}observeSize(){const t=[...this.renderRoot.querySelectorAll(".sc, .sc > .col, .win, .win > .col")];t.length===this._roEls.length&&t.every((t,e)=>t===this._roEls[e])||"undefined"!=typeof ResizeObserver&&(this._ro??=new ResizeObserver(()=>this.onResize()),this._ro.disconnect(),this._roEls=t,t.forEach(t=>this._ro.observe(t)))}onResize(){const t=this._s;if(!this.active||"synced"!==t.status&&"plain"!==t.status)return;if("saver"===this.mode)return void this.slideSaver(!0);const e=this.renderRoot.querySelector(".sc");e&&("synced"===t.status?Date.now()-this._userAt>At&&this.center(e,!0):this.plainScroll(e,!0))}center(t,e,i=!1){const s=t.querySelector(`.ln[data-i="${Math.max(0,this.cur)}"]`);if(!s)return;const a=Math.max(0,s.offsetTop-(t.clientHeight-s.offsetHeight)/2);i&&a<t.scrollTop-1&&(e=!0),t.scrollTo({top:a,behavior:e||$t()?"auto":"smooth"})}plainScroll(t,e){if(Date.now()-this._userAt<9e3)return;const i=Number(this.ent?.attributes?.media_duration)||this._s.track?.duration||0,s=t.scrollHeight-t.clientHeight;if(!i||s<=0)return;const a=Math.round(this.plainFrac(i)*s);t.scrollTo({top:a,behavior:e||a<t.scrollTop-1||$t()?"auto":"smooth"})}plainFrac(t){return Math.max(0,Math.min(1,(this.position()-10)/Math.max(1,t-30)))}slideSaver(t){const e=this.renderRoot.querySelector(".win"),i=e?.querySelector(".col");if(!e||!i)return;const s=i.children;if(!s.length)return;let a=0;if("synced"===this._s.status){const t=i.querySelector(`.ln[data-i="${this.cur}"]`),e=s.length>1?s[1].offsetTop-s[0].offsetTop:s[0].offsetHeight;t&&(a=t.offsetTop-e)}else{const t=Number(this.ent?.attributes?.media_duration)||this._s.track?.duration||0,r=i.offsetHeight-e.clientHeight;if(t&&r>0){const i=Math.min(s.length-1,Math.floor(this.plainFrac(t)*s.length));a=Math.max(0,Math.min(r,s[i].offsetTop-Math.round(e.clientHeight/3)))}}if(a=Math.round(a),a===this._svY&&!t)return;const r=t||void 0===this._svY||a<this._svY||$t();r&&i.classList.add("jump"),i.style.transform=`translate3d(0, ${-a}px, 0)`,r&&(i.offsetHeight,i.classList.remove("jump")),this._svY=a,i.dataset.y=String(a)}msg(t){return L`<div class="msg" role="status"><span class="mt">${t}</span></div>`}render(){const t=this._s,e=this.mode,i="synced"===t.status;if(this.cur=i?function(t,e){let i=0,s=t.length-1,a=-1;for(;i<=s;){const r=i+s>>1;t[r].t<=e?(a=r,i=r+1):s=r-1}return a}(t.lines,this.position()+this.offset()):-1,"saver"===e)return this.renderSaver();let s;switch(t.status){case"loading":s=this.msg(St);break;case"none":s=this.msg(zt);break;case"error":s=this.msg(Tt);break;case"idle":case"off":s="overlay"===e?B:this.msg(Ct);break;default:{const e=this.seekable();s=L`<div class="sc ${i?"synced":"plain"} ${e?"seekable":""}" @scroll=${this.onScroll} @wheel=${this.onUserScroll} @touchmove=${this.onUserScroll} @keydown=${this.onUserScroll}>
          <div class="pad"></div><div class="col">
          ${t.lines.map((t,e)=>L`<p class="ln ${e===this.cur?"cur":e<this.cur?"past":""} ${e===this._press?"press":""} ${e===this._flash?"flash":""} ${t.text?"":"gap"}"
            data-i=${e} data-t=${i?t.t:B}>${t.text||(i?"♪":" ")}</p>`)}
          </div><div class="pad"></div>
        </div>`}}return L`<div class="ly m-${e} st-${t.status}" @pointerdown=${this.onDown} @pointermove=${this.onMove} @pointerup=${this.onUp}
        @pointercancel=${this.onCancelTap} @pointerleave=${this.cancelPress} @click=${this.onClickCapture} @contextmenu=${t=>t.preventDefault()}>
      ${"plain"===t.status?L`<span class="chip fl">Unsynced</span>`:B}
      ${s}
      ${this._chip?L`<div class="toast" role="status">${this._chip}</div>`:B}
    </div>`}renderSaver(){const t=this._s;if("synced"===t.status){const e=this.cur;return L`<div class="ly m-saver st-synced"><div class="win"><div class="col">
        <p class="ln intro ${e<0?"cur":"past"}" data-i="-1">♪</p>
        ${t.lines.map((t,i)=>L`<p class="ln ${i===e?"cur":i<e?"past":""}" data-i=${i}>${t.text||"♪"}</p>`)}</div></div></div>`}return"plain"===t.status?L`<div class="ly m-saver st-plain"><div class="win"><div class="col">${t.lines.map((t,e)=>L`<p class="ln ${t.text?"":"gap"}" data-i=${e}>${t.text||" "}</p>`)}</div></div></div>`:B}}Et.properties={hass:{attribute:!1},config:{attribute:!1},store:{attribute:!1},mode:{reflect:!0},active:{type:Boolean},_s:{state:!0},_press:{state:!0},_flash:{state:!0},_chip:{state:!0}},Et.styles=[lt,ct,r`
    :host { display: block; min-height: 0; color: var(--_fg); font-family: var(--_font-body); }
    :host(:not([mode=saver])) { height: 100%; }
    /* Overlay sits on the dark art shade: contrast text, like HA media-control over art (not theme body text). */
    :host([mode=overlay]) {
      --_fg: #ffffff;
      --_muted: color-mix(in srgb, #ffffff 72%, transparent);
      --_inactive: color-mix(in srgb, #ffffff 55%, transparent);
      color: var(--_fg);
    }
    .ly { position: relative; height: 100%; min-height: 0; display: flex; flex-direction: column; }
    .sc { position: relative; flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; overscroll-behavior: contain; overflow-anchor: none; -webkit-overflow-scrolling: touch;
      -webkit-mask-image: linear-gradient(transparent 0, #000 16%, #000 84%, transparent 100%); mask-image: linear-gradient(transparent 0, #000 16%, #000 84%, transparent 100%); }
    .sc::-webkit-scrollbar { display: none; }
    .pad { height: 42%; }
    .ln { font-family: var(--_font-display); font-weight: var(--ha-font-weight-bold, 700); line-height: var(--ha-line-height-condensed, 1.2); color: var(--_inactive); padding: .28em 0;
      transition: color var(--_t-normal) ease, opacity var(--_t-normal) ease, transform var(--_t-normal) ease; transform-origin: left center; text-wrap: balance; overflow-wrap: anywhere; }
    .plain .ln { color: var(--_fg); font-weight: var(--ha-font-weight-medium, 500); }
    .synced .ln.past { color: var(--_inactive); }
    .synced .ln.cur { color: var(--_fg); }
    .ln.gap { opacity: .6; }
    .seekable .ln { cursor: pointer; position: relative; }
    /* long-press feedback: a white bar fills under the line while held, then the line flashes */
    .seekable .ln::after { content: ""; position: absolute; left: 0; bottom: .05em; height: 3px; width: 0; background: var(--_active); border-radius: 2px; opacity: 0; }
    .seekable .ln.press::after { width: min(100%, 220px); opacity: .9; transition: width ${550}ms linear, opacity var(--_t-fast); }
    .ln.press { transform: scale(.985); }
    .ln.flash { color: var(--_fg) !important; animation: flash 900ms ease; }
    @keyframes flash { 0% { background: var(--_chip-sel) } 100% { background: transparent } }
    .msg { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--ha-space-2, 8px); text-align: center; padding: var(--ha-space-4, 16px); }
    .mt { font-size: var(--ha-font-size-l, 16px); font-weight: var(--ha-font-weight-medium, 500); color: var(--_muted); }
    .st-loading .mt { animation: breathe 1.8s ease-in-out infinite; }
    @keyframes breathe { 50% { opacity: .45 } }
    .chip { font-size: var(--ha-font-size-xs, 10px); font-weight: var(--ha-font-weight-bold, 700); letter-spacing: .12em; text-transform: uppercase; color: var(--_muted);
      padding: var(--ha-space-1, 4px) var(--ha-space-2, 8px); border-radius: var(--ha-border-radius-pill, 9999px); border: var(--ha-border-width-sm, 1px) solid var(--_surface-border); background: var(--_chip-bg); white-space: nowrap; }
    .chip.fl { position: absolute; top: 10px; left: 10px; z-index: 2; }
    /* toast: the shared look from styles.ts (base); the screensaver keeps its own pill below */
    .toast { z-index: 3; }
    /* the screensaver is exempt from theming: its lyrics keep exactly the 0.8.0 look */
    :host([mode=saver]) { --_chip-sel: color-mix(in srgb, var(--primary-text-color, #212121) 14%, transparent); --_surface-border: var(--divider-color, rgba(0, 0, 0, 0.12)); }
    :host([mode=saver]) .chip { background: rgba(0, 0, 0, 0.32); }
    :host([mode=saver]) .toast { border-radius: var(--ha-border-radius-pill, 9999px); background: var(--_active); color: var(--_on-accent); font-weight: var(--ha-font-weight-bold, 700); box-shadow: var(--ha-card-box-shadow, 0 6px 24px rgba(0,0,0,.3)); }

    /* over the Now Playing art: a shade keeps the text readable on any cover, no backdrop-filter */
    .m-overlay { background: linear-gradient(to top, rgba(0, 0, 0, .8), rgba(0, 0, 0, .42)); padding: 0 6%; container-type: inline-size; }
    .m-overlay .ln { font-size: clamp(var(--ha-font-size-m, 14px), 6.4cqw, var(--ha-font-size-3xl, 28px)); text-shadow: 0 1px 12px #000c; }
    .m-overlay .msg .mt { font-size: clamp(var(--ha-font-size-m, 14px), 5cqw, var(--ha-font-size-xl, 20px)); text-shadow: 0 1px 10px #000; }



    /* screensaver: a clipped window over a column that slides up (transform only); --jb-ly-slide is 0ms under reduced motion */
    .m-saver { height: auto; }
    .m-saver .win { position: relative; overflow: hidden; }
    .m-saver .col { position: relative; transition: transform var(--_ly-slide, 650ms) cubic-bezier(.22, .8, .24, 1); }
    .m-saver .col.jump, .m-saver .col.jump .ln { transition: none; }
    .m-saver.st-synced .win { height: 5.25em; font-size: clamp(18px, 2.6cqw, 34px);
      -webkit-mask-image: linear-gradient(transparent 0, #000 12%, #000 88%, transparent 100%); mask-image: linear-gradient(transparent 0, #000 12%, #000 88%, transparent 100%); }
    .m-saver.st-synced .ln { font-size: 1em; height: 1.75em; line-height: 1.75em; padding: 0; width: 74%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      text-wrap: nowrap; text-shadow: 0 2px 24px #000c; transform-origin: left center;
      transition: color var(--_ly-slide, 650ms) ease, transform var(--_ly-slide, 650ms) cubic-bezier(.22, .8, .24, 1); }
    /* the current line is bigger by scale, not font-size, so every row keeps the same height and the slide stays one row */
    .m-saver.st-synced .ln.cur { color: #fff; transform: scale(1.35); }
    .m-saver.st-synced .ln.past { color: rgba(255, 255, 255, .4); }
    .m-saver.st-plain .win { height: 7.5em; font-size: clamp(16px, 2.2cqw, 28px); -webkit-mask-image: linear-gradient(transparent, #000 25%, #000 75%, transparent);
      mask-image: linear-gradient(transparent, #000 25%, #000 75%, transparent); }
    .m-saver.st-plain .ln { font-size: 1em; color: rgba(255, 255, 255, .8); font-weight: 600; white-space: normal; text-shadow: 0 2px 24px #000c; }
    @media (prefers-reduced-motion: reduce) { .ln, .m-saver .col { transition: none; animation: none; } .st-loading .mt { animation: none; } }
  `],mt("jb-lyrics",Et);const Mt={none:"No lyrics",error:"Lyrics unavailable",loading:"Looking for lyrics…"};function Ht(t,e){return t+e}function qt(t){if(t)return{states:{},locale:{language:t.language,time_format:"h12"===t.hour_cycle?"12":"24",time_zone:"server"},config:{time_zone:t.time_zone}}}function Pt(t,e){try{return function(t,e){return gt(e,{hour:"numeric",minute:"2-digit",hourCycle:vt(e?.locale)?"h12":"h23"}).format(t)}(t,qt(e))}catch{return t.toLocaleTimeString()}}function Ot(t,e){try{return function(t,e){return gt(e,{weekday:"long",month:"long",day:"numeric"}).format(t)}(t,qt(e))}catch{return""}}class Ut{constructor(){this.state={status:"idle",lines:[]},this.subs=new Set}subscribe(t){return this.subs.add(t),t(this.state),()=>{this.subs.delete(t)}}set(t){this.state=t,this.subs.forEach(e=>e(t))}}class Nt extends ot{constructor(){super(...arguments),this.player="",this.lyricsEnabled=!0,this.apiBase="",this._state=null,this._receivedAt=0,this._clockOffsetMs=0,this._now=new Date,this._artOk=!1,this._artFailed=!1,this._artTrackKey="",this._rm=yt(),this._lyricsSource=new Ut,this._lyricsState={status:"idle",lines:[]},this._lyricsTrackKey="",this._lyricsResolved=!1,this._stateInFlight=!1,this._lyricsInFlight=!1,this._onRmChange=()=>{this._rm=yt()}}connectedCallback(){super.connectedCallback();const t=window.__JB_TV_CONFIG__;t&&(this.player||"string"!=typeof t.player||(this.player=t.player),"boolean"==typeof t.lyrics&&(this.lyricsEnabled=t.lyrics),this.apiBase||"string"!=typeof t.apiBase||(this.apiBase=t.apiBase)),this._unsubLyrics=this._lyricsSource.subscribe(t=>{this._lyricsState=t}),this._rmMql=globalThis.matchMedia?.("(prefers-reduced-motion: reduce)"),this._rm=!!this._rmMql?.matches,this._rmMql?.addEventListener?.("change",this._onRmChange),this._startClock(),this._pollState(),this._pollTimer=window.setInterval(()=>{this._pollState()},2e3)}disconnectedCallback(){super.disconnectedCallback(),window.clearInterval(this._pollTimer),this._pollTimer=void 0,this._stopClock?.(),this._stopClock=void 0,this._rmMql?.removeEventListener?.("change",this._onRmChange),this._unsubLyrics?.(),this._unsubLyrics=void 0,this._artImg&&(this._artImg.onload=null,this._artImg.onerror=null,this._artImg=void 0)}_startClock(){this._stopClock?.();const t=()=>Ht(Date.now(),this._clockOffsetMs);this._now=new Date(t()),this._stopClock=function(t,e={now:()=>Date.now(),setTimeout:(t,e)=>window.setTimeout(t,e),clearTimeout:t=>window.clearTimeout(t)}){let i,s=Math.floor(e.now()/6e4),a=!1;const r=()=>{i=e.setTimeout(o,6e4-e.now()%6e4)},o=()=>{if(a)return;const i=Math.floor(e.now()/6e4);i!==s&&(s=i,t(new Date(e.now()))),r()};return r(),()=>{a=!0,e.clearTimeout(i)}}(t=>{this._now=t},{now:t,setTimeout:(t,e)=>window.setTimeout(t,e),clearTimeout:t=>window.clearTimeout(t)})}async _fetchWithTimeout(t){const e=new AbortController,i=window.setTimeout(()=>e.abort(),5e3);try{return await fetch(t,{cache:"no-store",credentials:"omit",signal:e.signal})}finally{window.clearTimeout(i)}}_artUrl(t){return`${this.apiBase}/api/jukebox_kiosk/tv/art?player=${encodeURIComponent(this.player)}&track=${encodeURIComponent(t)}`}_clearPlayback(){this._state=null,this._artTrackKey="",this._artOk=!1,this._artFailed=!1,this._lyricsTrackKey="",this._lyricsResolved=!1,this._lyricsSource.set({status:"idle",lines:[]})}_ensureArt(t,e){if(t===this._artTrackKey)return;if(this._artTrackKey=t,this._artOk=!1,this._artFailed=!e,this._artImg&&(this._artImg.onload=null,this._artImg.onerror=null,this._artImg=void 0),!e)return;const i=new Image;this._artImg=i;const s=this._artUrl(t);i.onload=()=>{this._artTrackKey===t&&(this._artOk=!0,this._artFailed=!1)},i.onerror=()=>{this._artTrackKey===t&&(this._artOk=!1,this._artFailed=!0)},i.src=s}async _pollState(){if(!this._stateInFlight)if(this.player){this._stateInFlight=!0;try{const i=`${this.apiBase}/api/jukebox_kiosk/tv/state?player=${encodeURIComponent(this.player)}`,s=await this._fetchWithTimeout(i);if(403===s.status||404===s.status)return void this._clearPlayback();if(!s.ok)return;const a=await s.json(),r=Date.now(),o=(t=a.server_time,e=r,Number.isFinite(t)?Math.round(1e3*t-e):0),n=Math.abs(o-this._clockOffsetMs)>1e3;this._clockOffsetMs=o,this._receivedAt=r,this._state=a,n?this._startClock():this._now=new Date(Ht(r,this._clockOffsetMs));if(!(a.available&&("playing"===a.state||"paused"===a.state)&&!!a.track_key)||!a.track_key)return this._artTrackKey="",this._artOk=!1,this._artFailed=!1,this._lyricsTrackKey="",this._lyricsResolved=!1,void this._lyricsSource.set({status:"idle",lines:[]});if(this._ensureArt(a.track_key,!!a.art),!this.lyricsEnabled)return void this._lyricsSource.set({status:"off",lines:[]});this._lyricsTrackKey!==a.track_key?(this._lyricsTrackKey=a.track_key,this._lyricsResolved=!1,this._lyricsSource.set({status:"loading",lines:[]}),this._fetchLyrics(a.track_key,a)):this._lyricsResolved||this._fetchLyrics(a.track_key,a)}catch{}finally{this._stateInFlight=!1}var t,e}else this._clearPlayback()}async _fetchLyrics(t,e){if(!this._lyricsInFlight){this._lyricsInFlight=!0;try{const i=`${this.apiBase}/api/jukebox_kiosk/tv/lyrics?player=${encodeURIComponent(this.player)}&track=${encodeURIComponent(t)}`,s=await this._fetchWithTimeout(i);if(this._lyricsTrackKey!==t)return;if(409===s.status)return;if(202===s.status)return void this._lyricsSource.set({status:"loading",lines:[]});if(502===s.status)return this._lyricsResolved=!0,void this._lyricsSource.set({status:"error",lines:[]});if(!s.ok)return;const a=await s.json();if(this._lyricsTrackKey!==t)return;this._lyricsResolved=!0;const r=Array.isArray(a.lines)?a.lines:[],o={key:t,artist:e.artist||"",title:e.title||"",radio:!!e.radio,duration:Number(e.duration)||0};"synced"===a.kind?this._lyricsSource.set({status:"synced",lines:r,track:o}):"plain"===a.kind?this._lyricsSource.set({status:"plain",lines:r,track:o}):this._lyricsSource.set({status:"none",lines:[],track:o})}catch{}finally{this._lyricsInFlight=!1}}}render(){const t=this._state,e=!!t&&t.available&&("playing"===t.state||"paused"===t.state)&&!!t.track_key,i=e&&t.title||void 0,s=e&&t.artist||void 0,a=e&&t.art&&!this._artFailed&&t.track_key?this._artUrl(t.track_key):void 0,r=!!a&&this._artOk,o=e&&this.lyricsEnabled,n=this._lyricsState.status,l=o&&("synced"===n||"plain"===n),c=function(t,e,i){if(t&&e)return Mt[i]}(this.lyricsEnabled,e,n),h=Pt(this._now,t?.clock),d=Ot(this._now,t?.clock),p=function(t,e,i){const s=t||"_tv";return e&&"idle"!==e.state?{states:{[s]:{entity_id:s,state:e.state,attributes:{media_position:Number(e.position)||0,media_position_updated_at:new Date(i).toISOString(),media_duration:Number(e.duration)||0}}}}:{states:{[s]:{entity_id:s,state:"idle",attributes:{}}}}}(this.player,t,this._receivedAt),u={entity:this.player||"_tv",lyrics_offset_ms:500,lyrics_seek:!1};return L`<div class="tv-root ${this._rm?"rm":""}">
      ${xt({use:"tv",state:"on",playing:e,paused:e&&"paused"===t.state,title:i,artist:s,pic:a,picOk:r,time:h,date:d,lyricsActive:l,lyrics:l?L`<jb-lyrics class="sv-ly" mode="saver" .hass=${p} .config=${u} .store=${this._lyricsSource} ?active=${!0}></jb-lyrics>`:B,lyricsStatus:n,lyricsStatusText:c,showHint:!1})}
    </div>`}}Nt.properties={player:{type:String},lyricsEnabled:{type:Boolean},apiBase:{type:String},_state:{state:!0},_receivedAt:{state:!0},_now:{state:!0},_artOk:{state:!0},_artFailed:{state:!0},_rm:{state:!0},_lyricsState:{state:!0}},Nt.styles=[lt,ct,kt,r`
    /* The TV page has no Home Assistant theme, so the theme text colours the shared lyrics read are missing here: upcoming synced
       lines (.ln uses --_inactive = --secondary-text-color) would fall back to the inherited near-black #212121. Supply the colours of
       Home Assistant's default dark theme, so the TV lyrics match the kiosk card under that theme. Only this page sets them. */
    :host { display: block; width: 100%; height: 100%; background: #000; color: #fff; font-family: var(--_font-body);
      --primary-text-color: #e1e1e1; --secondary-text-color: #9b9b9b; }
    .tv-root { position: relative; width: 100%; height: 100%; overflow: hidden; background: #000; }
  `],mt("jb-tv-page",Nt);export{Nt as JbTvPage};
