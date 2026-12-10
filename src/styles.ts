/**
 * The layer's styles, in its shadow root: the page cannot change them, and they cannot reach the
 * page. The chrome is the tool's own (white surfaces, the system font, three weights), the same in
 * every project, so a mark is never mistaken for page content. A host usually sets only the
 * colours of the marks (--review-accent, --review-on-accent, --review-done); every chrome token
 * below also takes a --review-* value, for a host that wants the tool in its own brand.
 *
 * Colour rule: the accent marks things on the page (pins, outlines, areas, ink). The near-black
 * inverse is the colour of actions (the active tool, send, tooltips, toasts). Blue means ready.
 */
export const styles = /* css */ `
:host {
	all: initial;
	--accent: var(--review-accent, #e5197a);
	--on-accent: var(--review-on-accent, #fff);
	--done: var(--review-done, #2b6cff);
	--font: var(--review-font, -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', system-ui, sans-serif);

	/* the chrome: neutral by default; a host may restyle it (ReviewTheme), e.g. in its own brand */
	--surface: var(--review-surface, #fff);
	--surface-2: var(--review-surface-sunken, #f4f4f5);
	--hover: var(--review-hover, rgb(0 0 0 / 0.05));
	--pressed: var(--review-pressed, rgb(0 0 0 / 0.08));
	--text: var(--review-text, #18181b);
	--text-2: var(--review-text-secondary, #6b6b76);
	--text-3: var(--review-text-tertiary, #a1a1aa);
	--tool: var(--review-tool, #3f3f46);
	--border: var(--review-border, rgb(0 0 0 / 0.08));
	--border-2: var(--review-border-strong, rgb(0 0 0 / 0.14));
	--inverse: var(--review-inverse, #1c1c1f);
	--inverse-hover: var(--review-inverse-hover, #2e2e33);
	--pen: var(--review-pen, var(--accent));
	--outline: var(--review-outline, color-mix(in srgb, var(--accent) 70%, transparent));
	--outline-selected: var(--review-outline-selected, var(--accent));
	--outline-width: var(--review-outline-width, 1.5px);
	/* the toolbar (and the launcher it folds into): by default the floating surface; a host may
	   set its own fill, a 1px inner border and corners */
	--bar-surface: var(--review-bar-surface, var(--surface));
	--bar-border: var(--review-bar-border, transparent);
	--bar-shadow: var(--review-bar-shadow, var(--shadow-float));
	--on-inverse-2: rgb(255 255 255 / 0.55);
	--danger: #e5484d;

	--r-xs: var(--review-radius-xs, 4px);
	--r-sm: var(--review-radius-sm, 6px);
	--r-md: var(--review-radius-md, 8px);
	--r-lg: var(--review-radius-lg, 12px);
	--r-xl: var(--review-radius-xl, 16px);
	--r-touch: var(--review-radius-touch, 10px);
	--r-round: var(--review-radius-round, 999px);
	--hair: 1px;
	--pin: 24px;
	--shadow-float: var(--review-shadow-float, 0 0 0 0.5px rgb(0 0 0 / 0.12), 0 1px 2px rgb(0 0 0 / 0.06), 0 6px 16px -4px rgb(0 0 0 / 0.12), 0 16px 32px -12px rgb(0 0 0 / 0.16));
	--shadow-card: var(--review-shadow-card, 0 0 0 0.5px rgb(0 0 0 / 0.12), 0 2px 4px rgb(0 0 0 / 0.04), 0 12px 28px -6px rgb(0 0 0 / 0.14), 0 28px 56px -16px rgb(0 0 0 / 0.18));
	--shadow-pin: 0 1px 2px rgb(0 0 0 / 0.2), 0 4px 10px -2px rgb(0 0 0 / 0.25);
	--ring: 0 0 0 2px var(--surface), 0 0 0 4px var(--accent);

	--ease-out: cubic-bezier(0.16, 1, 0.3, 1);
	--ease-move: cubic-bezier(0.25, 1, 0.5, 1);
	--t-press: 80ms;
	--t-fast: 120ms;
	--t-base: 160ms;
	--t-move: 220ms;
	--panel-w: 0px;

	position: absolute;
	top: 0;
	left: 0;
	width: 0;
	height: 0;
	z-index: 2147483000;
	font: 400 13px/18px var(--font);
	letter-spacing: -0.003em;
	color: var(--text);
	font-synthesis: none;
	-webkit-font-smoothing: antialiased;
	-moz-osx-font-smoothing: grayscale;
	-webkit-text-size-adjust: 100%;
	text-size-adjust: 100%;
	color-scheme: light;
	-webkit-tap-highlight-color: transparent;
}
@media (min-resolution: 2dppx) { :host { --hair: 0.5px; } }
@media (pointer: coarse) { :host { --pin: 28px; } }
:host(:not([data-open])) .doc, :host(:not([data-open])) .fixed { display: none; }

*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }
button { margin: 0; padding: 0; border: 0; background: none; font: inherit; color: inherit; letter-spacing: inherit; cursor: pointer; -webkit-user-select: none; user-select: none; touch-action: manipulation; }
svg { display: block; flex: none; }
:focus { outline: none; }
:focus-visible { box-shadow: var(--ring); }
::selection { background: color-mix(in srgb, var(--accent) 28%, transparent); }

/* ---------- layers ---------- */

.catcher { position: fixed; inset: 0; z-index: 1; display: none; }
.catcher.comment, .catcher.draw { display: block; }
.catcher.draw { touch-action: none; }
.doc { position: absolute; top: 0; left: 0; width: 0; height: 0; z-index: 2; }
.fixed { position: fixed; inset: 0; z-index: 3; pointer-events: none; }
.doc > *, .fixed > * { position: absolute; top: 0; left: 0; }
.ink { width: 1px; height: 1px; overflow: visible; pointer-events: none; }
.overlay { position: fixed; inset: 0; z-index: 5; pointer-events: none; }
.overlay > * { pointer-events: auto; }

/* ---------- marks on the page ---------- */

.pin {
	--c: var(--accent);
	display: grid;
	place-items: center;
	width: var(--pin);
	height: var(--pin);
	border: 2px solid #fff;
	border-radius: calc(var(--pin) / 2) calc(var(--pin) / 2) calc(var(--pin) / 2) 2px;
	background: var(--c);
	color: var(--on-accent);
	font: 600 11px/1 var(--font);
	font-variant-numeric: tabular-nums;
	box-shadow: var(--shadow-pin);
	transform-origin: 0 100%;
	pointer-events: auto;
	z-index: 2;
	transition: scale var(--t-base) var(--ease-out), background-color 200ms, color 200ms, opacity var(--t-base);
}
.pin::before { content: ''; position: absolute; inset: -8px; }
.pin.done { --c: var(--done); color: #fff; }
.pin.closed { --c: var(--text-3); color: #fff; }
.pin.sel, .pin.hot { scale: 1.15; z-index: 3; box-shadow: 0 0 0 2px var(--c), var(--shadow-pin); }
.pin.lost { opacity: 0.55; border-style: dashed; }
.pin.draft { background: var(--surface); border-color: var(--accent); box-shadow: var(--shadow-pin); pointer-events: none; }
@media (hover: hover) { .pin:hover { scale: 1.08; z-index: 3; } .pin.sel:hover { scale: 1.15; } }

.area {
	border: 1.5px solid var(--accent);
	border-radius: var(--r-xs);
	background: color-mix(in srgb, var(--accent) 8%, transparent);
	pointer-events: none;
}
.area.live { position: fixed; display: none; background: color-mix(in srgb, var(--accent) 12%, transparent); }
.area.live.on { display: block; }

.hl {
	border-radius: var(--r-xs);
	outline: var(--outline-width) solid var(--outline);
	outline-offset: 2px;
	pointer-events: none;
	opacity: 0;
	transition: opacity 100ms;
}
.hl.on { opacity: 1; transition-duration: 0s; }
.hl.sel { outline-color: var(--outline-selected); background: color-mix(in srgb, var(--accent) 6%, transparent); }
.hl.sel.on { transition-duration: var(--t-fast); }

/* ---------- the bottom line: toast above the toolbar or the launcher ---------- */

.dockline {
	position: fixed;
	left: 0;
	right: var(--panel-w);
	bottom: max(16px, env(safe-area-inset-bottom));
	z-index: 6;
	display: flex;
	flex-direction: column-reverse;
	align-items: center;
	gap: 8px;
	pointer-events: none;
	transition: right var(--t-move) var(--ease-move);
}
.dockline > * { pointer-events: auto; }
:host([data-sheet]) .dockline { display: none; }

.bar {
	position: relative;
	display: flex;
	align-items: center;
	padding: 4px;
	border-radius: var(--review-bar-radius, var(--r-lg));
	background: var(--bar-surface);
	color: var(--text);
	box-shadow: inset 0 0 0 1px var(--bar-border), var(--bar-shadow);
	--fold: 320ms;
	transition:
		padding var(--fold) var(--ease-out),
		border-radius var(--fold) var(--ease-out),
		translate var(--t-base) var(--ease-out),
		opacity var(--t-base);
}
:host([data-drawing]) .bar { opacity: 0.6; }

/* Closed, the toolbar is the launcher: the Comment tool, then "Review" and the count. The other
   tools fold to no width around it, the dark tile fades, and the corners round to a pill. Opening
   unfolds them again: the Comment tool is the same element throughout, so it never jumps. Each
   state names the timing of the change into it: unfolding takes 320ms, folding 260ms. */
.bar.is-closed { padding: 2px; border-radius: var(--review-bar-radius-closed, min(var(--r-round), 18px)); --fold: 260ms; }
.bar .x { flex: none; transition: width var(--fold) var(--ease-out), margin var(--fold) var(--ease-out), opacity 180ms ease 70ms, background-color var(--t-fast), color var(--t-fast), scale 160ms var(--ease-out); }
.bar.is-closed .x { width: 0; margin-inline: 0; opacity: 0; overflow: hidden; transition: width var(--fold) var(--ease-out), margin var(--fold) var(--ease-out), opacity 90ms ease; }
.bar .seg { transition: gap var(--fold) var(--ease-out); }
.bar.is-closed .seg { gap: 0; }
/* a folding tool shrinks into its space as it fades, so its icon is never cut by the edge */
.bar .x > svg { flex: none; transition: scale var(--fold) var(--ease-out); }
.bar.is-closed .x > svg { scale: 0.4; }
.bar.is-closed .seg-thumb { opacity: 0; transition-duration: 90ms; }
.bar.is-closed .tool { color: var(--text); }
.bar-label { display: flex; overflow: hidden; max-width: 0; margin-left: -2px; opacity: 0; transition: max-width var(--fold) var(--ease-out), margin var(--fold) var(--ease-out), opacity 80ms ease; } /* open: no width, and no gap of its own */
.bar.is-closed .bar-label { max-width: var(--label-w, 96px); margin-left: 0; opacity: 1; transition: max-width var(--fold) var(--ease-out), margin var(--fold) var(--ease-out), opacity 160ms ease 110ms; }
.bar-label-in { flex: none; display: flex; align-items: center; gap: 6px; padding: 0 12px 0 0; font: 500 13px/1 var(--font); white-space: nowrap; }
/* Closed, the whole launcher is one button laid over it; open, it is gone. */
.dock { position: absolute; inset: 0; z-index: 2; border-radius: inherit; background: transparent; transition: background-color var(--t-fast); }
.bar:not(.is-closed) .dock { display: none; }
.bar.still, .bar.still * { transition: none !important; }
.seg { position: relative; display: flex; gap: 2px; }
.seg-thumb {
	position: absolute;
	top: 0;
	left: 0;
	height: 100%;
	border-radius: var(--r-md);
	background: var(--inverse);
	transition: translate var(--t-move) var(--ease-move), width var(--t-move) var(--ease-move), opacity var(--t-fast);
}
.tool {
	position: relative;
	z-index: 1;
	display: grid;
	place-items: center;
	width: 32px;
	height: 32px;
	border-radius: var(--r-md);
	color: var(--tool);
	transition: background-color var(--t-fast), color var(--t-fast), scale 160ms var(--ease-out);
}
.tool[aria-checked='true'] { color: #fff; }
.tool.toggle[aria-pressed='true'] { background: var(--pressed); color: var(--text); }
.tool:active { scale: 0.94; transition-duration: var(--t-press); }
.sep { width: 1px; height: 16px; margin: 0 4px; background: var(--border-2); }
.badge {
	display: inline-grid;
	place-items: center;
	min-width: 18px;
	height: 18px;
	padding: 0 5px;
	border-radius: var(--r-round);
	background: var(--done);
	color: #fff;
	font: 600 11px/1 var(--font);
	font-variant-numeric: tabular-nums;
}
.bar-label .badge { margin-left: 0; }
.tool .badge { position: absolute; top: 1px; right: 1px; min-width: 15px; height: 15px; padding: 0 4px; border-radius: var(--r-round); font-size: 10px; box-shadow: 0 0 0 2px var(--bar-surface); }


.toast {
	display: flex;
	align-items: center;
	gap: 8px;
	max-width: min(440px, calc(100vw - 32px));
	padding: 8px 12px;
	border-radius: var(--r-md);
	background: var(--inverse);
	color: #fff;
	font: 500 13px/18px var(--font);
	box-shadow: var(--shadow-float);
	pointer-events: none;
}
.toast.error::before { content: ''; flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--danger); }

.tip {
	position: fixed;
	top: 0;
	left: 0;
	z-index: 9;
	display: flex;
	align-items: center;
	gap: 8px;
	height: 24px;
	padding: 0 8px;
	border-radius: var(--r-sm);
	background: var(--inverse);
	color: #fff;
	font: 500 12px/1 var(--font);
	white-space: nowrap;
	box-shadow: 0 4px 12px -2px rgb(0 0 0 / 0.25);
	pointer-events: none;
	opacity: 0;
	transition: opacity 100ms;
}
.tip.on { opacity: 1; }
.tip kbd { font: inherit; font-weight: 400; color: var(--on-inverse-2); }

/* ---------- buttons ---------- */

.btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	height: 28px;
	padding: 0 10px;
	border-radius: var(--r-sm);
	font: 500 13px/1 var(--font);
	color: var(--text);
	white-space: nowrap;
	transition: background-color var(--t-fast), scale 160ms var(--ease-out);
}
.btn.primary { background: var(--inverse); color: #fff; }
.btn.secondary { box-shadow: inset 0 0 0 1px var(--border-2); }
.btn.danger { color: var(--danger); }
.btn:active:not(:disabled) { scale: 0.97; transition-duration: var(--t-press); }
.btn .i svg { width: 16px; height: 16px; }
.icon-btn {
	display: grid;
	place-items: center;
	flex: none;
	width: 28px;
	height: 28px;
	border-radius: var(--r-sm);
	color: var(--text-2);
	transition: background-color var(--t-fast), color var(--t-fast), scale 160ms var(--ease-out);
}
.icon-btn:active { scale: 0.94; transition-duration: var(--t-press); }
.icon-btn[aria-expanded='true'] { background: var(--pressed); color: var(--text); }
.send {
	position: relative;
	display: grid;
	place-items: center;
	flex: none;
	width: 28px;
	height: 28px;
	border-radius: var(--r-round);
	background: var(--inverse);
	color: #fff;
	transition: background-color var(--t-fast), color var(--t-fast), scale 160ms var(--ease-out);
}
.send:disabled { background: var(--surface-2); color: var(--text-3); cursor: default; }
.send:active:not(:disabled) { scale: 0.92; transition-duration: var(--t-press); }
.send.busy svg { opacity: 0; }
.send.busy::after { content: ''; position: absolute; width: 12px; height: 12px; border: 1.5px solid rgb(255 255 255 / 0.35); border-top-color: #fff; border-radius: 50%; animation: spin 0.7s linear infinite; }

@media (hover: hover) {
	.tool:not([aria-checked='true']):hover { background: var(--hover); color: var(--text); transition-duration: 0s; }
	.btn:hover:not(:disabled) { background: var(--hover); transition-duration: 0s; }
	.btn.primary:hover:not(:disabled) { background: var(--inverse-hover); }
	.icon-btn:hover { background: var(--hover); color: var(--text); transition-duration: 0s; }
	.send:hover:not(:disabled) { background: var(--inverse-hover); }
	.dock:hover { background: var(--hover); }
	.bar:has(> .dock:hover) { translate: 0 -1px; }
}

/* ---------- cards ---------- */

.card {
	width: 304px;
	max-width: calc(100vw - 24px);
	border-radius: var(--r-lg);
	background: var(--surface);
	color: var(--text);
	box-shadow: var(--shadow-card);
	transition: opacity var(--t-fast);
}
.overlay > .card { position: fixed; top: 0; left: 0; }
.doc > .card { z-index: 4; }
.card.through { opacity: 0; pointer-events: none; }
.card.sheet { position: fixed; left: 8px; right: 8px; top: auto; width: auto; max-width: none; border-radius: var(--r-xl); }
.card.flash { box-shadow: 0 0 0 2px var(--accent), var(--shadow-card); }

textarea, input {
	display: block;
	width: 100%;
	margin: 0;
	border: 0;
	outline: none;
	resize: none;
	background: transparent;
	color: var(--text);
	caret-color: var(--accent);
	font: 400 14px/20px var(--font);
	letter-spacing: -0.003em;
}
textarea::placeholder, input::placeholder { color: var(--text-3); }
textarea:focus-visible, input:focus-visible { box-shadow: none; }

.composer textarea { min-height: 52px; max-height: 220px; padding: 12px 44px 4px 12px; }
.icon-btn.corner { position: absolute; top: 8px; right: 8px; z-index: 1; }
.thread .head .card-title { flex: 1; min-width: 0; overflow: hidden; color: var(--text); font: 500 13px/18px var(--font); white-space: nowrap; text-overflow: ellipsis; }
.card-title .kind { margin-right: 6px; color: var(--text-2); }
.foot { display: flex; align-items: center; gap: 4px; padding: 4px 8px 8px; }
.grow { flex: 1; min-width: 0; }
.error { padding: 0 12px 8px; color: var(--danger); font-size: 12px; line-height: 16px; }
.confirm { display: flex; align-items: center; gap: 6px; padding: 8px 8px 8px 12px; border-top: var(--hair) solid var(--border); font-weight: 500; }

.thread { width: 320px; }
.head { display: flex; align-items: center; gap: 6px; height: 44px; padding: 0 8px 0 12px; border-bottom: var(--hair) solid var(--border); }
.num {
	--c: var(--accent);
	display: grid;
	place-items: center;
	flex: none;
	width: 20px;
	height: 20px;
	border-radius: 10px 10px 10px 2px;
	background: var(--c);
	color: var(--on-accent);
	font: 600 10px/1 var(--font);
	font-variant-numeric: tabular-nums;
	transition: background-color 200ms, color 200ms;
}
.num.done { --c: var(--done); color: #fff; }
.num.closed { --c: var(--text-3); color: #fff; }
.chip {
	display: inline-flex;
	align-items: center;
	height: 20px;
	padding: 0 6px;
	border-radius: var(--r-xs);
	font: 500 11px/1 var(--font);
	letter-spacing: 0.01em;
	background: var(--surface-2);
	color: var(--text-2);
	transition: background-color 200ms, color 200ms;
}
.chip.done { background: color-mix(in srgb, var(--done) 12%, #fff); color: var(--done); }

.msgs { display: grid; gap: 14px; max-height: min(46vh, 360px); padding: 12px; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: rgb(0 0 0 / 0.2) transparent; }
.msg { display: grid; grid-template-columns: 20px 1fr; column-gap: 8px; }
.avatar { display: grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: #e4e4e7; color: var(--text); font: 600 10px/1 var(--font); text-transform: uppercase; }
.msg.other .avatar { background: var(--done); color: #fff; }
.msg-head { display: flex; align-items: baseline; gap: 6px; min-height: 20px; color: var(--text-2); font-size: 12px; line-height: 20px; }
.msg-author { color: var(--text); font-weight: 600; font-size: 13px; }
.msg-text { grid-column: 2; font-size: 13px; line-height: 19px; white-space: pre-wrap; overflow-wrap: anywhere; }
.msg-ink { grid-column: 2; margin-top: 4px; }
.ready-bar { display: flex; align-items: center; gap: 8px; margin: -2px 12px 12px; padding: 8px 8px 8px 10px; border-radius: var(--r-md); background: color-mix(in srgb, var(--done) 7%, #fff); color: var(--done); font-size: 12px; font-weight: 500; }
.ready-bar .i svg { width: 16px; height: 16px; }
.ready-bar > span:not(.i) { flex: 1; }

.reply { position: relative; padding: 8px 12px 12px; border-top: var(--hair) solid var(--border); }
.reply textarea { min-height: 36px; max-height: 160px; padding: 8px 44px 8px 10px; border-radius: var(--r-md); background: var(--surface-2); }
.reply .send { position: absolute; right: 16px; bottom: 16px; }

.menu { position: fixed; z-index: 7; min-width: 184px; padding: 4px; border-radius: var(--r-md); background: var(--surface); box-shadow: var(--shadow-card); }
.menu-meta { padding: 6px 8px 8px; color: var(--text-3); font-size: 12px; line-height: 16px; border-bottom: var(--hair) solid var(--border); margin-bottom: 4px; }
.menu-item { display: flex; align-items: center; gap: 8px; width: 100%; height: 30px; padding: 0 8px; border-radius: var(--r-sm); text-align: left; transition: background-color var(--t-fast); }
.menu-item .i svg { width: 16px; height: 16px; }
.menu-item.danger { color: var(--danger); }
.menu-item.armed { background: var(--danger); color: #fff; }
@media (hover: hover) { .menu-item:not(.armed):hover { background: var(--hover); transition-duration: 0s; } }

.preview {
	position: fixed;
	z-index: 8;
	display: grid;
	grid-template-columns: 20px 1fr;
	column-gap: 8px;
	width: 248px;
	padding: 10px 12px;
	border-radius: var(--r-md);
	background: var(--surface);
	box-shadow: var(--shadow-card);
	pointer-events: none;
	opacity: 0;
	transition: opacity 100ms;
}
.preview.on { opacity: 1; }
.preview .msg-text { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.preview .more { grid-column: 2; margin-top: 4px; color: var(--text-2); font-size: 12px; }

/* ---------- first run ---------- */

.card.coach { position: fixed; top: auto; left: 50%; bottom: calc(max(16px, env(safe-area-inset-bottom)) + 56px); width: 320px; translate: -50% 0; padding: 20px; }
.coach h2 { margin: 0 0 14px; font: 600 15px/20px var(--font); letter-spacing: -0.01em; }
.coach ul { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
.coach li { display: grid; grid-template-columns: 28px 1fr; gap: 12px; align-items: center; color: var(--text-2); }
.tile { display: grid; place-items: center; width: 28px; height: 28px; border-radius: var(--r-sm); background: var(--surface-2); color: var(--text); }
.tile svg { width: 16px; height: 16px; }
.field { display: grid; gap: 6px; margin: 16px 0; color: var(--text-2); font: 500 12px/16px var(--font); }
.field input { height: 36px; padding: 0 10px; border-radius: var(--r-md); background: var(--surface-2); }
.field input:focus { box-shadow: inset 0 0 0 1px var(--accent), 0 0 0 3px color-mix(in srgb, var(--accent) 20%, transparent); background: var(--surface); }
.coach .foot { padding: 0; justify-content: flex-end; }

/* ---------- comments panel ---------- */

.panel {
	position: fixed;
	top: 8px;
	right: 8px;
	bottom: 8px;
	z-index: 6;
	display: flex;
	flex-direction: column;
	width: 320px;
	border-radius: var(--r-lg);
	background: var(--surface);
	box-shadow: var(--shadow-card);
}
.panel-head { display: flex; align-items: center; height: 48px; padding: 0 8px 0 16px; border-bottom: var(--hair) solid var(--border); }
.panel-head h2 { flex: 1; margin: 0; font: 600 13px/18px var(--font); }
.list { flex: 1; overflow: auto; overscroll-behavior: contain; padding: 0 6px 8px; scrollbar-width: thin; scrollbar-color: rgb(0 0 0 / 0.2) transparent; }
.group { position: sticky; top: 0; z-index: 1; padding: 14px 10px 6px; background: var(--surface); color: var(--text-2); font: 500 11px/16px var(--font); letter-spacing: 0.01em; }
.row { display: grid; grid-template-columns: 20px 1fr auto; gap: 10px; align-items: start; width: 100%; padding: 9px 10px; border-radius: var(--r-md); text-align: left; transition: background-color var(--t-fast); }
.row[aria-current='true'] { background: color-mix(in srgb, var(--accent) 9%, #fff); }
@media (hover: hover) { .row:not([aria-current='true']):hover { background: var(--hover); transition-duration: 0s; } }
.row-text { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 13px; line-height: 18px; }
.row-text.quiet { color: var(--text-2); }
.row-meta { margin-top: 2px; color: var(--text-2); font-size: 12px; line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row-meta.is-ready { color: var(--done); }
.thumb { display: block; width: 40px; height: 40px; padding: 4px; border-radius: var(--r-sm); background: var(--surface-2); box-shadow: inset 0 0 0 var(--hair) var(--border); }
.thumb svg { width: 100%; height: 100%; }
.panel-foot { display: flex; align-items: center; justify-content: space-between; height: 44px; padding: 0 16px; border-top: var(--hair) solid var(--border); color: var(--text-2); font-size: 12px; }
.switch { position: relative; width: 28px; height: 16px; border-radius: 8px; background: var(--border-2); transition: background-color var(--t-base); }
.switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgb(0 0 0 / 0.2); transition: translate var(--t-base) var(--ease-out); }
.switch[aria-checked='true'] { background: var(--inverse); }
.switch[aria-checked='true']::after { translate: 12px 0; }
.empty { display: grid; justify-items: center; gap: 4px; padding: 56px 32px; text-align: center; }
.empty .tile { width: 40px; height: 40px; margin-bottom: 8px; border-radius: 50%; color: var(--text-2); }
.empty .tile svg { width: 20px; height: 20px; }
.empty strong { font: 600 13px/18px var(--font); color: var(--text); }
.empty p { max-width: 220px; margin: 0; color: var(--text-2); font-size: 12px; line-height: 18px; }

/* ---------- touch and small screens ---------- */

@media (pointer: coarse) {
	.bar { padding: 6px; border-radius: var(--review-bar-radius, var(--r-xl)); }
	.bar.is-closed { padding: 2px; border-radius: var(--review-bar-radius-closed, min(var(--r-round), 22px)); }
	.tool { width: 40px; height: 40px; border-radius: var(--r-touch); }
	.seg-thumb { border-radius: var(--r-touch); }
	.btn { height: 40px; border-radius: var(--r-md); }
	.send, .icon-btn { width: 36px; height: 36px; }
	.reply .send { right: 14px; bottom: 14px; }
	.reply textarea { padding-right: 52px; min-height: 44px; }
	textarea, input { font-size: 16px; line-height: 22px; }
	.menu-item { height: 40px; }
	.row { padding: 11px 10px; }
}
@media (max-width: 640px) {
	.panel { top: auto; left: 8px; width: auto; height: min(72vh, 560px); border-radius: var(--r-xl); }
}

@keyframes spin { to { rotate: 1turn; } }
@media (prefers-reduced-motion: reduce) {
	.seg-thumb, .dockline, .dock, .switch::after, .pin { transition-property: background-color, color, opacity; }
	/* the toolbar does not fold: it changes at once, and only fades */
	.bar, .bar .x, .bar .seg, .bar-label { transition-property: opacity, background-color, color; transition-duration: 120ms; transition-delay: 0s; }
	.tool:active, .btn:active, .icon-btn:active, .send:active { scale: none; }
}

/* own shadows come later than the ring above: keyboard focus adds the ring to them */
.pin:focus-visible { box-shadow: var(--ring), var(--shadow-pin); }
.dock:focus-visible { box-shadow: var(--ring); }
.btn.secondary:focus-visible { box-shadow: var(--ring), var(--shadow-float); }
`;
