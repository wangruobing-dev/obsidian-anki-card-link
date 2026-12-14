import {
	TFile,
	getAllTags,
	type App,
	type MarkdownPostProcessorContext,
} from 'obsidian';
import { buildCardSyntax } from '../core/card-syntax';
import { getStrings } from '../strings';
import type { AnkiCardLinkSettings } from '../types';
import { ReadingReviewControllerRegistry } from './controller';
import { isPlainCloze, preparePlainClozes } from './mask-dom';
import { buildReadingReviewModel, shouldProcessReadingReview, type ReadingReviewMask, type ReadingReviewModel } from './mask-model';

// Detached sections and split views can share a parse, but never their DOM.
const models = new WeakMap<TFile, {
	source: string;
	single: string;
	multi: string;
	model: ReadingReviewModel;
}>();

let speculativeFile: TFile | undefined;

function getModel(file: TFile, source: string, settings: AnkiCardLinkSettings, preparing = false): ReadingReviewModel {
	if (!preparing && file === speculativeFile) speculativeFile = undefined;
	const { singleLineSeparators: single, multiLineSeparators: multi } = settings;
	const entry = models.get(file);
	if (entry && entry.source === source && entry.single === single && entry.multi === multi) {
		return entry.model;
	}
	const model = buildReadingReviewModel(source, buildCardSyntax(settings));
	// Keep only one speculative parse. Once rendered, split views can reuse it.
	if (preparing) {
		if (speculativeFile) models.delete(speculativeFile);
		speculativeFile = file;
	}
	models.set(file, { source, single, multi, model });
	return model;
}

// Obsidian sometimes omits line numbers. On plain cloze pages, look up
// only tokens present in this fragment instead of trying every mask in the DOM.
const tokenIndexes = new WeakMap<ReadingReviewModel, Map<string, ReadingReviewMask[]> | null>();

function masksWithoutLineNumbers(model: ReadingReviewModel, el: HTMLElement): ReadingReviewMask[] {
	let index = tokenIndexes.get(model);
	if (index === undefined) {
		index = new Map();
		for (const mask of model.masks) {
			if (!isPlainCloze(mask) || mask.hint !== undefined) {
				index = null;
				break;
			}
			const key = mask.matchText.replace(/\s+/gu, '');
			const matches = index.get(key);
			if (matches) matches.push(mask);
			else index.set(key, [mask]);
		}
		tokenIndexes.set(model, index);
	}
	if (!index) return model.masks;
	const tokens = el.textContent.replace(/\s+/gu, '').match(/\{\{c[1-9]\d*::[^{}]*\}\}/gu);
	if (!tokens) return [];
	const candidates = Array.from(new Set(tokens)).flatMap((token) => index.get(token) ?? []);
	return candidates.sort((a, b) => a.startLine - b.startLine || a.startColumn - b.startColumn);
}

export interface ReadingReviewProcessorHost {
	app: App;
	settings: AnkiCardLinkSettings;
	resolveReadingReviewRoot(el: HTMLElement): HTMLElement | undefined;
}

// Keep speculative work limited to the active large note. The normal processor
// still checks the actual text and syntax, including edits made while idle.
export async function prepareReadingReview(
	host: ReadingReviewProcessorHost,
	file: TFile,
	isCurrent: () => boolean,
): Promise<void> {
	if (!host.settings.readingReviewEnabled || file.stat.size < 64 * 1024 || !isCurrent()) return;
	const cache = host.app.metadataCache.getFileCache(file);
	if (!shouldProcessReadingReview(true, getAllTags(cache ?? {}))) return;
	const source = await host.app.vault.cachedRead(file);
	if (!isCurrent() || !host.settings.readingReviewEnabled) return;
	const model = getModel(file, source, host.settings, true);
	preparePlainClozes(model.masks, maskLabels(host.settings));
}

function maskLabels(settings: AnkiCardLinkSettings) {
	const { labels } = getStrings(settings.language);
	return { cloze: labels.revealReadingCloze, back: labels.revealReadingBack };
}

export async function processReadingReviewSection(
	host: ReadingReviewProcessorHost,
	registry: ReadingReviewControllerRegistry,
	el: HTMLElement,
	ctx: MarkdownPostProcessorContext,
): Promise<void> {
	if (!host.settings.readingReviewEnabled || el.closest('[data-acl-review-rendering="true"]') !== null) {
		return;
	}
	const file = host.app.vault.getAbstractFileByPath(ctx.sourcePath);
	if (!(file instanceof TFile)) {
		return;
	}
	const cache = host.app.metadataCache.getFileCache(file);
	if (!shouldProcessReadingReview(host.settings.readingReviewEnabled, getAllTags(cache ?? {}))) {
		return;
	}
	const section = ctx.getSectionInfo(el);
	const source = await host.app.vault.cachedRead(file);
	const model = getModel(file, source, host.settings);
	if (model.masks.length === 0) {
		return;
	}
	const masks = section === null ? masksWithoutLineNumbers(model, el) : model.forSection(section);
	if (masks.length === 0) return;
	const rootEl = host.resolveReadingReviewRoot(el) ?? el;
	const controller = registry.getOrCreate(rootEl, {
		sourcePath: ctx.sourcePath,
		model,
		labels: maskLabels(host.settings),
		edgeTapEnabled: host.settings.readingReviewEdgeTapEnabled,
	});
	await controller.processElement(el, masks);
}
