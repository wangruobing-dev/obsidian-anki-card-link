import { describe, expect, it } from 'vitest';
import { findMarkdownLinks, findWikiLinks } from '../src/core/markdown-link';

describe('Wiki link scanning', () => {
	it('scans plain, block, heading, alias and same-file links with exact spans', () => {
		const source = '前 [[test1]] 中 [[test1#^628862]] 后 [[test1#标题|别名]] 尾 [[#本地标题]]';
		const links = findWikiLinks(source);
		expect(links.map((link) => [link.target, link.subpath, link.label])).toEqual([
			['test1', undefined, 'test1'],
			['test1', '^628862', 'test1#^628862'],
			['test1', '标题', '别名'],
			['', '本地标题', '#本地标题'],
		]);
		for (const link of links) {
			expect(source.slice(link.index, link.index + link.length)).toMatch(/^\[\[.+\]\]$/u);
		}
	});

	it('treats the table-escaped pipe as an alias separator', () => {
		const links = findWikiLinks(String.raw`| [[test1\|别名]] |`);
		expect(links).toHaveLength(1);
		expect(links[0]).toMatchObject({ target: 'test1', label: '别名' });
	});

	it('trims surrounding spaces but keeps heading text', () => {
		expect(findWikiLinks('[[ test1 # 标题 一 ]]')).toMatchObject([
			{ target: 'test1', subpath: '标题 一', label: 'test1 # 标题 一' },
		]);
	});

	it('skips embeds, escaped openers, empty and multiline links', () => {
		expect(findWikiLinks('![[test1]]')).toEqual([]);
		expect(findWikiLinks(String.raw`\[[test1]]`)).toEqual([]);
		expect(findWikiLinks('[[]]')).toEqual([]);
		expect(findWikiLinks('[[test1\n]]')).toEqual([]);
		expect(findWikiLinks('[[test1]')).toEqual([]);
	});

	it('ignores escaped closing brackets inside the reference', () => {
		expect(findWikiLinks(String.raw`[[test\]]1]]`)).toMatchObject([{ target: String.raw`test\]]1` }]);
	});
});

describe('Markdown link raw destination', () => {
	it('keeps the raw target for local links while http links stay parsed', () => {
		const local = findMarkdownLinks('[文字](test1.md#^abc)')[0];
		expect(local?.destination).toBeUndefined();
		expect(local?.rawDestination).toBe('test1.md#^abc');
		const http = findMarkdownLinks('[文字](https://example.com/a)')[0];
		expect(http?.destination).toBe('https://example.com/a');
		expect(http?.rawDestination).toBe('https://example.com/a');
	});

	it('unescapes punctuation in the raw destination', () => {
		expect(findMarkdownLinks(String.raw`[文字](test\(1\).md)`)[0]?.rawDestination).toBe('test(1).md');
	});
});