import { Modal, type App } from 'obsidian';

export interface SheetChoice {
	key: string;
	workbook: string;
	index: number;
	sheet: string;
	rows: number;
	images: number;
}

export class QuizSheetsModal extends Modal {
	private done = false;

	constructor(app: App, private readonly choices: SheetChoice[], private readonly zh: boolean,
		private readonly onConfirm: (selected: SheetChoice[]) => void, private readonly onCancel: () => void) {
		super(app);
		this.modalEl.addClass('acl-sheets');
	}

	override onClose(): void {
		if (!this.done) {
			this.done = true;
			this.onCancel();
		}
	}

	override onOpen(): void {
		const zh = this.zh;
		const root = this.contentEl;
		root.empty();
		this.setTitle(zh ? '选择题库工作表' : 'Choose worksheets');
		root.createEl('p', { cls: 'setting-item-description', text: zh
			? '已读取多个工作表。勾选需要导入的工作表，可选择全部工作表。'
			: 'Several worksheets were found. Tick the ones to import.' });
		const selected = new Set(this.choices.map(choice => choice.key));
		const list = root.createDiv({ cls: 'acl-sheets-list' });
		const books = new Map<string, SheetChoice[]>();
		for (const choice of this.choices) {
			const group = books.get(choice.workbook) ?? [];
			group.push(choice);
			books.set(choice.workbook, group);
		}
		for (const [workbook, group] of books) {
			const section = list.createDiv({ cls: 'acl-sheets-book' });
			const head = section.createEl('label', { cls: 'acl-sheets-head' });
			const all = head.createEl('input', { type: 'checkbox' });
			all.checked = group.every(choice => selected.has(choice.key));
			head.createSpan({ text: workbook });
			const boxes: HTMLInputElement[] = [];
			const sync = () => {
				all.checked = group.every(choice => selected.has(choice.key));
				all.indeterminate = !all.checked && group.some(choice => selected.has(choice.key));
			};
			all.onchange = () => {
				for (const choice of group) {
					if (all.checked) selected.add(choice.key);
					else selected.delete(choice.key);
					const box = boxes[group.indexOf(choice)];
					if (box) box.checked = all.checked;
				}
				sync();
			};
			for (const choice of group) {
				const row = section.createEl('label', { cls: 'acl-sheets-item' });
				const box = row.createEl('input', { type: 'checkbox' });
				box.checked = selected.has(choice.key);
				box.onchange = () => {
					if (box.checked) selected.add(choice.key);
					else selected.delete(choice.key);
					sync();
				};
				boxes.push(box);
				row.createSpan({ text: choice.sheet });
				row.createSpan({ cls: 'acl-sheets-meta', text: (zh ? ' · ' : ' · ') + choice.rows + (zh ? ' 行' : ' rows')
					+ (choice.images ? ' · ' + choice.images + (zh ? ' 张图片' : ' images') : '') });
			}
			sync();
		}
		const footer = root.createDiv({ cls: 'acl-quiz-line' });
		const cancel = footer.createEl('button', { text: zh ? '取消' : 'Cancel', type: 'button' });
		cancel.onclick = () => this.close();
		const confirm = footer.createEl('button', { text: zh ? '下一步' : 'Next', type: 'button' });
		confirm.addClass('mod-cta');
		confirm.onclick = () => {
			const picked = this.choices.filter(choice => selected.has(choice.key));
			if (!picked.length) return;
			this.done = true;
			this.close();
			this.onConfirm(picked);
		};
	}
}
