import { QUIZ_STYLES, quizEffortFromStored, type QuizProvider, type AnkiCardLinkSettings } from '../types';

function isProfileRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function storedProviders(value: unknown): QuizProvider[] {
	const rows: QuizProvider[] = [];
	if (!Array.isArray(value)) return rows;
	for (const raw of value) {
		if (!isProfileRecord(raw)) continue;
		const { id, name, quizEndpoint, quizSecret, quizModel, quizEffort, style, api } = raw;
		if (typeof id !== 'string' || !id || rows.some(row => row.id === id) ||
			typeof name !== 'string' || typeof quizEndpoint !== 'string' ||
			typeof quizSecret !== 'string' || typeof quizModel !== 'string') continue;
		rows.push({ id, name, quizEndpoint, quizSecret, quizModel,
			api: api === 'messages' ? 'messages' : 'chat',
			quizEffort: quizEffortFromStored(quizEffort) ?? 'default',
			style: api === 'messages' && style !== 'plain' ? 'anthropic' : QUIZ_STYLES.find(s => s === style) ?? 'plain' });
	}
	return rows;
}

export function providersFor(settings: AnkiCardLinkSettings): QuizProvider[] {
	if (settings.quizProviders.length) return settings.quizProviders;
	const { quizEndpoint, quizSecret, quizModel, quizEffort } = settings;
	const name = quizEndpoint.split('/')[2]?.split('@').pop() ?? '';
	return [{ id: 'initial', name, quizEndpoint, quizSecret, quizModel, quizEffort, api: 'chat',
		style: quizModel || quizSecret || quizEffort !== 'default' ? 'openai' : 'plain' }];
}

export function providerLabel(profile: QuizProvider): string {
	return [profile.name.trim() || profile.quizEndpoint.split('/')[2]?.split('@').pop() || '—', profile.quizModel].filter(Boolean).join(' · ');
}

export function selectedProvider(settings: AnkiCardLinkSettings): QuizProvider {
	const rows = providersFor(settings);
	const current = rows.find(p => p.id === settings.quizProviderId) ?? rows[0];
	if (!current) throw Error('Missing provider');
	return current;
}

export function providerChanges(rows: QuizProvider[], current: QuizProvider): Partial<AnkiCardLinkSettings> {
	const { quizEndpoint, quizSecret, quizModel, quizEffort } = current;
	return { quizProviders: rows.map(p => p.id === current.id ? current : p), quizProviderId: current.id,
		quizEndpoint, quizSecret, quizModel, quizEffort };
}

export const budgets = { none: 0, low: 1024, medium: 4096, high: 8192, xhigh: 16384, max: 24576 };
