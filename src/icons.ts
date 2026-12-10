/**
 * The icon set: a 20 × 20 grid with a 16 × 16 live area, a 1.5 stroke, round caps and joins, in
 * currentColor. Straight edges sit on .25 and .75, so a 1.5 stroke fills whole device pixels at
 * 2x. The comment icon, the pin and the comment cursor share one teardrop shape.
 */
const svg = (body: string, box = 20, fill = false) =>
	`<svg viewBox="0 0 ${box} ${box}" width="${box}" height="${box}" ${
		fill
			? 'fill="currentColor"'
			: 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"'
	} aria-hidden="true">${body}</svg>`;

export const ICONS = {
	browse: svg('<path d="M4.25 4.25 15.9 8.9l-5.15 1.85L8.9 15.9Z"/>'),
	comment: svg('<path d="M3.75 16.25V10a6.25 6.25 0 1 1 6.25 6.25Z"/>'),
	draw: svg(
		'<path d="M3.75 16.25 4.5 12.5l8.25-8.25a2.12 2.12 0 0 1 3 3L7.5 15.5Z"/><path d="m11.25 5.75 3 3"/>'
	),
	panel: svg(
		'<rect x="2.75" y="3.75" width="14.5" height="12.5" rx="2.5"/><path d="M12.25 3.75v12.5"/>'
	),
	close: svg('<path d="m5.75 5.75 8.5 8.5m0-8.5-8.5 8.5"/>'),
	undo: svg('<path d="M7.25 4.75 3.75 8.25l3.5 3.5"/><path d="M3.75 8.25h8.5a4 4 0 0 1 0 8h-3"/>'),
	check: svg('<path d="m4.75 10.25 3.5 3.5 7-7.5"/>'),
	reopen: svg('<path d="M15.75 10a5.75 5.75 0 1 1-1.68-4.07"/><path d="M15.75 4.25v3.5h-3.5"/>'),
	more: svg(
		'<circle cx="5" cy="10" r="1.25"/><circle cx="10" cy="10" r="1.25"/><circle cx="15" cy="10" r="1.25"/>',
		20,
		true
	),
	trash: svg(
		'<path d="M3.75 5.75h12.5"/><path d="M7.75 5.75V4.5a1 1 0 0 1 1-1h2.5a1 1 0 0 1 1 1v1.25"/><path d="m5.25 5.75.7 9.55a1.5 1.5 0 0 0 1.5 1.4h5.1a1.5 1.5 0 0 0 1.5-1.4l.7-9.55"/><path d="M8.25 9v4.5m3.5-4.5v4.5"/>'
	),
	send: svg('<path d="M8 12.25v-8.5M4.25 7.5 8 3.75l3.75 3.75"/>', 16),
	pencil: svg(
		'<path d="M3 13l.6-3 6.6-6.6a1.7 1.7 0 0 1 2.4 2.4L6 12.4Z"/><path d="m9 4.6 2.4 2.4"/>',
		16
	)
} as const;

export type IconName = keyof typeof ICONS;

const url = (markup: string) => `url("data:image/svg+xml,${encodeURIComponent(markup)}")`;

/** A cursor drawn twice, at 1x and 2x, so it is sharp on a retina screen. */
function cursor(draw: (size: number) => string, hotX: number, hotY: number, fallback: string) {
	const one = url(draw(1));
	const two = url(draw(2));
	return `-webkit-image-set(${one} 1x, ${two} 2x) ${hotX} ${hotY}, ${one} ${hotX} ${hotY}, ${fallback}`;
}

/** The comment cursor: the pin itself, in the accent, pointing from its sharp corner. */
export function commentCursor(accent: string) {
	return cursor(
		(k) =>
			`<svg xmlns="http://www.w3.org/2000/svg" width="${24 * k}" height="${24 * k}" viewBox="0 0 24 24"><path d="M2.5 21.5V12a9.5 9.5 0 1 1 9.5 9.5Z" fill="none" stroke="#000" stroke-opacity=".22" stroke-width="3"/><path d="M2.5 21.5V12a9.5 9.5 0 1 1 9.5 9.5Z" fill="${accent}" stroke="#fff" stroke-width="1.5"/><path d="M12 8.5v7M8.5 12h7" stroke="#fff" stroke-width="1.75" stroke-linecap="round"/></svg>`,
		2,
		22,
		'default'
	);
}

/** The pen cursor: a ring with an accent nib in the middle, where the line starts. */
export function penCursor(accent: string) {
	return cursor(
		(k) =>
			`<svg xmlns="http://www.w3.org/2000/svg" width="${20 * k}" height="${20 * k}" viewBox="0 0 20 20"><circle cx="10" cy="10" r="5" fill="none" stroke="#fff" stroke-width="3"/><circle cx="10" cy="10" r="5" fill="none" stroke="#18181b" stroke-width="1"/><circle cx="10" cy="10" r="1.75" fill="${accent}" stroke="#fff" stroke-width="1"/></svg>`,
		10,
		10,
		'crosshair'
	);
}
