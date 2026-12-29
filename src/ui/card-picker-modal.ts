import { bindCardSelection } from './card-selection';
import { Modal, Setting, type App, type ButtonComponent } from 'obsidian';
import type { ParsedCard } from '../core/card-parser';
import type { DeleteTarget } from '../services/card-delete';
import { getStrings } from '../strings';
import type { Language } from '../types';

export class CardPickerModal<T extends DeleteTarget | { card: ParsedCard; path: string }> extends Modal {
	constructor(
		app: App,
		private readonly language: Language,
		private readonly mode: 'delete' | 'sync',
		private readonly targets: T[],
		private readonly submit: (selected: T[]) => void,
	) {
		super(app);
	}

	override onOpen(): void {
		const strings = getStrings(this.language);
		const deleting = this.mode === 'delete';
		const labels = deleting ? strings.deletion : strings.syncPicker;
		this.setTitle(deleting ? strings.deletion.title : strings.commands.syncCurrentFile);
		if (deleting) this.contentEl.createEl('p', { text: strings.deletion.warning });
		let confirm: ButtonComponent;
		const all = this.contentEl.createEl('label', { cls: 'acl-delete-row' });
		const toggle = all.createEl('input', { type: 'checkbox' });
		all.createSpan({ text: strings.deletion.all });
		const list = this.contentEl.createDiv({ cls: 'acl-delete-list' });
		const boxes = this.targets.map((target) => {
			const row = list.createEl('label', { cls: 'acl-delete-row' });
			const box = row.createEl('input', { type: 'checkbox' });
			const { card } = target;
			const path = 'source' in target ? target.source.path : target.path;
			const noteId = 'source' in target ? target.noteId : card.noteId;
			const content = card.type === 'cloze' ? card.content : card.front;
			const info = row.createDiv();
			info.createDiv({ text: content.replaceAll(/\s+/gu, ' ').trim().slice(0, 90) });
			info.createEl('small', { text: path + ' 路 L' + (card.startLine + 1) + (noteId === undefined ? '' : ' 路 ID ' + noteId) });
			return box;
		});
		const selection = bindCardSelection(this.targets, toggle, boxes, (count) => {
			confirm.setButtonText(labels.confirm(count)).setDisabled(count === 0);
		});
		new Setting(this.contentEl)
			.addButton((button) => button.setButtonText(strings.labels.cancel).onClick(() => this.close()))
			.addButton((button) => {
				confirm = (deleting ? button.setClass('mod-warning') : button.setCta()).onClick(() => {
					const selected = selection.items();
					if (!selected.length) return;
					this.close();
					this.submit(selected);
				});
				selection.update();
			});
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
