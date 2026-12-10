/**
 * The listener: the process that saves comments from the page and serves the replies to it. It is
 * the Vite dev server with the plugin, or `review serve`. Without one, the page cannot save a
 * comment and the reviewer does not see a reply. Each listener writes <dir>/.listener.json; the
 * command line reads it to say whether one runs. A process killed by a signal leaves the file
 * behind; the check below sees that its process is gone.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FILE = '.listener.json';

/**
 * Marks this process as the listener of `dir` until it exits.
 * @param {string} dir @param {{ kind: string, url?: string }} info
 * @returns {(update: { url?: string }) => void} call with the URL once the server knows it
 */
export function announce(dir, info) {
	const path = join(dir, FILE);
	let record = {
		pid: process.pid,
		kind: info.kind,
		url: info.url ?? null,
		since: new Date().toISOString()
	};
	const write = () => {
		mkdirSync(dir, { recursive: true });
		writeFileSync(path, `${JSON.stringify(record, null, '\t')}\n`);
	};
	write();
	process.once('exit', () => {
		try {
			// only our own record: a newer listener may have taken the folder
			if (JSON.parse(readFileSync(path, 'utf8')).pid === process.pid) rmSync(path);
		} catch {
			/* already gone */
		}
	});
	return (update) => {
		record = { ...record, ...update };
		write();
	};
}

/**
 * The listener of `dir`, when its process still runs.
 * @param {string} dir
 * @returns {{ pid: number, kind: string, url: string | null, since: string } | null}
 */
export function listener(dir) {
	try {
		const record = JSON.parse(readFileSync(join(dir, FILE), 'utf8'));
		process.kill(record.pid, 0);
		return record;
	} catch (error) {
		// EPERM: the process runs, as another user
		if (error && error.code === 'EPERM') return JSON.parse(readFileSync(join(dir, FILE), 'utf8'));
		return null;
	}
}
