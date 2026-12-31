// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import type { QuizEffort } from '../src/types';
import { effortChoices, effortLabel, fillEffortSelect, fillStyleSelect, styleChoices, styleLabel } from '../src/ui/quiz-effort';

beforeAll(() => {
	const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
	proto.empty = function (this: HTMLElement) {
		this.innerHTML = '';
	};
	proto.createEl = function (this: HTMLElement, tag: string, options?: { text?: string; value?: string }) {
		const el = document.createElement(tag);
		if (options?.text !== undefined) el.textContent = options.text;
		if (options?.value !== undefined) (el as HTMLOptionElement).value = options.value;
		this.appendChild(el);
		return el;
	};
});

function options(select: HTMLSelectElement): Array<[string, string]> {
	return Array.from(select.options).map(option => [option.value, option.textContent ?? '']);
}

describe('reasoning effort choices', () => {
	it('offers the current OpenAI levels without the retired minimal level', () => {
		expect(effortChoices('openai')).toEqual(['default', 'none', 'low', 'medium', 'high', 'xhigh', 'max']);
		const select = document.createElement('select');
		fillEffortSelect(select, true, 'openai', 'high', 'high');
		expect(options(select)).toEqual([
			['default', '模型默认'], ['none', '关闭'], ['low', '低'], ['medium', '中'],
			['high', '高（默认）'], ['xhigh', '极高'], ['max', 'Max'],
		]);
		expect(select.value).toBe('high');
		expect(effortLabel('xhigh', false)).toBe('Extra high');
		expect(effortLabel('max', true)).toBe('Max');
	});

	it('limits DeepSeek to its documented levels', () => {
		expect(effortChoices('deepseek')).toEqual(['default', 'none', 'low', 'high', 'max']);
		const select = document.createElement('select');
		fillEffortSelect(select, true, 'deepseek', 'xhigh');
		expect(options(select)).toEqual([
			['default', '模型默认'], ['none', '关闭'], ['low', '低'], ['high', '高'], ['max', 'Max'],
		]);
		expect(select.value).toBe('default');
		fillEffortSelect(select, false, 'deepseek', 'low', 'low');
		expect(options(select)).toEqual([
			['default', 'Model default'], ['none', 'Off'], ['low', 'Low (default)'], ['high', 'High'], ['max', 'Max'],
		]);
		expect(effortChoices('plain')).toEqual(['default']);
	});

	it('keeps Gemini budget choices and exposes DeepSeek only for chat protocol', () => {
		const select = document.createElement('select');
		fillEffortSelect(select, true, 'gemini', 'medium');
		expect(options(select).map(([value]) => value)).toEqual(['default', 'none', 'low', 'medium', 'high', 'xhigh', 'max']);
		expect(select.options[3]?.textContent).toBe('中 · 4096');
		expect(styleChoices('chat')).toEqual(['plain', 'openai', 'deepseek', 'gemini', 'anthropic']);
		expect(styleChoices('messages')).toEqual(['anthropic', 'plain']);
		const styles = document.createElement('select');
		fillStyleSelect(styles, true, 'deepseek');
		expect(styles.value).toBe('deepseek');
		expect(styles.options[2]?.textContent).toBe('DeepSeek · reasoning_effort');
		expect(styles.options[2]?.value).toBe('deepseek');
		expect(styleLabel('deepseek', false)).toBe('DeepSeek · reasoning_effort');
		const invalid = document.createElement('select');
		const effort: QuizEffort = 'xhigh';
		fillEffortSelect(invalid, true, 'deepseek', effort, 'low');
		expect(invalid.value).toBe('default');
	});
});
