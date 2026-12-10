import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FileStore } from './store.mjs';

export interface HandlerOptions {
	/** The path of the store's API. Default "/__review/api". */
	base?: string;
	/** The path the browser client is served from. Default "/__review/client". */
	client?: string;
	log?: (message: string) => void;
}

/** Answers the review API and the client files; resolves false for any other path. */
export function createHandler(
	store: FileStore,
	options?: HandlerOptions
): (req: IncomingMessage, res: ServerResponse) => Promise<boolean>;
