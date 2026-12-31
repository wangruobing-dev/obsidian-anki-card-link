import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/settings';
import type { AnkiCardLinkSettings, QuizProvider, QuizVendor } from '../src/types';
import {
	defaultModel, enabledModels, firstEnabledModel, migrateQuizVendors, modelGroups, newModel, newVendor, providerOf, resolveModel, storedVendors, vendored,
} from '../src/services/quiz-vendors';

function settings(patch: Partial<AnkiCardLinkSettings>): AnkiCardLinkSettings {
	return { ...DEFAULT_SETTINGS, quizVendors: [], quizDefaultModel: null, ...patch };
}

function profile(patch: Partial<QuizProvider>): QuizProvider {
	return { id: 'p1', name: '', quizEndpoint: 'https://api.example.com/v1', quizSecret: 'secret-1', quizModel: 'm1', quizEffort: 'default', style: 'openai', api: 'chat', ...patch };
}

function vendor(id: string, name: string, models: QuizVendor['models'], patch: Partial<QuizVendor> = {}): QuizVendor {
	return { id, name, endpoint: 'https://api.example.com/v1', secretRef: 'secret-1', api: 'chat', models, ...patch };
}

function model(id: string, modelId: string, patch: Partial<QuizVendor['models'][number]> = {}) {
	return { id, label: modelId, modelId, enabled: true, style: 'openai' as const, effort: 'default' as const, ...patch };
}

describe('legacy provider migration', () => {
	it('merges profiles that share endpoint, key reference and protocol into one vendor with several models', () => {
		const base = settings({
			quizProviders: [
				profile({ id: 'p1', name: 'DeepSeek', quizModel: 'deepseek-flash', style: 'openai', quizEffort: 'high' }),
				profile({ id: 'p2', name: 'DeepSeek Pro', quizModel: 'deepseek-pro', style: 'plain' }),
				profile({ id: 'p3', name: 'Kimi', quizEndpoint: 'https://api.kimi.com/v1', quizSecret: 'secret-2', quizModel: 'kimi-k3', style: 'anthropic', api: 'messages' }),
			],
			quizProviderId: 'p2',
			quizModel: 'deepseek-pro',
		});
		const migrated = migrateQuizVendors(base);
		expect(migrated.quizVendors).toHaveLength(2);
		const first = migrated.quizVendors[0];
		expect(first?.id).toBe('v-p1');
		expect(first?.name).toBe('DeepSeek');
		expect(first?.endpoint).toBe('https://api.example.com/v1');
		expect(first?.secretRef).toBe('secret-1');
		expect(first?.models.map(row => [row.id, row.modelId, row.style, row.effort])).toEqual([
			['p1', 'deepseek-flash', 'openai', 'high'],
			['p2', 'deepseek-pro', 'plain', 'default'],
		]);
		const second = migrated.quizVendors[1];
		expect(second?.id).toBe('v-p3');
		expect(second?.api).toBe('messages');
		expect(second?.models[0]?.modelId).toBe('kimi-k3');
		expect(migrated.quizDefaultModel).toEqual({ vendorId: 'v-p1', modelId: 'p2' });
	});

	it('is idempotent and keeps already saved vendors untouched', () => {
		const base = settings({ quizProviders: [profile({ id: 'p1' })] });
		const once = migrateQuizVendors(base);
		const twice = migrateQuizVendors({ ...base, ...once });
		expect(twice.quizVendors).toEqual(once.quizVendors);
		expect(twice.quizDefaultModel).toEqual(once.quizDefaultModel);
		const saved = [vendor('v-x', 'Kimi', [model('m-a', 'kimi-k3')], { secretRef: 'kimi-key' })];
		const kept = migrateQuizVendors({ ...base, quizVendors: saved, quizDefaultModel: { vendorId: 'v-x', modelId: 'm-a' } });
		expect(kept.quizVendors).toEqual(saved);
		expect(kept.quizDefaultModel).toEqual({ vendorId: 'v-x', modelId: 'm-a' });
	});

	it('synthesizes a vendor from the single-provider settings and derives the default', () => {
		const legacy = settings({ quizEndpoint: 'https://api.packy.com/v1', quizSecret: 'packy-ref', quizModel: 'deepseek-flash', quizEffort: 'high' });
		const migrated = migrateQuizVendors(legacy);
		expect(migrated.quizVendors).toEqual([{
			id: 'v-initial', name: 'api.packy.com', endpoint: 'https://api.packy.com/v1', secretRef: 'packy-ref', api: 'chat',
			models: [{ id: 'initial', label: 'deepseek-flash', modelId: 'deepseek-flash', enabled: true, style: 'openai', effort: 'high' }],
		}]);
		expect(migrated.quizDefaultModel).toEqual({ vendorId: 'v-initial', modelId: 'initial' });
	});

	it('re-derives the default when the stored reference is missing or disabled', () => {
		const vendors = [
			vendor('v1', 'One', [model('a', 'm-a', { enabled: false }), model('b', 'm-b')]),
			vendor('v2', 'Two', [model('c', 'm-c')]),
		];
		const disabled = migrateQuizVendors(settings({ quizVendors: vendors, quizDefaultModel: { vendorId: 'v1', modelId: 'a' } }));
		expect(disabled.quizDefaultModel).toEqual({ vendorId: 'v1', modelId: 'b' });
		const missing = migrateQuizVendors(settings({ quizVendors: vendors, quizDefaultModel: { vendorId: 'nope', modelId: 'x' } }));
		expect(missing.quizDefaultModel).toEqual({ vendorId: 'v1', modelId: 'b' });
		const noneEnabled = migrateQuizVendors(settings({ quizVendors: [vendor('v1', 'One', [model('a', 'm-a', { enabled: false })])] }));
		expect(noneEnabled.quizDefaultModel).toBeNull();
	});
});

describe('stored vendors validation', () => {
	it('accepts only secret references and normalizes fields', () => {
		const result = storedVendors([
			{ id: 'v1', name: ' OpenAI ', endpoint: 'https://api.openai.com/v1', secretRef: 'ref-1', apiKey: 'sk-live-should-not-survive', key: 'sk-x', api: 'messages',
				models: [
					{ id: 'm1', label: '', modelId: 'gpt-5', enabled: true, style: 'openai', effort: 'xhigh', apiKey: 'sk-model' },
					{ id: 'm1', modelId: 'duplicate-id' },
					{ id: 'm2', modelId: 'claude', style: 'plain', effort: 'bogus', enabled: false },
					{ id: 'm3', modelId: '' },
					null,
				] },
			{ id: 'v1', name: 'Duplicate vendor' },
			{ id: '', name: 'No id' },
			'junk',
		]);
		expect(result).toHaveLength(1);
		const first = result[0];
		expect(Object.keys(first ?? {}).sort()).toEqual(['api', 'endpoint', 'id', 'models', 'name', 'secretRef']);
		expect(first?.api).toBe('messages');
		expect(first?.name).toBe('OpenAI');
		expect(first?.models).toEqual([
			{ id: 'm1', label: 'gpt-5', modelId: 'gpt-5', enabled: true, style: 'anthropic', effort: 'xhigh' },
			{ id: 'm2', label: 'claude', modelId: 'claude', enabled: false, style: 'plain', effort: 'default' },
		]);
		expect(JSON.stringify(result)).not.toContain('sk-');
		expect(storedVendors('bad')).toEqual([]);
	});

	it('adapts DeepSeek endpoints to the DeepSeek reasoning levels', () => {
		const result = storedVendors([{
			id: 'deepseek', name: 'Deepseek', endpoint: 'https://api.deepseek.com', secretRef: 'ref', api: 'chat',
			models: [
				{ id: 'a', modelId: 'deepseek-flash', style: 'plain', effort: 'default' },
				{ id: 'b', modelId: 'deepseek-pro', style: 'openai', effort: 'medium' },
				{ id: 'c', modelId: 'deepseek-max', style: 'openai', effort: 'xhigh' },
				{ id: 'd', modelId: 'deepseek-low', style: 'openai', effort: 'minimal' },
				{ id: 'e', modelId: 'deepseek-high', style: 'openai', effort: 'low' },
				{ id: 'f', modelId: 'deepseek-keep', style: 'openai', effort: 'max' },
			],
		}, {
			id: 'gateway', name: 'Gateway', endpoint: 'https://cf.example.com/v1', secretRef: 'ref', api: 'chat',
			models: [{ id: 'g', modelId: 'deepseek-flash', style: 'openai', effort: 'medium' }],
		}]);
		expect(result[0]?.models.map(row => [row.style, row.effort])).toEqual([
			['deepseek', 'default'], ['deepseek', 'high'], ['deepseek', 'high'],
			['deepseek', 'low'], ['deepseek', 'low'], ['deepseek', 'max'],
		]);
		expect(result[1]?.models[0]).toMatchObject({ style: 'openai', effort: 'medium' });
		const legacy = migrateQuizVendors(settings({
			quizEndpoint: 'https://api.deepseek.com', quizSecret: 'ref', quizModel: 'deepseek-flash', quizEffort: 'high',
		}));
		expect(legacy.quizVendors[0]?.models[0]).toMatchObject({ style: 'deepseek', effort: 'high' });
	});
});

describe('model selection helpers', () => {
	const vendors = [
		vendor('v1', 'my-Deepseek', [model('a', 'deepseek-flash'), model('b', 'deepseek-pro'), model('c', 'off', { enabled: false })]),
		vendor('v2', 'Kimi', [model('d', 'deepseek-flash', { label: 'kimi-fast', style: 'anthropic', effort: 'high' })]),
		vendor('v3', 'Disabled', [model('e', 'x', { enabled: false })]),
		vendor('v4', '', [model('f', 'plain-model')], { endpoint: 'https://plain.example.com/v1' }),
	];
	const config = settings({ quizVendors: vendors });

	it('groups only enabled models by vendor and keeps same-name models apart', () => {
		const groups = modelGroups(config);
		expect(groups.map(group => group.vendorName)).toEqual(['my-Deepseek', 'Kimi', 'https://plain.example.com/v1']);
		expect(groups[0]?.options.map(option => option.label)).toEqual(['deepseek-flash', 'deepseek-pro']);
		expect(groups[1]?.options[0]).toMatchObject({ label: 'kimi-fast', modelId: 'deepseek-flash', vendorId: 'v2', style: 'anthropic', effort: 'high' });
		expect(groups[1]?.options[0]?.ref).toEqual({ vendorId: 'v2', modelId: 'd' });
		expect(groups[2]?.options[0]?.vendorName).toBe('https://plain.example.com/v1');
	});

	it('resolves models, adapts providers and falls back to the first enabled model', () => {
		expect(enabledModels(vendors[0]!)).toHaveLength(2);
		expect(firstEnabledModel(vendors)).toEqual({ vendorId: 'v1', modelId: 'a' });
		expect(resolveModel(config, { vendorId: 'v2', modelId: 'd' })?.model.modelId).toBe('deepseek-flash');
		expect(resolveModel(config, { vendorId: 'v2', modelId: 'a' })).toBeUndefined();
		expect(resolveModel(config, null)).toBeUndefined();
		const resolved = resolveModel(config, { vendorId: 'v2', modelId: 'd' });
		expect(resolved).toBeDefined();
		const provider = providerOf(resolved!.vendor, resolved!.model);
		expect(provider).toEqual({
			id: 'd', name: 'Kimi', quizEndpoint: 'https://api.example.com/v1', quizSecret: 'secret-1', quizModel: 'deepseek-flash', quizEffort: 'high', style: 'anthropic', api: 'chat',
		});
		expect(providerOf(resolved!.vendor, resolved!.model, 'low').quizEffort).toBe('low');
		expect(defaultModel(settings({ quizVendors: vendors, quizDefaultModel: { vendorId: 'v1', modelId: 'c' } }))?.model.id).toBe('a');
		expect(defaultModel(settings({ quizVendors: vendors, quizDefaultModel: { vendorId: 'v2', modelId: 'd' } }))?.model.id).toBe('d');
		expect(defaultModel(settings({ quizVendors: [] }))).toBeUndefined();
		expect(vendored(config)[0]?.id).toBe('v1');
	});

	it('creates empty vendor and model templates', () => {
		const fresh = newVendor('千问');
		expect(fresh).toMatchObject({ name: '千问', endpoint: '', secretRef: '', api: 'chat', models: [] });
		expect(fresh.id).toBeTruthy();
		expect(newModel('qwen4-max', 'gemini')).toMatchObject({ label: 'qwen4-max', modelId: 'qwen4-max', enabled: true, style: 'gemini', effort: 'default' });
	});
});
