/**
 * The HTTP side of the store, shared by the Vite plugin and `review serve`:
 *
 *   <base>/notes          GET (all), POST (a new note)
 *   <base>/notes/<id>     GET, PATCH ({ status?, message? }), DELETE
 *
 * and the browser client, so a page without a bundler can load it with a script tag:
 *
 *   <client>/auto.js      mounts the layer (see src/auto.ts); index.js exports mountReview
 *
 * Writes need `content-type: application/json`. A page on another origin cannot send that
 * without a CORS preflight, and this server answers no preflight, so other sites cannot write.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_BODY = 4 * 1024 * 1024;
/** dist/, where the compiled client lives: this file is dist/server/api.mjs, or server/api.mjs in the source. */
const PARENT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_DIR = existsSync(join(PARENT, 'index.js')) ? PARENT : join(PARENT, 'dist');

/**
 * @param {import('./store.mjs').FileStore} store
 * @param {{ base?: string, client?: string, log?: (message: string) => void }} [options]
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<boolean>}
 *   Resolves true when it answered the request, false when the path is not its own.
 */
export function createHandler(store, options = {}) {
	const base = options.base ?? '/__review/api';
	const client = options.client ?? '/__review/client';
	const log = options.log ?? ((message) => console.error(message));

	return async function handle(req, res) {
		const url = new URL(req.url ?? '/', 'http://x');
		if (url.pathname.startsWith(`${client}/`))
			return serveClient(url.pathname.slice(client.length + 1), res);
		if (!url.pathname.startsWith(`${base}/`)) return false;

		const send = (status, data) => {
			res.statusCode = status;
			res.setHeader('cache-control', 'no-store');
			if (data === undefined) return res.end();
			res.setHeader('content-type', 'application/json');
			res.end(JSON.stringify(data));
		};
		try {
			const [collection, id] = url.pathname.slice(base.length + 1).split('/');
			if (collection !== 'notes') send(404, { error: 'Not found' });
			else if (req.method === 'GET' && !id) send(200, await store.all());
			else if (req.method === 'GET') {
				const note = await store.find(id);
				note ? send(200, note) : send(404, { error: 'No such note' });
			} else if ((req.method === 'POST' || req.method === 'PATCH') && !isJson(req)) {
				send(415, { error: 'Send JSON (content-type: application/json).' });
			} else if (req.method === 'POST' && !id) send(201, await store.create(await body(req)));
			else if (req.method === 'PATCH' && id) {
				const note = await store.update(id, await body(req));
				note ? send(200, note) : send(404, { error: 'No such note' });
			} else if (req.method === 'DELETE' && id) {
				(await store.remove(id)) ? send(204) : send(404, { error: 'No such note' });
			} else send(405, { error: 'Method not allowed' });
		} catch (error) {
			log(`[review] ${error instanceof Error ? error.message : error}`);
			send(500, { error: 'The review store could not do that.' });
		}
		return true;
	};
}

/** Serves dist/<file>.js: the client modules, nothing else. */
async function serveClient(file, res) {
	const path = normalize(join(CLIENT_DIR, file));
	if (!path.startsWith(CLIENT_DIR + sep) || !/^[\w-]+\.js$/.test(file)) {
		res.statusCode = 404;
		res.end();
		return true;
	}
	try {
		const code = await readFile(path);
		res.setHeader('content-type', 'text/javascript; charset=utf-8');
		res.setHeader('cache-control', 'no-cache');
		res.end(code);
	} catch {
		res.statusCode = 404;
		res.end();
	}
	return true;
}

const isJson = (req) => /^application\/json\b/i.test(req.headers['content-type'] ?? '');

/** @param {import('node:http').IncomingMessage} req */
function body(req) {
	return new Promise((ok, fail) => {
		let size = 0;
		const chunks = [];
		req.on('data', (chunk) => {
			size += chunk.length;
			if (size > MAX_BODY) {
				fail(new Error('The note is too large.'));
				req.destroy();
			} else chunks.push(chunk);
		});
		req.on('end', () => {
			try {
				const text = Buffer.concat(chunks).toString('utf8');
				ok(text ? JSON.parse(text) : {});
			} catch (error) {
				fail(error);
			}
		});
		req.on('error', fail);
	});
}
