/**
 * Which element a note is about, how to name it for people, and how to find it again.
 */
import type { Anchor, Rect } from './types.js';

/** Elements too small to be "the thing": a note on a letter is about its line. */
const INLINE = new Set([
	'SPAN',
	'EM',
	'STRONG',
	'B',
	'I',
	'U',
	'S',
	'SMALL',
	'SUP',
	'SUB',
	'MARK',
	'ABBR',
	'CODE',
	'TIME',
	'BR',
	'WBR'
]);
const INTERACTIVE =
	'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [role="tab"]';

const KINDS: Record<string, string> = {
	A: 'Link',
	BUTTON: 'Button',
	H1: 'Heading',
	H2: 'Heading',
	H3: 'Heading',
	H4: 'Heading',
	H5: 'Heading',
	H6: 'Heading',
	P: 'Text',
	BLOCKQUOTE: 'Quote',
	IMG: 'Image',
	PICTURE: 'Image',
	VIDEO: 'Video',
	SVG: 'Graphic',
	CANVAS: 'Graphic',
	INPUT: 'Field',
	TEXTAREA: 'Field',
	SELECT: 'Menu',
	LI: 'List item',
	UL: 'List',
	OL: 'List',
	NAV: 'Navigation',
	HEADER: 'Header',
	FOOTER: 'Footer',
	SECTION: 'Section',
	ARTICLE: 'Article',
	ASIDE: 'Aside',
	FIGURE: 'Figure',
	FIGCAPTION: 'Caption',
	TABLE: 'Table',
	TR: 'Table row',
	TD: 'Table cell',
	TH: 'Table cell',
	LABEL: 'Label',
	FORM: 'Form',
	MAIN: 'Page',
	BODY: 'Page'
};

/** State classes change while you look; a selector with them breaks. */
const UNSTABLE = /^(is-|has-|svelte-|s-|js-|active|open|hover|focus|selected|current)/;

/**
 * The element a person means when they point here: the link or button around it, the whole
 * graphic rather than one of its shapes, the line of text rather than one letter.
 */
export function pickTarget(el: Element): Element {
	let node: Element = el;
	const svg = node.closest('svg');
	if (svg) node = outermostSvg(svg);
	const interactive = node.closest(INTERACTIVE);
	if (interactive) return interactive;
	while (
		INLINE.has(node.tagName.toUpperCase()) &&
		node.parentElement &&
		node.parentElement !== document.body
	) {
		node = node.parentElement;
	}
	return node;
}

function outermostSvg(svg: Element): Element {
	let top = svg;
	for (let n = svg.parentElement; n; n = n.parentElement) {
		if (n.tagName.toUpperCase() === 'SVG') top = n;
	}
	return top;
}

export function describe(el: Element): { kind: string; text: string } {
	const role = el.getAttribute('role');
	const tag = el.tagName.toUpperCase();
	let kind = KINDS[tag] ?? 'Block';
	if (role === 'button') kind = 'Button';
	if (role === 'link') kind = 'Link';
	const visible = el instanceof HTMLElement ? el.innerText : (el.textContent ?? '');
	let text = (visible || '').replace(/\s+/g, ' ').trim();
	if (!text) {
		text =
			el.getAttribute('aria-label') ?? el.getAttribute('alt') ?? el.getAttribute('title') ?? '';
	}
	return { kind, text: text.slice(0, 120) };
}

/** "Button · Book a call", short enough for a chip. */
export function labelOf(kind: string, text: string, max = 34): string {
	if (!text) return kind;
	return `${kind} · ${text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text}`;
}

const unique = (selector: string) => {
	try {
		return document.querySelectorAll(selector).length === 1;
	} catch {
		return false;
	}
};

/** The shortest chain of tags, steady classes and positions that finds only this element. */
export function selectorFor(el: Element): string {
	if (el.id && unique(`#${CSS.escape(el.id)}`)) return `#${CSS.escape(el.id)}`;
	const parts: string[] = [];
	let node: Element | null = el;
	while (node && node !== document.body && node !== document.documentElement) {
		if (node.id && unique(`#${CSS.escape(node.id)}`)) {
			parts.unshift(`#${CSS.escape(node.id)}`);
			break;
		}
		let part = node.tagName.toLowerCase();
		const classes = Array.from(node.classList)
			.filter((c) => !UNSTABLE.test(c) && !/[:[\]/]/.test(c))
			.slice(0, 2);
		part += classes.map((c) => `.${CSS.escape(c)}`).join('');
		const parent: Element | null = node.parentElement;
		if (parent) {
			const tag = node.tagName;
			const same = Array.from(parent.children).filter((c) => c.tagName === tag);
			if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`;
		}
		parts.unshift(part);
		if (unique(parts.join(' > '))) return parts.join(' > ');
		node = parent;
	}
	const chain = parts.join(' > ');
	return node === document.body ? `body > ${chain}` : chain;
}

interface SvelteMeta {
	loc?: { file: string; line: number; column: number };
}

/** The file and line that made the element: a hook first, then data-source, then Svelte in dev. */
export function sourceOf(el: Element, locate?: (el: Element) => string | null): string | null {
	for (let n: Element | null = el; n; n = n.parentElement) {
		// a file found on a parent made the wrapper, not the element: say so
		const around = n === el ? '' : ' (a wrapper around it)';
		const found = locate?.(n);
		if (found) return found + around;
		const attr = n.getAttribute('data-source');
		if (attr) return attr + around;
		const meta = (n as Element & { __svelte_meta?: SvelteMeta }).__svelte_meta;
		if (meta?.loc) return `${meta.loc.file}:${meta.loc.line}${around}`;
	}
	return null;
}

export function isFixed(el: Element): boolean {
	for (let n: Element | null = el; n && n !== document.documentElement; n = n.parentElement) {
		if (getComputedStyle(n).position === 'fixed') return true;
	}
	return false;
}

/** The element's box: screen pixels when fixed, page pixels otherwise. */
export function boxOf(el: Element, fixed: boolean): Rect {
	const r = el.getBoundingClientRect();
	const x = fixed ? r.left : r.left + scrollX;
	const y = fixed ? r.top : r.top + scrollY;
	return { x: round(x), y: round(y), w: round(r.width), h: round(r.height) };
}

/** An anchor for a point on an element. x and y are screen pixels, as pointer events give them. */
export function anchorAt(
	target: Element,
	clientX: number,
	clientY: number,
	locate?: (el: Element) => string | null
): Anchor {
	const fixed = isFixed(target);
	const rect = boxOf(target, fixed);
	const r = target.getBoundingClientRect();
	const { kind, text } = describe(target);
	return {
		selector: selectorFor(target),
		kind,
		text,
		source: sourceOf(target, locate),
		rect,
		fixed,
		fx: r.width ? clamp01((clientX - r.left) / r.width) : 0.5,
		fy: r.height ? clamp01((clientY - r.top) / r.height) : 0.5
	};
}

/** Where the anchor's element is now, or null when the page no longer has it. */
export function locateAnchor(anchor: Anchor): { el: Element; rect: Rect; fixed: boolean } | null {
	let el: Element | null = null;
	try {
		el = document.querySelector(anchor.selector);
	} catch {
		el = null;
	}
	if (!el) return null;
	const r = el.getBoundingClientRect();
	if (!r.width && !r.height) return null;
	return { el, rect: boxOf(el, anchor.fixed), fixed: anchor.fixed };
}

const round = (v: number) => Math.round(v * 10) / 10;
const clamp01 = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;

/**
 * The text an area covers, for its label: the lines of text whose middle is inside the box,
 * top to bottom, joined with " / ". The box is in screen px.
 */
export function textInside(box: Rect, skip: Element): string {
	const lines: { y: number; text: string }[] = [];
	for (const el of Array.from(document.body.querySelectorAll('*'))) {
		if (el === skip || skip.contains(el) || el.children.length) continue;
		const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
		if (!text) continue;
		const r = el.getBoundingClientRect();
		const cx = r.left + r.width / 2;
		const cy = r.top + r.height / 2;
		if (cx < box.x || cx > box.x + box.w || cy < box.y || cy > box.y + box.h) continue;
		lines.push({ y: r.top, text });
	}
	lines.sort((a, b) => a.y - b.y);
	return lines
		.map((l) => l.text)
		.join(' / ')
		.slice(0, 120);
}
