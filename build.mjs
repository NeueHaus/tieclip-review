/**
 * Writes dist/: the browser client compiled from src/ (ESM and .d.ts, by tsc), and the Node side
 * (server/, bin/) copied as it is, since it is plain JavaScript already. With --watch it does it
 * again on each change, for a workspace that uses the package while it is edited.
 */
import { spawn, spawnSync } from 'node:child_process';
import { chmod, cp, mkdir, rm } from 'node:fs/promises';
import { watch } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, 'dist');
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');

async function copyNode() {
	for (const folder of ['server', 'bin']) {
		await mkdir(join(dist, folder), { recursive: true });
		await cp(join(here, folder), join(dist, folder), { recursive: true });
	}
	await chmod(join(dist, 'bin', 'review.mjs'), 0o755);
}

if (process.argv.includes('--watch')) {
	await mkdir(dist, { recursive: true });
	await copyNode();
	for (const folder of ['server', 'bin']) watch(join(here, folder), () => void copyNode());
	spawn(process.execPath, [tsc, '-p', here, '--watch', '--preserveWatchOutput'], {
		stdio: 'inherit'
	});
} else {
	await rm(dist, { recursive: true, force: true });
	const result = spawnSync(process.execPath, [tsc, '-p', here], { stdio: 'inherit' });
	if (result.status !== 0) process.exit(result.status ?? 1);
	await copyNode();
}
