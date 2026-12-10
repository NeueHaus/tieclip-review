/**
 * @tieclip/review: leave notes and drawings on a live page; an agent reads them as files.
 *
 *   import { mountReview } from '@tieclip/review';
 *   const review = mountReview({ author: 'Ann' });
 *   // later: review.destroy()
 *
 * It uses the browser as it loads, so import it in the browser only (onMount, useEffect …).
 */
import { ReviewLayer } from './layer.js';
import type { ReviewMode, ReviewOptions } from './types.js';

export interface Review {
	/** The tool in use: browse, comment or draw. */
	readonly mode: ReviewMode;
	/** True while the layer is open (the toolbar shows), false when only the launcher shows. */
	readonly isOpen: boolean;
	/** Opens the layer, with a tool if one is given (browse, comment, draw). */
	open(mode?: ReviewMode): void;
	close(): void;
	/** Opens a comment by its id, and scrolls to it. */
	show(id: string): void;
	/** Closes the open comment. */
	hide(): void;
	/** Reads the store now, for a custom store that changed (instead of waiting for the poll). */
	reload(): Promise<void>;
	/** Call after a client-side navigation if the framework does not change location.pathname. */
	refresh(): void;
	destroy(): void;
}

/** The layer on this page. A second mount replaces the first, so a page never shows two. */
const ACTIVE = '__tieclipReview';
type Host = Window & { [ACTIVE]?: Review };

export function mountReview(options: ReviewOptions = {}): Review {
	const w = window as Host;
	w[ACTIVE]?.destroy();
	const layer = new ReviewLayer(options);
	const review: Review = {
		get mode() {
			return layer.mode;
		},
		get isOpen() {
			return layer.isOpen;
		},
		open: (mode?: ReviewMode) => {
			if (mode) layer.setMode(mode);
			layer.setOpen(true);
		},
		close: () => layer.setOpen(false),
		show: (id: string) => layer.focus(id),
		hide: () => layer.closeComment(),
		reload: () => layer.load(),
		refresh: () => layer.refresh(),
		destroy: () => {
			layer.destroy();
			if (w[ACTIVE] === review) delete w[ACTIVE];
		}
	};
	w[ACTIVE] = review;
	return review;
}

export { httpStore } from './http-store.js';
export type * from './types.js';
