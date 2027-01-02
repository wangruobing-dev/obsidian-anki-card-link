import { describe, expect, it, vi } from 'vitest';
import { parseCards } from '../src/core/card-parser';
import { formatQuiz, normalizeAnswer, parseQuiz, parseQuizPages, ready, type QuizItem } from '../src/core/quiz-import';
import { applyQuizResponse, completeQuiz, listQuizModels, probeQuizModel, quizConfig, recognizeQuiz } from '../src/services/quiz-ai';
import { DEFAULT_SETTINGS } from '../src/settings';

const exam = '1. 偶数是（ ）\nA. 3 B. 4 C. 5 D. 7\n答案：B\n解析：4 是偶数。\n\n2、选出奇数【AC】\n- A. 1\n- B. 2\n- C. 3\n【解析】奇数。';
const sample = (): QuizItem => {
	const item = parseQuiz(exam, true)[0];
	if (!item) throw Error('missing sample');
	return item;
};

describe('quiz import', () => {
	it.each([[200, 'Red.', 'ok'], [200, 'blue', 'mismatch'], [401, 'red', 'HTTP 401']] as const)(
		'checks multimodal replies for %s %s', async (status, content, expected) => {
			const result = await probeQuizModel('https://example.org/v1/', 'test', 'chosen', 'high', req => {
				expect(req.body).toContain('"reasoning_effort":"high"');
				expect(req.url).toBe('https://example.org/v1/chat/completions');
				expect(req.headers?.Authorization).toBe('Bearer test');
				expect(req.body).toContain('"model":"chosen"');
				expect(req.body).toContain('data:image/png;base64,');
				return Promise.resolve({ status, text: JSON.stringify({ choices: [{ message: { content } }] }) });
			});
			expect(result).toBe(expected);
		});
	it('loads authenticated models with a version fallback and removes duplicates', async () => {
		const urls: string[] = [];
		const ids = await listQuizModels('https://example.org/', 'test', req => {
			urls.push(req.url);
			expect(req.headers?.Authorization).toBe('Bearer test');
			return Promise.resolve(urls.length === 1 ? { status: 404, text: '' } :
				{ status: 200, text: '{"data":[{"id":"b"},{"id":"a"},{"id":"b"},{}]}' });
		});
		expect(urls).toEqual(['https://example.org/models', 'https://example.org/v1/models']);
		expect(ids).toEqual(['a', 'b']);
	});
	it('rejects insecure remote endpoints and stops on invalid credentials', async () => {
		await expect(listQuizModels('http://example.org', 'test')).rejects.toThrow('HTTPS');
		await expect(listQuizModels('https://example.org/v1/chat/completions', 'test', req => {
			expect(req.url).toBe('https://example.org/v1/models');
			return Promise.resolve({ status: 401, text: '' });
		})).rejects.toThrow('401');
	});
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

const config = { endpoint: 'https://example.org/v1', key: 'test', model: 'multi' };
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
				expect(req.body).toContain('"model":"multi"');
				expect(req.body).not.toContain('reasoning_effort');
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
		const result = await completeQuiz(q, true, [], { ...config, effort: 'none' }, signal, () => undefined, 'alt', req => {
			expect(req.body).toContain('"reasoning_effort":"none"');
			expect(req.body).toContain('"model":"alt"');
			return Promise.resolve(reply({ explanation: 'fixed' }));
		});
		expect(ready(result, true)).toBe(true);
	});
});

describe('full AI recognition', () => {
	const pdf = { text: '', images: [], pages: Array<string>(5).fill('data:image/jpeg;base64,abc') };
	const question = { stem: '1. 测试', options: ['甲', '乙'], page: 1, answer: 'A', explanation: '分析' };
	const response = (questions: unknown[], keys = {}) => Promise.resolve({ status: 200,
		text: JSON.stringify({ choices: [{ message: { content: JSON.stringify({ questions, keys }) } }] }) });
	const progress = () => undefined;
	it('groups pages with lookahead and flags conflicting end keys', async () => {
		let batch = 0;
		const rows = await recognizeQuiz(pdf, true, config, new AbortController().signal, progress, req => {
			expect((typeof req.body === 'string' ? req.body : '').match(/data:image/gu)).toHaveLength(batch ? 1 : 5);
			return batch++ ? response([], { 1: 'B' }) : response([question]);
		});
		expect(rows).toMatchObject([{ page: 0, stem: '1、测试', answer: 'B', review: true }]);
	});
	it('uses AI on raw text without local segmentation and strips answers in practice mode', async () => {
		const rows = await recognizeQuiz({ text: 'raw', images: [], pages: [] }, false, config, new AbortController().signal, progress,
			req => { expect(req.body).toContain('raw'); return response([question]); });
		expect(rows).toMatchObject([{ answer: '', explanation: '' }]);
	});
	it('detects skipped numbers and duplicates', async () => {
		const input = { ...pdf, pages: pdf.pages.slice(0, 1) };
		const signal = new AbortController().signal;
		const rows = await recognizeQuiz(input, false, config, signal, progress, () => response([question, question]));
		expect(rows.every(row => row.review)).toBe(true);
		await expect(recognizeQuiz({ ...input, pageHints: ['1. 一\n2. 二\n3. 三'] }, false, config, signal, progress,
			() => response([question]))).rejects.toThrow('2, 3');
	});
	it('stops immediately on invalid credentials and does not expose the response', async () => {
		let calls = 0;
		await expect(recognizeQuiz(pdf, true, config, new AbortController().signal, progress, () => {
			calls++;
			return Promise.resolve({ status: 401, text: 'secret' });
		})).rejects.toThrow('HTTP 401');
		expect(calls).toBe(1);
	});
	it('matches the first numbered answer after a title and instructions', () => {
		const rows = parseQuizPages(['试卷\n请选择\n1. 题目\nA. 甲\nB. 乙', '参考答案\n1.B'], true);
		expect(rows).toMatchObject([{ stem: '1、题目', answer: 'B' }]);
	});
});

describe('PDF AI repair', () => {
	it('sends the question block with its continuation and logs only metadata', async () => {
		const log = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
		try {
			const item = { ...sample(), page: 11, figure: true, review: true, source: '跨页原文\nD. 续文', stem: '分类⟦img:0⟧' };
			await completeQuiz(item, false, [{ url: 'data:image/png;base64,secretImage' }],
				{ ...config, debug: true, key: 'secretKey' }, signal, () => undefined, '', req => {
					expect(req.body).toContain('D. 续文');
					expect(req.body).toContain('secretImage');
					return Promise.resolve(reply({ stem: item.stem, options: item.options }));
				}, () => Promise.resolve());
			const logs = JSON.stringify(log.mock.calls);
			expect(logs).toContain('AI result');
			expect(logs).not.toMatch(/secretKey|secretImage|跨页原文|续文|分类/u);
		} finally {
			log.mockRestore();
		}
	});
	it('explains malformed option arrays', () => {
		for (const options of [undefined, 'A', [], ['A', '']]) {
			expect(() => applyQuizResponse(sample(), { options }, false, true)).toThrow('AI 未返回有效选项');
		}
	});
});
