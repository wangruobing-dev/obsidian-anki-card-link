import { describe, expect, it } from 'vitest';
import { parseCards } from '../src/core/card-parser';
import { formatQuiz, normalizeAnswer, parseQuiz, parseQuizPages, ready, type QuizItem } from '../src/core/quiz-import';
import { applyQuizResponse, completeQuiz, quizConfig } from '../src/services/quiz-ai';
import { DEFAULT_SETTINGS } from '../src/settings';

const exam = '1. 偶数是（ ）\nA. 3 B. 4 C. 5 D. 7\n答案：B\n解析：4 是偶数。\n\n2、选出奇数【AC】\n- A. 1\n- B. 2\n- C. 3\n【解析】奇数。';
const sample = (): QuizItem => {
	const item = parseQuiz(exam, true)[0];
	if (!item) throw Error('missing sample');
	return item;
};

describe('quiz import', () => {
	it('retains an Obsidian block target at the end of a stem with a figure', () => {
		const items = parseQuiz('#### 04 · 【例4】 ^5ce391\n⟦img:0⟧\n- a\n- b', false);
		expect(formatQuiz(items, false)).toContain('04 · 【例4】 ⟦img:0⟧【】 ^5ce391\n- a');
	});
	it('retains cross-page options and requests review of the join', () => {
		const items = parseQuizPages(['1. Question\nA. one\nB. two', 'C. three\nD. four'], false);
		expect(items).toMatchObject([{ options: ['one', 'two', 'three', 'four'], review: true }]);
	});
	it('keeps conflicting source keys for manual review', () => {
		const items = parseQuizPages(['1. 原题【B】\nA. 甲 B. 乙', '参考答案\n1.A'], true);
		expect(items).toMatchObject([{ manualOnly: true, answer: 'B', review: true }]);
	});
	it('matches a separate answer key by question number and respects practice mode', () => {
		const pages = ['4. 问题\nA. 甲 B. 乙\n6. 问题\nA. 甲 B. 乙', '参考答案\n6.B 4.A'];
		expect(parseQuizPages(pages, true).map(v => v.answer)).toEqual(['A', 'B']);
		expect(parseQuizPages(pages, false).map(v => v.answer)).toEqual(['', '']);
	});
	it('preserves source keys and round trips through the card parser', () => {
		const items = parseQuiz(exam, true);
		expect(items).toHaveLength(2);
		expect(items.every(item => ready(item, true))).toBe(true);
		expect(items[0]).toMatchObject({ options: ['3', '4', '5', '7'], explanation: '4 是偶数。', answer: 'B' });
		expect(parseCards(formatQuiz(items, true))).toMatchObject([
			{ type: 'choice', correctAnswers: ['B'], options: ['3', '4', '5', '7'] },
			{ type: 'choice', correctAnswers: ['A', 'C'], options: ['1', '2', '3'] },
		]);
	});
	it('clears both fields in practice mode and never writes provenance', () => {
		const items = parseQuiz(exam, false);
		expect(items.every(item => !item.answer && !item.explanation && ready(item, false))).toBe(true);
		expect(formatQuiz(items, false)).toBe('1、偶数是【】\n- 3\n- 4\n- 5\n- 7\n\n【解析】\n\n---\n\n2、选出奇数【】\n- 1\n- 2\n- 3\n\n【解析】');
	});
	it('recognizes unnumbered questions, inline labels and full width letters', () => {
		const result = parseQuiz('选一项\nＡ．甲　Ｂ．乙 答案：A 解析：理由\n选二项\nA. 甲 B. 乙\n【答案】AB【解析】都是', true);
		expect(result).toMatchObject([{ answer: 'A', explanation: '理由' }, { answer: 'AB', explanation: '都是' }]);
	});
	it('rejects empty, invalid and duplicate keys, and incomplete questions', () => {
		expect(parseQuiz('', false)).toEqual([]);
		expect(normalizeAnswer('AA')).toBe('');
		expect(normalizeAnswer('b、a')).toBe('AB');
		for (const item of [{ ...sample(), answer: 'E' }, { ...sample(), review: true },
			{ ...sample(), options: ['1'] }, { ...sample(), explanation: '' }]) expect(ready(item, true)).toBe(false);
	});
});

const config = { endpoint: 'https://example.org/v1', key: 'test', model: 'text', vision: 'vision' };
const reply = (data: unknown) => ({ status: 200, text: JSON.stringify({ choices: [{ message: { content: JSON.stringify(data) } }] }) });
const signal = new AbortController().signal;

describe('quiz AI', () => {
	it('stops further requests when the review window closes during retry', async () => {
		const abort = new AbortController();
		let calls = 0;
		await expect(completeQuiz({ ...sample(), explanation: '' }, true, [], config, abort.signal, () => undefined, '', () => {
			calls++;
			return Promise.resolve({ status: 503, text: '' });
		}, () => {
			abort.abort();
			return Promise.resolve();
		})).rejects.toThrow();
		expect(calls).toBe(1);
	});
	it('keeps unsegmented pages local and rejects changed picture references', async () => {
		const item = { ...sample(), stem: '图 ⟦img:3⟧', review: true, manualOnly: true };
		await expect(completeQuiz(item, true, [], config, signal, () => undefined)).rejects.toThrow('Manual review');
		expect(() => applyQuizResponse(item, { stem: '⟦img:4⟧', options: item.options }, true, true)).toThrow();
	});
	it('keeps AI off by default and rejects non-local cleartext endpoints', () => {
		expect(quizConfig(DEFAULT_SETTINGS, '')).toBeUndefined();
		expect(() => quizConfig({ ...DEFAULT_SETTINGS, quizAI: true, quizEndpoint: 'http://example.org', quizModel: 'test' }, '')).toThrow();
	});
	it('fills only missing fields, retains official content, and blocks unsafe markdown', () => {
		const a = { ...sample(), explanation: '' };
		const b = { ...sample(), answer: '' };
		expect(applyQuizResponse(a, { answer: 'C', explanation: '补' }, true, false)).toMatchObject({ answer: 'B', explanation: '补' });
		expect(applyQuizResponse(b, { answer: 'B', explanation: '改' }, true, false)).toMatchObject({ answer: 'B', explanation: '4 是偶数。' });
		expect(() => applyQuizResponse(a, { explanation: '![[secret]]' }, true, false)).toThrow();
		expect(() => applyQuizResponse(b, { answer: 'G' }, true, false)).toThrow();
	});
	it('uses only referenced images for repair without solving practice items', async () => {
		const item = { ...sample(), stem: '图 ⟦img:1⟧', answer: '', explanation: '', review: true, source: 'private source' };
		const result = await completeQuiz(item, false, [{ url: 'data:image/png;base64,private' }, { url: 'data:image/png;base64,ok' }],
			config, signal, () => undefined, '', req => {
				expect(req.body).toContain('"model":"vision"');
				expect(req.body).not.toContain('private');
				expect(req.body).toContain('base64,ok');
				return Promise.resolve(reply({ stem: item.stem, options: item.options, answer: 'B', explanation: 'x' }));
			}, () => Promise.resolve());
		expect(result).toMatchObject({ answer: '', explanation: '', ai: ['OCR'] });
	});
	it('retries three times, leaves the original intact and accepts a different model', async () => {
		const attempts: number[] = [];
		const q = { ...sample(), explanation: '' };
		await expect(completeQuiz(q, true, [], config, signal, i => attempts.push(i), '',
			() => Promise.resolve(reply({})), () => Promise.resolve())).rejects.toThrow();
		expect(attempts).toEqual([0, 1, 2, 3]);
		expect(q.explanation).toBe('');
		const result = await completeQuiz(q, true, [], config, signal, () => undefined, 'alt', req => {
			expect(req.body).toContain('"model":"alt"');
			return Promise.resolve(reply({ explanation: 'fixed' }));
		});
		expect(ready(result, true)).toBe(true);
	});
});
