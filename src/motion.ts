/**
 * Motion: a few curves, enter and exit helpers, and reduced motion in one place.
 *
 * Enters ease out; exits are shorter (about 70%), ease in and travel half as far. Nothing waits
 * for an exit: the leaving element goes inert at once and the next one comes in over it. Things
 * that follow the page (pins, outlines, cards on their pin) and live ink never animate.
 */
export const EASE = {
	out: 'cubic-bezier(0.16, 1, 0.3, 1)',
	in: 'cubic-bezier(0.5, 0, 0.75, 0)',
	move: 'cubic-bezier(0.25, 1, 0.5, 1)',
	sheet: 'cubic-bezier(0.32, 0.72, 0, 1)',
	pop: 'cubic-bezier(0.34, 1.4, 0.64, 1)'
} as const;

export const reduced = () =>
	typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const MOVES = new Set([
	'scale',
	'translate',
	'transform',
	'rotate',
	'width',
	'height',
	'borderRadius',
	'clipPath'
]);

/** element.animate, but with reduced motion it keeps only the fades, at 120ms or less. */
export function motion(
	el: Element,
	frames: Keyframe[],
	options: KeyframeAnimationOptions
): Animation {
	if (!reduced()) return el.animate(frames, options);
	const still = frames.map(
		(f) => Object.fromEntries(Object.entries(f).filter(([k]) => !MOVES.has(k))) as Keyframe
	);
	const duration = Math.min(Number(options.duration ?? 0), 120);
	return el.animate(still, { ...options, duration, delay: 0 });
}

const leaving = new WeakSet<Element>();

/** Plays an exit and removes the element after it; it stops taking input at once. */
export function exit(
	el: HTMLElement | SVGElement,
	frames: Keyframe[],
	options: KeyframeAnimationOptions
) {
	if (leaving.has(el) || !el.isConnected) return;
	leaving.add(el);
	if (el instanceof HTMLElement) el.inert = true;
	el.style.pointerEvents = 'none';
	const a = motion(el, frames, { easing: EASE.in, fill: 'forwards', ...options });
	a.finished.then(
		() => el.remove(),
		() => el.remove()
	);
}

/** Shows an element that stays in the DOM (the toolbar, the launcher), from where it is now. */
export function reveal(el: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
	el.getAnimations().forEach((a) => a.cancel());
	delete el.dataset.leaving;
	el.hidden = false;
	motion(el, frames, { easing: EASE.out, ...options });
}

/** Hides an element that stays in the DOM, once its exit has played. */
export function conceal(el: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
	if (el.hidden || el.dataset.leaving) return;
	el.dataset.leaving = '1';
	const a = motion(el, frames, { easing: EASE.in, fill: 'forwards', ...options });
	a.finished.then(
		() => {
			if (!el.dataset.leaving) return;
			el.hidden = true;
			delete el.dataset.leaving;
			a.cancel();
		},
		() => {}
	);
}
