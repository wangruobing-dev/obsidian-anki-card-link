import { describe, expect, it } from 'vitest';
import { continuationLength, extractExamples } from '../src/core/quiz-figures';
import { formatQuiz, ready } from '../src/core/quiz-import';
import { applyQuizResponse, completeQuiz, recognizeQuiz } from '../src/services/quiz-ai';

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

describe('illustrated page breaks', () => {
	const lines = (...values: string[]) => values.map((text, i) => ({ text, top: 50 * i, bottom: 50 * i + 10 }));
	const page = lines('【例】把图形', '分为两类', '①②③', '④⑤⑥');
	const next = lines('A. 甲 B. 乙', 'C. 丙 D. 丁', '二、关系', '【例】新题');
	it('joins just the leading choices and crops both rows of diagrams', () => {
		const length = continuationLength(page, next);
		expect(length).toBe(2);
		const [q] = extractExamples(page.concat(next.slice(0, length)), 0, false, from => {
			expect(from).toBe(60);
			return ['⟦img:0⟧'];
		});
		expect(q).toMatchObject({ stem: '【例】把图形分为两类⟦img:0⟧', options: ['甲', '乙', '丙', '丁'], review: false });
		expect(q?.source).toContain('C. 丙 D. 丁');
		expect(q?.source).not.toContain('关系');
	});
	it('preserves the entire stem and available diagram when choices are missing', () => {
		expect(extractExamples(page, 0, false, () => ['⟦img:0⟧'])[0]).toMatchObject({
			stem: '【例】把图形分为两类⟦img:0⟧', figure: true, review: true, options: [],
		});
	});
	it('supports partial choices and continued wording and rejects new questions', () => {
		expect(continuationLength([...page, ...lines('A. 甲 B. 乙')], next.slice(1))).toBe(1);
		expect(continuationLength(lines('【例】把图形'), [...lines('分为两类'), ...next])).toBe(3);
		expect(continuationLength(page, [...lines('【例2】下一题'), ...next])).toBe(0);
		expect(continuationLength(page, next.slice(1))).toBe(0);
		expect(continuationLength(page, [...lines('二、下一节'), ...next])).toBe(0);
	});
});

describe('text-first image recognition', () => {
	const images = [0, 1].map(id => ({ url: 'data:image/png;base64,' + id }));
	const text = '⟦img:0⟧\n⟦img:1⟧';
	const row = { stem: '选择最合适的一个填入问号处。好 字 安 ｜ 边 运 ？', options: ['过', '芸', '动', '适'], transcribedImages: [0, 1] };
	const signal = new AbortController().signal;
	const progress = () => undefined;
	it('keeps two original screenshots for review but writes only the grouped characters and choices', async () => {
		const items = await recognizeQuiz({ images, text, pages: [] }, false, config, signal, progress, req => {
			expect(req.body).toContain('transcribedImages');
			return response([row]);
		});
		expect(items[0]?.source).toContain(text);
		expect(formatQuiz(items, false)).toBe(row.stem + '【】\n- 过\n- 芸\n- 动\n- 适\n\n【解析】');
	});
	it('transcribes even an already complete illustrated item in smart mode', async () => {
		const item = { ...extract()[0]!, stem: text, options: row.options, source: text };
		const result = await completeQuiz(item, false, images, config, signal, progress, '', req => {
			expect(req.body).toContain('transcribedImages');
			return Promise.resolve({ status: 200, text: JSON.stringify({ choices: [{ message: { content: JSON.stringify(row) } }] }) });
		});
		expect(result).toMatchObject({ stem: row.stem, figure: false, source: text });
		await completeQuiz({ ...result, review: true }, false, images, config, signal, progress, '', req => {
			expect(req.body).toContain('data:image/png;base64,0');
			expect(req.body).toContain('data:image/png;base64,1');
			return Promise.resolve({ status: 200, text: JSON.stringify({ choices: [{ message: { content: JSON.stringify(row) } }] }) });
		}, () => Promise.resolve());
		expect(() => applyQuizResponse(item, { ...row, transcribedImages: [0] }, false, true)).toThrow('AI images');
		expect(() => applyQuizResponse(item, { ...row, transcribedImages: [0, 1, 2] }, false, true)).toThrow('AI images');
	});
	it('retains only the diagram crop and keeps the original for review', async () => {
		const items = await recognizeQuiz({ images, text, pages: [], cropImage: async (id, bounds, option) => {
			expect([id, bounds, option]).toEqual([1, [0, 20, 800, 400], false]);
			return '⟦img:2⟧';
		} }, false, config, signal, progress, () => response([{ ...row, stem: '观察⟦img:1⟧', transcribedImages: [0],
			crops: [{ id: 1, field: 'stem', bounds: [0, 20, 800, 400] }] }]));
		expect(items[0]).toMatchObject({ stem: '观察⟦img:2⟧', review: true });
		expect(items[0]?.source).toContain('⟦img:1⟧');
	});
	it('replaces PDF text options individually without overriding a real diagram', async () => {
		const examples = extract().slice(0, 1);
		const items = await recognizeQuiz({ images: [], text: '', pages: [images[0]!.url], examples },
			false, config, signal, progress, () => response([{ ...row, page: 1, exampleId: 1, transcribedImages: [1, 2, 3, 4] }]));
		expect(items[0]).toMatchObject({ stem: examples[0]?.stem, options: row.options, figure: true });
	});
});
