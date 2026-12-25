import { describe, expect, it, vi } from 'vitest';
import { buildCardLink } from '../src/core/card-link';
import { buildOpenObsidianUri } from '../src/core/open-source-uri';
import { collectDeleteTargets, deleteLinkedNotes } from '../src/services/card-delete';
import { DEFAULT_SETTINGS as settings } from '../src/settings';

const uid = 'acl-12345678';
const path = 'Folder/Test.md';
const button = buildCardLink(42, uid, 'Anki');
const markdown = 'Front\r\n?\r\nBack\r\n\r\n' + button + '\r\n';
const uri = buildOpenObsidianUri({ vaultName: 'Vault', filePath: path, uid });
const note = {
	noteId: 42, modelName: settings.basicModelName, cards: [7, 8], tags: [],
	fields: { ObsidianURI: { order: 0, value: uri } },
};

function fixture(text = markdown) {
	const source = { path, text, read: vi.fn(async () => text), replace: vi.fn(async () => true) };
	const targets = collectDeleteTargets(source, settings);
	const client = {
		notesInfo: vi.fn().mockResolvedValueOnce([note]).mockResolvedValue([{}]),
		deleteNotes: vi.fn(async () => undefined),
	};
	return { source, targets, client, run: () => deleteLinkedNotes(targets, client, settings, 'Vault') };
}

describe('linked note deletion', () => {
	it('lists choice and cloze buttons separately even after removing the blanks', () => {
		const choice = buildCardLink(42, uid, 'Anki-选择题');
		const cloze = buildCardLink(43, 'acl-abcdefgh', 'Anki-填空题');
		for (const answer of ['{{c1::连接}}', '连接']) {
			const { targets } = fixture(['【例1】题目【B】。', '- 联接', '- 联结', '【解析】', answer, '', choice, cloze].join('\n'));
			expect(targets.map(t => [t.card.type, t.noteId, t.line])).toEqual([['choice', 42, 6], ['cloze', 43, 7]]);
		}
	});

	it('limits the cursor command to one card and ignores unsynced cards', () => {
		const { source, targets } = fixture(markdown + '\nOther\n?\nAnswer\n\n' + buildCardLink(43, 'acl-abcdefgh', 'Anki'));
		expect(targets.map((item) => item.noteId)).toEqual([42, 43]);
		expect(collectDeleteTargets(source, settings, 2).map((item) => item.noteId)).toEqual([42]);
		expect(fixture('Front\n?\nBack').targets).toEqual([]);
	});

	it('removes only a confirmed button and preserves CRLF and the original text', async () => {
		const { run, source, client, targets } = fixture();
		expect(await run()).toEqual({ deleted: targets, cleaned: targets, errors: [] });
		expect(client.deleteNotes).toHaveBeenCalledWith([42]);
		expect(source.replace).toHaveBeenCalledWith(markdown, markdown.replace(button + '\r\n', ''));
	});

	it.each([
		{}, { ...note, noteId: 43 }, { ...note, modelName: 'Other' },
		...[uri.replace(uid, 'acl-abcdefgh'), uri.replace('Vault', 'Other'), uri.replace('Test', 'Copy'), 'bad']
			.map((value) => ({ ...note, fields: { ObsidianURI: { order: 0, value } } })),
	])('skips a missing or mismatched note %#', async (candidate) => {
		const { client, source, run } = fixture();
		client.notesInfo.mockReset().mockResolvedValue([candidate]);
		await run();
		expect(client.deleteNotes).not.toHaveBeenCalled();
		expect(source.replace).not.toHaveBeenCalled();
	});

	it('rejects conflicting IDs across files and changed source text', async () => {
		const { client, source, targets, run } = fixture();
		await deleteLinkedNotes([...targets, ...fixture().targets], client, settings, 'Vault');
		source.read.mockResolvedValue('changed');
		await run();
		expect(client.deleteNotes).not.toHaveBeenCalled();
	});

	it('keeps buttons on failed or unconfirmed deletion', async () => {
		const { source, client, run } = fixture();
		client.deleteNotes.mockRejectedValueOnce(new Error('offline'));
		expect((await run()).errors).toHaveLength(1);
		client.notesInfo.mockResolvedValue([note]);
		expect((await run()).deleted).toEqual([]);
		expect(source.replace).not.toHaveBeenCalled();
	});

	it('cleans only the confirmed subset of a batch and keeps other buttons intact', async () => {
		const next = buildCardLink(43, 'acl-abcdefgh', 'Anki');
		const text = markdown + '\nOther\n?\nAnswer\n\n' + next;
		const { source, client, run } = fixture(text);
		const other = {
			...note, noteId: 43,
			fields: { ObsidianURI: { order: 0, value: uri.replace(uid, 'acl-abcdefgh') } },
		};
		client.notesInfo.mockReset().mockResolvedValueOnce([note, other]).mockResolvedValueOnce([{}, other]);
		const result = await run();
		expect(client.deleteNotes).toHaveBeenCalledWith([42, 43]);
		expect(result.cleaned.map((item) => item.noteId)).toEqual([42]);
		expect(source.replace).toHaveBeenCalledWith(text, text.replace(button + '\r\n', ''));
	});

	it('reports a local write conflict after successful deletion', async () => {
		const { source, targets, run } = fixture();
		source.replace.mockResolvedValue(false);
		expect(await run()).toEqual({ deleted: targets, cleaned: [], errors: [] });
	});
});
