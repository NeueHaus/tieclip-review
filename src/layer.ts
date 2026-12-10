/**
 * The review layer: a toolbar at the bottom of the page, pins on the page, and cards for comments.
 *
 *   Browse   the page works as usual; pins stay visible and open on a click.
 *   Comment  click (or tap) anything to pin a comment to it. Drag with a mouse to mark an area.
 *   Draw     draw with the mouse or a finger. The card waits beside the drawing.
 *   Pencil   draws in every mode. Once a Pencil has been used, fingers only scroll and press
 *            buttons, so a resting palm never drops a pin (as in Freeform and Notes).
 *
 * Patterns follow Figma's comments: a draft pin where you click, a card that hangs from it and
 * scrolls with the page, a click away that closes a card without starting a new one, and a
 * draft with words in it that is never thrown away without asking.
 *
 * Keys, while the layer is open and you are not typing: V, C, D for the tools, N for the list,
 * Esc to step back, Cmd/Ctrl+Z to take back the last line of a drawing.
 */
import { anchorAt, isFixed, pickTarget, textInside } from './anchor.js';
import { commentCursor, ICONS, penCursor, type IconName } from './icons.js';
import { addPoint, boundsOf, outlinePath } from './ink.js';
import { httpStore } from './http-store.js';
import { conceal, EASE, exit, motion, reduced, reveal } from './motion.js';
import { styles } from './styles.js';
import type {
	Anchor,
	NewNote,
	Note,
	NoteKind,
	NoteStatus,
	Rect,
	ReviewMode,
	ReviewOptions,
	ReviewStore,
	Stroke
} from './types.js';

type Mode = ReviewMode;

interface Prefs {
	open: boolean;
	mode: Mode;
	name: string;
	coached: boolean;
	panel: boolean;
	resolved: boolean;
}

/** A point on the page (page px), or on the screen when fixed. */
interface Point {
	x: number;
	y: number;
	fixed: boolean;
}

/** A card that hangs from a point: the comment being written, or a thread. */
interface Card {
	el: HTMLElement;
	at: () => Point | null;
	/** Space between the point and the card when it sits to the right, and to the left. */
	gap: number;
	gapLeft: number;
	/** How far above the point the card's top sits (a pin's height, so they line up). */
	lift: number;
	offset: { dx: number; dy: number } | null;
	sheet: boolean;
	resize: ResizeObserver | null;
	confirm: HTMLElement | null;
	input: HTMLTextAreaElement;
	/** The element the card is about, in screen px: the card keeps clear of it. */
	avoid?: () => DOMRect | null;
}

interface Composer extends Card {
	kind: NoteKind;
	anchor: Anchor | null;
	target: Element | null;
	point: Point | null;
	area: Rect | null;
	drawingAt: Point | null;
	strokes: Stroke[];
	paths: SVGPathElement[];
	send: HTMLButtonElement;
	undo: HTMLButtonElement;
	error: HTMLElement;
	draft: HTMLElement | null;
	busy: boolean;
}

interface Thread extends Card {
	id: string;
	updatedAt: string;
	count: number;
	status: NoteStatus;
	head: HTMLElement;
	msgs: HTMLElement;
	ready: HTMLElement;
	send: HTMLButtonElement;
}

interface Live {
	id: number;
	stroke: Stroke;
	path: SVGPathElement;
	x0: number;
	y0: number;
	t0: number;
	moved: boolean;
	pen: boolean;
	lx: number;
	ly: number;
	lt: number;
	v: number;
	frame: number;
}

interface Drag {
	id: number;
	type: string;
	x0: number;
	y0: number;
	area: boolean;
}

interface Item {
	pin: HTMLButtonElement;
	area?: HTMLElement;
	ink?: SVGGElement;
	key: string;
	areaKey: string;
	status: NoteStatus;
}

const PREFS_KEY = 'tieclip-review';
const STATUS: Record<NoteStatus, string> = { open: 'Open', done: 'Ready', closed: 'Resolved' };
const STROKE_SIZE = 4.5;

type Child = Node | string | null | undefined | false;

function h<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	attrs: Record<string, unknown> = {},
	...children: Child[]
): HTMLElementTagNameMap[K] {
	const el = document.createElement(tag);
	for (const [key, value] of Object.entries(attrs)) {
		if (value === null || value === undefined || value === false) continue;
		if (key === 'class') el.className = String(value);
		else if (key === 'value') Reflect.set(el, key, value);
		else el.setAttribute(key, value === true ? '' : String(value));
	}
	for (const child of children) {
		if (child !== null && child !== undefined && child !== false) el.append(child);
	}
	return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function s<K extends keyof SVGElementTagNameMap>(
	tag: K,
	attrs: Record<string, string> = {}
): SVGElementTagNameMap[K] {
	const el = document.createElementNS(SVG_NS, tag);
	for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
	return el;
}

function icon(name: IconName): HTMLElement {
	const span = h('span', { class: 'i', 'aria-hidden': 'true' });
	span.innerHTML = ICONS[name];
	return span;
}

function deviceName(): string {
	const ua = navigator.userAgent;
	if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
	if (/iPhone/.test(ua)) return 'iPhone';
	if (/Android/.test(ua)) return 'Android';
	if (/Macintosh/.test(ua)) return 'Mac';
	if (/Windows/.test(ua)) return 'Windows';
	return 'Browser';
}

/** now, 5m, 2h, 12 Nov */
function ago(iso: string): string {
	const sec = (Date.now() - Date.parse(iso)) / 1000;
	if (sec < 45) return 'now';
	if (sec < 3600) return `${Math.max(1, Math.round(sec / 60))}m`;
	if (sec < 86400) return `${Math.round(sec / 3600)}h`;
	return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const coarse = () => matchMedia('(pointer: coarse)').matches;
const last = <T>(list: T[]) => list[list.length - 1];

/** A comment waits for the reviewer when it is ready, or when someone else asked a question. */
function waiting(n: Note) {
	if (n.status === 'done') return true;
	const m = last(n.thread);
	return n.status === 'open' && Boolean(m) && m?.author !== n.author;
}

/** "Pricing — Acme" → "Pricing" */
const pageName = (title: string, path: string) => title.split(/\s+[—|–-]\s+/)[0] || path;

export class ReviewLayer {
	private readonly opts: ReviewOptions;
	private readonly store: ReviewStore;
	private readonly host: HTMLElement;
	private readonly root: ShadowRoot;
	private readonly param: string;
	private readonly prefsKey: string;
	private prefs: Prefs;
	private notes: Note[] = [];
	private signature = '';
	private path = location.pathname;
	private offlineAt = 0;
	private focusAfterLoad: string | null = null;
	private accent = '#e5197a';
	private done = '#2b6cff';
	private pen = '#e5197a';
	private cursors = { comment: '', draw: '' };
	private pinSize = 24;
	private penSeen = false;

	private catcher = h('div', { class: 'catcher' });
	private doc = h('div', { class: 'doc' });
	private fixedLayer = h('div', { class: 'fixed' });
	private overlay = h('div', { class: 'overlay' });
	private ink = s('svg', { class: 'ink' });
	private notesInk = s('g');
	private draftInk = s('g');
	private hover = h('div', { class: 'hl' });
	private selected = h('div', { class: 'hl sel' });
	private areaLive = h('div', { class: 'area live' });
	private dockline = h('div', { class: 'dockline' });
	private bar = h('div', { class: 'bar', role: 'toolbar', 'aria-label': 'Review' });
	private seg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Tool' });
	private thumb = h('span', { class: 'seg-thumb', 'aria-hidden': 'true' });
	private tools = {} as Record<Mode, HTMLButtonElement>;
	private panelButton = h('button', { type: 'button', class: 'tool toggle' });
	private barBadge = h('span', { class: 'badge', hidden: true });
	private dock = h('button', { type: 'button', class: 'dock' });
	/**
	 * Closed, the toolbar is the launcher: the Comment tool and this label, the other tools folded
	 * to nothing. Open, the label folds and the tools unfold around the same Comment tool.
	 */
	private barLabel = h('span', { class: 'bar-label' });
	/** What only shows while the toolbar is open, and takes no input while it is closed. */
	private barParts: HTMLElement[] = [];
	private following = 0;
	private dockBadge = h('span', { class: 'badge', hidden: true });
	private toastEl = h('div', {
		class: 'toast',
		role: 'status',
		'aria-live': 'polite',
		hidden: true
	});
	private tipEl = h('div', { class: 'tip', role: 'tooltip' });
	private previewEl = h('div', { class: 'preview', 'aria-hidden': 'true' });

	private composer: Composer | null = null;
	private thread: Thread | null = null;
	private panel: { el: HTMLElement; list: HTMLElement; toggle: HTMLButtonElement } | null = null;
	private menu: { el: HTMLElement; button: HTMLElement } | null = null;
	private coach: HTMLElement | null = null;
	private live: Live | null = null;
	private drag: Drag | null = null;
	private hoverTarget: Element | null = null;
	private hoverFixed = false;
	private lastPointer: { x: number; y: number } | null = null;
	private items = new Map<string, Item>();
	private elCache = new Map<string, Element>();
	private hot: string | null = null;
	private returnFocus: HTMLElement | null = null;
	private justPosted: string | null = null;
	private justPostedHadDraft = false;
	private suppressClickUntil = 0;
	private allowClick = false;
	private badgeValue = -1;
	private raf = 0;
	private toastTimer = 0;
	private tipTimer = 0;
	private tipWarmUntil = 0;
	private previewTimer = 0;
	private intervals: number[] = [];
	private offs: (() => void)[] = [];

	constructor(opts: ReviewOptions = {}) {
		this.opts = opts;
		this.store = opts.store ?? httpStore();
		this.param = opts.param ?? 'review';
		this.prefsKey = opts.storageKey ?? PREFS_KEY;
		this.prefs = {
			open: false,
			mode: 'comment',
			name: '',
			coached: false,
			panel: false,
			resolved: false,
			...this.loadPrefs()
		};
		// a reopened layer never starts in Draw: the first click would draw instead of pin
		if (this.prefs.mode === 'draw') this.prefs.mode = 'comment';
		if (opts.mode) this.prefs.mode = opts.mode;

		this.host = document.createElement('tieclip-review');
		for (const [key, value] of Object.entries(opts.theme ?? {})) {
			if (value) this.host.style.setProperty(`--review-${kebab(key)}`, value);
		}
		this.root = this.host.attachShadow({ mode: 'open' });
		this.build();
		document.documentElement.append(this.host);

		const computed = getComputedStyle(this.host);
		this.accent = computed.getPropertyValue('--accent').trim() || this.accent;
		this.done = computed.getPropertyValue('--done').trim() || this.done;
		this.pen = computed.getPropertyValue('--pen').trim() || this.accent;
		this.cursors = { comment: commentCursor(this.accent), draw: penCursor(this.pen) };
		this.pinSize = coarse() ? 28 : 24;
		this.listen();

		const params = new URLSearchParams(location.search);
		if (params.has(this.param)) this.prefs.open = true;
		this.focusAfterLoad = params.get('note');
		this.render(true);
		if (this.prefs.open) {
			this.start();
			this.maybeCoach();
			if (this.prefs.panel) this.openPanel(false);
		}
		void this.load();
	}

	destroy() {
		for (const id of this.intervals) clearInterval(id);
		for (const off of this.offs) off();
		cancelAnimationFrame(this.raf);
		this.host.remove();
	}

	/** Closes the open comment, if any. */
	closeComment() {
		this.closeThread('cancel');
	}

	refresh() {
		this.onRoute();
		void this.load();
	}

	setOpen(open: boolean) {
		if (this.prefs.open === open) return;
		this.prefs.open = open;
		this.savePrefs();
		if (open) {
			this.render();
			this.layout();
			this.stagger();
			this.start();
			this.maybeCoach();
			if (this.prefs.panel) this.openPanel();
		} else {
			this.closeMenu();
			this.closeComposer('cancel');
			this.closeThread('cancel');
			this.closePanel(false);
			this.finishCoach(false);
			this.hideHover();
			this.hidePreview();
			this.hideTip(false);
			this.render();
		}
	}

	// ---------- building ----------

	private build() {
		try {
			const sheet = new CSSStyleSheet();
			sheet.replaceSync(styles);
			this.root.adoptedStyleSheets = [sheet];
		} catch {
			const style = document.createElement('style');
			style.textContent = styles;
			this.root.append(style);
		}

		this.ink.append(this.notesInk, this.draftInk);
		this.doc.append(this.ink);
		this.fixedLayer.append(this.areaLive);

		const tool = (mode: Mode, label: string, key: string) => {
			const button = h(
				'button',
				{
					type: 'button',
					class: 'tool',
					role: 'radio',
					'aria-checked': 'false',
					'aria-label': label,
					tabindex: '-1'
				},
				icon(mode)
			);
			button.addEventListener('click', () => this.setMode(mode));
			this.tip(button, label, key);
			this.tools[mode] = button;
			return button;
		};
		this.seg.append(
			this.thumb,
			tool('browse', 'Browse', 'V'),
			tool('comment', 'Comment', 'C'),
			tool('draw', 'Draw', 'D')
		);

		// the tools that fold away when the toolbar closes to the launcher (Comment stays)
		this.tools.browse.classList.add('x');
		this.tools.draw.classList.add('x');
		this.panelButton.classList.add('x');
		this.panelButton.setAttribute('aria-label', 'Comments');
		this.panelButton.setAttribute('aria-pressed', 'false');
		this.panelButton.tabIndex = -1;
		this.panelButton.append(icon('panel'), this.barBadge);
		this.panelButton.addEventListener('click', () => this.togglePanel());
		this.tip(this.panelButton, 'Comments', 'N');

		const close = h(
			'button',
			{ type: 'button', class: 'tool x', 'aria-label': 'Hide review', tabindex: '-1' },
			icon('close')
		);
		close.addEventListener('click', () => this.setOpen(false));
		this.tip(close, 'Hide review');

		// closed: "Review" and the count, next to the Comment tool; the label folds to its own width
		const labelText = h('span', { class: 'bar-label-in' }, h('span', {}, 'Review'), this.dockBadge);
		this.barLabel.append(labelText);
		const fitLabel = new ResizeObserver(() =>
			this.barLabel.style.setProperty('--label-w', `${labelText.offsetWidth}px`)
		);
		fitLabel.observe(labelText);
		this.offs.push(() => fitLabel.disconnect());

		// the label sits right after the Comment tool and folds there, so nothing slides past it
		this.barLabel.setAttribute('aria-hidden', 'true');
		this.tools.comment.after(this.barLabel);
		this.bar.append(
			this.seg,
			h('span', { class: 'sep x', 'aria-hidden': 'true' }),
			this.panelButton,
			h('span', { class: 'sep x', 'aria-hidden': 'true' }),
			close,
			this.dock
		);
		this.barParts = [
			this.tools.browse,
			this.tools.comment,
			this.tools.draw,
			this.panelButton,
			close
		];
		this.bar.addEventListener('keydown', (e) => this.rove(e));

		// closed, the whole launcher is one button, laid over it
		this.dock.addEventListener('click', () => this.setOpen(true));

		this.dockline.append(this.bar, this.toastEl);

		this.root.append(
			this.catcher,
			this.doc,
			this.fixedLayer,
			this.overlay,
			this.dockline,
			this.previewEl,
			this.tipEl
		);
	}

	private listen() {
		const on = <K extends keyof WindowEventMap>(
			type: K,
			fn: (e: WindowEventMap[K]) => void,
			opts: AddEventListenerOptions = {}
		) => {
			addEventListener(type, fn, opts);
			this.offs.push(() => removeEventListener(type, fn, opts));
		};
		on('pointerdown', (e) => this.onPenDown(e), { capture: true, passive: false });
		on('pointermove', (e) => this.onPenMove(e), { capture: true, passive: false });
		on('pointerup', (e) => this.onPenUp(e), { capture: true, passive: false });
		on('pointercancel', (e) => this.onPenCancel(e), { capture: true });
		on('touchstart', (e) => this.onStylusTouch(e), { capture: true, passive: false });
		on('touchmove', (e) => this.onStylusTouch(e), { capture: true, passive: false });
		on('click', (e) => this.onClickCapture(e), { capture: true });
		on('keydown', (e) => this.onKey(e), { capture: true });
		on('resize', () => this.remeasure());

		const vv = window.visualViewport;
		if (vv) {
			// the keyboard: move the cards at once, not a frame later
			const fn = () => this.remeasure();
			vv.addEventListener('resize', fn);
			vv.addEventListener('scroll', fn);
			this.offs.push(() => {
				vv.removeEventListener('resize', fn);
				vv.removeEventListener('scroll', fn);
			});
		}

		// Keys typed in the layer stay in the layer. From outside, an event from the shadow root
		// looks as if it came from the host, not from a text field, so a page shortcut (a dev tuner
		// that reloads on "e") would fire on every letter of a comment. The layer's own shortcuts
		// listen earlier, in the capture phase, so they still work.
		for (const type of ['keydown', 'keyup', 'keypress'] as const) {
			const stop = (e: Event) => e.stopPropagation();
			this.host.addEventListener(type, stop);
			this.offs.push(() => this.host.removeEventListener(type, stop));
		}

		const c = this.catcher;
		c.addEventListener('pointerdown', (e) => this.onCatcherDown(e));
		c.addEventListener('pointermove', (e) => this.onCatcherMove(e));
		c.addEventListener('pointerup', (e) => this.onCatcherUp(e));
		c.addEventListener('pointercancel', () => this.cancelGesture());
		c.addEventListener('pointerleave', (e) => {
			if (e.pointerType === 'mouse' && !this.drag) {
				this.lastPointer = null;
				this.hideHover();
			}
		});

		// open: every poll; closed, only the badge needs it, so one in five
		const poll = this.opts.poll ?? 3000;
		let ticks = 0;
		this.intervals.push(
			window.setInterval(() => {
				ticks += 1;
				if (document.visibilityState !== 'visible') return;
				if (this.prefs.open || ticks % 5 === 0) void this.load();
				if (location.pathname !== this.path) this.onRoute();
			}, poll)
		);
	}

	// ---------- state ----------

	private loadPrefs(): Partial<Prefs> {
		try {
			return JSON.parse(localStorage.getItem(this.prefsKey) ?? '{}') as Partial<Prefs>;
		} catch {
			return {};
		}
	}

	private savePrefs() {
		try {
			localStorage.setItem(this.prefsKey, JSON.stringify(this.prefs));
		} catch {
			/* private mode: the layer still works, it forgets on reload */
		}
	}

	/**
	 * What to start when the store does not answer. The default store needs a listener: the dev
	 * server with the Vite plugin, or `npx review serve`. A host's own store says nothing about it.
	 */
	private get startHint() {
		return this.opts.store
			? 'The review store does not answer.'
			: 'Start your dev server, or run npx review serve.';
	}

	private get name() {
		return this.prefs.name || this.opts.author || 'You';
	}

	/** Reads the store again and redraws what changed; an open comment stays open. */
	async load() {
		let list: Note[];
		try {
			list = await this.store.list();
		} catch {
			if (this.prefs.open && Date.now() - this.offlineAt > 60_000) {
				this.offlineAt = Date.now();
				this.toast(`Comments can’t save. ${this.startHint}`, true);
			}
			return;
		}
		const signature = list.map((n) => `${n.id}:${n.updatedAt}`).join('|');
		if (signature !== this.signature) {
			this.signature = signature;
			this.notes = list;
			this.render();
			this.renderPanel();
			const t = this.thread;
			if (t) {
				const note = this.find(t.id);
				if (!note) this.closeThread('cancel');
				else if (note.updatedAt !== t.updatedAt) this.fillThread(note);
			}
		}
		if (this.focusAfterLoad) {
			const id = this.focusAfterLoad;
			this.focusAfterLoad = null;
			if (this.find(id)) this.focus(id);
		}
	}

	private find(id: string) {
		return this.notes.find((n) => n.id === id);
	}

	/** The comments with a pin on this page: open and ready, and a resolved one while it is open. */
	private pageNotes() {
		return this.notes.filter(
			(n) =>
				n.page.path === location.pathname && (n.status !== 'closed' || this.thread?.id === n.id)
		);
	}

	/** The tool in use, and whether the layer is open, for the page around it. */
	get mode(): Mode {
		return this.prefs.mode;
	}

	get isOpen(): boolean {
		return this.prefs.open;
	}

	setMode(mode: Mode) {
		if (this.prefs.mode === mode) return;
		this.prefs.mode = mode;
		this.savePrefs();
		this.hideHover();
		this.cancelGesture();
		this.render();
		this.maybeCoach();
	}

	private onRoute() {
		this.path = location.pathname;
		this.closeMenu();
		this.closeComposer('instant');
		this.closeThread('instant');
		this.hideHover();
		this.hidePreview();
		this.elCache.clear();
		this.render();
		this.renderPanel();
		this.stagger();
	}

	// ---------- the frame loop ----------

	private start() {
		if (!this.raf) this.raf = requestAnimationFrame(this.tick);
	}

	/** Every frame while open: pins follow their elements (a ticker, a sticky bar) without a step. */
	private tick = () => {
		this.raf = 0;
		if (!this.prefs.open) return;
		this.layout();
		const p = this.lastPointer;
		if (p && this.prefs.mode === 'comment' && !this.composer && !this.drag && !this.live) {
			this.updateHover(p.x, p.y);
		}
		this.raf = requestAnimationFrame(this.tick);
	};

	// ---------- rendering ----------

	private render(first = false) {
		const open = this.prefs.open;
		this.host.toggleAttribute('data-open', open);

		// The launcher and the toolbar are one element: closing folds the tools around the Comment
		// tool and unfolds "Review" beside it; opening does the reverse (styles.ts, .bar.is-closed).
		const closedBefore = this.bar.classList.contains('is-closed');
		if (first) {
			// the first state is drawn as it is, without folding from the other
			this.bar.classList.add('still');
			requestAnimationFrame(() => requestAnimationFrame(() => this.bar.classList.remove('still')));
		}
		const focusInBar = this.bar.contains(this.root.activeElement);
		this.bar.classList.toggle('is-closed', !open);
		this.bar.hidden = !open && this.opts.launcher === false;
		for (const part of this.barParts) part.inert = !open;
		if (!first && closedBefore === open) {
			this.followThumb();
			// keyboard focus goes with the change: into the tools, or back to the launcher
			if (focusInBar && open) this.tools[this.prefs.mode].focus({ preventScroll: true });
			if (focusInBar && !open) this.dock.focus({ preventScroll: true });
		}

		const mode = this.prefs.mode;
		this.catcher.className = `catcher${open ? ` ${mode}` : ''}`;
		this.catcher.style.cursor =
			mode === 'comment' ? this.cursors.comment : mode === 'draw' ? this.cursors.draw : '';
		for (const [m, button] of Object.entries(this.tools)) {
			const on = m === mode;
			button.setAttribute('aria-checked', String(on));
			button.tabIndex = on ? 0 : -1;
		}
		this.placeThumb(false);
		this.panelButton.setAttribute('aria-pressed', String(Boolean(this.panel)));

		const count = this.notes.filter(waiting).length;
		for (const badge of [this.barBadge, this.dockBadge]) {
			const was = badge.hidden;
			badge.hidden = !count;
			badge.textContent = String(count);
			if (count && this.badgeValue >= 0 && count !== this.badgeValue && badge.isConnected) {
				motion(
					badge,
					was ? [{ scale: 0.5 }, { scale: 1 }] : [{ scale: 1 }, { scale: 1.15 }, { scale: 1 }],
					{ duration: was ? 200 : 220, easing: was ? EASE.pop : EASE.out }
				);
			}
		}
		this.badgeValue = count;
		this.dock.setAttribute('aria-label', count ? `Open review, ${count} ready` : 'Open review');

		if (open) this.layout();
	}

	/** While the toolbar folds or unfolds, the dark tile keeps to its tool, frame by frame. */
	private followThumb() {
		cancelAnimationFrame(this.following);
		const until = performance.now() + 450;
		const step = () => {
			this.placeThumb(true);
			this.following = performance.now() < until ? requestAnimationFrame(step) : 0;
		};
		step();
	}

	/** The active tool's dark tile slides between the tools, like a segmented control. */
	private placeThumb(instant: boolean) {
		const button = this.tools[this.prefs.mode];
		if (!button.offsetWidth) return;
		// instant: no slide, but a fade that is running (the toolbar unfolding) goes on
		if (instant || reduced()) this.thumb.style.transitionProperty = 'opacity';
		this.thumb.style.translate = `${button.offsetLeft}px 0`;
		this.thumb.style.width = `${button.offsetWidth}px`;
		if (instant || reduced()) {
			void this.thumb.offsetWidth;
			this.thumb.style.transitionProperty = '';
		}
	}

	/** Moves pins, areas and drawings to where their elements are now. */
	private layout() {
		const notes = this.prefs.open ? this.pageNotes() : [];
		const seen = new Set<string>();
		const placed: { x: number; y: number; fixed: boolean }[] = [];
		const size = this.pinSize;

		for (const note of notes) {
			seen.add(note.id);
			let item = this.items.get(note.id);
			if (!item) {
				item = this.makeItem(note);
				this.items.set(note.id, item);
			}
			const at = this.place(note);
			let x = at.x;
			// a pin never hides another: the later one steps aside, as Figma stacks them
			for (let i = 0; i < 6; i++) {
				const near = placed.some(
					(p) => p.fixed === at.fixed && Math.abs(p.x - x) < 20 && Math.abs(p.y - at.y) < 20
				);
				if (!near) break;
				x += 16;
			}
			placed.push({ x, y: at.y, fixed: at.fixed });

			const parent = at.fixed ? this.fixedLayer : this.doc;
			if (item.pin.parentElement !== parent) parent.append(item.pin);
			const key = `${Math.round(x)}px ${Math.round(at.y - size)}px`;
			if (item.key !== key) {
				item.pin.style.translate = key;
				item.key = key;
			}
			const cls = `pin ${note.status}${this.thread?.id === note.id ? ' sel' : ''}${this.hot === note.id ? ' hot' : ''}${at.lost ? ' lost' : ''}`;
			if (item.pin.className !== cls) item.pin.className = cls;
			if (item.status !== note.status) {
				if (item.status === 'open' && note.status === 'done') this.ping(item.pin);
				item.status = note.status;
			}
			if (item.area && note.area) {
				const areaKey = `${note.area.x + at.dx}px ${note.area.y + at.dy}px`;
				if (item.areaKey !== areaKey) {
					item.area.style.translate = areaKey;
					item.area.style.width = `${note.area.w}px`;
					item.area.style.height = `${note.area.h}px`;
					item.areaKey = areaKey;
				}
			}
			item.ink?.setAttribute('transform', `translate(${at.dx} ${at.dy})`);
		}
		for (const id of [...this.items.keys()]) if (!seen.has(id)) this.removeItem(id, false);

		this.placeSelected();
		this.applyCards();
	}

	private makeItem(note: Note): Item {
		const first = note.thread[0]?.text ?? '';
		const pin = h(
			'button',
			{
				type: 'button',
				class: `pin ${note.status}`,
				'aria-label': `Comment ${note.number}${first ? `: ${first}` : ''}`
			},
			String(note.number)
		);
		pin.addEventListener('click', (e) => {
			e.stopPropagation();
			this.hidePreview();
			if (this.thread?.id === note.id) this.closeThread('cancel');
			else this.openThread(note.id);
		});
		pin.addEventListener('pointerenter', (e) => {
			if (e.pointerType !== 'mouse' || this.thread?.id === note.id) return;
			clearTimeout(this.previewTimer);
			this.previewTimer = window.setTimeout(() => this.showPreview(note.id, pin), 300);
		});
		pin.addEventListener('pointerleave', () => this.hidePreview());

		const item: Item = { pin, key: '', areaKey: '', status: note.status };
		if (note.kind === 'area' && note.area) {
			item.area = h('div', { class: 'area' });
			this.doc.insertBefore(item.area, this.ink.nextSibling);
		}
		if (note.strokes?.length) {
			const group = s('g');
			for (const stroke of note.strokes) {
				group.append(s('path', { d: outlinePath(stroke), fill: stroke.color }));
			}
			this.notesInk.append(group);
			item.ink = group;
		}
		if (note.id === this.justPosted) {
			this.justPosted = null;
			// the pin commits where the draft was: a settle over the draft pin, a drop where there was none
			if (this.justPostedHadDraft) {
				motion(pin, [{ scale: 0.8 }, { scale: 1 }], { duration: 200, easing: EASE.pop });
			} else {
				motion(
					pin,
					[
						{ scale: 0.3, opacity: 0 },
						{ opacity: 1, offset: 0.35 },
						{ scale: 1, opacity: 1 }
					],
					{ duration: 260, easing: EASE.pop }
				);
			}
		}
		return item;
	}

	private removeItem(id: string, animate: boolean) {
		const item = this.items.get(id);
		if (!item) return;
		this.items.delete(id);
		this.elCache.delete(id);
		if (!animate) {
			item.pin.remove();
			item.area?.remove();
			item.ink?.remove();
			return;
		}
		exit(
			item.pin,
			[
				{ scale: 1, opacity: 1 },
				{ scale: 0.6, opacity: 0 }
			],
			{ duration: 140 }
		);
		if (item.area) exit(item.area, [{ opacity: 1 }, { opacity: 0 }], { duration: 140 });
		if (item.ink) exit(item.ink, [{ opacity: 1 }, { opacity: 0 }], { duration: 140 });
	}

	/** Pins come in one after another when the layer opens or the page changes. */
	private stagger() {
		let i = 0;
		for (const item of this.items.values()) {
			motion(
				item.pin,
				[
					{ scale: 0.6, opacity: 0 },
					{ scale: 1, opacity: 1 }
				],
				{
					duration: 220,
					delay: Math.min(i * 20, 160),
					easing: EASE.out,
					fill: 'backwards'
				}
			);
			i += 1;
		}
	}

	/** One ring when a comment turns ready, never a loop. */
	private ping(pin: HTMLElement) {
		if (reduced()) return;
		const c = this.done;
		const base = getComputedStyle(pin).boxShadow;
		motion(
			pin,
			[
				{
					boxShadow: `0 0 0 2px #fff, 0 0 0 2px color-mix(in srgb, ${c} 50%, transparent), ${base}`
				},
				{
					boxShadow: `0 0 0 2px #fff, 0 0 0 14px color-mix(in srgb, ${c} 0%, transparent), ${base}`
				}
			],
			{ duration: 700, easing: EASE.out }
		);
	}

	/** The element of a comment, from a cache that is checked again only when it leaves the page. */
	private elFor(note: Note): Element | null {
		let el = this.elCache.get(note.id);
		if (!el || !el.isConnected) {
			try {
				el = document.querySelector(note.anchor.selector) ?? undefined;
			} catch {
				el = undefined;
			}
			if (el) this.elCache.set(note.id, el);
			else this.elCache.delete(note.id);
		}
		return el ?? null;
	}

	private rectFor(note: Note): Rect | null {
		const el = this.elFor(note);
		if (!el) return null;
		const r = el.getBoundingClientRect();
		if (!r.width && !r.height) return null;
		const fixed = note.anchor.fixed;
		return {
			x: r.left + (fixed ? 0 : scrollX),
			y: r.top + (fixed ? 0 : scrollY),
			w: r.width,
			h: r.height
		};
	}

	/** Where a comment's pin goes, and how far its element has moved since it was made. */
	private place(note: Note) {
		const a = note.anchor;
		const found = this.rectFor(note);
		if (note.kind === 'pin') {
			const r = found ?? a.rect;
			return {
				x: r.x + a.fx * r.w,
				y: r.y + a.fy * r.h,
				fixed: a.fixed,
				dx: 0,
				dy: 0,
				lost: !found
			};
		}
		const dx = found && !a.fixed ? found.x - a.rect.x : 0;
		const dy = found && !a.fixed ? found.y - a.rect.y : 0;
		const box = note.area ?? a.rect;
		return { x: box.x + dx, y: box.y + dy, fixed: false, dx, dy, lost: !found };
	}

	// ---------- outlines ----------

	private elementAt(x: number, y: number): Element | null {
		for (const el of document.elementsFromPoint(x, y)) {
			if (el === this.host || this.host.contains(el)) continue;
			if (el === document.documentElement) return document.body;
			return el;
		}
		return null;
	}

	/** An outline drawn on the page itself, so it scrolls with it and never trails a frame. */
	private frame(box: HTMLElement, el: Element, fixed: boolean) {
		const parent = fixed ? this.fixedLayer : this.doc;
		if (box.parentElement !== parent) parent.append(box);
		const r = el.getBoundingClientRect();
		const d = devicePixelRatio || 1;
		const snap = (v: number) => Math.round(v * d) / d;
		const x = snap(r.left + (fixed ? 0 : scrollX));
		const y = snap(r.top + (fixed ? 0 : scrollY));
		box.style.translate = `${x}px ${y}px`;
		box.style.width = `${snap(r.width)}px`;
		box.style.height = `${snap(r.height)}px`;
	}

	private updateHover(x: number, y: number) {
		const el = this.elementAt(x, y);
		if (!el) return this.hideHover();
		const target = pickTarget(el);
		if (target === document.body) return this.hideHover();
		if (target !== this.hoverTarget) {
			this.hoverTarget = target;
			this.hoverFixed = isFixed(target);
		}
		this.frame(this.hover, target, this.hoverFixed);
		this.hover.classList.add('on');
	}

	private hideHover() {
		this.hover.classList.remove('on');
		this.hoverTarget = null;
	}

	/** The outline stays on what you are writing about, or reading about. */
	private placeSelected() {
		let el: Element | null = null;
		let fixed = false;
		const c = this.composer;
		if (c?.kind === 'pin' && c.target) {
			el = c.target;
			fixed = c.anchor?.fixed ?? false;
		} else if (this.thread) {
			const note = this.find(this.thread.id);
			if (note?.kind === 'pin') {
				el = this.elFor(note);
				fixed = note.anchor.fixed;
			}
		}
		const on = Boolean(el?.isConnected) && el !== document.body && el !== document.documentElement;
		if (on && el) this.frame(this.selected, el, fixed);
		this.selected.classList.toggle('on', on);
	}

	// ---------- cards: hang from a point, scroll with the page ----------

	private mountCard(card: Card, enter: 'pop' | 'keyboard') {
		const narrow = innerWidth < 560;
		card.sheet = narrow;
		card.el.classList.toggle('sheet', narrow);
		const at = card.at();
		const parent = narrow || !at || at.fixed ? this.overlay : this.doc;
		parent.append(card.el);
		if (narrow) this.host.toggleAttribute('data-sheet', true);
		this.measure(card);
		this.applyCard(card);
		card.resize = new ResizeObserver(() => {
			this.measure(card);
			this.applyCard(card);
		});
		card.resize.observe(card.el);

		if (narrow) {
			if (enter === 'keyboard')
				motion(card.el, [{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
			else
				motion(
					card.el,
					[
						{ opacity: 0, translate: '0 24px' },
						{ opacity: 1, translate: '0 0' }
					],
					{
						duration: 300,
						easing: EASE.sheet
					}
				);
			return;
		}
		// the card grows out of its pin
		const o = card.offset;
		card.el.style.transformOrigin = o ? `${-o.dx}px ${-o.dy - card.lift / 2}px` : '0 0';
		motion(
			card.el,
			[
				{ opacity: 0, scale: 0.94 },
				{ opacity: 1, scale: 1 }
			],
			{
				duration: 180,
				easing: EASE.out
			}
		);
	}

	/** Where the card sits relative to its point: to the right, or the left, inside the screen. */
	private measure(card: Card) {
		if (card.sheet) {
			card.offset = null;
			return;
		}
		const at = card.at();
		if (!at) return;
		const vx = at.fixed ? at.x : at.x - scrollX;
		const vy = at.fixed ? at.y : at.y - scrollY;
		const w = card.el.offsetWidth || 304;
		const hgt = card.el.offsetHeight || 120;
		const vv = window.visualViewport;
		const top0 = vv?.offsetTop ?? 0;
		const height = vv?.height ?? innerHeight;
		const right = innerWidth - (this.panel && innerWidth > 640 ? 336 : 0);
		let left = vx + card.gap;
		if (left + w > right - 12) left = vx - card.gapLeft - w;
		// beside the element it is about, when there is room on either side
		const r = card.avoid?.();
		if (r && r.width < innerWidth * 0.6) {
			if (r.right + 12 + w <= right - 12) left = Math.max(left, r.right + 12);
			else if (r.left - 12 - w >= 12) left = Math.min(left, r.left - 12 - w);
		}
		left = clamp(left, 12, Math.max(12, right - w - 12));
		const floor = top0 + height - hgt - 76;
		let top = clamp(vy - card.lift, top0 + 12, Math.max(top0 + 12, floor));
		// never on top of it: if the screen pushed the card over the element, go above (or below)
		if (r && left < r.right && left + w > r.left && top < r.bottom && top + hgt > r.top) {
			const above = r.top - hgt - 12;
			top = above >= top0 + 12 ? above : Math.min(r.bottom + 12, Math.max(top0 + 12, floor));
		}
		card.offset = { dx: left - vx, dy: top - vy };
	}

	private applyCard(card: Card) {
		if (card.sheet) {
			const vv = window.visualViewport;
			const keyboard = vv ? innerHeight - vv.height - vv.offsetTop : 0;
			card.el.style.translate = '';
			card.el.style.bottom =
				keyboard > 40 ? `${keyboard + 8}px` : 'max(8px, env(safe-area-inset-bottom))';
			return;
		}
		const at = card.at();
		if (!at || !card.offset) return;
		const key = `${Math.round(at.x + card.offset.dx)}px ${Math.round(at.y + card.offset.dy)}px`;
		if (card.el.style.translate !== key) card.el.style.translate = key;
	}

	private applyCards() {
		if (this.composer) this.applyCard(this.composer);
		if (this.thread) this.applyCard(this.thread);
	}

	private remeasure() {
		this.pinSize = coarse() ? 28 : 24;
		for (const card of [this.composer, this.thread]) {
			if (!card) continue;
			this.measure(card);
			this.applyCard(card);
		}
		this.placeThumb(true);
		if (this.panel) this.host.style.setProperty('--panel-w', innerWidth > 640 ? '336px' : '0px');
		this.syncSheet();
	}

	/**
	 * On a phone a card and the comments panel are sheets at the bottom: the toolbar hides under
	 * them (it would cover the sheet's foot), and comes back when none is open.
	 */
	private syncSheet(leaving?: Card | null) {
		const cards = [this.composer, this.thread].filter((c) => c && c !== leaving);
		const sheet = cards.some((c) => c?.sheet) || Boolean(this.panel && innerWidth <= 640);
		this.host.toggleAttribute('data-sheet', sheet);
	}

	private closeCard(card: Card, how: 'cancel' | 'post' | 'swap' | 'instant') {
		card.resize?.disconnect();
		const el = card.el;
		if (how === 'instant') el.remove();
		else if (card.sheet) {
			exit(
				el,
				[
					{ opacity: 1, translate: '0 0' },
					{ opacity: 0, translate: '0 16px' }
				],
				{
					duration: 180
				}
			);
		} else if (how === 'post') {
			exit(
				el,
				[
					{ opacity: 1, scale: 1 },
					{ opacity: 0, scale: 0.9 }
				],
				{ duration: 140 }
			);
		} else if (how === 'swap') exit(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 100 });
		else
			exit(
				el,
				[
					{ opacity: 1, scale: 1 },
					{ opacity: 0, scale: 0.97 }
				],
				{ duration: 120 }
			);
		this.syncSheet(card);
	}

	/** On a phone the card is a sheet at the bottom: scroll what it is about up above it. */
	private keepInView(card: Card) {
		if (!card.sheet) return;
		const at = card.at();
		if (!at) return;
		const y = at.fixed ? at.y : at.y - scrollY;
		const sheetTop = card.el.getBoundingClientRect().top;
		if (y > sheetTop - 24) {
			scrollBy({ top: y - sheetTop * 0.45, behavior: reduced() ? 'auto' : 'smooth' });
		}
	}

	private activeEl(): HTMLElement | null {
		const el = this.root.activeElement ?? document.activeElement;
		return el instanceof HTMLElement ? el : null;
	}

	private restoreFocus() {
		const el = this.returnFocus;
		this.returnFocus = null;
		if (el?.isConnected) el.focus({ preventScroll: true });
	}

	// ---------- pointer: mouse and fingers on the catcher ----------

	private onCatcherDown(e: PointerEvent) {
		if (e.pointerType === 'pen') return;
		// no mouse events follow (a tap's mousedown would take the focus away from the new comment);
		// scrolling is left alone, touch-action decides that
		e.preventDefault();
		if (this.prefs.mode === 'draw') {
			this.catcher.setPointerCapture(e.pointerId);
			this.startStroke(e);
			return;
		}
		this.drag = { id: e.pointerId, type: e.pointerType, x0: e.clientX, y0: e.clientY, area: false };
		if (e.pointerType === 'mouse') this.catcher.setPointerCapture(e.pointerId);
	}

	private onCatcherMove(e: PointerEvent) {
		if (e.pointerType === 'pen') return;
		if (this.live && e.pointerId === this.live.id) return this.extendStroke(e);
		const d = this.drag;
		if (d && e.pointerId === d.id) {
			if (d.type === 'mouse' && !d.area && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 6) {
				d.area = true;
				this.hideHover();
			}
			if (d.area) {
				const r = this.dragRect(d, e);
				this.areaLive.style.translate = `${r.x}px ${r.y}px`;
				this.areaLive.style.width = `${r.w}px`;
				this.areaLive.style.height = `${r.h}px`;
				this.areaLive.classList.add('on');
			}
			return;
		}
		if (e.pointerType === 'mouse' && this.prefs.mode === 'comment') {
			this.lastPointer = { x: e.clientX, y: e.clientY };
			if (this.composer) this.hideHover();
			else this.updateHover(e.clientX, e.clientY);
		}
	}

	private onCatcherUp(e: PointerEvent) {
		if (e.pointerType === 'pen') return;
		if (this.live && e.pointerId === this.live.id) {
			this.endStroke(e);
			return;
		}
		const d = this.drag;
		if (!d || d.id !== e.pointerId) return;
		this.drag = null;
		if (d.area) {
			this.areaLive.classList.remove('on');
			const r = this.dragRect(d, e);
			if (r.w < 8 || r.h < 8) return;
			this.closeThread('cancel');
			if (!this.keepDraft()) this.commentOnArea(r);
			return;
		}
		if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 10) return;
		this.tapAt(e.clientX, e.clientY, d.type);
	}

	/**
	 * A click or tap on the page in Comment: closes what is open first (Figma); a draft with words
	 * keeps its place; after a Pencil has been used, a finger no longer pins.
	 */
	private tapAt(x: number, y: number, type: string) {
		if (this.menu) return this.closeMenu();
		if (this.thread) return this.closeThread('cancel');
		if (this.keepDraft()) return;
		if (type === 'touch' && this.penSeen) return this.closeComposer('cancel');
		this.commentAt(x, y);
	}

	private dragRect(d: Drag, e: PointerEvent): Rect {
		return {
			x: Math.min(d.x0, e.clientX),
			y: Math.min(d.y0, e.clientY),
			w: Math.abs(e.clientX - d.x0),
			h: Math.abs(e.clientY - d.y0)
		};
	}

	private cancelGesture() {
		this.drag = null;
		this.areaLive.classList.remove('on');
		const live = this.live;
		if (live) {
			cancelAnimationFrame(live.frame);
			live.path.remove();
			this.live = null;
			this.endDrawingState();
		}
	}

	// ---------- pointer: Apple Pencil (and any pen), in every mode ----------

	/** True for the layer's own controls; the catcher over the page counts as the page. */
	private inLayer(e: Event) {
		const path = e.composedPath();
		return path.includes(this.host) && !path.includes(this.catcher);
	}

	private onPenDown(e: PointerEvent) {
		if (e.pointerType === 'pen') this.penSeen = true;
		const m = this.menu;
		if (m && !e.composedPath().some((n) => n === m.el || n === m.button)) this.closeMenu();
		if (e.pointerType !== 'pen' || !this.prefs.open || this.inLayer(e)) return;
		e.preventDefault();
		e.stopImmediatePropagation();
		this.startStroke(e);
		this.suppressClickUntil = performance.now() + 1000;
	}

	private onPenMove(e: PointerEvent) {
		if (e.pointerType !== 'pen') return;
		if (this.live && e.pointerId === this.live.id) {
			e.preventDefault();
			e.stopImmediatePropagation();
			this.extendStroke(e);
			return;
		}
		// a Pencil that hovers (newer iPads) shows what a tap would pin
		const open = this.prefs.open && this.prefs.mode === 'comment';
		if (open && !e.buttons && !this.inLayer(e) && !this.composer) {
			this.updateHover(e.clientX, e.clientY);
		}
	}

	private onPenUp(e: PointerEvent) {
		if (e.pointerType !== 'pen' || !this.live || e.pointerId !== this.live.id) return;
		e.preventDefault();
		e.stopImmediatePropagation();
		const { x0, y0 } = this.live;
		const tapped = this.endStroke(e) === 'tap';
		this.suppressClickUntil = performance.now() + 500;
		if (!tapped) return;
		if (this.prefs.mode === 'comment') this.tapAt(x0, y0, 'pen');
		else if (this.prefs.mode === 'browse') {
			// a tap on a link must not lose a draft with words in it
			if (this.thread) this.closeThread('cancel');
			else if (!this.keepDraft()) this.clickThrough(x0, y0);
		}
	}

	private onPenCancel(e: PointerEvent) {
		if (this.live && e.pointerId === this.live.id) this.cancelGesture();
	}

	/** Safari scrolls for the Pencil unless its touches are stopped; fingers are left alone. */
	private onStylusTouch(e: TouchEvent) {
		if (!this.prefs.open || this.inLayer(e)) return;
		for (const touch of Array.from(e.changedTouches)) {
			if ((touch as Touch & { touchType?: string }).touchType === 'stylus') {
				this.penSeen = true;
				if (e.cancelable) e.preventDefault();
				return;
			}
		}
	}

	/**
	 * Clicks on the page: the click a pen leaves behind is dropped (it would follow a link under
	 * the end of a line); in Browse, a click away closes a card and still reaches the page.
	 */
	private onClickCapture(e: MouseEvent) {
		if (this.allowClick || this.inLayer(e)) return;
		if (performance.now() < this.suppressClickUntil) {
			e.preventDefault();
			e.stopImmediatePropagation();
			return;
		}
		if (!this.prefs.open || this.prefs.mode !== 'browse') return;
		if (this.menu) this.closeMenu();
		if (this.thread) this.closeThread('cancel');
		const c = this.composer;
		if (c && !c.input.value.trim() && !c.strokes.length) this.closeComposer('cancel');
	}

	private clickThrough(x: number, y: number) {
		const el = this.elementAt(x, y);
		if (!(el instanceof HTMLElement || el instanceof SVGElement)) return;
		this.allowClick = true;
		try {
			if (el instanceof HTMLElement) el.click();
			else el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
		} finally {
			this.allowClick = false;
		}
		if (el.matches('input, textarea, select, [contenteditable]')) (el as HTMLElement).focus();
	}

	// ---------- strokes ----------

	private startStroke(e: PointerEvent) {
		const stroke: Stroke = { color: this.pen, size: STROKE_SIZE, points: [] };
		const pen = e.pointerType === 'pen';
		addPoint(stroke, e.clientX + scrollX, e.clientY + scrollY, pen ? this.penPressure(e) : 0.55);
		const path = s('path', { fill: this.pen, d: outlinePath(stroke, true) });
		this.draftInk.append(path);
		this.live = {
			id: e.pointerId,
			stroke,
			path,
			x0: e.clientX,
			y0: e.clientY,
			t0: performance.now(),
			moved: false,
			pen,
			lx: e.clientX,
			ly: e.clientY,
			lt: e.timeStamp,
			v: 0,
			frame: 0
		};
		// the card steps out of the way while you draw, and the toolbar dims
		this.composer?.el.classList.add('through');
		this.host.toggleAttribute('data-drawing', true);
		this.hideHover();
		this.hidePreview();
	}

	private extendStroke(e: PointerEvent) {
		const live = this.live;
		if (!live) return;
		const events = e.getCoalescedEvents?.() ?? [];
		for (const ev of events.length ? events : [e]) {
			const p = live.pen ? this.penPressure(ev) : this.speedPressure(live, ev);
			addPoint(live.stroke, ev.clientX + scrollX, ev.clientY + scrollY, p);
		}
		if (!live.moved && Math.hypot(e.clientX - live.x0, e.clientY - live.y0) > 4) live.moved = true;
		// one outline per frame, however fast the pen reports
		if (!live.frame) {
			live.frame = requestAnimationFrame(() => {
				live.frame = 0;
				live.path.setAttribute('d', outlinePath(live.stroke, true));
			});
		}
	}

	/** A tap leaves no line; a line joins the comment being written, or starts one. */
	private endStroke(e: PointerEvent): 'tap' | 'stroke' {
		const live = this.live;
		if (!live) return 'tap';
		this.live = null;
		cancelAnimationFrame(live.frame);
		this.endDrawingState();
		if (!live.moved && performance.now() - live.t0 < 350) {
			live.path.remove();
			return 'tap';
		}
		// the line ends where the pen lifted
		const lift = live.pen ? this.penPressure(e) : 0.4;
		addPoint(live.stroke, e.clientX + scrollX, e.clientY + scrollY, lift, true);
		live.path.setAttribute('d', outlinePath(live.stroke));

		if (!this.composer) this.openComposer('drawing', { box: boundsOf([live.stroke]) ?? undefined });
		const c = this.composer;
		if (!c) return 'stroke';
		c.strokes.push(live.stroke);
		c.paths.push(live.path);
		this.updateComposer();
		// the card moves only if the new line went under it
		if (c.kind === 'drawing' && !c.sheet) {
			const b = boundsOf([live.stroke]);
			const r = c.el.getBoundingClientRect();
			const under =
				b &&
				b.x - scrollX < r.right &&
				b.x + b.w - scrollX > r.left &&
				b.y - scrollY < r.bottom &&
				b.y + b.h - scrollY > r.top;
			const all = under ? boundsOf(c.strokes) : null;
			if (all) {
				c.drawingAt = { x: all.x + all.w, y: all.y, fixed: false };
				c.gapLeft = all.w + 16;
				this.measure(c);
				this.applyCard(c);
			}
		}
		return 'stroke';
	}

	private endDrawingState() {
		this.composer?.el.classList.remove('through');
		this.host.removeAttribute('data-drawing');
	}

	private undoStroke() {
		const c = this.composer;
		if (!c || !c.strokes.length) return;
		c.strokes.pop();
		const path = c.paths.pop();
		if (path) exit(path, [{ opacity: 1 }, { opacity: 0 }], { duration: 100 });
		if (c.kind === 'drawing' && !c.strokes.length && !c.input.value.trim()) {
			this.closeComposer('cancel');
		} else this.updateComposer();
	}

	/** Light touches draw thinner: pressure on a softened curve. */
	private penPressure(e: PointerEvent) {
		return e.pressure > 0 ? e.pressure ** 0.6 : 0.5;
	}

	/** A mouse or a finger has no pressure: fast lines thin out, as a pen does. */
	private speedPressure(live: Live, e: PointerEvent) {
		const dt = Math.max(1, e.timeStamp - live.lt);
		const speed = Math.hypot(e.clientX - live.lx, e.clientY - live.ly) / dt;
		live.v = live.v * 0.6 + speed * 0.4;
		live.lx = e.clientX;
		live.ly = e.clientY;
		live.lt = e.timeStamp;
		return clamp(0.62 - live.v * 0.12, 0.25, 0.62);
	}

	// ---------- writing a comment ----------

	private commentAt(x: number, y: number) {
		const target = pickTarget(this.elementAt(x, y) ?? document.body);
		const anchor = anchorAt(target, x, y, this.opts.locate);
		const point = anchor.fixed
			? { x, y, fixed: true }
			: { x: x + scrollX, y: y + scrollY, fixed: false };
		this.openComposer('pin', { anchor, target, point });
	}

	private commentOnArea(r: Rect) {
		const cx = r.x + r.w / 2;
		const cy = r.y + r.h / 2;
		const target = pickTarget(this.elementAt(cx, cy) ?? document.body);
		// the area is named by what it covers, not by the block under its middle
		const anchor = {
			...this.pageAnchor(target, cx, cy),
			kind: 'Area',
			text: textInside(r, this.host)
		};
		const area = { x: r.x + scrollX, y: r.y + scrollY, w: r.w, h: r.h };
		this.openComposer('area', { anchor, target, area });
	}

	/** Areas and drawings move with the page, so their anchor is in page px even on a fixed element. */
	private pageAnchor(target: Element, cx: number, cy: number): Anchor {
		const anchor = { ...anchorAt(target, cx, cy, this.opts.locate), fixed: false };
		const r = target.getBoundingClientRect();
		anchor.rect = { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
		return anchor;
	}

	/** A draft with words or lines keeps its place: it gets the focus back, with a short glow. */
	private keepDraft() {
		const c = this.composer;
		if (!c || (!c.input.value.trim() && !c.strokes.length)) return false;
		c.el.classList.add('flash');
		window.setTimeout(() => c.el.classList.remove('flash'), 600);
		c.input.focus({ preventScroll: true });
		return true;
	}

	private openComposer(
		kind: NoteKind,
		init: { anchor?: Anchor; target?: Element; point?: Point; area?: Rect; box?: Rect }
	) {
		this.closeMenu();
		this.closeThread('swap');
		this.closeComposer('swap');
		this.finishCoach(false);
		this.returnFocus = this.activeEl();

		const input = h('textarea', {
			rows: 1,
			placeholder: kind === 'drawing' ? 'Add a comment (optional)' : 'Add a comment',
			'aria-label': 'Comment'
		});
		const undo = h(
			'button',
			{ type: 'button', class: 'icon-btn', 'aria-label': 'Undo' },
			icon('undo')
		);
		const send = h(
			'button',
			{ type: 'button', class: 'send', 'aria-label': 'Post', disabled: true },
			icon('send')
		);
		const error = h('div', { class: 'error', role: 'alert', hidden: true });
		// the way out on a touch screen, where there is no Esc: it asks first when there are words
		const close = this.iconButton('close', 'Discard', () => this.dismissComposer(), 'Esc');
		close.classList.add('corner');
		const el = h(
			'div',
			{
				class: 'card composer',
				role: 'dialog',
				'aria-modal': 'false',
				'aria-label': 'New comment'
			},
			close,
			input,
			error,
			h('div', { class: 'foot' }, undo, h('span', { class: 'grow' }), send)
		);
		this.tip(undo, 'Undo', '⌘Z');
		this.tip(send, 'Post', '↵');

		// the draft on the page: an empty pin where you clicked, or the box you dragged
		let draft: HTMLElement | null = null;
		const size = this.pinSize;
		if (kind === 'pin' && init.point) {
			draft = h('div', { class: 'pin draft', 'aria-hidden': 'true' });
			draft.style.translate = `${init.point.x}px ${init.point.y - size}px`;
			(init.point.fixed ? this.fixedLayer : this.doc).append(draft);
			motion(
				draft,
				[
					{ scale: 0.3, opacity: 0 },
					{ scale: 1, opacity: 1 }
				],
				{
					duration: 240,
					easing: EASE.pop
				}
			);
		} else if (kind === 'area' && init.area) {
			draft = h('div', { class: 'area' });
			draft.style.translate = `${init.area.x}px ${init.area.y}px`;
			draft.style.width = `${init.area.w}px`;
			draft.style.height = `${init.area.h}px`;
			this.doc.insertBefore(draft, this.ink.nextSibling);
			// the box "sets": its fill settles from the drag's to the mark's
			motion(
				draft,
				[{ backgroundColor: `color-mix(in srgb, ${this.accent} 12%, transparent)` }, {}],
				{ duration: 160 }
			);
		}

		const box = init.box;
		const c: Composer = {
			el,
			at: () => null,
			gap: kind === 'pin' ? size + 8 : 12,
			gapLeft: kind === 'pin' ? 8 : (init.area?.w ?? box?.w ?? 0) + 12,
			lift: kind === 'pin' ? size : 0,
			offset: null,
			sheet: false,
			resize: null,
			confirm: null,
			input,
			kind,
			anchor: init.anchor ?? null,
			target: init.target ?? null,
			point: init.point ?? null,
			area: init.area ?? null,
			drawingAt: box ? { x: box.x + box.w, y: box.y, fixed: false } : null,
			strokes: [],
			paths: [],
			send,
			undo,
			error,
			draft,
			busy: false
		};
		c.avoid = () =>
			c.kind === 'pin' && c.target?.isConnected ? c.target.getBoundingClientRect() : null;
		c.at = () => {
			if (c.kind === 'pin') return c.point;
			if (c.area) return { x: c.area.x + c.area.w, y: c.area.y, fixed: false };
			return c.drawingAt;
		};

		send.addEventListener('click', () => void this.post());
		undo.addEventListener('click', () => this.undoStroke());
		input.addEventListener('input', () => {
			this.autosize(input);
			error.hidden = true;
			this.dropConfirm(c);
			this.updateComposer();
		});
		input.addEventListener('keydown', (e) => {
			if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
				e.preventDefault();
				void this.post();
			}
		});

		this.composer = c;
		this.mountCard(c, kind === 'pin' ? 'keyboard' : 'pop');
		this.updateComposer();
		this.keepInView(c);
		this.placeSelected();
		this.hideHover();
		// at once, inside the tap: iPadOS opens the keyboard only for focus given during the gesture.
		// A drawing keeps the keyboard down, so the page stays in view while you draw.
		if (kind !== 'drawing') input.focus({ preventScroll: true });
	}

	private updateComposer() {
		const c = this.composer;
		if (!c) return;
		c.undo.hidden = !c.strokes.length;
		c.send.disabled = c.busy || (!c.input.value.trim() && !c.strokes.length);
		c.send.classList.toggle('busy', c.busy);
		c.send.setAttribute('aria-label', c.busy ? 'Posting' : 'Post');
	}

	private closeComposer(how: 'cancel' | 'post' | 'swap' | 'instant') {
		const c = this.composer;
		if (!c) return;
		this.composer = null;
		this.closeCard(c, how);
		if (c.draft) {
			if (how === 'post' || how === 'instant') c.draft.remove();
			else {
				exit(
					c.draft,
					[
						{ opacity: 1, scale: 1 },
						{ opacity: 0, scale: 0.6 }
					],
					{ duration: 120 }
				);
			}
		}
		// posted ink is handed to the new comment in the same frame; cancelled ink fades
		for (const path of c.paths) {
			if (how === 'post' || how === 'instant') path.remove();
			else exit(path, [{ opacity: 1 }, { opacity: 0 }], { duration: 120 });
		}
		this.placeSelected();
		if (how === 'cancel') this.restoreFocus();
	}

	private async post() {
		const c = this.composer;
		if (!c || c.busy) return;
		const text = c.input.value.trim();
		if (!text && !c.strokes.length) return;

		let anchor = c.anchor;
		let area = c.area;
		if (c.kind === 'drawing' || !anchor) {
			const b = boundsOf(c.strokes);
			if (!b) return;
			area = b;
			const cx = clamp(b.x + b.w / 2 - scrollX, 0, innerWidth - 1);
			const cy = clamp(b.y + b.h / 2 - scrollY, 0, innerHeight - 1);
			anchor = this.pageAnchor(pickTarget(this.elementAt(cx, cy) ?? document.body), cx, cy);
		}
		const now = new Date().toISOString();
		const note: NewNote = {
			kind: c.kind,
			author: this.name,
			page: { path: location.pathname, title: document.title },
			viewport: {
				width: innerWidth,
				height: innerHeight,
				scrollX: Math.round(scrollX),
				scrollY: Math.round(scrollY),
				dpr: devicePixelRatio
			},
			device: deviceName(),
			anchor,
			...(area ? { area } : {}),
			...(c.strokes.length ? { strokes: c.strokes } : {}),
			thread: text ? [{ author: this.name, text, at: now }] : []
		};

		c.busy = true;
		this.updateComposer();
		try {
			const saved = await this.store.create(note);
			this.notes.push(saved);
			this.signature = '';
			this.justPosted = saved.id;
			this.justPostedHadDraft = Boolean(c.draft);
			this.closeComposer('post');
			this.render();
			this.renderPanel();
		} catch {
			c.busy = false;
			c.error.textContent = `Couldn’t post. ${this.startHint}`;
			c.error.hidden = false;
			this.updateComposer();
		}
	}

	/** The composer's ×: the same as Esc, asking first when there are words or lines. */
	private dismissComposer() {
		const c = this.composer;
		if (!c) return;
		if (c.input.value.trim() || c.strokes.length) {
			this.askDiscard(c, 'comment', () => this.closeComposer('cancel'));
		} else this.closeComposer('cancel');
	}

	/** Esc on a card with words in it asks first; a second Esc, or Discard, lets it go. */
	private askDiscard(card: Card, what: string, discard: () => void) {
		if (card.confirm) return discard();
		const keep = h('button', { type: 'button', class: 'btn' }, 'Keep');
		const drop = h('button', { type: 'button', class: 'btn danger' }, 'Discard');
		const row = h(
			'div',
			{ class: 'confirm', role: 'alertdialog', 'aria-label': `Discard ${what}?` },
			h('span', { class: 'grow' }, `Discard ${what}?`),
			keep,
			drop
		);
		keep.addEventListener('click', () => {
			this.dropConfirm(card);
			card.input.focus({ preventScroll: true });
		});
		drop.addEventListener('click', discard);
		card.el.append(row);
		card.confirm = row;
		motion(row, [{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
		// the safe answer has the focus, so Enter never throws text away
		keep.focus({ preventScroll: true });
	}

	private dropConfirm(card: Card) {
		card.confirm?.remove();
		card.confirm = null;
	}

	// ---------- reading a comment ----------

	private openThread(id: string) {
		const note = this.find(id);
		if (!note || this.keepDraft()) return;
		this.closeMenu();
		this.closeComposer('swap');
		this.closeThread('swap');
		this.returnFocus = this.items.get(id)?.pin ?? this.activeEl();

		const head = h('div', { class: 'head' });
		const msgs = h('div', { class: 'msgs' });
		const ready = h('div', { class: 'ready-bar', hidden: true });
		const input = h('textarea', { rows: 1, placeholder: 'Reply', 'aria-label': 'Reply' });
		const send = h(
			'button',
			{ type: 'button', class: 'send', 'aria-label': 'Send reply', disabled: true },
			icon('send')
		);
		this.tip(send, 'Send', '↵');
		const el = h(
			'div',
			{
				class: 'card thread',
				role: 'dialog',
				'aria-modal': 'false',
				'aria-label': `Comment ${note.number}`
			},
			head,
			msgs,
			ready,
			h('div', { class: 'reply' }, input, send)
		);
		const size = this.pinSize;
		// a pin's card hangs from the pin; an area's or a drawing's waits beside the box, not on it
		const box = note.kind !== 'pin' ? note.area : undefined;
		const t: Thread = {
			el,
			at: () => {
				const n = this.find(id);
				if (!n) return null;
				const p = this.place(n);
				if (box) return { x: p.x + box.w, y: p.y, fixed: p.fixed };
				return { x: p.x, y: p.y, fixed: p.fixed };
			},
			gap: box ? 12 : size + 10,
			gapLeft: box ? box.w + 12 : 10,
			lift: box ? 0 : size,
			offset: null,
			sheet: false,
			resize: null,
			confirm: null,
			input,
			id,
			updatedAt: '',
			count: 0,
			status: note.status,
			head,
			msgs,
			ready,
			send
		};
		input.addEventListener('input', () => {
			this.autosize(input);
			this.dropConfirm(t);
			send.disabled = !input.value.trim();
		});
		input.addEventListener('keydown', (e) => {
			if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
				e.preventDefault();
				void this.reply();
			}
		});
		send.addEventListener('click', () => void this.reply());

		if (!box) {
			t.avoid = () => {
				const n = this.find(id);
				const el = n && this.elFor(n);
				return el && el !== document.body ? el.getBoundingClientRect() : null;
			};
		}
		this.thread = t;
		this.fillThread(note);
		this.mountCard(t, 'pop');
		this.layout();
		this.renderPanel();
		if (!coarse() && !t.sheet) input.focus({ preventScroll: true });
	}

	/** The thread's content. New messages are added, so a poll never redraws what you read. */
	private fillThread(note: Note) {
		const t = this.thread;
		if (!t) return;
		const first = !t.updatedAt;

		// the header is rebuilt only when the status changes, so a reply arriving keeps the focus
		// on its buttons and an open menu keeps its button
		if (first || t.status !== note.status) {
			// a ready comment has its Resolve button in the ready bar, so the header does not repeat it
			const action =
				note.status === 'done'
					? null
					: note.status === 'closed'
						? this.iconButton('reopen', 'Reopen', () => void this.setStatus(note, 'open'))
						: this.iconButton('check', 'Resolve', () => void this.setStatus(note, 'closed'));
			const more = this.iconButton('more', 'More', () => this.openMenu(more, note));
			more.setAttribute('aria-haspopup', 'menu');
			more.setAttribute('aria-expanded', 'false');
			// the subject: what the comment is about, the kind quiet and the text after it
			const subject =
				note.kind === 'drawing'
					? h('span', { class: 'card-title' }, 'Drawing')
					: h(
							'span',
							{ class: 'card-title', title: note.anchor.text },
							h('span', { class: 'kind' }, note.anchor.kind),
							note.anchor.text
						);
			t.head.replaceChildren(
				h('span', { class: `num ${note.status}` }, String(note.number)),
				subject,
				// open is the default and the ready bar says ready: only resolved needs a word
				...(note.status === 'closed' ? [h('span', { class: 'chip closed' }, STATUS.closed)] : []),
				...(action ? [action] : []),
				more,
				this.iconButton('close', 'Close', () => this.closeThread('cancel'), 'Esc')
			);
		}

		if (first) {
			t.msgs.replaceChildren();
			if (!note.thread.length) {
				t.msgs.append(
					this.message(note, { author: note.author, text: '', at: note.createdAt }, true)
				);
			}
			note.thread.forEach((m, i) => t.msgs.append(this.message(note, m, i === 0)));
		} else {
			for (const m of note.thread.slice(t.count)) {
				const el = this.message(note, m, false);
				t.msgs.append(el);
				motion(
					el,
					[
						{ opacity: 0, translate: '0 4px' },
						{ opacity: 1, translate: '0 0' }
					],
					{
						duration: 180,
						easing: EASE.out
					}
				);
			}
		}
		t.count = note.thread.length;
		t.msgs.scrollTop = t.msgs.scrollHeight;

		const by = [...note.thread].reverse().find((m) => m.author !== note.author);
		if (note.status === 'done') {
			const resolve = h('button', { type: 'button', class: 'btn primary' }, 'Resolve');
			resolve.addEventListener('click', () => void this.setStatus(note, 'closed'));
			t.ready.replaceChildren(
				icon('check'),
				h('span', {}, `Ready for review${by ? ` · ${ago(by.at)}` : ''}`),
				resolve
			);
			if (t.ready.hidden && !first) {
				t.ready.hidden = false;
				motion(
					t.ready,
					[
						{ opacity: 0, translate: '0 4px' },
						{ opacity: 1, translate: '0 0' }
					],
					{
						duration: 200,
						easing: EASE.out
					}
				);
			}
			t.ready.hidden = false;
		} else t.ready.hidden = true;

		t.input.placeholder = note.status === 'done' ? 'Not right? Say what to change' : 'Reply';
		t.status = note.status;
		t.updatedAt = note.updatedAt;
	}

	private message(note: Note, m: { author: string; text: string; at: string }, withInk: boolean) {
		const other = m.author !== note.author;
		const el = h(
			'div',
			{ class: `msg${other ? ' other' : ''}` },
			h(
				'span',
				{ class: 'avatar', 'aria-hidden': 'true' },
				(m.author.trim()[0] ?? '?').toUpperCase()
			),
			h('div', { class: 'msg-head' }, h('span', { class: 'msg-author' }, m.author), ago(m.at)),
			m.text ? h('div', { class: 'msg-text' }, m.text) : null
		);
		if (withInk && note.strokes?.length) {
			const thumb = this.inkThumb(note);
			if (thumb) {
				thumb.classList.add('msg-ink');
				el.append(thumb);
			}
		}
		return el;
	}

	private iconButton(name: IconName, label: string, onClick: () => void, key?: string) {
		const button = h(
			'button',
			{ type: 'button', class: 'icon-btn', 'aria-label': label },
			icon(name)
		);
		button.addEventListener('click', onClick);
		this.tip(button, label, key);
		return button;
	}

	private closeThread(how: 'cancel' | 'swap' | 'instant') {
		const t = this.thread;
		if (!t) return;
		this.thread = null;
		this.closeMenu();
		this.closeCard(t, how);
		this.layout();
		this.renderPanel();
		if (how === 'cancel') this.restoreFocus();
	}

	private async reply() {
		const t = this.thread;
		const note = t && this.find(t.id);
		if (!t || !note) return;
		const text = t.input.value.trim();
		if (!text) return;
		t.send.disabled = true;
		t.send.classList.add('busy');
		try {
			const saved = await this.store.update(note.id, {
				message: { author: this.name, text },
				...(note.status !== 'open' ? { status: 'open' as const } : {})
			});
			t.input.value = '';
			this.autosize(t.input);
			this.replace(saved);
			if (this.thread === t) this.fillThread(saved);
		} catch {
			t.send.disabled = false;
			this.toast(`Couldn’t send. ${this.startHint}`, true);
		} finally {
			t.send.classList.remove('busy');
		}
	}

	private async setStatus(note: Note, status: NoteStatus) {
		try {
			const saved = await this.store.update(note.id, { status });
			this.replace(saved);
			if (status === 'closed') {
				this.closeThread('cancel');
				this.removeItem(saved.id, true);
				this.toast('Resolved');
			} else {
				if (this.thread?.id === saved.id) this.fillThread(saved);
				this.toast('Reopened');
			}
			this.render();
		} catch {
			this.toast(`Couldn’t update. ${this.startHint}`, true);
		}
	}

	private async remove(note: Note) {
		try {
			await this.store.remove(note.id);
			this.notes = this.notes.filter((n) => n.id !== note.id);
			this.signature = '';
			this.closeThread('cancel');
			this.removeItem(note.id, true);
			this.render();
			this.renderPanel();
			this.toast('Deleted');
		} catch {
			this.toast(`Couldn’t delete. ${this.startHint}`, true);
		}
	}

	private replace(note: Note) {
		this.notes = this.notes.map((n) => (n.id === note.id ? note : n));
		this.signature = '';
		this.renderPanel();
		this.render();
	}

	/** Scrolls to a comment and opens it; on another page, goes there first. */
	focus(id: string) {
		const note = this.find(id);
		if (!note) return;
		if (note.page.path !== location.pathname) {
			location.assign(`${note.page.path}?${this.param}&note=${note.id}`);
			return;
		}
		if (!this.prefs.open) this.setOpen(true);
		if (innerWidth <= 640) this.closePanel(false);
		const at = this.place(note);
		const y = at.fixed ? at.y : at.y - scrollY;
		const inView = at.fixed || (y > 80 && y < innerHeight - 160);
		if (!inView) {
			scrollTo({
				top: Math.max(0, at.y - innerHeight * 0.35),
				behavior: reduced() ? 'auto' : 'smooth'
			});
		}
		window.setTimeout(() => this.openThread(id), inView ? 0 : 380);
	}

	// ---------- the more menu ----------

	private openMenu(button: HTMLElement, note: Note) {
		if (this.menu) {
			this.closeMenu();
			return;
		}
		const date = new Date(note.createdAt).toLocaleString(undefined, {
			day: 'numeric',
			month: 'short',
			hour: '2-digit',
			minute: '2-digit'
		});
		const label = h('span', {}, 'Delete comment');
		const del = h(
			'button',
			{ type: 'button', class: 'menu-item danger', role: 'menuitem' },
			icon('trash'),
			label
		);
		let armed = 0;
		del.addEventListener('click', () => {
			if (armed) {
				clearTimeout(armed);
				this.closeMenu();
				void this.remove(note);
				return;
			}
			del.classList.add('armed');
			label.textContent = 'Click again to delete';
			armed = window.setTimeout(() => {
				armed = 0;
				del.classList.remove('armed');
				label.textContent = 'Delete comment';
			}, 3000);
		});
		const el = h(
			'div',
			{ class: 'menu', role: 'menu', 'aria-label': 'More' },
			h(
				'div',
				{ class: 'menu-meta' },
				`${note.author} on ${note.device} · ${note.viewport.width} px · ${date}`
			),
			del
		);
		this.overlay.append(el);
		const r = button.getBoundingClientRect();
		const left = clamp(r.right - el.offsetWidth, 8, innerWidth - el.offsetWidth - 8);
		const below = r.bottom + el.offsetHeight + 8 <= innerHeight;
		const top = below ? r.bottom + 4 : r.top - el.offsetHeight - 4;
		el.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
		el.style.transformOrigin = below ? 'top right' : 'bottom right';
		motion(
			el,
			[
				{ opacity: 0, scale: 0.96 },
				{ opacity: 1, scale: 1 }
			],
			{
				duration: 140,
				easing: EASE.out
			}
		);
		button.setAttribute('aria-expanded', 'true');
		this.menu = { el, button };
		del.focus({ preventScroll: true });
	}

	private closeMenu() {
		const m = this.menu;
		if (!m) return;
		this.menu = null;
		m.button.setAttribute('aria-expanded', 'false');
		exit(m.el, [{ opacity: 1 }, { opacity: 0 }], { duration: 100 });
	}

	// ---------- the comments panel ----------

	private togglePanel() {
		if (this.panel) this.closePanel(true);
		else this.openPanel();
	}

	private openPanel(animate = true) {
		if (this.panel) return;
		const list = h('div', { class: 'list' });
		const toggle = h('button', {
			type: 'button',
			class: 'switch',
			role: 'switch',
			'aria-checked': String(this.prefs.resolved),
			'aria-label': 'Show resolved'
		});
		toggle.addEventListener('click', () => {
			this.prefs.resolved = !this.prefs.resolved;
			this.savePrefs();
			toggle.setAttribute('aria-checked', String(this.prefs.resolved));
			this.renderPanel();
		});
		const el = h(
			'section',
			{ class: 'panel', role: 'dialog', 'aria-modal': 'false', 'aria-label': 'Comments' },
			h(
				'div',
				{ class: 'panel-head' },
				h('h2', {}, 'Comments'),
				this.iconButton('close', 'Close', () => this.closePanel(true), 'N')
			),
			list,
			h('div', { class: 'panel-foot' }, h('span', {}, 'Show resolved'), toggle)
		);
		this.overlay.append(el);
		this.panel = { el, list, toggle };
		this.prefs.panel = true;
		this.savePrefs();
		this.host.style.setProperty('--panel-w', innerWidth > 640 ? '336px' : '0px');
		if (animate) {
			const phone = innerWidth <= 640;
			motion(
				el,
				phone
					? [
							{ opacity: 0, translate: '0 calc(100% + 16px)' },
							{ opacity: 1, translate: '0 0' }
						]
					: [
							{ opacity: 0, translate: '16px 0' },
							{ opacity: 1, translate: '0 0' }
						],
				{ duration: phone ? 300 : 220, easing: phone ? EASE.sheet : EASE.out }
			);
		}
		this.renderPanel();
		this.render();
		this.remeasure();
	}

	private closePanel(save: boolean) {
		const p = this.panel;
		if (!p) return;
		this.panel = null;
		this.hot = null;
		if (save) {
			this.prefs.panel = false;
			this.savePrefs();
		}
		this.host.style.setProperty('--panel-w', '0px');
		const phone = innerWidth <= 640;
		exit(
			p.el,
			phone
				? [
						{ opacity: 1, translate: '0 0' },
						{ opacity: 0, translate: '0 calc(100% + 16px)' }
					]
				: [
						{ opacity: 1, translate: '0 0' },
						{ opacity: 0, translate: '10px 0' }
					],
			{ duration: phone ? 220 : 160, easing: phone ? EASE.sheet : EASE.in }
		);
		this.render();
		this.remeasure();
	}

	private renderPanel() {
		const p = this.panel;
		if (!p) return;
		const scroll = p.list.scrollTop;
		const order: Record<NoteStatus, number> = { done: 0, open: 1, closed: 2 };
		const notes = this.notes
			.filter((n) => n.status !== 'closed' || this.prefs.resolved)
			.sort((a, b) => order[a.status] - order[b.status] || a.number - b.number);
		if (!notes.length) {
			const all = this.notes.length;
			const hint = coarse()
				? 'Tap anything to comment, or draw with Apple Pencil.'
				: 'Click anything to comment, or press D to draw.';
			p.list.replaceChildren(
				h(
					'div',
					{ class: 'empty' },
					h('span', { class: 'tile' }, icon('comment')),
					h('strong', {}, all ? 'All resolved' : 'No comments yet'),
					h('p', {}, all ? 'Turn on Show resolved to see them.' : hint)
				)
			);
			return;
		}
		const pages = new Map<string, Note[]>();
		for (const n of notes) pages.set(n.page.path, [...(pages.get(n.page.path) ?? []), n]);
		const paths = [...pages.keys()].sort((a, b) => {
			if (a === location.pathname) return -1;
			if (b === location.pathname) return 1;
			return a.localeCompare(b);
		});
		const rows: Node[] = [];
		for (const path of paths) {
			const group = pages.get(path) ?? [];
			const title =
				path === location.pathname ? 'This page' : pageName(group[0]?.page.title ?? '', path);
			rows.push(h('div', { class: 'group' }, title));
			for (const n of group) rows.push(this.row(n));
		}
		p.list.replaceChildren(...rows);
		p.list.scrollTop = scroll;
	}

	private row(note: Note): HTMLElement {
		const first = note.thread[0];
		const end = last(note.thread);
		const replies = Math.max(0, note.thread.length - 1);
		const count = replies ? ` · ${replies} ${replies === 1 ? 'reply' : 'replies'}` : '';
		let meta = `${note.author} · ${ago(note.createdAt)}${count}`;
		let metaClass = 'row-meta';
		if (note.status === 'done') {
			meta = `Ready for review · ${ago(end?.at ?? note.updatedAt)}`;
			metaClass = 'row-meta is-ready';
		} else if (end && end.author !== note.author) meta = `${end.author} replied · ${ago(end.at)}`;
		const row = h(
			'button',
			{ type: 'button', class: 'row', 'aria-current': String(this.thread?.id === note.id) },
			h('span', { class: `num ${note.status}` }, String(note.number)),
			h(
				'span',
				{},
				h('span', { class: `row-text${first?.text ? '' : ' quiet'}` }, first?.text || 'Drawing'),
				h('span', { class: metaClass }, meta)
			),
			this.inkThumb(note) ?? h('span')
		);
		row.addEventListener('click', () => this.focus(note.id));
		row.addEventListener('pointerenter', () => {
			this.hot = note.id;
		});
		row.addEventListener('pointerleave', () => {
			if (this.hot === note.id) this.hot = null;
		});
		return row;
	}

	private inkThumb(note: Note): HTMLElement | null {
		if (!note.strokes?.length) return null;
		const b = boundsOf(note.strokes);
		if (!b) return null;
		const svg = s('svg', { viewBox: `${b.x} ${b.y} ${Math.max(b.w, 1)} ${Math.max(b.h, 1)}` });
		for (const stroke of note.strokes) {
			svg.append(s('path', { d: outlinePath(stroke), fill: stroke.color }));
		}
		const el = h('span', { class: 'thumb' });
		el.append(svg);
		return el;
	}

	// ---------- tooltips and the pin preview ----------

	/** One shared tooltip: after 500ms, then at once while you move along the toolbar. */
	private tip(el: HTMLElement, label: string, key?: string) {
		el.addEventListener('pointerenter', (e) => {
			if (e.pointerType !== 'mouse') return;
			clearTimeout(this.tipTimer);
			const warm = performance.now() < this.tipWarmUntil || this.tipEl.classList.contains('on');
			this.tipTimer = window.setTimeout(() => this.showTip(el, label, key), warm ? 0 : 500);
		});
		el.addEventListener('pointerleave', () => this.hideTip(true));
		el.addEventListener('pointerdown', () => this.hideTip(false));
	}

	private showTip(el: HTMLElement, label: string, key?: string) {
		if (!el.isConnected) return;
		this.tipEl.replaceChildren(label, key ? h('kbd', {}, key) : '');
		const r = el.getBoundingClientRect();
		const w = this.tipEl.offsetWidth;
		let top = r.top - 24 - 8;
		if (top < 8) top = r.bottom + 8;
		const left = clamp(r.left + r.width / 2 - w / 2, 8, innerWidth - w - 8);
		this.tipEl.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
		this.tipEl.classList.add('on');
	}

	private hideTip(warm: boolean) {
		clearTimeout(this.tipTimer);
		if (!this.tipEl.classList.contains('on')) return;
		this.tipEl.classList.remove('on');
		if (warm) this.tipWarmUntil = performance.now() + 300;
	}

	/** Hovering a pin shows who said what, as Figma's comment preview does. */
	private showPreview(id: string, pin: HTMLElement) {
		const note = this.find(id);
		if (!note || !pin.isConnected || this.thread?.id === id) return;
		const first = note.thread[0];
		const replies = Math.max(0, note.thread.length - 1);
		const author = first?.author ?? note.author;
		let more = replies ? `${replies} ${replies === 1 ? 'reply' : 'replies'}` : '';
		if (note.status === 'done') more = 'Ready for review';
		this.previewEl.replaceChildren(
			h('span', { class: 'avatar' }, (author.trim()[0] ?? '?').toUpperCase()),
			h(
				'div',
				{ class: 'msg-head' },
				h('span', { class: 'msg-author' }, author),
				ago(first?.at ?? note.createdAt)
			),
			h('div', { class: 'msg-text' }, first?.text || 'Drawing'),
			...(more ? [h('div', { class: 'more' }, more)] : [])
		);
		const r = pin.getBoundingClientRect();
		const w = this.previewEl.offsetWidth;
		const hgt = this.previewEl.offsetHeight;
		let left = r.right + 8;
		if (left + w > innerWidth - 8) left = r.left - w - 8;
		// above the toolbar, as the cards are
		const top = clamp(r.top, 8, innerHeight - hgt - (this.prefs.open ? 72 : 8));
		this.previewEl.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
		this.previewEl.classList.add('on');
	}

	private hidePreview() {
		clearTimeout(this.previewTimer);
		this.previewEl.classList.remove('on');
	}

	// ---------- the first time ----------

	/** The first-run card, once, when the layer is open with a tool that marks the page. In
	 *  Browse a click goes to the page, so the card waits for Comment or Draw. */
	private maybeCoach() {
		if (this.prefs.open && !this.prefs.coached && this.prefs.mode !== 'browse') this.showCoach();
	}

	private showCoach() {
		if (this.coach) return;
		const touch = coarse();
		const name = h('input', {
			type: 'text',
			placeholder: 'Your name',
			autocomplete: 'name',
			'aria-label': 'Your name',
			value: this.prefs.name || this.opts.author || ''
		});
		const start = h('button', { type: 'button', class: 'btn primary' }, 'Start');
		const item = (name: IconName, text: string) =>
			h('li', {}, h('span', { class: 'tile' }, icon(name)), h('span', {}, text));
		const el = h(
			'div',
			{
				class: 'card coach',
				role: 'dialog',
				'aria-modal': 'false',
				'aria-label': 'Comment on this page'
			},
			h('h2', {}, 'Comment on this page'),
			h(
				'ul',
				{},
				item(
					'comment',
					touch ? 'Tap anything to leave a comment.' : 'Click anything to leave a comment.'
				),
				item(
					'pencil',
					touch
						? 'Draw with Apple Pencil, anytime.'
						: 'Press D to draw, or use Apple Pencil on iPad.'
				)
			),
			h('label', { class: 'field' }, 'Your name', name),
			h('div', { class: 'foot' }, start)
		);
		start.addEventListener('click', () => this.finishCoach(true));
		name.addEventListener('keydown', (e) => {
			if (e.key === 'Enter') this.finishCoach(true);
		});
		el.style.transformOrigin = '50% 100%';
		this.coach = el;
		this.overlay.append(el);
		motion(
			el,
			[
				{ opacity: 0, scale: 0.97, translate: '-50% 8px' },
				{ opacity: 1, scale: 1, translate: '-50% 0' }
			],
			{ duration: 220, delay: 80, easing: EASE.out, fill: 'backwards' }
		);
	}

	private finishCoach(save: boolean) {
		const el = this.coach;
		if (!el) return;
		this.coach = null;
		if (save) {
			const input = el.querySelector('input');
			this.prefs.name = input?.value.trim() ?? '';
			this.prefs.coached = true;
			this.savePrefs();
		}
		exit(
			el,
			[
				{ opacity: 1, translate: '-50% 0' },
				{ opacity: 0, translate: '-50% 6px' }
			],
			{
				duration: 140
			}
		);
	}

	// ---------- keys ----------

	private onKey(e: KeyboardEvent) {
		if (!this.prefs.open) return;
		const origin = e.composedPath()[0];
		const typing =
			origin instanceof HTMLElement &&
			(origin.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(origin.tagName));
		const stop = () => {
			e.preventDefault();
			e.stopImmediatePropagation();
		};
		if (e.key === 'Escape') {
			if (this.escape()) stop();
			return;
		}
		const mod = e.metaKey || e.ctrlKey;
		if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey && this.composer?.strokes.length) {
			if (!typing || !this.composer.input.value) {
				stop();
				this.undoStroke();
			}
			return;
		}
		if (typing || mod || e.altKey) return;
		const modes: Record<string, Mode> = { v: 'browse', c: 'comment', d: 'draw' };
		const mode = modes[e.key.toLowerCase()];
		if (mode) {
			stop();
			this.setMode(mode);
		} else if (e.key.toLowerCase() === 'n') {
			stop();
			this.togglePanel();
		}
	}

	/** One step back: the gesture, the menu, the card (asking first if it has words), the list, Browse. */
	private escape(): boolean {
		if (this.drag || this.live) {
			this.cancelGesture();
			return true;
		}
		if (this.menu) {
			this.closeMenu();
			return true;
		}
		const c = this.composer;
		if (c) {
			if (c.input.value.trim() || c.strokes.length) {
				this.askDiscard(c, 'comment', () => this.closeComposer('cancel'));
			} else this.closeComposer('cancel');
			return true;
		}
		const t = this.thread;
		if (t) {
			if (t.input.value.trim()) {
				this.askDiscard(t, 'reply', () => {
					t.input.value = '';
					this.closeThread('cancel');
				});
			} else this.closeThread('cancel');
			return true;
		}
		if (this.coach) {
			this.finishCoach(true);
			return true;
		}
		if (this.panel) {
			this.closePanel(true);
			return true;
		}
		if (this.prefs.mode !== 'browse') {
			this.setMode('browse');
			return true;
		}
		return false;
	}

	/** Arrow keys move along the toolbar (one tab stop for the whole bar). */
	private rove(e: KeyboardEvent) {
		const tools = Array.from(this.bar.querySelectorAll<HTMLButtonElement>('.tool'));
		const i = tools.indexOf(this.root.activeElement as HTMLButtonElement);
		if (i < 0) return;
		const n = tools.length;
		const next: Record<string, number> = {
			ArrowRight: (i + 1) % n,
			ArrowLeft: (i - 1 + n) % n,
			Home: 0,
			End: n - 1
		};
		const j = next[e.key];
		if (j === undefined) return;
		e.preventDefault();
		for (const t of tools) t.tabIndex = -1;
		const to = tools[j];
		if (to) {
			to.tabIndex = 0;
			to.focus();
		}
	}

	// ---------- small things ----------

	private autosize(input: HTMLTextAreaElement) {
		input.style.height = 'auto';
		input.style.height = `${Math.min(input.scrollHeight, 220)}px`;
	}

	/** One toast at a time, above the toolbar; a new one replaces the text in place. */
	private toast(text: string, error = false) {
		const el = this.toastEl;
		el.textContent = text;
		el.classList.toggle('error', error);
		if (el.hidden || el.dataset.leaving) {
			reveal(
				el,
				[
					{ opacity: 0, translate: '0 6px' },
					{ opacity: 1, translate: '0 0' }
				],
				{
					duration: 180
				}
			);
		} else motion(el, [{ opacity: 0.4 }, { opacity: 1 }], { duration: 120 });
		clearTimeout(this.toastTimer);
		this.toastTimer = window.setTimeout(
			() =>
				conceal(
					el,
					[
						{ opacity: 1, translate: '0 0' },
						{ opacity: 0, translate: '0 3px' }
					],
					{
						duration: 140
					}
				),
			// an error says what to start, so it stays long enough to read
			error ? 6000 : 2600
		);
	}
}
