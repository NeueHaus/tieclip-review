/**
 * The layer from a script tag, for a page without a bundler. The review server and the Vite plugin
 * serve this file at /__review/client/auto.js:
 *
 *   <script type="module" src="/__review/client/auto.js"></script>
 *   <script type="module" src="/__review/client/auto.js?author=Ann&accent=%230a7cff"></script>
 *
 * author, param, poll, mode, api and launcher=false set the options of the same name; any other key is
 * a theme key (accent, onAccent, done, font …). When the app already mounted the layer with
 * mountReview, this does nothing.
 */
import { mountReview } from './index.js';
import { httpStore } from './http-store.js';
import type { ReviewOptions, ReviewTheme } from './types.js';

const query = new URL(import.meta.url).searchParams;
const options: ReviewOptions = {};
const theme: Partial<ReviewTheme> = {};
for (const [key, value] of query) {
	if (key === 'author') options.author = value;
	else if (key === 'param') options.param = value;
	else if (key === 'mode') options.mode = value as ReviewOptions['mode'];
	else if (key === 'poll') options.poll = Number(value);
	else if (key === 'launcher') options.launcher = value !== 'false';
	else if (key === 'api') options.store = httpStore(value);
	else theme[key as keyof ReviewTheme] = value;
}
if (Object.keys(theme).length) options.theme = theme;

// one layer per page: when the app mounts its own (with its theme), that one stays
if (!(window as Window & { __tieclipReview?: unknown }).__tieclipReview) mountReview(options);
