import { describe, expect, it } from 'vitest';
import { blankItem } from '../src/core/quiz-import';
import { planQuizNotes } from '../src/services/quiz-save';

function group(name: string, key: string) {
	return {
		name,
		items: [{ ...blankItem(), stem: '1、题目⟦img:0⟧', options: ['甲', '乙'], answer: key, explanation: '说明' }],
		images: [{ url: name }],
	};
}

describe('multiple quiz documents', () => {
	it('keeps headings in order and remaps image references without mutating the originals', () => {
		const groups = [group('第一份.pdf', 'A'), group('第二份.docx', 'B')];
		const notes = planQuizNotes(groups, true, '合集.md', true);
		expect(notes).toHaveLength(1);
		expect(notes[0]?.source).toBe('合集.md');
		expect(notes[0]?.text).toContain('# 第一份\n\n1、题目⟦img:0⟧【A】');
		expect(notes[0]?.text).toContain('\n\n---\n\n# 第二份\n\n1、题目⟦img:1⟧【B】');
		expect(notes[0]?.images.map(image => image.url)).toEqual(['第一份.pdf', '第二份.docx']);
		expect(groups[1]?.items[0]?.stem).toContain('⟦img:0⟧');
	});
	it('distinguishes duplicate basenames and omits answers in practice mode', () => {
		const notes = planQuizNotes([group('试题.pdf', 'A'), group('试题.txt', 'B')], false, '练习', true);
		expect(notes[0]?.text).toContain('# 试题 (2)');
		expect(notes[0]?.text).not.toContain('【B】');
		expect(notes[0]?.text).not.toContain('说明');
	});
	it('retains per-file media numbering and avoids headings in separate notes', () => {
		const notes = planQuizNotes([group('a.pdf', 'A'), group('b.md', 'B')], true, undefined, true);
		expect(notes.map(note => note.source)).toEqual(['a.pdf', 'b.md']);
		expect(notes[1]?.text).toMatch(/^1、题目⟦img:0⟧【B】/u);
		expect(notes[1]?.images).toEqual([{ url: 'b.md' }]);
	});
	it('checks all files before writing, including local picture ids', () => {
		const first = group('a.txt', 'B');
		const bad = group('b.md', 'A');
		bad.images = [];
		expect(() => planQuizNotes([first, bad], true, 'test', true)).toThrow('b.md');
		expect(() => planQuizNotes([first, group('b.md', '')], true, undefined, true)).toThrow('请先完成检查');
		expect(() => planQuizNotes([first], true, ' .md', true)).toThrow('请填写');
	});
});
