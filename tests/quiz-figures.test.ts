import { describe, expect, it } from 'vitest';
import { extractExamples } from '../src/core/quiz-figures';
import { formatQuiz, ready } from '../src/core/quiz-import';
import { recognizeQuiz } from '../src/services/quiz-ai';

const rows = ['课程内容', '【例1】看图', 'A B C D', '讲解', '【例】分组', '①②③④⑤⑥', 'A. 甲 B. 乙', 'C. 丙 D. 丁']
	.map((text, n) => ({ text, top: n * 100, bottom: n * 100 + 15 }));
function extract() {
	let id = 0;
	return extractExamples(rows, 0, false, (_, __, count) => Array.from({ length: count + 1 }, () => '⟦img:' + id++ + '⟧'));
}
const config = { endpoint: 'https://example.org', key: 'test', model: 'test' };
const response = (questions: unknown[]) => Promise.resolve({ status: 200,
	text: JSON.stringify({ choices: [{ message: { content: JSON.stringify({ questions }) } }] }) });

describe('illustrated examples', () => {
	it('excludes lesson text and preserves diagrams and editable options', () => {
		const items = extract();
		expect(items).toHaveLength(2);
		expect(items[0]?.options).toEqual(['⟦img:1⟧', '⟦img:2⟧', '⟦img:3⟧', '⟦img:4⟧']);
		expect(items[1]?.options).toEqual(['甲', '乙', '丙', '丁']);
		expect(items.every(q => ready(q, false))).toBe(true);
		expect(formatQuiz(items, false)).toContain('【例1】看图【】<br>⟦img:0⟧');
	});
	it('flags absent crops for review', () => {
		expect(extractExamples(rows, 0, false, () => []).every(q => q.review)).toBe(true);
	});
	it('restores source order and image choices for repeated labels', async () => {
		const examples = extract();
		const result = await recognizeQuiz({ pages: ['data:image/jpeg;base64,abc'], images: [], text: '', examples },
			false, config, new AbortController().signal, () => undefined, () =>
				response([2, 1].map(exampleId => ({ page: 1, exampleId, options: [], stem: 'test' }))));
		expect(result.map(q => q.options)).toEqual(examples.map(q => q.options));
	});
	it('uses the model crop coordinates and requires confirmation', async () => {
		const result = await recognizeQuiz({ pages: ['data:image/jpeg;base64,abc'], images: [], text: '',
			crop: (page, bounds) => {
				expect(page).toBe(0);
				expect(bounds).toEqual([10, 20, 500, 200]);
				return Promise.resolve('⟦img:0⟧');
			} }, false, config, new AbortController().signal, () => undefined, () =>
			response([{ page: 1, stem: '原题', options: ['甲', '乙'], figures: [{ field: 'stem', bounds: [10, 20, 500, 200] }] }]));
		expect(result[0]).toMatchObject({ stem: '原题⟦img:0⟧', review: true });
	});
});
