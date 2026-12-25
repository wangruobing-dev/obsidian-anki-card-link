// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
vi.mock('obsidian', () => ({ MarkdownRenderer: {} }));
import { wrapRenderedTextWithMask } from '../src/reading-review/mask-dom';
import type { ReadingReviewMask } from '../src/reading-review/mask-model';

Object.assign(globalThis, { createEl: (tag: string) => document.createElement(tag) });
const labels = { cloze: 'cloze', back: 'back' };
const mask: ReadingReviewMask = { id: 'test', kind: 'back', display: 'block', cardType: 'choice', startLine: 0, endLine: 1, startColumn: 0, endColumn: 0, answer: '【解析】\n![[image.png]]', matchText: '' };

describe('rendered explanation masks', () => {
	it('masks inline and trailing block embeds without consuming the option', () => {
		const root = document.createElement('div');
		root.innerHTML = '<li>选项<br>【解析】<span class="internal-embed"><blockquote>提示<img></blockquote></span><mark>结论</mark><span class="internal-embed"></span></li>';
		const answer = '【解析】![[笔记#^a]]==🔵结论==\n![[笔记#^b]]';
		expect(wrapRenderedTextWithMask(root, { ...mask, answer }, labels)).toBe(true);
		expect(root.querySelectorAll('.acl-review-mask .internal-embed')).toHaveLength(2);
		expect(root.querySelector('.acl-review-mask')?.textContent).toBe('【解析】提示结论');
	});
	it.each([
		['> 提示', '<blockquote>提示</blockquote>'],
		['| A | B |\n| --- | --- |\n| C | D |', '<table><tr><th>A</th><th>B</th></tr><tr><td>C</td><td>D</td></tr></table>'],
		['![[笔记#^a]]', '<span class="internal-embed">引用</span>'],
	])('covers a separate explanation section %s', (answer, html) => {
		const root = document.createElement('div');
		root.append(...Array.from(new DOMParser().parseFromString(html, 'text/html').body.childNodes));
		expect(wrapRenderedTextWithMask(root, { ...mask, answer }, labels)).toBe(true);
		expect(root.querySelector('.acl-review-mask')?.textContent).toBe(root.textContent);
	});
	it.each(['🔴', '🟥', '🟠', '🟧', '🟡', '🟨', '🟢', '🟩', '🔵', '🟦', '🟣', '🟪'])('hides explanations with the %s highlight marker', (color) => {
		const root = document.createElement('div');
		root.innerHTML = '<ul><li>option\n【解析】\n<mark>重点</mark> 🔴普通文字</li></ul>';
		const explanation = { ...mask, answer: `【解析】\n==${color}重点== 🔴普通文字` };
		expect(wrapRenderedTextWithMask(root, explanation, labels)).toBe(true);
		expect(root.querySelector('.acl-review-mask')?.textContent).toBe('【解析】\n重点 🔴普通文字');
		expect(root.querySelector('.acl-review-mask')?.textContent).not.toContain('option');
	});
	it('also matches a highlight whose color marker remains in the rendered text', () => {
		const root = document.createElement('div');
		root.innerHTML = '<ul><li>option\n【解析】<mark>🔴重点</mark></li></ul>';
		expect(wrapRenderedTextWithMask(root, { ...mask, answer: '【解析】==🔴重点==' }, labels)).toBe(true);
	});
	it('hides highlighted explanation text immediately after the last option', () => {
		const root = document.createElement('div');
		root.innerHTML = '<ul><li>first</li><li>last option\n【解析】错误\n分析文字\n<mark>重点内容</mark></li></ul>';
		const explanation = { ...mask, answer: '【解析】错误\n分析文字\n==重点内容==' };
		expect(wrapRenderedTextWithMask(root, explanation, labels)).toBe(true);
		expect(root.querySelector('.acl-review-mask')?.textContent).toContain('重点内容');
		expect(root.querySelector('.acl-review-mask')?.textContent).not.toContain('last option');
		expect(root.querySelector('li:last-child')?.textContent).toContain('last option');
	});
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

it('keeps both deletions hidden inside a revealed choice explanation with a highlighted answer and image', () => {
	const root = createEl('div');
	const line = createEl('p');
	line.append('联接：={{c1::连接}}，多用于{{c1::');
	const mark = createEl('mark');
	mark.textContent = '具体';
	line.append(mark, '::提示}}的事物', createEl('img'));
	root.append(line);
	const answer = '联接：={{c1::连接}}，多用于{{c1::==具体==::提示}}的事物\n![[image.png]]';
	expect(wrapRenderedTextWithMask(root, { ...mask, answer, mixedGroup: 'mixed-0' }, labels)).toBe(true);
	const outer = root.querySelector('[data-acl-group]');
	outer?.classList.add('acl-review-mask--revealed');
	const children = outer?.querySelectorAll('[data-acl-review-kind="cloze"]');
	expect(children).toHaveLength(2);
	expect(children?.[0]?.textContent).toBe('连接');
	expect(children?.[1]?.querySelector('mark')?.textContent).toBe('具体');
	expect(children?.[1]?.querySelector('.acl-review-mask__hint')?.textContent).toBe('提示');
	expect(outer?.querySelector('img')).toBeTruthy();
	expect(outer?.textContent).not.toContain('{{');
});
