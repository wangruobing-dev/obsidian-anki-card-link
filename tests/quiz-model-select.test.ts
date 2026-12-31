// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/settings';
import type { AnkiCardLinkSettings, QuizVendor } from '../src/types';
import { fillModelSelect, modelChoiceValue } from '../src/ui/quiz-model-select';

beforeAll(() => {
	const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
	proto.empty = function (this: HTMLElement) {
		this.innerHTML = '';
	};
	proto.createEl = function (this: HTMLElement, tag: string, options?: { text?: string; value?: string; attr?: Record<string, string>; cls?: string }) {
		const el = document.createElement(tag);
		if (options?.cls) el.className = options.cls;
		if (options?.attr) for (const [key, value] of Object.entries(options.attr)) el.setAttribute(key, value);
		if (options?.text !== undefined) el.textContent = options.text;
		if (options?.value !== undefined) (el as HTMLOptionElement).value = options.value;
		this.appendChild(el);
		return el;
	};
});

function vendor(id: string, name: string, models: QuizVendor['models']): QuizVendor {
	return { id, name, endpoint: 'https://api.example.com/v1', secretRef: 's', api: 'chat', models };
}

function model(id: string, modelId: string, extra: Partial<QuizVendor['models'][number]> = {}) {
	return { id, label: modelId, modelId, enabled: true, style: 'openai' as const, effort: 'default' as const, ...extra };
}

const settings: AnkiCardLinkSettings = {
	...DEFAULT_SETTINGS,
	quizDefaultModel: { vendorId: 'v1', modelId: 'a' },
	quizVendors: [
		vendor('v1', 'my-Deepseek', [model('a', 'deepseek-flash'), model('b', 'deepseek-pro'), model('c', 'off-model', { enabled: false })]),
		vendor('v2', 'Kimi', [model('d', 'kimi-k2.6'), model('e', 'kimi-k3')]),
		vendor('v3', '千问', [model('f', 'qwen4-max')]),
		vendor('v4', 'PackyCode', [model('g', 'deepseek-flash', { label: 'deepseek-flash' })]),
		vendor('v5', 'OpenAI', [model('h', 'gpt-5')]),
		vendor('v6', 'Empty', [model('i', 'disabled', { enabled: false })]),
	],
};

describe('vendor-grouped model select', () => {
	it('renders one optgroup per vendor with enabled models only', () => {
		const select = document.createElement('select');
		const choices = fillModelSelect(select, settings);
		const groups = Array.from(select.querySelectorAll('optgroup'));
		expect(groups.map(group => group.getAttribute('label'))).toEqual(['my-Deepseek', 'Kimi', '千问', 'PackyCode', 'OpenAI']);
		expect(groups[0]?.querySelectorAll('option')).toHaveLength(2);
		expect(Array.from(select.options).map(option => option.textContent)).toEqual([
			'deepseek-flash', 'deepseek-pro', 'kimi-k2.6', 'kimi-k3', 'qwen4-max', 'deepseek-flash', 'gpt-5',
		]);
		expect(choices.map(choice => choice.value)).toEqual(['m0', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6']);
		expect(select.disabled).toBe(false);
	});

	it('keeps same-name models from different vendors distinguishable and marks the default', () => {
		const select = document.createElement('select');
		document.body.append(select);
		const choices = fillModelSelect(select, settings, { withVendor: true, defaultRef: settings.quizDefaultModel, defaultSuffix: '（默认）' });
		const texts = Array.from(select.options).map(option => option.textContent);
		expect(texts[0]).toBe('deepseek-flash · my-Deepseek（默认）');
		expect(texts[5]).toBe('deepseek-flash · PackyCode');
		expect(modelChoiceValue(choices, { vendorId: 'v4', modelId: 'g' })).toBe('m5');
		expect(modelChoiceValue(choices, { vendorId: 'v1', modelId: 'a' })).toBe('m0');
		expect(modelChoiceValue(choices, { vendorId: 'v9', modelId: 'a' })).toBe('');
		expect(modelChoiceValue(choices, null)).toBe('');
		select.remove();
	});

	it('disables an empty picker and shows the given placeholder', () => {
		const select = document.createElement('select');
		const choices = fillModelSelect(select, { ...DEFAULT_SETTINGS, quizVendors: [] }, { empty: '请先在设置中添加模型' });
		expect(choices).toEqual([]);
		expect(select.disabled).toBe(true);
		expect(Array.from(select.options).map(option => option.textContent)).toEqual(['请先在设置中添加模型']);
	});
});
