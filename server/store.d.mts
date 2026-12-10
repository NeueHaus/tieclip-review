import type { Note, NewNote, NoteStatus } from '../index.js';

export interface FileStore {
	dir: string;
	all(): Promise<Note[]>;
	find(ref: string | number): Promise<Note | null>;
	create(input: NewNote): Promise<Note>;
	update(
		ref: string | number,
		patch: { status?: NoteStatus; message?: { author: string; text: string } }
	): Promise<Note | null>;
	remove(ref: string | number): Promise<boolean>;
	writeInbox(): Promise<void>;
}

export function createStore(dir: string): FileStore;
