import { Modal, type App } from 'obsidian';

function button(parent: HTMLElement, text: string, run: () => void, primary = false): HTMLButtonElement {
	const btn = parent.createEl('button', { text, type: 'button' });
	if (primary) btn.addClass('mod-cta');
	btn.onclick = run;
	return btn;
}

export interface ModelPickerOptions {
	zh: boolean;
	title: string;
	ids: string[];
	existing: Set<string>;
	onPick: (ids: string[]) => void;
}

// Multi-select list of models returned by the provider's /models endpoint.
export class QuizModelPickerModal extends Modal {
	private readonly selected = new Set<string>();
	private list?: HTMLElement;
	private count?: HTMLElement;

	constructor(app: App, private readonly options: ModelPickerOptions) {
		super(app);
		this.modalEl.addClass('acl-model-picker');
	}

	override onOpen(): void {
		const { zh, ids, existing } = this.options;
		this.setTitle(this.options.title);
		this.contentEl.createEl('p', {
			cls: 'setting-item-description',
			text: zh ? '勾选要添加的模型，可一次添加多个；已添加的模型不会重复出现。' : 'Tick the models to add. Several can be added at once; existing models are skipped.',
		});
		const search = this.contentEl.createEl('input', { type: 'search', cls: 'acl-model-search' });
		search.placeholder = zh ? '搜索模型 ID' : 'Search model ID';
		this.list = this.contentEl.createDiv({ cls: 'acl-model-picker-list' });
		const footer = this.contentEl.createDiv({ cls: 'acl-quiz-line' });
		this.count = footer.createSpan({ cls: 'setting-item-description' });
		button(footer, zh ? '全选' : 'Select all', () => {
			for (const id of ids) if (!existing.has(id)) this.selected.add(id);
			this.renderList(search.value);
		});
		button(footer, zh ? '取消' : 'Cancel', () => this.close());
		button(footer, zh ? '添加所选' : 'Add selected', () => {
			const picked = [...this.selected];
			this.close();
			if (picked.length) this.options.onPick(picked);
		}, true);
		search.oninput = () => this.renderList(search.value);
		this.renderList('');
	}

	private renderList(filter: string): void {
		const { zh, ids, existing } = this.options;
		const list = this.list;
		if (!list) return;
		list.empty();
		const needle = filter.trim().toLowerCase();
		const visible = ids.filter(id => !needle || id.toLowerCase().includes(needle));
		if (!visible.length) {
			list.createDiv({ cls: 'setting-item-description', text: zh ? '没有匹配的模型。' : 'No matching models.' });
		}
		for (const id of visible) {
			const row = list.createEl('label', { cls: 'acl-model-pick' });
			const box = row.createEl('input', { type: 'checkbox' });
			const used = existing.has(id);
			box.disabled = used;
			box.checked = used || this.selected.has(id);
			box.onchange = () => {
				if (box.checked) this.selected.add(id);
				else this.selected.delete(id);
				this.updateCount();
			};
			row.createSpan({ text: id });
			if (used) row.createSpan({ cls: 'acl-model-used', text: zh ? '已添加' : 'Added' });
		}
		this.updateCount();
	}

	private updateCount(): void {
		if (!this.count) return;
		this.count.setText(this.options.zh ? '已选 ' + this.selected.size + ' 个' : this.selected.size + ' selected');
	}
}

export interface ManualModelOptions {
	zh: boolean;
	onAdd: (label: string, modelId: string) => void;
}

export class QuizManualModelModal extends Modal {
	constructor(app: App, private readonly options: ManualModelOptions) {
		super(app);
		this.modalEl.addClass('acl-model-manual');
	}

	override onOpen(): void {
		const zh = this.options.zh;
		this.setTitle(zh ? '手动添加模型' : 'Add model manually');
		const labelInput = this.contentEl.createEl('input', { type: 'text', placeholder: zh ? '展示名称（选填）' : 'Display name (optional)' });
		labelInput.addClass('acl-model-manual-input');
		const idInput = this.contentEl.createEl('input', { type: 'text', placeholder: zh ? '实际调用 ID，例如 deepseek-chat' : 'Calling ID, e.g. deepseek-chat' });
		idInput.addClass('acl-model-manual-input');
		const footer = this.contentEl.createDiv({ cls: 'acl-quiz-line' });
		button(footer, zh ? '取消' : 'Cancel', () => this.close());
		button(footer, zh ? '添加' : 'Add', () => {
			const modelId = idInput.value.trim();
			if (!modelId) {
				idInput.focus();
				return;
			}
			this.close();
			this.options.onAdd(labelInput.value.trim() || modelId, modelId);
		}, true);
		window.setTimeout(() => idInput.focus(), 0);
	}
}
