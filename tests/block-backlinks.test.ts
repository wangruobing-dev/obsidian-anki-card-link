import { describe, expect, it } from 'vitest';
import { blockIdAt, findBlockBacklinks } from '../src/core/block-backlinks';

describe('block backlinks', () => {
	it('accepts a heading ID only at the clicked token or by line command', () => {
		const line = '#### 例4  ^5ce391  ';
		expect(blockIdAt(line, line.indexOf('^'))).toBe('5ce391');
		expect(blockIdAt(line, 3)).toBeUndefined();
		expect(blockIdAt(line, line.length)).toBeUndefined();
		expect(blockIdAt('^acl-123')).toBe('acl-123');
		expect(blockIdAt('[[判断1#^5ce391]]')).toBeUndefined();
		expect(blockIdAt('x^2')).toBeUndefined();
	});

	it('keeps each exact link and embed, resolves relative names and includes local references', () => {
		const ref = (link: string, line: number) => ({ link, position: { start: { line, col: 0 } } });
		const results = findBlockBacklinks('a.md', '5ce391', ['b.md', 'a.md', 'unknown'],
			path => path === 'a.md' ? { links: [ref('#^5ce391', 1)] } : path === 'b.md' ? {
				links: [ref('例题#^5ce391', 59), ref('例题#^5ce3910', 2), ref('other#^5ce391', 3),
					ref('#^5ce391', 4), ref('例题', 5)],
				embeds: [ref('例题#^5ce391', 9)],
			} : null, (name, source) => name === '例题' && source === 'b.md' ? 'a.md' : undefined);
		expect(results.map(item => [item.path, item.line])).toEqual([['a.md', 1], ['b.md', 9], ['b.md', 59]]);
	});
});
