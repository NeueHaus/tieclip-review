/**
 * `review serve`: the listener without Vite. A small Node server with no dependencies. It answers
 * the same /__review/api as the Vite plugin, writes the same files, and serves the browser client
 * at /__review/client. Three ways to put it in front of a page:
 *
 *   review serve                         the API only; the app's dev server forwards /__review to it
 *   review serve --root ./public         also serves a static folder, with the layer in each page
 *   review serve --proxy localhost:3000  forwards everything else to the app, with the layer added
 *                                        (http or https: a staging or a live site works too)
 *
 * With --agent claude|codex|gemini it also starts that agent on each new comment (agent.mjs).
 * With --root it reloads the open pages when a file in the folder changes, as a dev server does,
 * so the reviewer sees the agent's change next to its reply.
 */
import { createReadStream, watch } from 'node:fs';
import { stat } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { AGENTS, isLocalHost, startAgent } from './agent.mjs';
import { createHandler } from './api.mjs';
import { announce } from './listener.mjs';
import { createStore } from './store.mjs';

const RELOAD = '/__review/reload';
/**
 * Reloads the page when the server says a file changed. A comment the reviewer is typing in the
 * layer holds the reload back until the field is empty or loses focus.
 */
const RELOAD_TAG = `<script>(() => {
	const reload = () => {
		const field = document.querySelector('tieclip-review')?.shadowRoot?.activeElement;
		if (field && 'value' in field && field.value) return setTimeout(reload, 1000);
		location.reload();
	};
	new EventSource('${RELOAD}').onmessage = reload;
})();</script>`;

const TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.gif': 'image/gif',
	'.webp': 'image/webp',
	'.avif': 'image/avif',
	'.ico': 'image/x-icon',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2',
	'.txt': 'text/plain; charset=utf-8',
	'.mp4': 'video/mp4',
	'.webm': 'video/webm'
};

/**
 * @param {{ dir?: string, port?: number, host?: string, root?: string, proxy?: string, inject?: boolean, agent?: string, agentOnLan?: boolean }} [options]
 * @returns {Promise<{ url: string, close(): Promise<void> }>}
 */
export async function serve(options = {}) {
	const dir = resolve(options.dir ?? 'feedback');
	const host = options.host ?? '127.0.0.1';
	const inject = options.inject ?? true;
	const root = options.root ? resolve(options.root) : null;
	const target = options.proxy
		? new URL(/^https?:/.test(options.proxy) ? options.proxy : `http://${options.proxy}`)
		: null;
	const handle = createHandler(createStore(dir));
	const tag = '<script type="module" src="/__review/client/auto.js"></script>';
	if (options.agent && !AGENTS[options.agent])
		throw new Error(`--agent takes claude, codex or gemini, not "${options.agent}".`);

	/** The open pages, each waiting for a reload (server-sent events). */
	const pages = new Set();
	const server = http.createServer(async (req, res) => {
		if (await handle(req, res)) return;
		if (target) return forward(req, res, target, inject ? tag : null);
		if (root && req.url === RELOAD) {
			res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
			res.write(': open\n\n');
			pages.add(res);
			req.once('close', () => pages.delete(res));
			return;
		}
		if (root) return serveStatic(req, res, root, inject ? tag + RELOAD_TAG : null);
		res.statusCode = 404;
		res.setHeader('content-type', 'text/plain; charset=utf-8');
		res.end(
			'The review server answers /__review only. Use --root <folder> or --proxy <url> to serve pages too.\n'
		);
	});
	if (target) server.on('upgrade', (req, socket, head) => tunnel(req, socket, head, target));

	await new Promise((ok, fail) => {
		server.once('error', fail);
		server.listen(options.port ?? 4400, host, ok);
	});
	const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
	const url = `http://${host.includes(':') ? `[${host}]` : host}:${port}`;
	announce(dir, { kind: 'serve', url });

	// a change in the folder (not in the comments' folder) reloads the open pages
	let reloadTimer;
	const files = root
		? watch(root, { recursive: true }, (_event, name) => {
				if (name && resolve(root, String(name)).startsWith(dir)) return;
				clearTimeout(reloadTimer);
				reloadTimer = setTimeout(() => {
					for (const page of pages) page.write('data: reload\n\n');
				}, 150);
			})
		: null;

	let stopAgent = () => {};
	if (options.agent && (isLocalHost(host) || options.agentOnLan)) {
		stopAgent = startAgent(dir, options.agent);
	} else if (options.agent) {
		console.log(
			`[review] The agent does not start: ${host} lets other devices write comments, and a comment becomes the agent's prompt. Add --agent-lan to start it anyway.`
		);
	}
	return {
		url,
		close: () => {
			stopAgent();
			files?.close();
			for (const page of pages) page.end();
			return new Promise((ok) => server.close(() => ok()));
		}
	};
}

/** A file from the static folder; HTML gets the layer before </body>. */
async function serveStatic(req, res, root, tag) {
	const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
	let path = normalize(join(root, pathname));
	if (path !== root && !path.startsWith(root + sep)) return end(res, 403);
	try {
		let info = await stat(path);
		if (info.isDirectory()) {
			path = join(path, 'index.html');
			info = await stat(path);
		}
		const type = TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
		res.setHeader('content-type', type);
		res.setHeader('cache-control', 'no-cache');
		if (tag && type.startsWith('text/html')) {
			const chunks = [];
			for await (const chunk of createReadStream(path)) chunks.push(chunk);
			return res.end(withTag(Buffer.concat(chunks).toString('utf8'), tag));
		}
		res.setHeader('content-length', info.size);
		createReadStream(path).pipe(res);
	} catch {
		// a page without .html in its address
		if (!extname(path) && !pathname.endsWith('/')) {
			req.url = `${pathname}.html`;
			try {
				await stat(join(root, req.url));
				return serveStatic(req, res, root, tag);
			} catch {
				/* not that either */
			}
		}
		end(res, 404);
	}
}

/** Forwards a request to the app; HTML answers get the layer before </body>. */
function forward(req, res, target, tag) {
	const headers = { ...req.headers, host: target.host };
	if (tag) delete headers['accept-encoding']; // plain text, so the tag can go in
	const secure = target.protocol === 'https:';
	const upstream = (secure ? https : http).request(
		{
			hostname: target.hostname,
			port: target.port || (secure ? 443 : 80),
			servername: target.hostname,
			method: req.method,
			path: req.url,
			headers
		},
		(answer) => {
			const html = tag && /^text\/html/i.test(answer.headers['content-type'] ?? '');
			// a redirect to the app's own address stays on this server
			const location = answer.headers.location;
			if (location?.startsWith(target.origin)) {
				answer.headers.location = location.slice(target.origin.length) || '/';
			}
			if (!html) {
				res.writeHead(answer.statusCode ?? 502, answer.headers);
				return answer.pipe(res);
			}
			const chunks = [];
			answer.on('data', (chunk) => chunks.push(chunk));
			answer.on('end', () => {
				const body = withTag(Buffer.concat(chunks).toString('utf8'), tag);
				const out = { ...answer.headers };
				delete out['content-length'];
				delete out['transfer-encoding'];
				res.writeHead(answer.statusCode ?? 200, {
					...out,
					'content-length': Buffer.byteLength(body)
				});
				res.end(body);
			});
		}
	);
	upstream.on('error', () =>
		end(res, 502, `The app at ${target.origin} does not answer. Is its dev server running?\n`)
	);
	req.pipe(upstream);
}

/** WebSockets (hot reload) go to the app untouched. */
function tunnel(req, socket, head, target) {
	const secure = target.protocol === 'https:';
	const port = Number(target.port || (secure ? 443 : 80));
	const ready = () => {
		const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
		for (let i = 0; i < req.rawHeaders.length; i += 2) {
			const name = req.rawHeaders[i];
			lines.push(`${name}: ${name.toLowerCase() === 'host' ? target.host : req.rawHeaders[i + 1]}`);
		}
		upstream.write(`${lines.join('\r\n')}\r\n\r\n`);
		if (head.length) upstream.write(head);
		upstream.pipe(socket).pipe(upstream);
	};
	const upstream = secure
		? tls.connect({ port, host: target.hostname, servername: target.hostname }, ready)
		: net.connect(port, target.hostname, ready);
	upstream.on('error', () => socket.destroy());
	socket.on('error', () => upstream.destroy());
}

function withTag(html, tag) {
	if (html.includes('/__review/client/')) return html; // the page loads the layer itself
	const at = html.lastIndexOf('</body>');
	return at < 0 ? html + tag : html.slice(0, at) + tag + html.slice(at);
}

function end(res, status, text = '') {
	res.statusCode = status;
	if (text) res.setHeader('content-type', 'text/plain; charset=utf-8');
	res.end(text);
}
