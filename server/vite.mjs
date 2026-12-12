/**
 * The listener inside the Vite dev server: /__review/api saves and reads the notes as files in
 * `dir` (relative to the Vite root), and /__review/client serves the browser client. In a plain
 * Vite app (one with an index.html) the plugin also adds the layer to the page. Only `vite dev`
 * has any of it; a build has nothing of it.
 *
 *   import { review } from '@tieclip/review/vite';
 *   plugins: [review()]
 *
 * With `agent: 'claude' | 'codex' | 'gemini'` the dev server also starts that agent on each new
 * comment (agent.mjs).
 */
import { resolve } from 'node:path';
import { isLocalHost, startAgent } from './agent.mjs';
import { createHandler } from './api.mjs';
import { announce } from './listener.mjs';
import { createStore } from './store.mjs';

/** @param {import('./vite.d.mts').ReviewPluginOptions} [options] */
export function review(options = {}) {
	const base = options.base ?? '/__review/api';
	const inject = options.inject ?? true;
	return {
		name: 'tieclip-review',
		apply: 'serve',
		/** @param {any} server Vite's dev server */
		configureServer(server) {
			const dir = resolve(server.config.root, options.dir ?? 'feedback');
			const store = createStore(dir);
			const handle = createHandler(store, {
				base,
				log: (message) => server.config.logger.error(message)
			});
			server.middlewares.use(async (req, res, next) => {
				if (!(await handle(req, res))) next();
			});
			const update = announce(dir, { kind: 'vite' });
			if (options.agent) {
				const log = (message) => server.config.logger.info(`[review] ${message}`);
				if (isLocalHost(server.config.server?.host) || options.agentOnLan) {
					const stop = startAgent(dir, options.agent, { cwd: process.cwd(), log });
					// a restart (a config change) makes a new server: the old runner stops with the old one
					server.httpServer?.once('close', stop);
				} else {
					log(
						"The agent does not start: the dev server lets other devices write comments, and a comment becomes the agent's prompt. Set agentOnLan: true to start it anyway."
					);
				}
			}
			server.httpServer?.once('listening', () => {
				const url = server.resolvedUrls?.local?.[0];
				if (url) update({ url });
			});
		},
		/** Adds the client to index.html (apps with their own HTML, such as SvelteKit, skip this). */
		transformIndexHtml() {
			if (!inject) return [];
			const query = new URLSearchParams(inject === true ? {} : clientQuery(inject, base));
			const search = query.toString();
			const src = `/__review/client/auto.js${search ? `?${search}` : ''}`;
			return [{ tag: 'script', attrs: { type: 'module', src }, injectTo: 'body' }];
		}
	};
}

/** The options of the script tag: author, param, poll, launcher, and the theme keys. */
function clientQuery(inject, base) {
	const { theme = {}, ...rest } = inject;
	const query = { ...rest, ...theme };
	if (base !== '/__review/api') query.api = base;
	return Object.fromEntries(Object.entries(query).map(([k, v]) => [k, String(v)]));
}
