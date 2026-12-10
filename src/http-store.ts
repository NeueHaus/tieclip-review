/** The default store: the Vite plugin (server/vite.mjs), which saves each note as a file. */
import type { Note, NotePatch, NewNote, ReviewStore } from './types.js';

export function httpStore(base = '/__review/api'): ReviewStore {
	async function call<T>(path: string, init?: RequestInit): Promise<T> {
		const res = await fetch(`${base}${path}`, {
			...init,
			headers: { 'content-type': 'application/json' }
		});
		if (!res.ok) throw new Error(`Review store: ${res.status} ${await res.text()}`);
		return (res.status === 204 ? undefined : await res.json()) as T;
	}
	return {
		list: () => call<Note[]>('/notes'),
		create: (note: NewNote) => call<Note>('/notes', { method: 'POST', body: JSON.stringify(note) }),
		update: (id: string, patch: NotePatch) =>
			call<Note>(`/notes/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(patch)
			}),
		remove: (id: string) => call<void>(`/notes/${encodeURIComponent(id)}`, { method: 'DELETE' })
	};
}
