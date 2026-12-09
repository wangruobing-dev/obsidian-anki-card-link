// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
vi.mock('obsidian', () => ({ MarkdownRenderer: {} }));
import { wrapRenderedTextWithMask } from '../src/reading-review/mask-dom';
import type { ReadingReviewMask } from '../src/reading-review/mask-model';

Object.assign(globalThis, { createEl: (tag: string) => document.createElement(tag) });
const labels = { cloze: 'cloze', back: 'back' };
const mask: ReadingReviewMask = { id: 'test', kind: 'back', display: 'block', cardType: 'choice', startLine: 0, endLine: 1, startColumn: 0, endColumn: 0, answer: '【解析】\n![[image.png]]', matchText: '' };

describe('rendered explanation masks', () => {
	it('covers the image together with its explanation label', () => {
		const root = document.createElement('div');
		root.innerHTML = '<ul><li>option</li></ul><p>【解析】<br><span class="internal-embed"><img src="image.png"></span></p>';
		expect(wrapRenderedTextWithMask(root, mask, labels)).toBe(true);
		expect(root.querySelector('.acl-review-mask img')).not.toBeNull();
		expect(root.querySelector('.acl-review-mask li')).toBeNull();
	});
	it('covers an image following a label inside the last option without hiding the option', () => {
		const root = document.createElement('div');
		root.innerHTML = '<ul><li>first</li><li>last option<br>【解析】<br><span class="internal-embed"><img src="image.png"></span></li></ul>';
		expect(wrapRenderedTextWithMask(root, mask, labels)).toBe(true);
		expect(root.querySelector('.acl-review-mask img')).not.toBeNull();
		expect(root.querySelector('li:last-child')?.textContent).toContain('last option');
		expect(root.querySelector('.acl-review-mask')?.textContent).not.toContain('last option');
	});
	it('covers a standalone image in a rendered section', () => {
		const root = document.createElement('p');
		root.innerHTML = '<img src="image.png">';
		expect(wrapRenderedTextWithMask(root, { ...mask, answer: '![[image.png]]' }, labels)).toBe(true);
		expect(root.querySelector('.acl-review-mask img')).not.toBeNull();
	});
});
