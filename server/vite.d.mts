import type { ReviewTheme } from '../index.js';

export interface ReviewPluginOptions {
	/** Where the notes go, relative to the Vite root. Default "feedback". */
	dir?: string;
	/**
	 * Start this coding agent on each new comment, while the dev server runs: `claude -p`,
	 * `codex exec` or `gemini -p`. The agent must be installed and logged in. Default: none.
	 */
	agent?: 'claude' | 'codex' | 'gemini';
	/**
	 * Start the agent also when the dev server answers other devices (`--host`). A comment becomes
	 * the agent's prompt, so anyone who can open the page can then ask for a change. Default false.
	 */
	agentOnLan?: boolean;
	/** The path of the store's API. Default "/__review/api". */
	base?: string;
	/**
	 * Add the layer to index.html in dev. Default true. Pass options to set the name and the
	 * colours, or false when the app mounts the layer itself (`mountReview`). Apps that render
	 * their own HTML (SvelteKit, Nuxt, Astro) do not use index.html: mount it yourself there.
	 */
	inject?:
		| boolean
		| {
				author?: string;
				param?: string;
				poll?: number;
				launcher?: boolean;
				theme?: Partial<ReviewTheme>;
		  };
}

/** The shape of Vite's HtmlTagDescriptor, without importing Vite. */
export interface HtmlTag {
	tag: string;
	attrs?: Record<string, string | boolean | undefined>;
	injectTo?: 'head' | 'body' | 'head-prepend' | 'body-prepend';
}

/**
 * A Vite plugin. Typed without importing Vite, so it fits any Vite version the project has
 * instead of the one this package would pull in.
 */
export interface ReviewPlugin {
	name: string;
	apply: 'serve';
	configureServer(server: unknown): void;
	transformIndexHtml(): HtmlTag[];
}

export function review(options?: ReviewPluginOptions): ReviewPlugin;
