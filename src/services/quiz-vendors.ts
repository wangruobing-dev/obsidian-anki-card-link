import { QUIZ_STYLES, quizEffortFromStored, type AnkiCardLinkSettings, type QuizEffort, type QuizModel, type QuizModelRef, type QuizProvider, type QuizStyle, type QuizVendor } from '../types';
import { storedProviders } from './quiz-providers';

export function isDeepSeekEndpoint(endpoint: string): boolean {
	try {
		return new URL(endpoint).hostname.toLowerCase() === 'api.deepseek.com';
	} catch {
		return false;
	}
}

// DeepSeek documents medium/xhigh as aliases of high; legacy `minimal` already
// folded into low while reading persisted values.
export function deepSeekEffort(effort: QuizEffort): QuizEffort {
	if (effort === 'medium' || effort === 'xhigh') return 'high';
	return effort;
}

export function modelSettingsForEndpoint(style: QuizStyle, effort: QuizEffort,
	api: QuizVendor['api'], endpoint: string): { style: QuizStyle; effort: QuizEffort } {
	const nextStyle: QuizStyle = api === 'chat' && isDeepSeekEndpoint(endpoint) && (style === 'plain' || style === 'openai')
		? 'deepseek'
		: style;
	return { style: nextStyle, effort: nextStyle === 'deepseek' ? deepSeekEffort(effort) : effort };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

function quizStyle(value: unknown, api: QuizVendor['api']): QuizStyle {
	if (api === 'messages' && value !== 'plain') return 'anthropic';
	return QUIZ_STYLES.find(style => style === value) ?? 'plain';
}

function storedModels(value: unknown, api: QuizVendor['api'], endpoint: string): QuizModel[] {
	const models: QuizModel[] = [];
	if (!Array.isArray(value)) return models;
	for (const raw of value) {
		if (!isRecord(raw)) continue;
		const id = text(raw.id).trim();
		const modelId = text(raw.modelId).trim();
		if (!id || !modelId || models.some(model => model.id === id)) continue;
		models.push({
			id,
			label: text(raw.label).trim() || modelId,
			modelId,
			enabled: raw.enabled !== false,
			...modelSettingsForEndpoint(quizStyle(raw.style, api), quizEffortFromStored(raw.effort) ?? 'default', api, endpoint),
		});
	}
	return models;
}

// Validates persisted vendors. Never copies raw API keys: only the secret
// storage reference (`secretRef`) is accepted.
export function storedVendors(value: unknown): QuizVendor[] {
	const vendors: QuizVendor[] = [];
	if (!Array.isArray(value)) return vendors;
	for (const raw of value) {
		if (!isRecord(raw)) continue;
		const id = text(raw.id).trim();
		if (!id || vendors.some(vendor => vendor.id === id)) continue;
		const api: QuizVendor['api'] = raw.api === 'messages' ? 'messages' : 'chat';
		const endpoint = text(raw.endpoint).trim();
		vendors.push({
			id,
			name: text(raw.name).trim(),
			endpoint,
			secretRef: text(raw.secretRef).trim(),
			api,
			models: storedModels(raw.models, api, endpoint),
		});
	}
	return vendors;
}

function uniqueId(base: string, used: Set<string>): string {
	let id = base;
	for (let n = 2; used.has(id); n++) id = base + '-' + n;
	used.add(id);
	return id;
}

function vendorName(profile: QuizProvider, zhName: boolean): string {
	return profile.name.trim() || profile.quizEndpoint.split('/')[2]?.split('@').pop() || (zhName ? '未命名供应商' : 'Unnamed provider');
}

// Legacy versions stored one model per profile. Profiles sharing the same
// endpoint, key reference and protocol are merged into one vendor so the key
// is configured once; every legacy profile becomes a model entry.
function migrateLegacy(settings: AnkiCardLinkSettings): QuizVendor[] {
	const legacy = storedProviders(settings.quizProviders);
	const profiles = legacy.length ? legacy : legacySingleProfile(settings);
	const groups = new Map<string, QuizVendor>();
	const usedVendorIds = new Set<string>();
	const usedModelIds = new Set<string>();
	for (const profile of profiles) {
		const key = [profile.quizEndpoint, profile.quizSecret, profile.api].join('\u0000');
		let vendor = groups.get(key);
		if (!vendor) {
			vendor = {
				id: uniqueId('v-' + profile.id, usedVendorIds),
				name: vendorName(profile, false),
				endpoint: profile.quizEndpoint,
				secretRef: profile.quizSecret,
				api: profile.api,
				models: [],
			};
			groups.set(key, vendor);
		}
		if (vendor.models.some(model => model.modelId === profile.quizModel && profile.quizModel)) continue;
		const modelId = uniqueId(profile.id, usedModelIds);
		vendor.models.push({
			id: modelId,
			label: profile.quizModel || 'Model',
			modelId: profile.quizModel,
			enabled: true,
			...modelSettingsForEndpoint(profile.style, profile.quizEffort, profile.api, profile.quizEndpoint),
		});
	}
	return [...groups.values()];
}

function legacySingleProfile(settings: AnkiCardLinkSettings): QuizProvider[] {
	const { quizEndpoint, quizSecret, quizModel, quizEffort } = settings;
	if (!quizEndpoint && !quizSecret && !quizModel) return [];
	const name = quizEndpoint.split('/')[2]?.split('@').pop() ?? '';
	return [{
		id: 'initial', name, quizEndpoint, quizSecret, quizModel, quizEffort, api: 'chat',
		style: quizModel || quizSecret || quizEffort !== 'default' ? 'openai' : 'plain',
	}];
}

function defaultFromLegacy(settings: AnkiCardLinkSettings, vendors: QuizVendor[]): QuizModelRef | null {
	const profiles = storedProviders(settings.quizProviders);
	const wanted = profiles.find(profile => profile.id === settings.quizProviderId) ?? profiles.find(profile => profile.quizModel === settings.quizModel);
	const modelId = wanted?.id;
	for (const vendor of vendors) {
		if (modelId) {
			const model = vendor.models.find(row => row.id === modelId && row.modelId === wanted?.quizModel);
			if (model) return { vendorId: vendor.id, modelId: model.id };
			continue;
		}
		const model = vendor.models.find(row => row.modelId === settings.quizModel);
		if (model) return { vendorId: vendor.id, modelId: model.id };
	}
	return null;
}

export function firstEnabledModel(vendors: QuizVendor[]): QuizModelRef | null {
	for (const vendor of vendors) {
		const model = vendor.models.find(row => row.enabled);
		if (model) return { vendorId: vendor.id, modelId: model.id };
	}
	return null;
}

export function modelFromRef(vendors: QuizVendor[], ref: QuizModelRef | null | undefined): { vendor: QuizVendor; model: QuizModel } | undefined {
	if (!ref) return undefined;
	const vendor = vendors.find(row => row.id === ref.vendorId);
	const model = vendor?.models.find(row => row.id === ref.modelId);
	if (!vendor || !model) return undefined;
	return { vendor, model };
}

// Idempotent migration: keeps existing vendors untouched and derives a usable
// default model from the legacy single-provider settings.
export function migrateQuizVendors(settings: AnkiCardLinkSettings): { quizVendors: QuizVendor[]; quizDefaultModel: QuizModelRef | null } {
	let vendors = storedVendors(settings.quizVendors);
	if (!vendors.length) vendors = migrateLegacy(settings);
	const current = modelFromRef(vendors, settings.quizDefaultModel);
	if (current?.model.enabled) return { quizVendors: vendors, quizDefaultModel: settings.quizDefaultModel };
	const legacy = defaultFromLegacy(settings, vendors);
	const legacyModel = modelFromRef(vendors, legacy);
	if (legacyModel?.model.enabled) return { quizVendors: vendors, quizDefaultModel: legacy };
	return { quizVendors: vendors, quizDefaultModel: firstEnabledModel(vendors) };
}

export function vendored(settings: AnkiCardLinkSettings): QuizVendor[] {
	return storedVendors(settings.quizVendors);
}

export function enabledModels(vendor: QuizVendor): QuizModel[] {
	return vendor.models.filter(model => model.enabled);
}

export interface QuizModelOption {
	vendorId: string;
	vendorName: string;
	label: string;
	modelId: string;
	style: QuizStyle;
	effort: QuizEffort;
}

export interface QuizModelGroup {
	vendorId: string;
	vendorName: string;
	options: Array<QuizModelOption & { ref: QuizModelRef }>;
}

// Model options grouped by vendor: only enabled models, same-name models from
// different vendors stay distinguishable by their group.
export function modelGroups(settings: AnkiCardLinkSettings): QuizModelGroup[] {
	const groups: QuizModelGroup[] = [];
	for (const vendor of vendored(settings)) {
		const options = enabledModels(vendor).map(model => ({
			ref: { vendorId: vendor.id, modelId: model.id },
			vendorId: vendor.id,
			vendorName: vendor.name.trim() || vendor.endpoint,
			label: model.label.trim() || model.modelId,
			modelId: model.modelId,
			style: model.style,
			effort: model.effort,
		}));
		if (options.length) groups.push({ vendorId: vendor.id, vendorName: options[0]?.vendorName ?? vendor.name, options });
	}
	return groups;
}

export function resolveModel(settings: AnkiCardLinkSettings, ref: QuizModelRef | null | undefined): { vendor: QuizVendor; model: QuizModel } | undefined {
	return modelFromRef(vendored(settings), ref);
}

export function defaultModel(settings: AnkiCardLinkSettings): { vendor: QuizVendor; model: QuizModel } | undefined {
	const current = resolveModel(settings, settings.quizDefaultModel);
	if (current?.model.enabled) return current;
	return modelFromRef(vendored(settings), firstEnabledModel(vendored(settings)));
}

// Adapts a vendor/model pair to the call shape shared with legacy profiles.
export function providerOf(vendor: QuizVendor, model: QuizModel, effort?: QuizEffort): QuizProvider {
	return {
		id: model.id,
		name: vendor.name,
		quizEndpoint: vendor.endpoint,
		quizSecret: vendor.secretRef,
		quizModel: model.modelId,
		quizEffort: effort ?? model.effort,
		style: model.style,
		api: vendor.api,
	};
}

export function newModel(modelId: string, style: QuizStyle = 'plain'): QuizModel {
	return { id: crypto.randomUUID(), label: modelId, modelId, enabled: true, style, effort: 'default' };
}

export function newVendor(name: string): QuizVendor {
	return { id: crypto.randomUUID(), name, endpoint: '', secretRef: '', api: 'chat', models: [] };
}
