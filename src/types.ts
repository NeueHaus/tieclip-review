/**
 * The shape of a note. The client writes it, the store saves it as one JSON file, and an agent
 * reads it. Every position is in page pixels (from the top left of the document, not the screen),
 * unless the anchor says it is fixed to the screen.
 */

/** open: waiting for a change. done: the change is made, the reviewer should look. closed: checked. */
export type NoteStatus = 'open' | 'done' | 'closed';

/** pin: a point on an element. area: a box dragged over the page. drawing: strokes only. */
export type NoteKind = 'pin' | 'area' | 'drawing';

export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** One pen line. Each point is [x, y, pressure 0–1], in page pixels. */
export interface Stroke {
	color: string;
	size: number;
	points: number[][];
}

/** The element a note is about, and enough to find it again after the layout moves. */
export interface Anchor {
	/** A CSS selector that matched only this element when the note was made. */
	selector: string;
	/** What it is, for people: "Button", "Heading", "Image". */
	kind: string;
	/** Its text, cut to 120 characters. */
	text: string;
	/** The source file and line, when the framework says (Svelte in dev, or data-source). */
	source: string | null;
	/** Where it was. Page pixels, or screen pixels when fixed is true. */
	rect: Rect;
	/** True when the element is fixed to the screen (a nav bar), so the pin stays on screen too. */
	fixed: boolean;
	/** Where in the element the pin is, as a share of its width and height. */
	fx: number;
	fy: number;
}

export interface Message {
	author: string;
	text: string;
	at: string;
}

export interface Note {
	id: string;
	/** 1, 2, 3 … across the project: what people call it ("#7"). */
	number: number;
	status: NoteStatus;
	kind: NoteKind;
	createdAt: string;
	updatedAt: string;
	author: string;
	page: { path: string; title: string };
	viewport: { width: number; height: number; scrollX: number; scrollY: number; dpr: number };
	/** "iPad", "Mac", "iPhone" … */
	device: string;
	anchor: Anchor;
	/** The box of an area, or around a drawing. Page pixels. */
	area?: Rect;
	strokes?: Stroke[];
	/** The first message is the note itself; replies follow. */
	thread: Message[];
}

export type NewNote = Omit<Note, 'id' | 'number' | 'status' | 'createdAt' | 'updatedAt'>;

export interface NotePatch {
	status?: NoteStatus;
	/** A reply. The store adds the time. */
	message?: { author: string; text: string };
}

/** Where notes live. The default talks to the Vite plugin; another project can bring its own. */
export interface ReviewStore {
	list(): Promise<Note[]>;
	create(note: NewNote): Promise<Note>;
	update(id: string, patch: NotePatch): Promise<Note>;
	remove(id: string): Promise<void>;
}

/**
 * The tool's look. Usually only the marks (accent, onAccent, done): the chrome's neutral defaults
 * read the same in every project. Pass resolved values, not var(), so the page's own changes never
 * reach the tool.
 */
export interface ReviewTheme {
	/** Pins, outlines, areas and ink. */
	accent: string;
	/** Text on the accent: the numbers in pins. Pick it for contrast (black on a light accent). */
	onAccent: string;
	/** Comments that are ready for review. */
	done: string;
	/** The tool's font. Default: the system UI font. */
	font: string;
	/** Pen lines. Default: the accent. */
	pen: string;
	/** The hover outline, and the outline of the open comment's element. */
	outline: string;
	outlineSelected: string;
	outlineWidth: string;
	/**
	 * The chrome. The defaults are the tool's own neutral look, the same in every project, so a
	 * mark is never mistaken for the page; a host may still dress it in its brand.
	 */
	surface: string;
	surfaceSunken: string;
	hover: string;
	pressed: string;
	text: string;
	textSecondary: string;
	textTertiary: string;
	tool: string;
	border: string;
	borderStrong: string;
	inverse: string;
	inverseHover: string;
	radiusXs: string;
	radiusSm: string;
	radiusMd: string;
	radiusLg: string;
	/** Sheets on a phone, and the toolbar on a touch screen. */
	radiusXl: string;
	/** The tools on a touch screen. */
	radiusTouch: string;
	/** The launcher, the send button and the count badges: round by default. */
	radiusRound: string;
	shadowFloat: string;
	/** The toolbar and the launcher: fill, a 1px inner border, shadow, corners open and closed. */
	barSurface: string;
	barBorder: string;
	barShadow: string;
	barRadius: string;
	barRadiusClosed: string;
	shadowCard: string;
}

/** browse: the page works as usual and pins open on a click. comment: a click pins. draw: the pen. */
export type ReviewMode = 'browse' | 'comment' | 'draw';

export interface ReviewOptions {
	/** Where notes are kept. Default: the Vite plugin at /__review/api. */
	store?: ReviewStore;
	/** Show the small "Review" button while the layer is closed. Default true. */
	launcher?: boolean;
	/** The name on notes until the reviewer types their own. Default "You". */
	author?: string;
	/** Finds the source file of an element, for frameworks the layer does not know. */
	locate?: (el: Element) => string | null;
	/** Colours of the marks. Pass resolved values, so the page's own changes cannot reach the tool. */
	theme?: Partial<ReviewTheme>;
	/** How often to look for replies, in ms. Default 3000. */
	poll?: number;
	/** The search parameter that opens the layer. Default "review". */
	param?: string;
	/** Where the layer keeps the reviewer's name and settings (localStorage). Default "tieclip-review". */
	storageKey?: string;
	/** The tool the layer starts with. Default: the reviewer's last one, Comment at first. */
	mode?: ReviewMode;
}
