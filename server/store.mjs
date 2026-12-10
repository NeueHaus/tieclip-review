/**
 * Notes on disk: one JSON file per note in <dir>/notes, and <dir>/INBOX.md, a summary an agent
 * reads first. The Vite plugin and the command line both use this, so they always agree.
 */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { randomBytes } from 'node:crypto';

const STATUSES = ['open', 'done', 'closed'];
const KINDS = ['pin', 'area', 'drawing'];

/** @param {string} dir */
export function createStore(dir) {
	const notesDir = join(dir, 'notes');

	/** @returns {Promise<import('../src/types').Note[]>} */
	async function all() {
		await mkdir(notesDir, { recursive: true });
		const files = (await readdir(notesDir)).filter((f) => f.endsWith('.json'));
		const notes = await Promise.all(
			files.map(async (f) => JSON.parse(await readFile(join(notesDir, f), 'utf8')))
		);
		return notes.sort((a, b) => a.number - b.number);
	}

	/** Finds a note by its id, or by its number ("7" or "#7"). */
	async function find(ref) {
		const key = String(ref).replace(/^#/, '');
		return (await all()).find((n) => n.id === key || String(n.number) === key) ?? null;
	}

	async function save(note) {
		await mkdir(notesDir, { recursive: true });
		await writeFile(join(notesDir, `${note.id}.json`), `${JSON.stringify(note, null, '\t')}\n`);
		await writeInbox();
		return note;
	}

	/** @param {any} input */
	async function create(input) {
		const notes = await all();
		const now = new Date().toISOString();
		const thread = Array.isArray(input.thread) ? input.thread : [];
		/** The keys in reading order: who, where, what. */
		const note = {
			id: randomBytes(4).toString('hex'),
			number: (notes.at(-1)?.number ?? 0) + 1,
			status: 'open',
			kind: KINDS.includes(input.kind) ? input.kind : 'pin',
			createdAt: now,
			updatedAt: now,
			author: String(input.author ?? 'You').slice(0, 60),
			page: input.page,
			viewport: input.viewport,
			device: String(input.device ?? ''),
			anchor: input.anchor,
			...(input.area ? { area: input.area } : {}),
			...(Array.isArray(input.strokes) && input.strokes.length ? { strokes: input.strokes } : {}),
			thread: thread.map((m) => ({
				author: String(m.author ?? 'You').slice(0, 60),
				text: String(m.text ?? '').slice(0, 5000),
				at: now
			}))
		};
		return save(note);
	}

	/** @param {string} ref @param {{ status?: string, message?: { author: string, text: string } }} patch */
	async function update(ref, patch) {
		const note = await find(ref);
		if (!note) return null;
		const now = new Date().toISOString();
		if (patch.message?.text) {
			note.thread.push({
				author: String(patch.message.author ?? 'You').slice(0, 60),
				text: String(patch.message.text).slice(0, 5000),
				at: now
			});
		}
		if (patch.status && STATUSES.includes(patch.status)) note.status = patch.status;
		note.updatedAt = now;
		return save(note);
	}

	async function remove(ref) {
		const note = await find(ref);
		if (!note) return false;
		await rm(join(notesDir, `${note.id}.json`), { force: true });
		await writeInbox();
		return true;
	}

	/** INBOX.md: what to do, then what waits for a look; closed notes only as a count. */
	async function writeInbox() {
		const notes = await all();
		const open = notes.filter((n) => n.status === 'open');
		const done = notes.filter((n) => n.status === 'done');
		const closed = notes.filter((n) => n.status === 'closed');
		const lines = [
			'# Review inbox',
			'',
			'Comments left on the page with the review layer (@tieclip/review). Written on every change; do not edit.',
			'Reply and mark a comment ready with: `review reply <number> "What changed" --done`',
			'Comments save, and replies show on the page, only while a listener runs: the dev server with the Vite plugin, or `review serve`.',
			'',
			`## Open (${open.length})`,
			'',
			...(open.length ? open.flatMap(entry) : ['No open comments.', '']),
			`## Ready for review (${done.length})`,
			'',
			...(done.length ? done.flatMap(entry) : ['None.', '']),
			`## Resolved (${closed.length})`,
			''
		];
		await writeFile(join(dir, 'INBOX.md'), lines.join('\n'));
	}

	function entry(n) {
		const a = n.anchor ?? {};
		const what = a.text ? `${a.kind} · ${short(a.text, 60)}` : (a.kind ?? 'Page');
		const size = n.viewport ? `${n.viewport.width} × ${n.viewport.height}` : '';
		const lines = [
			`### #${n.number} · ${n.page?.path ?? '/'} · ${what}`,
			'',
			`- ${n.kind}, by ${n.author} on ${n.device || 'a browser'} at ${size}, ${n.createdAt.slice(0, 16).replace('T', ' ')} UTC`,
			`- element: \`${a.selector ?? ''}\`${a.source ? ` (${a.source})` : ''}`
		];
		if (n.area)
			lines.push(
				`- area: ${Math.round(n.area.w)} × ${Math.round(n.area.h)} at ${Math.round(n.area.x)}, ${Math.round(n.area.y)} (page px)`
			);
		if (n.strokes?.length)
			lines.push(`- drawing: ${n.strokes.length} stroke${n.strokes.length > 1 ? 's' : ''}`);
		lines.push(`- see it: open \`${n.page?.path ?? '/'}?review&note=${n.id}\` at ${size}`);
		lines.push(`- file: ${join(basename(dir), 'notes', `${n.id}.json`)}`, '');
		for (const m of n.thread)
			lines.push(`> **${m.author}:** ${m.text.replace(/\n/g, '\n> ')}`, '>');
		if (lines.at(-1) === '>') lines.pop();
		lines.push('');
		return lines;
	}

	return { dir, all, find, create, update, remove, writeInbox };
}

const short = (s, max) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
