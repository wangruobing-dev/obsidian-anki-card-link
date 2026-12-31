import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/settings';
import { migratePluginData } from '../src/services/plugin-data-store';
import { providerChanges, providersFor, selectedProvider } from '../src/services/quiz-providers';
import { listQuizModels, probeQuizModel, quizConfig, reasoning, recognizeQuiz } from '../src/services/quiz-ai';
import type { QuizProvider } from '../src/types';

describe('quiz providers', () => {
	const initial = { ...DEFAULT_SETTINGS, quizAI: true, quizSecret: 'first-link', quizModel: 'first' };
	const first = selectedProvider(initial);
	const other: QuizProvider = { ...first, id: '2', name: 'Second', quizEndpoint: 'https://example.org/v1',
		quizSecret: 'second-link', quizModel: 'second', style: 'gemini', quizEffort: 'high' };

	it('preserves legacy credentials by reference and switches back without mixing profiles', () => {
		expect(first.style).toBe('openai');
		const updated = { ...initial, ...providerChanges([first, other], other) };
		const settings = migratePluginData({ version: 4, settings: updated }).settings;
		expect(selectedProvider(settings)).toEqual(other);
		const restored = { ...settings, ...providerChanges(providersFor(settings), first) };
		expect(selectedProvider(restored)).toEqual(first);
		expect(restored.quizSecret).toBe('first-link');
		expect(quizConfig(restored, 'runtime-key', other)).toMatchObject({
			endpoint: other.quizEndpoint, model: 'second', effort: 'high', style: 'gemini',
		});
	});
	it('filters malformed and duplicate records and never copies raw API keys', () => {
		const settings = migratePluginData({ version: 4, settings: {
			quizProviderId: 'gone', quizProviders: [null, {}, { ...other, apiKey: 'do-not-store' }, other],
		} }).settings;
		expect(providersFor(settings)).toEqual([other]);
		expect(selectedProvider(settings)).toEqual(other);
	});
	it('uses mutually exclusive reasoning payloads', () => {
		expect(reasoning('high', 'plain')).toEqual({});
		expect(reasoning('high', 'openai')).toEqual({ reasoning_effort: 'high' });
		expect(reasoning('high', 'gemini')).toEqual({ extra_body: { google: { thinking_config: { thinking_budget: 8192 } } } });
		expect(reasoning('none', 'gemini')).toEqual({ extra_body: { google: { thinking_config: { thinking_budget: 0 } } } });
		expect(reasoning('default', 'anthropic')).toEqual({ thinking: { type: 'adaptive' } });
		expect(reasoning('none', 'anthropic')).toEqual({ thinking: { type: 'disabled' } });
		expect(reasoning('low', 'anthropic')).toEqual({ thinking: { type: 'adaptive' }, output_config: { effort: 'low' } });
		expect(reasoning('xhigh', 'openai')).toEqual({ reasoning_effort: 'xhigh' });
		expect(reasoning('max', 'openai')).toEqual({ reasoning_effort: 'max' });
		expect(reasoning('default', 'deepseek')).toEqual({});
		expect(reasoning('none', 'deepseek')).toEqual({ reasoning_effort: 'none' });
		expect(reasoning('low', 'deepseek')).toEqual({ reasoning_effort: 'low' });
		expect(reasoning('high', 'deepseek')).toEqual({ reasoning_effort: 'high' });
		expect(reasoning('max', 'deepseek')).toEqual({ reasoning_effort: 'max' });
	});
	it('folds the retired minimal effort into low when reading persisted settings', () => {
		const settings = migratePluginData({ version: 4, settings: { quizEffort: 'minimal', quizProviders: [{ ...other, quizEffort: 'minimal' }] } }).settings;
		expect(settings.quizEffort).toBe('low');
		expect(settings.quizProviders[0]?.quizEffort).toBe('low');
	});
	it('uses Messages headers and handles native model discovery and image responses', async () => {
		const endpoint = 'https://example.org/v1/messages';
		const models = await listQuizModels(endpoint, 'key', req => {
			expect(req.url).toBe('https://example.org/v1/models');
			expect(req.headers?.['x-api-key']).toBe('key');
			expect(req.headers?.Authorization).toBeUndefined();
			return Promise.resolve({ status: 200, text: '{"data":[{"id":"model"}]}' });
		}, 'messages');
		expect(models).toEqual(['model']);
		const result = await probeQuizModel(endpoint, 'key', 'model', 'high', req => {
			expect(req.url).toBe(endpoint);
			expect(req.body).toContain('"media_type":"image/png"');
			expect(req.body).toContain('"output_config":{"effort":"high"}');
			expect(req.headers?.['anthropic-version']).toBe('2023-06-01');
			return Promise.resolve({ status: 200, text: '{"content":[{"type":"text","text":"red"}]}' });
		}, { api: 'messages', style: 'anthropic' });
		expect(result).toBe('ok');
	});
	it('uses the chosen provider for full recognition', async () => {
		const config = quizConfig(initial, 'second-key', other);
		if (!config) throw Error('missing config');
		const items = await recognizeQuiz({ pages: [], text: 'test', images: [] }, false, config,
			new AbortController().signal, () => undefined, req => {
				expect(req.url).toBe(other.quizEndpoint + '/chat/completions');
				expect(req.headers?.Authorization).toBe('Bearer second-key');
				expect(req.body).toContain('"thinking_budget":8192');
				expect(req.body).not.toContain('reasoning_effort');
				const content = JSON.stringify({ questions: [{ stem: 'question', options: ['a', 'b'] }] });
				return Promise.resolve({ status: 200, text: JSON.stringify({ choices: [{ message: { content } }] }) });
			});
		expect(items).toHaveLength(1);
	});
});
