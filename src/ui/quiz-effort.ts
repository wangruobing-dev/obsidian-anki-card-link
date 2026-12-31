import { DEEPSEEK_EFFORTS, QUIZ_EFFORTS, type QuizEffort, type QuizStyle } from '../types';
import { budgets } from '../services/quiz-providers';

const labels: Record<QuizEffort, [string, string]> = {
	default: ['模型默认', 'Model default'],
	none: ['关闭', 'Off'],
	low: ['低', 'Low'],
	medium: ['中', 'Medium'],
	high: ['高', 'High'],
	xhigh: ['极高', 'Extra high'],
	max: ['Max', 'Max'],
};

export function effortLabel(level: QuizEffort, zh: boolean): string {
	return labels[level][zh ? 0 : 1];
}

export function styleLabel(style: QuizStyle, zh: boolean): string {
	if (style === 'openai') return 'OpenAI · reasoning_effort';
	if (style === 'deepseek') return 'DeepSeek · reasoning_effort';
	if (style === 'gemini') return 'Gemini · thinking budget';
	if (style === 'anthropic') return zh ? 'Anthropic · 自适应思考 + effort' : 'Anthropic · adaptive + effort';
	return zh ? '非推理模型 / 默认' : 'Non-reasoning / default';
}

export function styleChoices(api: 'chat' | 'messages' = 'chat'): QuizStyle[] {
	return api === 'messages' ? ['anthropic', 'plain'] : ['plain', 'openai', 'deepseek', 'gemini', 'anthropic'];
}

export function effortChoices(style: QuizStyle): readonly QuizEffort[] {
	if (style === 'plain') return ['default'];
	if (style === 'deepseek') return DEEPSEEK_EFFORTS;
	return QUIZ_EFFORTS;
}

export function fillStyleSelect(select: HTMLSelectElement, zh: boolean, style: QuizStyle, api: 'chat' | 'messages' = 'chat'): void {
	select.empty();
	for (const key of styleChoices(api)) select.createEl('option', { text: styleLabel(key, zh), value: key });
	select.value = styleChoices(api).includes(style) ? style : styleChoices(api)[0] ?? 'plain';
}

// `marked` is the saved default of the chosen model; it is labelled so the
// user can always return to it after a temporary change.
export function fillEffortSelect(select: HTMLSelectElement, zh: boolean, style: QuizStyle, value: QuizEffort, marked?: QuizEffort): void {
	select.empty();
	const levels = effortChoices(style);
	for (const level of levels) {
		const budget = style === 'gemini' && level !== 'default' ? ' · ' + budgets[level] : '';
		const suffix = marked === level ? (zh ? '（默认）' : ' (default)') : '';
		select.createEl('option', { text: effortLabel(level, zh) + budget + suffix, value: level });
	}
	select.value = levels.includes(value) ? value : 'default';
}
