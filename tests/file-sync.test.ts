import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureCardLink, ensureCardLinks } from '../src/core/card-link';
import { parseCards } from '../src/core/card-parser';
import { AnkiConnectService } from '../src/services/anki-connect';
import { CardSyncService } from '../src/services/card-sync';
import { createFileSyncClient, fileSyncGroups } from '../src/services/file-sync-client';
import { DEFAULT_SETTINGS } from '../src/settings';

function fixture(reply: (action: string) => unknown) {
	vi.stubGlobal('window', { setTimeout, clearTimeout });
	const actions: string[] = [];
	const anki = new AnkiConnectService({
		url: 'http://127.0.0.1:8765',
		request: async (request) => {
			if (typeof request === 'string' || typeof request.body !== 'string') throw new Error('Missing request');
			const body: unknown = JSON.parse(request.body);
			if (!body || typeof body !== 'object' || !('action' in body) || typeof body.action !== 'string') throw new Error('Invalid request');
			const { action } = body;
			actions.push(action);
			const json = { result: reply(action), error: null };
			return { status: 200, headers: {}, arrayBuffer: new ArrayBuffer(0), text: '', json };
		},
	});
	return { client: createFileSyncClient(anki), actions };
}

describe('file sync', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('checks configuration once and isolates failed additions without shifting IDs', async () => {
		const { client, actions } = fixture((action) => {
			switch (action) {
				case 'version': return 6;
				case 'modelNames': return [DEFAULT_SETTINGS.clozeModelName];
				case 'modelFieldNames': return ['Content', 'Note', 'ObsidianURI'];
				case 'deckNames': return [];
				case 'createDeck': return 10;
				case 'multi': return [{ result: 11, error: null }, { result: null, error: 'busy' }, { result: 13, error: null }];
				default: throw new Error(action);
			}
		});
		const service = new CardSyncService(client, DEFAULT_SETTINGS);
		const cards = parseCards('{{c1::a}}\n---\n{{c1::b}}\n---\n{{c1::c}}');
		const results = await Promise.allSettled(cards.map((card, i) => service.sync({
			card, uid: 'acl-1234567' + i, filePath: 'a.md', vaultName: 'vault', title: 'a',
		})));
		expect(results).toMatchObject([
			{ status: 'fulfilled', value: { noteId: 11 } },
			{ status: 'rejected', reason: { message: 'AnkiConnect returned an error: busy' } },
			{ status: 'fulfilled', value: { noteId: 13 } },
		]);
		expect(actions).toEqual(['version', 'modelNames', 'modelFieldNames', 'deckNames', 'createDeck', 'multi']);
	});

	it('matches by ID, handles missing notes and refreshes cards after updates', async () => {
		let updated = false;
		const { client, actions } = fixture((action) => {
			if (action === 'getDecks') return { A: [11, 12], B: [31] };
			if (action === 'multi') {
				updated = true;
				return [{ result: null, error: null }];
			}
			return updated ? [{ noteId: 1, cards: [11, 12] }] : [{ noteId: 3 }, {}, { noteId: 1, cards: [11] }];
		});
		expect(await Promise.all([1, 2, 3].map((id) => client.notesInfo([id])))).toEqual([
			[{ noteId: 1, cards: [11] }], [], [{ noteId: 3 }],
		]);
		await client.updateNoteFields(1, { Content: 'updated' });
		expect(await client.notesInfo([1])).toEqual([{ noteId: 1, cards: [11, 12] }]);
		expect(await Promise.all([client.getDecks([11, 12]), client.getDecks([31])])).toEqual([{ A: [11, 12] }, { B: [31] }]);
		expect(actions).toEqual(['notesInfo', 'multi', 'notesInfo', 'getDecks']);
	});

	it('limits writes to 25 actions and preserves ordering across batches', async () => {
		let id = 0;
		const { client, actions } = fixture(() => Array.from({ length: id === 0 ? 25 : 2 }, () => ({ result: ++id, error: null })));
		const ids = await Promise.all(Array.from({ length: 27 }, () => client.addNote({
			deckName: 'Default', modelName: 'Basic', fields: {}, tags: [],
		})));
		expect(ids).toEqual(Array.from({ length: 27 }, (_, index) => index + 1));
		expect(actions).toEqual(['multi', 'multi']);
	});

	it('rejects incomplete write results without retrying', async () => {
		const { client, actions } = fixture(() => [{ result: 42, error: null }]);
		const results = await Promise.allSettled([1, 2].map((id) => client.updateNoteFields(id, {})));
		expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
		expect(actions).toEqual(['multi']);
	});

	it('keeps failed cards intact and matches reverse single-link edits with CRLF', () => {
		const source = '{{c1::a}}\r\n---\r\n{{c1::b}}\r\n---\r\n{{c1::c}}';
		const cards = parseCards(source);
		expect(cards).toHaveLength(3);
		const updates = cards.filter((_, i) => i !== 1).map((card, i) => ({ card, uid: 'acl-1234567' + i, noteId: 10 + i }));
		const expected = updates.reduceRight((text, item) => ensureCardLink(text, item.card, item, 'Anki'), source);
		expect(ensureCardLinks(source, updates, 'Anki')).toBe(expected);
		expect([...fileSyncGroups(cards.map((card) => ({ ...card, noteId: 1 })))]).toHaveLength(3);
	});
});
