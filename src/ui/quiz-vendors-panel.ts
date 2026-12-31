import { Notice, SecretComponent, Setting, setIcon, type App } from 'obsidian';
import { listQuizModels } from '../services/quiz-ai';
import { deepSeekEffort, enabledModels, isDeepSeekEndpoint, migrateQuizVendors } from '../services/quiz-vendors';
import type { AnkiCardLinkSettings, QuizModel, QuizStyle, QuizVendor } from '../types';
import { QuizConnectivityModal } from './quiz-connectivity-modal';
import { effortChoices, fillEffortSelect, fillStyleSelect } from './quiz-effort';
import { QuizManualModelModal, QuizModelPickerModal } from './quiz-model-picker-modal';
import { fillModelSelect, modelChoiceValue } from './quiz-model-select';

export interface VendorPanelHost {
	app: App;
	zh: boolean;
	settings: () => AnkiCardLinkSettings;
	save: (changes: Partial<AnkiCardLinkSettings>) => Promise<void>;
	redraw: () => void;
}

interface FetchState {
	loading: boolean;
	text: string;
}

const ENDPOINT_PRESETS: Array<[string, string]> = [
	['https://generativelanguage.googleapis.com/v1beta/openai', 'Google Gemini'],
	['https://api.anthropic.com/v1', 'Anthropic'],
	['https://api.openai.com/v1', 'OpenAI'],
	['https://api.deepseek.com', 'DeepSeek'],
	['https://dashscope.aliyuncs.com/compatible-mode/v1', '阿里云百炼（北京）'],
	['https://api.siliconflow.cn/v1', '硅基流动'],
];

// Transient UI state that survives panel redraws.
const expanded = new Set<string>();
const autoPrompted = new Set<string>();
const fetchStates = new Map<string, FetchState>();

function defaultStyleFor(vendor: Pick<QuizVendor, 'api' | 'endpoint'>): QuizStyle {
	if (vendor.api === 'messages') return 'anthropic';
	if (isDeepSeekEndpoint(vendor.endpoint)) return 'deepseek';
	if (vendor.endpoint.includes('googleapis.com')) return 'gemini';
	return 'openai';
}

async function patchVendor(host: VendorPanelHost, vendorId: string, change: (vendor: QuizVendor) => QuizVendor | undefined, redraw = false): Promise<void> {
	const settings = host.settings();
	const next = settings.quizVendors.map(vendor => vendor.id === vendorId ? change(vendor) ?? vendor : vendor);
	await host.save({ quizVendors: next });
	if (redraw) host.redraw();
}

async function removeModelAndFixDefault(host: VendorPanelHost, vendorId: string, modelId: string): Promise<void> {
	const settings = host.settings();
	const nextVendors = settings.quizVendors.map(vendor => vendor.id === vendorId
		? { ...vendor, models: vendor.models.filter(model => model.id !== modelId) }
		: vendor);
	const migrated = migrateQuizVendors({ ...settings, quizVendors: nextVendors });
	await host.save({ quizVendors: migrated.quizVendors, quizDefaultModel: migrated.quizDefaultModel });
	host.redraw();
}

function modelExists(vendor: QuizVendor, modelId: string): boolean {
	return vendor.models.some(model => model.modelId === modelId);
}

async function fetchModels(host: VendorPanelHost, vendorId: string, auto: boolean): Promise<void> {
	const zh = host.zh;
	const vendor = host.settings().quizVendors.find(row => row.id === vendorId);
	if (!vendor) return;
	if (!vendor.endpoint) {
		if (!auto) new Notice(zh ? '请先填写 API 地址。' : 'Enter the API URL first.');
		return;
	}
	if (!vendor.secretRef) {
		if (!auto) new Notice(zh ? '请先选择 API 密钥。' : 'Select an API key first.');
		return;
	}
	if (fetchStates.get(vendorId)?.loading) return;
	const key = host.app.secretStorage.getSecret(vendor.secretRef);
	if (!key) {
		fetchStates.set(vendorId, { loading: false, text: zh ? '无法读取密钥，请重新关联。' : 'Cannot read the key. Relink it.' });
		host.redraw();
		return;
	}
	fetchStates.set(vendorId, { loading: true, text: zh ? '正在获取模型…' : 'Loading models…' });
	host.redraw();
	try {
		const ids = await listQuizModels(vendor.endpoint, key, undefined, vendor.api);
		const current = host.settings().quizVendors.find(row => row.id === vendorId);
		if (!current) return;
		fetchStates.set(vendorId, { loading: false, text: ids.length
			? (zh ? '已获取 ' + ids.length + ' 个模型。' : ids.length + ' models available.')
			: (zh ? '未返回模型，可手动添加。' : 'No models returned. Add one manually.') });
		host.redraw();
		if (auto && !autoPrompted.has(vendorId)) {
			autoPrompted.add(vendorId);
			if (ids.length) openPicker(host, vendorId, ids);
		}
	} catch (error) {
		const reason = error instanceof Error ? error.message : '';
		if (!host.settings().quizVendors.some(row => row.id === vendorId)) return;
		fetchStates.set(vendorId, { loading: false, text: zh ? '获取失败：' + (reason || '网络错误') : 'Fetch failed: ' + (reason || 'network error') });
		host.redraw();
	}
}

function openPicker(host: VendorPanelHost, vendorId: string, ids: string[]): void {
	const vendor = host.settings().quizVendors.find(row => row.id === vendorId);
	if (!vendor) return;
	const zh = host.zh;
	new QuizModelPickerModal(host.app, {
		zh,
		title: (zh ? '选择要添加的模型 · ' : 'Choose models · ') + (vendor.name || vendor.endpoint),
		ids,
		existing: new Set(vendor.models.map(model => model.modelId)),
		onPick: picked => {
			void (async () => {
				const latest = host.settings().quizVendors.find(row => row.id === vendorId);
				if (!latest) return;
				const style = defaultStyleFor(latest);
				const added: QuizModel[] = picked.filter(id => !modelExists(latest, id) && id.trim())
					.map(id => ({ id: crypto.randomUUID(), label: id, modelId: id, enabled: true, style, effort: 'default' }));
				if (!added.length) return;
				await patchVendor(host, vendorId, row => ({ ...row, models: [...row.models, ...added] }), true);
			})();
		},
	}).open();
}

function openManualModel(host: VendorPanelHost, vendorId: string): void {
	const vendor = host.settings().quizVendors.find(row => row.id === vendorId);
	if (!vendor) return;
	new QuizManualModelModal(host.app, {
		zh: host.zh,
		onAdd: (label, modelId) => {
			void (async () => {
				const latest = host.settings().quizVendors.find(row => row.id === vendorId);
				if (!latest) return;
				if (modelExists(latest, modelId)) {
					new Notice(host.zh ? '该模型已存在。' : 'This model already exists.');
					return;
				}
				const model: QuizModel = { id: crypto.randomUUID(), label, modelId, enabled: true, style: defaultStyleFor(latest), effort: 'default' };
				await patchVendor(host, vendorId, row => ({ ...row, models: [...row.models, model] }), true);
			})();
		},
	}).open();
}

function renderModels(box: HTMLElement, host: VendorPanelHost, vendor: QuizVendor): void {
	const zh = host.zh;
	const head = box.createDiv({ cls: 'acl-models-head' });
	head.createSpan({ cls: 'acl-models-title', text: zh ? '模型（' + vendor.models.length + '）' : 'Models (' + vendor.models.length + ')' });
	const actions = head.createDiv({ cls: 'acl-models-actions' });
	const fetchState = fetchStates.get(vendor.id);
	const fetch = actions.createEl('button', { text: zh ? '拉取模型' : 'Fetch models', type: 'button' });
	fetch.disabled = !!fetchState?.loading;
	fetch.onclick = () => void fetchModels(host, vendor.id, false);
	actions.createEl('button', { text: zh ? '手动添加' : 'Add manually', type: 'button' }).onclick = () => openManualModel(host, vendor.id);
	const test = actions.createEl('button', { text: zh ? '连通性测试' : 'Connectivity test', type: 'button' });
	test.onclick = () => {
		const current = host.settings().quizVendors.find(row => row.id === vendor.id);
		if (!current?.endpoint) {
			new Notice(zh ? '请先填写 API 地址。' : 'Enter the API URL first.');
			return;
		}
		const key = current.secretRef ? host.app.secretStorage.getSecret(current.secretRef) : '';
		new QuizConnectivityModal(host.app, current, key, zh).open();
	};
	if (fetchState?.text) box.createDiv({ cls: 'acl-fetch-status setting-item-description', text: fetchState.text });
	if (!vendor.models.length) {
		box.createDiv({ cls: 'acl-models-empty', text: zh ? '未添加模型。填写地址和密钥后会自动拉取，也可手动添加。' : 'No models yet. Models load automatically after the URL and key are set, or add one manually.' });
		return;
	}
	for (const model of vendor.models) renderModelRow(box, host, vendor, model);
}

function renderModelRow(box: HTMLElement, host: VendorPanelHost, vendor: QuizVendor, model: QuizModel): void {
	const zh = host.zh;
	const patch = (change: Partial<QuizModel>, redraw = false) => {
		void patchVendor(host, vendor.id, row => ({
			...row,
			models: row.models.map(item => item.id === model.id ? { ...item, ...change } : item),
		}), redraw);
	};
	const row = box.createDiv({ cls: 'acl-model-row' });
	const main = row.createDiv({ cls: 'acl-model-main' });
	const label = main.createEl('input', { type: 'text', cls: 'acl-model-label', attr: { placeholder: zh ? '展示名称' : 'Display name', 'aria-label': zh ? '展示名称' : 'Display name' } });
	label.value = model.label;
	label.oninput = () => patch({ label: label.value });
	const id = main.createEl('input', { type: 'text', cls: 'acl-model-id', attr: { placeholder: zh ? '实际调用 ID' : 'Calling ID', 'aria-label': zh ? '实际调用 ID' : 'Calling ID' } });
	id.value = model.modelId;
	id.oninput = () => patch({ modelId: id.value.trim() });
	const opts = row.createDiv({ cls: 'acl-model-opts' });
	const toggle = opts.createEl('label', { cls: 'acl-model-enabled' });
	const checkbox = toggle.createEl('input', { type: 'checkbox' });
	checkbox.checked = model.enabled;
	checkbox.onchange = () => { patch({ enabled: checkbox.checked }); host.redraw(); };
	toggle.createSpan({ text: zh ? '启用' : 'Enabled' });
	const style = opts.createEl('select', { cls: 'dropdown acl-model-style', attr: { 'aria-label': zh ? '推理风格' : 'Reasoning style' } });
	fillStyleSelect(style, zh, model.style, vendor.api);
	style.onchange = () => {
		const nextStyle = style.value as QuizStyle;
		const effort = effortChoices(nextStyle).includes(model.effort)
			? model.effort
			: nextStyle === 'deepseek' ? deepSeekEffort(model.effort) : 'default';
		patch({ style: nextStyle, effort }, true);
	};
	const effort = opts.createEl('select', { cls: 'dropdown acl-model-effort', attr: { 'aria-label': zh ? '默认推理强度' : 'Default reasoning effort' } });
	fillEffortSelect(effort, zh, model.style, model.effort);
	effort.disabled = model.style === 'plain';
	effort.onchange = () => patch({ effort: effort.value as QuizModel['effort'] });
	const remove = opts.createEl('button', { type: 'button', cls: 'clickable-icon acl-model-remove', attr: { 'aria-label': zh ? '删除模型' : 'Delete model' } });
	setIcon(remove, 'trash-2');
	let confirm = false;
	remove.onclick = () => {
		if (!confirm) {
			confirm = true;
			remove.addClass('mod-warning');
			remove.setAttribute('aria-label', zh ? '再次点击确认删除' : 'Click again to confirm');
			return;
		}
		void removeModelAndFixDefault(host, vendor.id, model.id);
	};
}

function renderVendorFields(body: HTMLElement, host: VendorPanelHost, vendor: QuizVendor): void {
	const zh = host.zh;
	new Setting(body).setName(zh ? '名称' : 'Name').addText(input => {
		input.setPlaceholder(zh ? '供应商名称' : 'Provider name');
		input.setValue(vendor.name).onChange(name => void patchVendor(host, vendor.id, row => ({ ...row, name })));
	});
	const address = new Setting(body).setName(zh ? 'API 地址' : 'API base URL')
		.setDesc(zh ? '基础地址，不含 /chat/completions 或 /messages。' : 'Base URL without /chat/completions or /messages.');
	address.addText(input => {
		input.setPlaceholder('https://api.example.com').setValue(vendor.endpoint).onChange(endpoint => {
			void patchVendor(host, vendor.id, row => ({ ...row, endpoint: endpoint.trim() }));
		});
		input.inputEl.addEventListener('change', () => void fetchModels(host, vendor.id, true));
	});
	address.addDropdown(drop => {
		drop.addOption('', zh ? '自定义' : 'Custom');
		for (const [url, label] of ENDPOINT_PRESETS) drop.addOption(url, label);
		drop.setValue(ENDPOINT_PRESETS.some(([url]) => url === vendor.endpoint) ? vendor.endpoint : '');
		drop.onChange(url => {
			if (!url) return;
			const api: QuizVendor['api'] = url.includes('anthropic.com') ? 'messages' : 'chat';
			void patchVendor(host, vendor.id, row => ({ ...row, endpoint: url, api }), true);
		});
	});
	const keySetting = new Setting(body).setName(zh ? 'API 密钥（Obsidian 密钥库）' : 'API key (Obsidian secrets)');
	new SecretComponent(host.app, keySetting.controlEl).setValue(vendor.secretRef).onChange(secretRef => {
		void (async () => {
			await patchVendor(host, vendor.id, row => ({ ...row, secretRef }));
			if (secretRef.trim()) await fetchModels(host, vendor.id, true);
		})();
	});
	new Setting(body).setName(zh ? 'API 协议' : 'API protocol')
		.setDesc(zh ? '切换协议会重置各模型的推理风格。' : 'Switching the protocol resets each model reasoning style.')
		.addDropdown(drop => drop
			.addOption('chat', 'OpenAI chat completions')
			.addOption('messages', 'Anthropic messages')
			.setValue(vendor.api)
			.onChange(value => {
				const api: QuizVendor['api'] = value === 'messages' ? 'messages' : 'chat';
				const style: QuizStyle = api === 'messages' ? 'anthropic' : 'plain';
				void patchVendor(host, vendor.id, row => ({
					...row, api, models: row.models.map(model => ({ ...model, style, effort: 'default' })),
				}), true);
			}));
}

function renderVendorCard(parent: HTMLElement, host: VendorPanelHost, vendor: QuizVendor): void {
	const zh = host.zh;
	const open = expanded.has(vendor.id);
	const card = parent.createDiv({ cls: 'acl-vendor-card' + (open ? ' is-open' : '') });
	const head = card.createDiv({ cls: 'acl-vendor-head' });
	const toggle = (): void => {
		if (expanded.has(vendor.id)) expanded.delete(vendor.id);
		else expanded.add(vendor.id);
		host.redraw();
	};
	const chevron = head.createEl('button', { type: 'button', cls: 'clickable-icon acl-vendor-toggle', attr: {
		'aria-expanded': open ? 'true' : 'false', 'aria-label': zh ? (open ? '收起' : '展开') : (open ? 'Collapse' : 'Expand'),
	} });
	setIcon(chevron, open ? 'chevron-down' : 'chevron-right');
	chevron.onclick = toggle;
	const title = head.createDiv({ cls: 'acl-vendor-title' });
	title.createSpan({ cls: 'acl-vendor-name', text: vendor.name.trim() || (zh ? '未命名供应商' : 'Unnamed provider') });
	title.createSpan({ cls: 'acl-vendor-url', text: vendor.endpoint || (zh ? '未设置地址' : 'No URL') });
	head.createSpan({ cls: 'acl-vendor-badge', text: zh
		? vendor.models.length + ' 个模型 · ' + enabledModels(vendor).length + ' 启用'
		: vendor.models.length + ' models · ' + enabledModels(vendor).length + ' enabled' });
	const edit = head.createEl('button', { type: 'button', cls: 'clickable-icon', attr: { 'aria-label': zh ? '编辑供应商' : 'Edit provider' } });
	setIcon(edit, 'settings');
	edit.onclick = toggle;
	const remove = head.createEl('button', { type: 'button', cls: 'clickable-icon', attr: { 'aria-label': zh ? '删除供应商' : 'Delete provider' } });
	setIcon(remove, 'trash-2');
	let confirm = false;
	remove.onclick = () => {
		if (!confirm) {
			confirm = true;
			remove.addClass('mod-warning');
			remove.setAttribute('aria-label', zh ? '再次点击确认删除' : 'Click again to confirm');
			return;
		}
		void (async () => {
			const settings = host.settings();
			const nextVendors = settings.quizVendors.filter(row => row.id !== vendor.id);
			const migrated = migrateQuizVendors({ ...settings, quizVendors: nextVendors });
			expanded.delete(vendor.id);
			autoPrompted.delete(vendor.id);
			fetchStates.delete(vendor.id);
			await host.save({ quizVendors: migrated.quizVendors, quizDefaultModel: migrated.quizDefaultModel });
			host.redraw();
		})();
	};
	const body = card.createDiv({ cls: 'acl-vendor-body' });
	renderVendorFields(body, host, vendor);
	const models = body.createDiv({ cls: 'acl-models' });
	renderModels(models, host, vendor);
}

function renderDefaultModel(parent: HTMLElement, host: VendorPanelHost): void {
	const settings = host.settings();
	const zh = host.zh;
	const section = parent.createDiv({ cls: 'acl-default-model' });
	new Setting(section)
		.setName(zh ? '默认模型' : 'Default model')
		.setDesc(zh ? '整理选择题时默认使用该模型及其推理强度；可在整理窗口中临时调整。' : 'Used by default when organizing questions, together with its reasoning effort. Temporary changes are possible in the dialog.')
		.addDropdown(drop => {
			const choices = fillModelSelect(drop.selectEl, settings, { empty: zh ? '请先添加并启用模型' : 'Add and enable a model first' });
			drop.selectEl.value = modelChoiceValue(choices, settings.quizDefaultModel) || (choices[0]?.value ?? '');
			drop.onChange(value => {
				const choice = choices.find(item => item.value === value);
				if (choice) void host.save({ quizDefaultModel: choice.ref });
			});
		});
}

export function renderVendorPanel(container: HTMLElement, host: VendorPanelHost): void {
	const zh = host.zh;
	const settings = host.settings();
	container.empty();
	const head = container.createDiv({ cls: 'acl-vendors-head' });
	const titles = head.createDiv();
	titles.createEl('h3', { text: zh ? '供应商' : 'Providers', cls: 'acl-vendors-title' });
	titles.createDiv({ cls: 'setting-item-description', text: zh
		? '已添加 ' + settings.quizVendors.length + ' 个供应商'
		: settings.quizVendors.length + ' providers configured' });
	const add = head.createEl('button', { text: zh ? '添加供应商' : 'Add provider', type: 'button', cls: 'mod-cta' });
	add.onclick = () => {
		void (async () => {
			const current = host.settings();
			const vendor: QuizVendor = {
				id: crypto.randomUUID(),
				name: (zh ? '供应商 ' : 'Provider ') + (current.quizVendors.length + 1),
				endpoint: '', secretRef: '', api: 'chat', models: [],
			};
			expanded.add(vendor.id);
			await host.save({ quizVendors: [...current.quizVendors, vendor] });
			host.redraw();
		})();
	};
	for (const vendor of settings.quizVendors) renderVendorCard(container, host, vendor);
	if (!settings.quizVendors.length) {
		container.createDiv({ cls: 'acl-vendors-empty setting-item-description', text: zh
			? '点击「添加供应商」配置 API 地址与密钥，然后拉取或手动添加模型。'
			: 'Choose “Add provider”, enter the API URL and key, then fetch or add models.' });
	}
	renderDefaultModel(container, host);
}
