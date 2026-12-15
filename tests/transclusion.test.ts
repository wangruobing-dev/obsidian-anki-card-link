import { describe, expect, it } from 'vitest';
import { extractTransclusion } from '../src/core/transclusion';

const note = '今天的天气不错  ^8f3453\n\n\n## 真的吗\n\n^2ae33b\nfsfsdffsdf\nfsfd\n';

describe('Embed transclusion extraction', () => {
	it('extracts the block paragraph without the trailing block ID', () => {
		expect(extractTransclusion(note, '^8f3453')).toBe('今天的天气不错');
	});

	it('excludes frontmatter adjacent to the embedded block', () => {
		expect(extractTransclusion('---\ntags:\n  - anki-card-link\n---\n今天的天气不错  ^8f3453\n', '^8f3453'))
			.toBe('今天的天气不错');
	});

	it('extracts a standalone block ID paragraph without leaving an empty line', () => {
		expect(extractTransclusion(note, '^2ae33b')).toBe('fsfsdffsdf\nfsfd');
	});

	it('extracts multi-line paragraphs around the block ID', () => {
		expect(extractTransclusion('第一行\n第二行 ^x\n第三行\n\n无关段落', '^x')).toBe('第一行\n第二行\n第三行');
	});

	it('extracts a heading section up to the next same-level heading', () => {
		expect(extractTransclusion(note, '真的吗')).toBe('## 真的吗\n\n^2ae33b\nfsfsdffsdf\nfsfd');
		expect(extractTransclusion('## A\na\n\n### A1\nb\n\n## B\nc', 'A')).toBe('## A\na\n\n### A1\nb');
	});

	it('falls back to case-insensitive heading match', () => {
		expect(extractTransclusion('## Sub Title\n正文', 'sub title')).toBe('## Sub Title\n正文');
	});

	it('extracts the whole note without frontmatter when no subpath is given', () => {
		expect(extractTransclusion('---\ntags:\n  - anki-card-link\n---\n正文\n第二段', undefined)).toBe('正文\n第二段');
		expect(extractTransclusion('正文', undefined)).toBe('正文');
	});

	it('returns undefined for missing blocks, headings and fenced block IDs', () => {
		expect(extractTransclusion(note, '^missing')).toBeUndefined();
		expect(extractTransclusion(note, '不存在')).toBeUndefined();
		expect(extractTransclusion('```\n^8f3453\n```', '^8f3453')).toBeUndefined();
		expect(extractTransclusion(note, '^')).toBeUndefined();
	});
});