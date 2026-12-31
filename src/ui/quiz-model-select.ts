import type { AnkiCardLinkSettings, QuizModelRef } from '../types';
import { modelGroups, type QuizModelOption } from '../services/quiz-vendors';

export interface ModelChoice {
	value: string;
	ref: QuizModelRef;
	option: QuizModelOption;
}

// Fills a select with one <optgroup> per vendor, listing enabled models only.
// Option values are positional so model IDs containing "/" stay safe.
export function fillModelSelect(select: HTMLSelectElement, settings: AnkiCardLinkSettings, options: { withVendor?: boolean; empty?: string; defaultRef?: QuizModelRef | null; defaultSuffix?: string } = {}): ModelChoice[] {
	select.empty();
	const choices: ModelChoice[] = [];
	for (const group of modelGroups(settings)) {
		const optgroup = select.createEl('optgroup', { attr: { label: group.vendorName } });
		for (const option of group.options) {
			const value = 'm' + choices.length;
			const isDefault = !!options.defaultRef && options.defaultRef.vendorId === option.ref.vendorId && options.defaultRef.modelId === option.ref.modelId;
			const text = (options.withVendor ? option.label + ' · ' + option.vendorName : option.label) + (isDefault ? options.defaultSuffix ?? '' : '');
			optgroup.createEl('option', { text, value });
			choices.push({ value, ref: option.ref, option });
		}
	}
	if (!choices.length) {
		select.createEl('option', { text: options.empty ?? '', value: '' });
		select.disabled = true;
	} else {
		select.disabled = false;
	}
	return choices;
}

export function modelChoiceValue(choices: ModelChoice[], ref: QuizModelRef | null | undefined): string {
	if (!ref) return '';
	const found = choices.find(choice => choice.ref.vendorId === ref.vendorId && choice.ref.modelId === ref.modelId);
	return found?.value ?? '';
}
