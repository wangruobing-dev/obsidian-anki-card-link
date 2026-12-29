import type { ParsedCard } from '../core/card-parser';
import type { AnkiConnectService, AnkiNoteInput } from './anki-connect';
import { buildAnkiConnectRequestBody, type AnkiConnectRequestBody } from './anki-connect-request';
import type { AnkiSyncClient } from './card-sync';
import { AnkiCardLinkError } from '../types';

// Combine calls from the same stage of sync. Detach before sending so post-update
// verification always reads fresh notes, including any newly generated Cloze cards.
function batch<Input, Output>(send: (items: Input[]) => Promise<Output>, limit = Infinity) {
	let pending: { items: Input[]; response: Promise<Output> } | undefined;
	return (item: Input) => {
		if (!pending || pending.items.length >= limit) {
			const items: Input[] = [];
			const response = Promise.resolve().then(() => {
				if (pending?.items === items) pending = undefined;
				return send(items);
			});
			pending = { items, response };
		}
		return { index: pending.items.push(item) - 1, response: pending.response };
	};
}

function memoize<T>(load: (key: string) => Promise<T>) {
	const cache = new Map<string, Promise<T>>();
	return (key = '') => {
		let result = cache.get(key);
		if (!result) {
			result = load(key);
			cache.set(key, result);
		}
		return result;
	};
}

/** Only configuration is cached, and only for one file command. */
export function createFileSyncClient(anki: AnkiConnectService): AnkiSyncClient {
	const notes = batch(async (groups: number[][]) => {
		const result = await anki.notesInfo(groups.flat());
		return new Map(result.map((note) => [note.noteId, note]));
	});
	const decks = batch(async (groups: number[][]) => {
		const result = await anki.getDecks(groups.flat());
		const byCard = new Map<number, string>();
		for (const [deck, ids] of Object.entries(result)) {
			if (!Array.isArray(ids)) throw new AnkiCardLinkError('ANKICONNECT_ERROR', 'Invalid deck response.');
			for (const id of ids) byCard.set(id, deck);
		}
		return byCard;
	});
	// Keep writes bounded and ordered. Never replay an ambiguous or failed write.
	let tail = Promise.resolve();
	const writes = batch((actions: AnkiConnectRequestBody[]) => {
		const result = tail.then(() => anki.multi(actions));
		tail = result.then(() => undefined, () => undefined);
		return result;
	}, 25);
	async function write(action: string, params: Record<string, unknown>) {
		const { index, response } = writes(buildAnkiConnectRequestBody(action, params));
		const result = (await response)[index];
		if (!result) throw new AnkiCardLinkError('ANKICONNECT_ERROR', 'Missing AnkiConnect result.');
		if (result.status === 'rejected') throw result.reason;
		return result.value;
	}
	return {
		testConnection: memoize(() => anki.testConnection()),
		modelNames: memoize(() => anki.modelNames()),
		modelFieldNames: memoize((name) => anki.modelFieldNames(name)),
		deckNames: memoize(() => anki.deckNames()),
		createDeck: memoize((name) => anki.createDeck(name)),
		async notesInfo(ids) {
			const byId = await notes(ids).response;
			return ids.flatMap((id) => byId.get(id) ?? []);
		},
		async getDecks(ids) {
			const byCard = await decks(ids).response;
			const grouped = new Map<string, number[]>();
			for (const id of ids) {
				const deck = byCard.get(id);
				if (deck === undefined) continue;
				const cards = grouped.get(deck) ?? [];
				cards.push(id);
				grouped.set(deck, cards);
			}
			return Object.fromEntries(grouped);
		},
		async addNote(note: AnkiNoteInput) {
			const id = await write('addNote', { note });
			if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
				throw new AnkiCardLinkError('ANKICONNECT_ERROR', 'Invalid Anki note ID.');
			}
			return id;
		},
		async updateNoteFields(id, fields) {
			await write('updateNote', { note: { id, fields } });
		},
		async changeDeck(cards, deck) {
			await write('changeDeck', { cards, deck });
		},
	};
}

/** Bound concurrent media uploads and keep repeated note IDs in separate reads. */
export function* fileSyncGroups(cards: ParsedCard[], limit = 1000): Generator<ParsedCard[]> {
	let group: ParsedCard[] = [];
	const ids = new Set<number>();
	let media = 0;
	for (const card of cards) {
		const contents = card.type === 'cloze' ? [card.content] : [card.front, card.back, ...(card.type === 'choice' ? card.options : [])];
		const hasMedia = contents.some((text) => text.includes('!['));
		if (group.length >= limit || (hasMedia && media >= 4) || (card.noteId !== undefined && ids.has(card.noteId))) {
			yield group;
			group = [];
			ids.clear();
			media = 0;
		}
		if (card.noteId !== undefined) ids.add(card.noteId);
		if (hasMedia) media++;
		group.push(card);
	}
	if (group.length > 0) yield group;
}
