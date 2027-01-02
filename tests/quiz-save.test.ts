import { describe, expect, it } from 'vitest';
import { blankItem } from '../src/core/quiz-import';
import { planQuizNotes, writeQuiz, quizSuffix } from '../src/services/quiz-save';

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

describe('append to current note', () => {
	it('keeps the existing text and avoids repeated separators', () => {
		expect(quizSuffix('', '# 第一份')).toBe('# 第一份\n');
		expect(quizSuffix('旧题', '# 第二份')).toBe('\n\n---\n\n# 第二份\n');
		expect(quizSuffix('旧题\n\n---\n', '# 第二份')).toBe('\n# 第二份\n');
	});
	it.each(['source', 'preview'])('appends once with the filename in %s mode', async mode => {
		let content = '原笔记';
		const file = { path: '复习/判断.md' };
		const view = { file, getMode: () => mode, editor: {
			getValue: () => content,
			offsetToPos: (offset: number) => ({ line: 0, ch: offset }),
			replaceRange: (text: string, pos: { ch: number }) => {
				expect(pos.ch).toBe(content.length);
				content += text;
			},
		} };
		const app = { vault: {
			getAbstractFileByPath: () => file,
			process: (target: unknown, change: (old: string) => string) => {
				expect(target).toBe(file);
				content = change(content);
				return Promise.resolve(content);
			},
		} };
		const input = { ...group('理论讲练-判断2.pdf', 'A'), images: [{ url: '', link: '![[图.png]]' }] };
		// @ts-expect-error Minimal Obsidian view and file doubles.
		const [note] = planQuizNotes([input], false, { view, file, append: true }, true);
		if (!note) throw Error('missing note');
		content += '补充';
		// @ts-expect-error Minimal vault double.
		const save = () => writeQuiz(app, note, new AbortController().signal, true);
		await save();
		expect(content).toBe('原笔记补充\n\n---\n\n# 理论讲练-判断2\n\n1、题目![[图.png]]【】\n- 甲\n- 乙\n\n【解析】\n');
		view.file = { path: '另一篇.md' };
		await expect(save()).rejects.toThrow('目标笔记已切换');
		expect(content.match(/# 理论讲练/gu)).toHaveLength(1);
	});
});
