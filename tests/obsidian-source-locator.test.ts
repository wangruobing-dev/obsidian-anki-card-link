import { describe, expect, it, vi } from 'vitest';
import { CardLocationIndex } from '../src/services/card-location-index';
import {
	ObsidianSourceLocator,
	type ObsidianSourceHost,
	type SourceEditor,
	type SourceFile,
} from '../src/services/obsidian-source-locator';
import { buildCardSyntax } from '../src/core/card-syntax';
import { CLOZE_REGION_END, CLOZE_REGION_START } from '../src/core/cloze-region';

class FakeHost implements ObsidianSourceHost {
	vaultName = '若冰的知识库';
	files = new Map<string, string>();
	opened: string[] = [];
	cursors: Array<{ line: number; ch: number }> = [];
	scrolls: number[] = [];
	provideEditor = true;

	getVaultName(): string { return this.vaultName; }
	getFile(path: string): SourceFile | undefined { return this.files.has(path) ? { path } : undefined; }
	async readFile(file: SourceFile): Promise<string> { return this.files.get(file.path) ?? ''; }
	async openFile(file: SourceFile): Promise<SourceEditor | undefined> {
		this.opened.push(file.path);
		if (!this.provideEditor) return undefined;
		return {
			setCursor: (position) => this.cursors.push(position),
			scrollIntoView: (range) => this.scrolls.push(range.from.line),
		};
	}
}

const markdown = '# 标题\n问题\n?\n答案\n\n[Open](obsidian://anki-card-link?type=nid&value=10&uid=acl-1234abcd&v=2)';

describe('Obsidian source locator', () => {
	it('opens a legacy form-encoded path without a local index', async () => {
		const host = new FakeHost();
		host.files.set('程序/java小技巧/MD5 base64 hex的区别.md', markdown);
		const result = await new ObsidianSourceLocator(host, new CardLocationIndex()).open({
			vaultName: host.vaultName, filePath: '程序/java小技巧/MD5+base64+hex的区别.md', uid: 'acl-1234abcd',
		});
		expect(result).toEqual({ path: '程序/java小技巧/MD5 base64 hex的区别.md', line: 1, positioned: true });
		expect(host.cursors).toEqual([{ line: 1, ch: 0 }]);
	});

	it('prefers a literal plus filename when it contains the requested UID', async () => {
		const host = new FakeHost();
		host.files.set('a+b.md', markdown);
		host.files.set('a b.md', markdown);
		host.files.set('indexed.md', markdown);
		const index = new CardLocationIndex({ 'acl-1234abcd': { path: 'indexed.md', updatedAt: 1 } });
		const result = await new ObsidianSourceLocator(host, index).open({ vaultName: host.vaultName, filePath: 'a+b.md', uid: 'acl-1234abcd' });
		expect(result.path).toBe('a+b.md');
	});

	it('continues to the space filename when the literal plus file has a different UID', async () => {
		const host = new FakeHost();
		host.files.set('a+b.md', markdown.replace('acl-1234abcd', 'acl-87654321'));
		host.files.set('a b.md', markdown);
		const result = await new ObsidianSourceLocator(host, new CardLocationIndex()).open({ vaultName: host.vaultName, filePath: 'a+b.md', uid: 'acl-1234abcd' });
		expect(result.path).toBe('a b.md');
		expect(host.opened).toEqual(['a b.md']);
	});

	it('prefers the indexed UID match over the space fallback when the URI file has no match', async () => {
		const host = new FakeHost();
		host.files.set('a+b.md', 'unrelated file');
		host.files.set('indexed.md', markdown);
		host.files.set('a b.md', markdown);
		const index = new CardLocationIndex({ 'acl-1234abcd': { path: 'indexed.md', updatedAt: 1 } });
		const result = await new ObsidianSourceLocator(host, index).open({ vaultName: host.vaultName, filePath: 'a+b.md', uid: 'acl-1234abcd' });
		expect(result.path).toBe('indexed.md');
	});

	it('continues past an indexed file without the UID to the space fallback', async () => {
		const host = new FakeHost();
		host.files.set('indexed.md', 'unrelated file');
		host.files.set('a b.md', markdown);
		const index = new CardLocationIndex({ 'acl-1234abcd': { path: 'indexed.md', updatedAt: 1 } });
		const result = await new ObsidianSourceLocator(host, index).open({ vaultName: host.vaultName, filePath: 'a+b.md', uid: 'acl-1234abcd' });
		expect(result.path).toBe('a b.md');
	});

	it('reads a repeated candidate path only once when no candidate has the UID', async () => {
		const host = new FakeHost();
		host.files.set('a.md', 'unrelated file');
		const read = vi.spyOn(host, 'readFile');
		const index = new CardLocationIndex({ 'acl-1234abcd': { path: 'a.md', updatedAt: 1 } });
		await expect(new ObsidianSourceLocator(host, index).open({ vaultName: host.vaultName, filePath: 'a.md', uid: 'acl-1234abcd' })).rejects.toMatchObject({ code: 'CARD_UID_NOT_FOUND' });
		expect(read).toHaveBeenCalledTimes(1);
		expect(host.opened).toEqual([]);
	});

	it('reports UID not found when all existing candidates have no match', async () => {
		const host = new FakeHost();
		host.files.set('a+b.md', 'unrelated file');
		host.files.set('a b.md', 'another unrelated file');
		await expect(new ObsidianSourceLocator(host, new CardLocationIndex()).open({ vaultName: host.vaultName, filePath: 'a+b.md', uid: 'acl-1234abcd' })).rejects.toMatchObject({ code: 'CARD_UID_NOT_FOUND' });
		expect(host.opened).toEqual([]);
	});

	it('reports file not found when none of the candidates exists', async () => {
		const host = new FakeHost();
		const index = new CardLocationIndex({ 'acl-1234abcd': { path: 'indexed.md', updatedAt: 1 } });
		await expect(new ObsidianSourceLocator(host, index).open({ vaultName: host.vaultName, filePath: 'a+b.md', uid: 'acl-1234abcd' })).rejects.toMatchObject({ code: 'SOURCE_FILE_NOT_FOUND' });
	});

	it.each(['a+b.md', 'indexed.md', 'a b.md'])('rejects duplicate UID in candidate %s without opening another file', async (path) => {
		const host = new FakeHost();
		host.files.set(path, `${markdown}\n\n${markdown}`);
		if (path !== 'a b.md') host.files.set('a b.md', markdown);
		const index = new CardLocationIndex({ 'acl-1234abcd': { path: 'indexed.md', updatedAt: 1 } });
		await expect(new ObsidianSourceLocator(host, index).open({ vaultName: host.vaultName, filePath: 'a+b.md', uid: 'acl-1234abcd' })).rejects.toMatchObject({ code: 'DUPLICATE_CARD_UID' });
		expect(host.opened).toEqual([]);
	});

	it('uses the URI path and positions the card start instead of the link', async () => {
		const host = new FakeHost();
		host.files.set('cards/a.md', markdown);
		const result = await new ObsidianSourceLocator(host, new CardLocationIndex()).open({ vaultName: host.vaultName, filePath: 'cards/a.md', uid: 'acl-1234abcd' });
		expect(result).toEqual({ path: 'cards/a.md', line: 1, positioned: true });
		expect(host.cursors).toEqual([{ line: 1, ch: 0 }]);
		expect(host.scrolls).toEqual([1]);
	});

	it('falls back to the local index when the URI path is stale', async () => {
		const host = new FakeHost();
		host.files.set('moved/a.md', markdown);
		const index = new CardLocationIndex({ 'acl-1234abcd': { path: 'moved/a.md', updatedAt: 1 } });
		await new ObsidianSourceLocator(host, index).open({ vaultName: host.vaultName, filePath: 'old/a.md', uid: 'acl-1234abcd' });
		expect(host.opened).toEqual(['moved/a.md']);
	});

	it('uses customized card syntax when positioning the source', async () => {
		const host = new FakeHost();
		host.files.set('a.md', '问题=>答案\n\n[Open](obsidian://anki-card-link?type=nid&value=10&uid=acl-1234abcd&v=2)');
		const syntax = buildCardSyntax({ singleLineSeparators: '=>', multiLineSeparators: 'ANSWER' });
		await new ObsidianSourceLocator(host, new CardLocationIndex(), syntax)
			.open({ vaultName: host.vaultName, filePath: 'a.md', uid: 'acl-1234abcd' });
		expect(host.cursors).toEqual([{ line: 0, ch: 0 }]);
	});

	it('opens the file but degrades cleanly when an editor is unavailable', async () => {
		const host = new FakeHost();
		host.files.set('a.md', markdown);
		host.provideEditor = false;
		await expect(new ObsidianSourceLocator(host, new CardLocationIndex()).open({ vaultName: host.vaultName, filePath: 'a.md', uid: 'acl-1234abcd' })).resolves.toMatchObject({ positioned: false });
	});

	it('positions an explicit Cloze card at its first body line instead of the HTML marker', async () => {
		const host = new FakeHost();
		host.files.set('cloze.md', `${CLOZE_REGION_START}\n\n### JVM\n{{c1::答案}}\n\n${CLOZE_REGION_END}\n\n[Open](obsidian://anki-card-link?type=nid&value=10&uid=acl-1234abcd&v=2)`);
		const result = await new ObsidianSourceLocator(host, new CardLocationIndex()).open({ vaultName: host.vaultName, filePath: 'cloze.md', uid: 'acl-1234abcd' });
		expect(result.line).toBe(2);
		expect(host.cursors).toEqual([{ line: 2, ch: 0 }]);
	});

	it('rejects vault mismatch, missing files, missing UID, and duplicate UID', async () => {
		const host = new FakeHost();
		const locator = new ObsidianSourceLocator(host, new CardLocationIndex());
		await expect(locator.open({ vaultName: '其他库', filePath: 'a.md', uid: 'acl-1234abcd' })).rejects.toMatchObject({ code: 'VAULT_MISMATCH' });
		await expect(locator.open({ vaultName: host.vaultName, filePath: 'a.md', uid: 'acl-1234abcd' })).rejects.toMatchObject({ code: 'SOURCE_FILE_NOT_FOUND' });
		host.files.set('a.md', '问题 :: 答案');
		await expect(locator.open({ vaultName: host.vaultName, filePath: 'a.md', uid: 'acl-1234abcd' })).rejects.toMatchObject({ code: 'CARD_UID_NOT_FOUND' });
		host.files.set('a.md', `${markdown}\n\n另一题 :: 答案\n\n[Open](obsidian://anki-card-link?type=nid&value=11&uid=acl-1234abcd&v=2)`);
		await expect(locator.open({ vaultName: host.vaultName, filePath: 'a.md', uid: 'acl-1234abcd' })).rejects.toMatchObject({ code: 'DUPLICATE_CARD_UID' });
	});
});

describe('Obsidian source locator anchors', () => {
	it('positions an ordinary block ID at its line', async () => {
		const host = new FakeHost();
		host.files.set('test1.md', '标题\n\n段落内容 ^628862\n\n其他段落');
		const result = await new ObsidianSourceLocator(host, new CardLocationIndex())
			.open({ vaultName: host.vaultName, filePath: 'test1.md', block: '628862' });
		expect(result).toEqual({ path: 'test1.md', line: 2, positioned: true });
		expect(host.cursors).toEqual([{ line: 2, ch: 0 }]);
	});

	it('ignores block IDs inside code fences', async () => {
		const host = new FakeHost();
		host.files.set('test1.md', '```\n^628862\n```\n真实段落 ^628862');
		const result = await new ObsidianSourceLocator(host, new CardLocationIndex())
			.open({ vaultName: host.vaultName, filePath: 'test1.md', block: '628862' });
		expect(result.line).toBe(3);
	});

	it('positions a heading with exact match before case-insensitive fallback', async () => {
		const host = new FakeHost();
		host.files.set('test1.md', '# Title\n\n正文\n\n## sub title\n\n## Sub Title');
		const locator = new ObsidianSourceLocator(host, new CardLocationIndex());
		await expect(locator.open({ vaultName: host.vaultName, filePath: 'test1.md', heading: 'Sub Title' })).resolves.toMatchObject({ line: 6 });
		await expect(locator.open({ vaultName: host.vaultName, filePath: 'test1.md', heading: 'sub title' })).resolves.toMatchObject({ line: 4 });
	});

	it('matches headings with closing hashes and collapsed spaces', async () => {
		const host = new FakeHost();
		host.files.set('test1.md', '## 标题  一 ##\n正文');
		const result = await new ObsidianSourceLocator(host, new CardLocationIndex())
			.open({ vaultName: host.vaultName, filePath: 'test1.md', heading: '标题 一' });
		expect(result.line).toBe(0);
	});

	it('opens the file without positioning when the anchor is missing', async () => {
		const host = new FakeHost();
		host.files.set('test1.md', '只有正文');
		const result = await new ObsidianSourceLocator(host, new CardLocationIndex())
			.open({ vaultName: host.vaultName, filePath: 'test1.md', block: '628862' });
		expect(result).toEqual({ path: 'test1.md', line: 0, positioned: false });
		expect(host.opened).toEqual(['test1.md']);
		expect(host.cursors).toEqual([]);
	});

	it('reports file not found for anchor requests without candidates', async () => {
		const host = new FakeHost();
		await expect(new ObsidianSourceLocator(host, new CardLocationIndex())
			.open({ vaultName: host.vaultName, filePath: 'missing.md', heading: '标题' })).rejects.toMatchObject({ code: 'SOURCE_FILE_NOT_FOUND' });
	});
});
