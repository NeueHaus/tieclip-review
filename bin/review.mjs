#!/usr/bin/env node
/**
 * The review comments from the command line, for the agent (or the person) that makes the changes.
 * Run `review help` for the commands. This interface, and the JSON files in <dir>/notes, are the
 * stable interface of the package: see "For the agent" in the README.
 */
import { readFile, readdir } from 'node:fs/promises';
import { watch as watchDir } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { createStore } from '../server/store.mjs';
import { listener } from '../server/listener.mjs';

const HELP = `review: comments and drawings on a live page, as files an agent can read.

  review                          the inbox: open comments, then those ready for review
  review show <n>                 one comment as JSON (n is the number, #7 or 7, or the id)
  review reply <n> "text"         reply; add --done to mark it ready for review
  review done | reopen | close <n>
  review watch                    print each new or changed comment as it arrives (--json: one per line)
  review status                   is a listener running?
  review serve                    the listener without Vite (--port 4400, --root <folder>, --proxy <url>,
                                  --agent claude|codex|gemini: start that agent on each new comment)
  review init                     set it up in this project

Options: --dir <folder> (default ./feedback, or $REVIEW_DIR), --as <name> (who replies; default "Agent", or $REVIEW_AUTHOR).

The page saves comments, and shows replies, only while a listener runs: the dev server with the
Vite plugin, or \`review serve\`. This command line works on the files and needs no listener.`;

const args = process.argv.slice(2);
const VALUED = ['--dir', '--as', '--port', '--host', '--root', '--proxy', '--agent'];
const flag = (name) => args.includes(`--${name}`);
const option = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const words = args.filter((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]));
const [command = 'inbox', ref, text] = words;

const dir = resolve(option('dir', process.env.REVIEW_DIR || 'feedback'));
/** The folder as people read it: relative to where the command runs. */
const shown = relative(process.cwd(), dir) || '.';
const store = createStore(dir);
const author = option('as', process.env.REVIEW_AUTHOR || 'Agent');

const fail = (message) => {
	console.error(message);
	process.exit(1);
};

/** One line on stderr when nothing listens, so the person knows replies will not show yet. */
function warnIfNoListener() {
	if (listener(dir)) return;
	console.error(
		'No listener runs: the page cannot save comments and will not show replies until one does.\n' +
			'Start the dev server that has the Vite plugin, or `review serve`. (`review status` for more.)\n'
	);
}

switch (command) {
	case 'inbox':
	case 'list': {
		await store.writeInbox();
		warnIfNoListener();
		console.log(await readFile(join(store.dir, 'INBOX.md'), 'utf8'));
		break;
	}
	case 'show': {
		const note = await store.find(ref);
		if (!note) fail(`No comment ${ref}.`);
		console.log(JSON.stringify(note, null, 2));
		break;
	}
	case 'reply': {
		if (!text) fail('Usage: review reply <n> "text" [--done]');
		const note = await store.update(ref, {
			message: { author, text },
			...(flag('done') ? { status: 'done' } : {})
		});
		if (!note) fail(`No comment ${ref}.`);
		console.log(`#${note.number}: replied${flag('done') ? ' and marked ready for review' : ''}.`);
		warnIfNoListener();
		break;
	}
	case 'done':
	case 'reopen':
	case 'close': {
		const status = { done: 'done', reopen: 'open', close: 'closed' }[command];
		const note = await store.update(ref, { status });
		if (!note) fail(`No comment ${ref}.`);
		console.log(`#${note.number}: ${status}.`);
		break;
	}
	case 'status': {
		const found = listener(dir);
		if (found) {
			const where = found.url ? ` at ${found.url}` : '';
			const what = found.kind === 'vite' ? 'the Vite dev server' : '`review serve`';
			console.log(`Listening: ${what}${where} (pid ${found.pid}) saves comments to ${shown}/.`);
		} else {
			console.log(`No listener for ${shown}/.`);
			console.log('Start the dev server that has the Vite plugin, or `review serve`.');
			process.exitCode = 1;
		}
		break;
	}
	case 'watch':
		await watch();
		break;
	case 'serve': {
		const { serve } = await import('../server/serve.mjs');
		const running = listener(dir);
		if (running) fail(`A listener already runs for ${dir} (${running.kind}, pid ${running.pid}).`);
		const server = await serve({
			dir,
			port: Number(option('port', 4400)),
			host: option('host', '127.0.0.1'),
			root: option('root'),
			proxy: option('proxy'),
			inject: !flag('no-inject'),
			agent: option('agent'),
			agentOnLan: flag('agent-lan')
		}).catch((error) => fail(`review serve: ${error.message}`));
		let mode =
			'Answering /__review only: forward /__review/* from your dev server to this address.';
		if (option('root')) mode = `Serving ${option('root')}, with the layer added to each page.`;
		if (option('proxy')) mode = `Forwarding pages to ${option('proxy')}, with the layer added.`;
		console.log(
			`review serve: listening at ${server.url}\n${mode}\nComments go to ${shown}/. Ctrl-C stops it.`
		);
		const stop = () => server.close().then(() => process.exit(0));
		process.once('SIGINT', stop);
		process.once('SIGTERM', stop);
		break;
	}
	case 'init': {
		const { init } = await import('./init.mjs');
		await init({ dir: option('dir', 'feedback'), agent: option('agent'), yes: flag('yes') });
		break;
	}
	case 'help':
	case '--help':
	case '-h':
		console.log(HELP);
		break;
	default:
		fail(`Unknown command "${command}".\n\n${HELP}`);
}

/** Prints each new or changed comment as it arrives, until Ctrl-C. */
async function watch() {
	const json = flag('json');
	const seen = new Map((await store.all()).map((n) => [n.id, n.updatedAt]));
	const notesDir = join(dir, 'notes');
	if (!json) {
		console.log(`Watching ${shown}/ for comments. Ctrl-C stops.`);
		warnIfNoListener();
	}
	let timer;
	const check = async () => {
		const notes = await store.all().catch(() => []);
		const ids = new Set();
		for (const note of notes) {
			ids.add(note.id);
			const before = seen.get(note.id);
			if (before === note.updatedAt) continue;
			seen.set(note.id, note.updatedAt);
			const event = before ? 'changed' : 'new';
			if (json) console.log(JSON.stringify({ event, note }));
			else console.log(line(event, note));
		}
		for (const id of seen.keys()) {
			if (ids.has(id)) continue;
			seen.delete(id);
			if (json) console.log(JSON.stringify({ event: 'removed', id }));
			else console.log(`${time()}  removed ${id}`);
		}
	};
	await readdir(notesDir).catch(() => null);
	// fs.watch fires several times for one write; one check after the burst is enough
	watchDir(notesDir, () => {
		clearTimeout(timer);
		timer = setTimeout(check, 150);
	});
	// and a slow poll, for file systems where fs.watch misses events
	setInterval(check, 5000);
}

function line(event, n) {
	const last = n.thread.at(-1);
	const a = n.anchor ?? {};
	const what = a.text ? `${a.kind} "${short(a.text, 40)}"` : (a.kind ?? 'page');
	const said = last ? `${last.author}: ${short(last.text.replace(/\s+/g, ' '), 100)}` : '';
	return `${time()}  ${event.padEnd(7)} #${n.number} ${n.status.padEnd(6)} ${n.page?.path ?? '/'} · ${what}\n          ${said}`;
}

const time = () => new Date().toTimeString().slice(0, 8);
const short = (s, max) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
