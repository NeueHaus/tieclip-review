/**
 * `review init`: sets the package up in the project in the current folder. It finds the setup
 * (Vite or another), adds the plugin or prints the exact lines to add, ignores feedback/ in git,
 * adds a `review` script, installs the agent instructions and, if the person wants it, makes the
 * listener start the agent (Claude Code, Codex or Gemini CLI) on each new comment. It asks before it
 * changes a file that is already there, and never changes one without saying so.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { AGENTS, locate } from '../server/agent.mjs';

/** The agent instructions, shipped next to dist/ in the package (this file is dist/bin/init.mjs, or bin/init.mjs in the source). */
const HERE = dirname(fileURLToPath(import.meta.url));
const AGENT_DIR = [join(HERE, '..', '..', 'agent'), join(HERE, '..', 'agent')].find((d) =>
	existsSync(join(d, 'SKILL.md'))
);
const MARK_START = '<!-- @tieclip/review:start -->';
const MARK_END = '<!-- @tieclip/review:end -->';
const VITE_CONFIGS = [
	'vite.config.ts',
	'vite.config.mts',
	'vite.config.js',
	'vite.config.mjs',
	'vite.config.cjs'
];
const NEXT_CONFIGS = ['next.config.ts', 'next.config.mjs', 'next.config.js', 'next.config.cjs'];
const WEBPACK_CONFIGS = [
	'webpack.config.js',
	'webpack.config.mjs',
	'webpack.config.cjs',
	'webpack.config.ts'
];

/** @param {{ dir: string, agent?: string, yes?: boolean, cwd?: string }} options */
export async function init(options) {
	const cwd = options.cwd ?? process.cwd();
	const dir = options.dir;
	const interactive = process.stdin.isTTY && !options.yes;
	const rl = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : null;

	/** Yes/no; without a terminal, the default (or yes with --yes). */
	const confirm = async (question, fallback = true) => {
		if (!rl) return options.yes ? true : fallback;
		const answer = (await rl.question(`${question} ${fallback ? '[Y/n]' : '[y/N]'} `))
			.trim()
			.toLowerCase();
		return answer ? answer.startsWith('y') : fallback;
	};
	const say = (line = '') => console.log(line);
	const done = (line) => say(`  ✓ ${line}`);
	const skip = (line) => say(`  – ${line}`);

	try {
		const pkgPath = join(cwd, 'package.json');
		if (!existsSync(pkgPath))
			throw new Error('No package.json here. Run `review init` in the root of your app.');
		const pkg = JSON.parse(await readFile(pkgPath, 'utf8'));
		const deps = { ...pkg.dependencies, ...pkg.devDependencies };
		const setup = detect(cwd, deps);
		say(`\n@tieclip/review: setting up ${pkg.name ?? 'this project'} (${setup.label}).\n`);

		// 1. the agent, first: the listener's setup names it
		say('The agent:');
		const agent = await pickAgent(options.agent, rl);
		const auto = agent !== 'none' && (await pickAuto(agent, { confirm, say }));

		// 2. the listener and the client
		say('\nThe listener (saves comments while it runs) and the layer on the page:');
		const run = auto ? agent : null;
		if (setup.kind === 'vite') await setUpVite(setup, { cwd, dir, run, confirm, done, skip, say });
		else printSnippets(setup, { cwd, dir, run, say });

		// 3. git
		say('\nGit:');
		await ignore(cwd, dir, { done, skip });

		// 4. scripts
		say('\npackage.json:');
		const scripts = { review: 'review' };
		if (setup.kind !== 'vite') scripts['review:serve'] = serveCommand(setup, dir, run);
		if (dir !== 'feedback') scripts.review = `review --dir ${dir}`;
		await addScripts(pkgPath, pkg, scripts, { confirm, done, skip });

		// 5. the agent's instructions
		say('\nThe agent instructions:');
		if (agent === 'claude') await installSkill(cwd, { confirm, done, skip });
		if (agent === 'codex') await installAgentsMd(cwd, 'AGENTS.md', { confirm, done, skip });
		if (agent === 'gemini') await installAgentsMd(cwd, 'GEMINI.md', { confirm, done, skip });
		if (agent === 'none') skip('No agent instructions written.');

		say(`\nDone. ${nextSteps(setup, agent, auto)}`);
	} catch (error) {
		console.error(`\nreview init: ${error instanceof Error ? error.message : error}`);
		process.exitCode = 1;
	} finally {
		rl?.close();
	}
}

/** What runs the app: Vite (with or without its own HTML), Next.js, webpack, or static files. */
function detect(cwd, deps) {
	const find = (names) => names.find((n) => existsSync(join(cwd, n)));
	const vite = find(VITE_CONFIGS);
	if (deps.next || find(NEXT_CONFIGS))
		return { kind: 'next', label: 'Next.js', config: find(NEXT_CONFIGS) };
	if (vite || deps.vite) {
		const own = ownHtml(deps);
		return { kind: 'vite', label: own ? `Vite, ${own}` : 'Vite', config: vite, ownHtml: own };
	}
	if (deps.webpack || deps['webpack-dev-server'] || find(WEBPACK_CONFIGS))
		return { kind: 'webpack', label: 'webpack', config: find(WEBPACK_CONFIGS) };
	const root =
		['public', 'site', 'docs', 'dist', 'www'].find((d) => existsSync(join(cwd, d, 'index.html'))) ??
		'.';
	return { kind: 'static', label: 'static files or another server', root };
}

/** Vite frameworks that render their own HTML, so the plugin cannot add the layer to index.html. */
function ownHtml(deps) {
	if (deps['@sveltejs/kit']) return 'SvelteKit';
	if (deps.nuxt) return 'Nuxt';
	if (deps.astro) return 'Astro';
	if (deps['@remix-run/dev'] || deps['@react-router/dev']) return 'React Router';
	return null;
}

async function setUpVite(setup, { cwd, dir, run, confirm, done, skip, say }) {
	const keys = [];
	if (dir !== 'feedback') keys.push(`dir: '${dir}'`);
	if (setup.ownHtml) keys.push('inject: false');
	if (run) keys.push(`agent: '${run}'`);
	const call = keys.length ? `review({ ${keys.join(', ')} })` : 'review()';
	const importLine = "import { review } from '@tieclip/review/vite';";
	if (!setup.config) {
		say(
			`  ! No vite.config file. Add the plugin to your Vite config:\n\n    ${importLine}\n    plugins: [${call}]\n`
		);
	} else {
		const path = join(cwd, setup.config);
		const source = await readFile(path, 'utf8');
		if (source.includes('@tieclip/review/vite')) {
			skip(`${setup.config} has the plugin already.`);
			if (run && !source.includes(`agent: '${run}'`))
				say(`  ! To start the agent on each new comment, change the call to ${call}.`);
		} else {
			const next = addVitePlugin(source, importLine, call);
			if (!next) {
				say(
					`  ! Could not find \`plugins: [\` in ${setup.config}. Add these lines yourself:\n\n    ${importLine}\n    plugins: [${call}, …]\n`
				);
			} else if (await confirm(`  Add the plugin to ${setup.config} (${call})?`)) {
				await writeFile(path, next);
				done(`${setup.config}: added ${call}.`);
			} else skip(`${setup.config} unchanged.`);
		}
	}
	if (setup.ownHtml) {
		say(
			`\n  ${setup.ownHtml} renders its own HTML, so mount the layer in your root layout, in the browser and in dev only:\n`
		);
		say(indent(mountSnippet(setup.ownHtml), 4));
	} else done('The plugin adds the layer to index.html during `vite dev`.');
}

/** The config with the import and the plugin call, or null when there is no plugins array. */
export function addVitePlugin(source, importLine, call) {
	const plugins = /plugins\s*:\s*\[/.exec(source);
	if (!plugins) return null;
	const at = plugins.index + plugins[0].length;
	let next = `${source.slice(0, at)}${call}, ${source.slice(at)}`;
	const imports = [...next.matchAll(/^import[\s\S]*?['"][^'"\n]+['"];?[ \t]*$/gm)];
	const last = imports.at(-1);
	// the file's own style: no semicolon when its imports have none
	const line = last && !last[0].trimEnd().endsWith(';') ? importLine.replace(/;$/, '') : importLine;
	const end = last ? last.index + last[0].length : 0;
	next = last ? `${next.slice(0, end)}\n${line}${next.slice(end)}` : `${line}\n${next}`;
	return next;
}

function mountSnippet(framework) {
	if (framework === 'SvelteKit')
		return `<!-- src/routes/+layout.svelte -->
<script>
	import { onMount } from 'svelte';
	import { dev } from '$app/environment';
	onMount(() => {
		if (!dev) return;
		let stop;
		import('@tieclip/review').then(({ mountReview }) => (stop = mountReview().destroy));
		return () => stop?.();
	});
</script>`;
	return `// in your root layout or entry, in the browser only, in development only
if (import.meta.env.DEV) {
	import('@tieclip/review').then(({ mountReview }) => mountReview());
}`;
}

function printSnippets(setup, { dir, run, say }) {
	const serve = serveCommand(setup, dir, run);
	if (setup.kind === 'next') {
		say(`  Next.js has no Vite, so \`review serve\` is the listener. Run it next to \`next dev\`: npm run review:serve

  1. Forward /__review to it. In ${setup.config ?? 'next.config.mjs'}:

       async rewrites() {
         return process.env.NODE_ENV === 'development'
           ? [{ source: '/__review/:path*', destination: 'http://127.0.0.1:4400/__review/:path*' }]
           : [];
       },

  2. Add the layer in development. In app/layout.tsx, inside <body>:

       {process.env.NODE_ENV === 'development' && (
         <script type="module" src="/__review/client/auto.js" />
       )}

     (Pages Router: the same tag in pages/_document.tsx. Or in a client component:
      useEffect(() => { import('@tieclip/review').then(({ mountReview }) => mountReview()) }, []).)`);
	} else if (setup.kind === 'webpack') {
		say(`  webpack has no Vite, so \`review serve\` is the listener. Run it next to the dev server: npm run review:serve

  1. Forward /__review to it. In ${setup.config ?? 'webpack.config.js'}:

       devServer: {
         proxy: [{ context: ['/__review'], target: 'http://127.0.0.1:4400' }],
       },

  2. Add the layer in development: in your HTML template, before </body>,

       <script type="module" src="/__review/client/auto.js"></script>

     or in your entry: if (process.env.NODE_ENV !== 'production') import('@tieclip/review').then((m) => m.mountReview());`);
	} else {
		say(`  \`review serve\` is the listener, and it serves the pages too:

       ${serve}

  It serves ${setup.root === '.' ? 'this folder' : `./${setup.root}`} at http://127.0.0.1:4400 and adds the layer to every HTML page.
  Another server already runs your site? Forward everything through the review server instead:

       npx review serve --proxy http://localhost:8000`);
	}
}

function serveCommand(setup, dir, run) {
	const d = dir === 'feedback' ? '' : ` --dir ${dir}`;
	const a = run ? ` --agent ${run}` : '';
	if (setup.kind === 'static') return `review serve --root ${setup.root}${d}${a}`;
	return `review serve${d}${a}`;
}

async function ignore(cwd, dir, { done, skip }) {
	const path = join(cwd, '.gitignore');
	const source = existsSync(path) ? await readFile(path, 'utf8') : '';
	const name = dir.replace(/^\.\//, '').replace(/\/$/, '');
	const already = source
		.split(/\r?\n/)
		.some((l) => [name, `${name}/`, `/${name}`, `/${name}/`].includes(l.trim()));
	if (already) return skip(`.gitignore has ${name}/ already.`);
	const line = `# Comments from the review layer (@tieclip/review): local to each machine.\n${name}/\n`;
	await writeFile(path, source ? `${source.replace(/\n*$/, '\n\n')}${line}` : line);
	done(`.gitignore: added ${name}/.`);
}

async function addScripts(path, pkg, scripts, { confirm, done, skip }) {
	pkg.scripts ??= {};
	let changed = false;
	for (const [name, command] of Object.entries(scripts)) {
		const now = pkg.scripts[name];
		if (now === command) {
			skip(`"${name}" is there already.`);
			continue;
		}
		if (
			now &&
			!(await confirm(`  Replace the script "${name}" ("${now}") with "${command}"?`, false))
		) {
			skip(`"${name}" unchanged.`);
			continue;
		}
		pkg.scripts[name] = command;
		changed = true;
		done(`"${name}": "${command}"`);
	}
	if (!changed) return;
	const source = await readFile(path, 'utf8');
	const tab = /^\{\n(\s+)/.exec(source)?.[1] ?? '  ';
	await writeFile(path, `${JSON.stringify(pkg, null, tab)}\n`);
}

async function pickAgent(given, rl) {
	const map = {
		claude: 'claude',
		'claude-code': 'claude',
		codex: 'codex',
		gemini: 'gemini',
		none: 'none'
	};
	if (given) {
		const agent = map[given.toLowerCase()];
		if (!agent) throw new Error(`--agent takes claude, codex, gemini or none, not "${given}".`);
		return agent;
	}
	if (!rl) return 'claude';
	const answer = await rl.question(
		`  Which agent works on the comments?
    1. Claude Code   (writes .claude/skills/review/SKILL.md)
    2. Codex         (writes a section in AGENTS.md)
    3. Gemini CLI    (writes a section in GEMINI.md)
    4. None
  [1] `
	);
	return { 1: 'claude', 2: 'codex', 3: 'gemini', 4: 'none' }[answer.trim() || '1'] ?? 'claude';
}

/** Whether the listener starts the agent on each new comment; says so when it is not installed. */
async function pickAuto(agent, { confirm, say }) {
	const { name, bin, install } = AGENTS[agent];
	const yes = await confirm(
		`  Start ${name} on its own when a comment comes in, while the dev server runs? (No: you ask it in a chat.)`
	);
	if (yes && !locate(agent))
		say(
			`  ! \`${bin}\` is not on this machine. Install it (${install}), then run \`${bin}\` once to log in.`
		);
	return yes;
}

async function installSkill(cwd, { confirm, done, skip }) {
	const target = join(cwd, '.claude', 'skills', 'review', 'SKILL.md');
	const text = await readFile(join(AGENT_DIR, 'SKILL.md'), 'utf8');
	const rel = relative(cwd, target);
	if (existsSync(target)) {
		const now = await readFile(target, 'utf8');
		if (now === text) return skip(`${rel} is up to date.`);
		if (!(await confirm(`  ${rel} exists and differs. Overwrite it?`, false)))
			return skip(`${rel} unchanged.`);
	}
	await mkdir(dirname(target), { recursive: true });
	await writeFile(target, text);
	done(`${rel}: the Claude Code skill.`);
}

async function installAgentsMd(cwd, file, { confirm, done, skip }) {
	const target = join(cwd, file);
	const block = `${MARK_START}\n${(await readFile(join(AGENT_DIR, 'AGENTS.md'), 'utf8')).trim()}\n${MARK_END}\n`;
	if (!existsSync(target)) {
		await writeFile(target, `# ${file === 'GEMINI.md' ? 'Gemini' : 'Agents'}\n\n${block}`);
		return done(`${file}: created, with the review section.`);
	}
	const source = await readFile(target, 'utf8');
	const start = source.indexOf(MARK_START);
	const end = source.indexOf(MARK_END);
	if (start >= 0 && end > start) {
		const now = source.slice(start, end + MARK_END.length + 1);
		if (now === block) return skip(`${file}: the review section is up to date.`);
		if (!(await confirm(`  ${file} has an older review section. Replace it?`, false)))
			return skip(`${file} unchanged.`);
		await writeFile(target, source.slice(0, start) + block + source.slice(start + now.length));
		return done(`${file}: replaced the review section.`);
	}
	await writeFile(target, `${source.replace(/\n*$/, '\n\n')}${block}`);
	done(`${file}: added the review section at the end.`);
}

function nextSteps(setup, agent, auto) {
	let run = 'Run your dev server and `npm run review:serve`';
	if (setup.kind === 'vite') run = 'Start your dev server';
	if (setup.kind === 'static') run = 'Run `npm run review:serve`';
	const start = `${run}, open a page with ?review and leave a comment.`;
	if (auto) {
		const { name } = AGENTS[agent];
		return `${start} ${name} starts on it a few seconds after you stop writing, and its reply shows on the pin. Its output goes to feedback/agent.log.`;
	}
	return `${start} Then ask your agent to "go through the feedback", or run \`npx review\`.`;
}

const indent = (text, n) => text.replace(/^/gm, ' '.repeat(n));
