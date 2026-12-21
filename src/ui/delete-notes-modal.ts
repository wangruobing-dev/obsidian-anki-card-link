import { Modal, Setting, type App, type ButtonComponent } from 'obsidian';
import type { DeleteTarget } from '../services/card-delete';
import { getStrings } from '../strings';
import type { Language } from '../types';

export class DeleteNotesModal extends Modal {
	constructor(
		app: App,
		private readonly language: Language,
		private readonly targets: DeleteTarget[],
		private readonly submit: (selected: DeleteTarget[]) => void,
	) {
		super(app);
	}

	override onOpen(): void {
		const strings = getStrings(this.language);
		const labels = strings.deletion;
		this.setTitle(labels.title);
		this.contentEl.createEl('p', { text: labels.warning });
		const selected = new Set(this.targets.length === 1 ? this.targets : []);
		let confirm: ButtonComponent;
		const update = () => {
			confirm.setButtonText(labels.confirm(selected.size)).setDisabled(selected.size === 0);
		};
		const all = this.contentEl.createEl('label', { cls: 'acl-delete-row' });
		const toggle = all.createEl('input', { type: 'checkbox' });
		toggle.checked = selected.size === this.targets.length;
		all.createSpan({ text: labels.all });
		const list = this.contentEl.createDiv({ cls: 'acl-delete-list' });
		const boxes = this.targets.map((target) => {
			const row = list.createEl('label', { cls: 'acl-delete-row' });
			const box = row.createEl('input', { type: 'checkbox' });
			box.checked = selected.has(target);
			const { card, source, noteId } = target;
			const content = card.type === 'cloze' ? card.content : card.front;
			const info = row.createDiv();
			info.createDiv({ text: content.replaceAll(/\s+/gu, ' ').trim().slice(0, 90) });
			info.createEl('small', { text: source.path + ' · L' + (card.startLine + 1) + ' · ID ' + noteId });
			box.onchange = () => {
				if (box.checked) selected.add(target);
				else selected.delete(target);
				toggle.checked = selected.size === this.targets.length;
				toggle.indeterminate = selected.size > 0 && !toggle.checked;
				update();
			};
			return box;
		});
		toggle.onchange = () => {
			selected.clear();
			if (toggle.checked) this.targets.forEach((item) => selected.add(item));
			for (const box of boxes) box.checked = toggle.checked;
			update();
		};
		new Setting(this.contentEl)
			.addButton((button) => button.setButtonText(strings.labels.cancel).onClick(() => this.close()))
			.addButton((button) => {
				confirm = button.setClass('mod-warning').onClick(() => {
					if (!selected.size) return;
					this.close();
					this.submit([...selected]);
				});
				update();
			});
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
