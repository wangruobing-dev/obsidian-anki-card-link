import { Modal, type App } from 'obsidian';
import { detectHeader, guessMapping, hasConfidentHeader, type ColumnMap, type OptionLetter } from '../core/quiz-excel';
import type { SheetGrid } from '../core/quiz-grid';

export interface ColumnChoice {
	mapping: ColumnMap;
	startRow: number;
}

const LETTERS: OptionLetter[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

function columnName(index: number): string {
	let name = '';
	let value = index;
	for (;;) {
		name = String.fromCharCode(65 + (value % 26)) + name;
		value = Math.floor(value / 26) - 1;
		if (value < 0) break;
	}
	return name;
}

export class QuizColumnModal extends Modal {
	private done = false;

	constructor(
		app: App,
		private readonly sheet: SheetGrid,
		private readonly zh: boolean,
		private readonly onConfirm: (choice: ColumnChoice) => void,
		private readonly onCancel: () => void,
	) {
		super(app);
		this.modalEl.addClass('acl-column');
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
		this.setTitle((zh ? '手动列映射 · ' : 'Column mapping · ') + this.sheet.name);
		const rows = this.sheet.rows;
		const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
		const detection = detectHeader(rows);
		const confident = hasConfidentHeader(detection);
		const startRow = confident ? detection.headerRow + 1 : 0;
		const mapping: ColumnMap = { options: { ...guessMapping(rows, confident ? detection.headerRow : -1).options } };
		const guessed = confident ? detection.mapping : guessMapping(rows, -1);
		for (const key of ['number', 'type', 'stem', 'combined', 'answer', 'explanation'] as const) {
			if (guessed[key] !== undefined) mapping[key] = guessed[key];
		}
		root.createEl('p', { cls: 'setting-item-description', text: confident
			? (zh ? '已自动识别表头（第 ' : 'Header detected on row ') + (detection.headerRow + 1) + (zh ? ' 行），可在此微调列对应关系，确认下方预览无误后继续。' : '). Adjust the columns if needed.')
			: (zh ? '未能确认标准表头，请为每个字段手动选择对应的列（可留空不使用）。' : 'Header not recognized. Pick the column for each field manually.') });
		const preview = root.createDiv({ cls: 'acl-column-preview' });
		const table = preview.createEl('table');
		const head = table.createEl('tr');
		head.createEl('th', { text: '#' });
		for (let col = 0; col < Math.min(width, 12); col++) {
			const label = columnName(col);
			const sample = (rows[confident ? detection.headerRow : 0]?.[col] ?? '').replace(/\s+/gu, ' ').trim().slice(0, 12);
			head.createEl('th', { text: sample ? label + ' · ' + sample : label });
		}
		const shown = rows.slice(startRow, startRow + 5);
		for (const [i, row] of shown.entries()) {
			const tr = table.createEl('tr');
			tr.createEl('td', { text: String(startRow + i + 1) });
			for (let col = 0; col < Math.min(width, 12); col++) {
				tr.createEl('td', { text: (row[col] ?? '').replace(/\s+/gu, ' ').trim().slice(0, 24) });
			}
		}
		if (this.sheet.images.length) {
			root.createEl('p', { cls: 'setting-item-description', text: (zh ? '此工作表含内嵌图片 ' : 'Embedded images: ') + this.sheet.images.length + (zh ? ' 张，图片将按锚点所在行归属到对应题目。' : ' (attached by anchor row).') });
		}
		let confirmStart = startRow;
		if (!confident) {
			const firstRow = rows[0] ?? [];
			const labelRow = rows.length > 0 && firstRow.some(cell => cell.trim())
				&& firstRow.every(cell => !cell.trim() || (!/^\d+(?:\.\d+)?$/u.test(cell.trim()) && cell.trim().length <= 12));
			const skipRow = root.createEl('label', { cls: 'acl-column-skip' });
			const skipBox = skipRow.createEl('input', { type: 'checkbox' });
			skipBox.checked = labelRow;
			skipRow.createSpan({ text: zh ? '首行是表头，导入时跳过这一行' : 'First row is a header (skip it)' });
			confirmStart = skipBox.checked ? 1 : 0;
			skipBox.onchange = () => { confirmStart = skipBox.checked ? 1 : 0; };
		}
		const form = root.createDiv({ cls: 'acl-column-form' });
		let confirm!: HTMLButtonElement;
		const selectFor = (label: string, value: number | undefined, onPick: (col: number | undefined) => void): void => {
			const wrap = form.createEl('label', { cls: 'acl-column-field' });
			wrap.createSpan({ text: label });
			const select = wrap.createEl('select', { cls: 'dropdown' });
			select.createEl('option', { text: zh ? '（不使用）' : '(unused)', value: '' });
			for (let col = 0; col < width; col++) {
				const sample = rows.slice(startRow).map(row => (row[col] ?? '').trim()).find(Boolean) ?? '';
				select.createEl('option', { text: columnName(col) + (sample ? ' · ' + sample.replace(/\s+/gu, ' ').slice(0, 14) : ''), value: String(col) });
			}
			select.value = value === undefined ? '' : String(value);
			select.onchange = () => onPick(select.value === '' ? undefined : Number(select.value));
		};
		selectFor(zh ? '题号' : 'Number', mapping.number, value => { mapping.number = value; });
		selectFor(zh ? '题型' : 'Type', mapping.type, value => { mapping.type = value; });
		selectFor(zh ? '题干 *' : 'Stem *', mapping.stem, value => {
			mapping.stem = value;
			confirm.disabled = value === undefined;
		});
		selectFor(zh ? '合并选项列' : 'Combined options', mapping.combined, value => { mapping.combined = value; });
		selectFor(zh ? '正确答案' : 'Answer', mapping.answer, value => { mapping.answer = value; });
		selectFor(zh ? '答案解析' : 'Explanation', mapping.explanation, value => { mapping.explanation = value; });
		for (const letter of LETTERS) {
			const current = mapping.options[letter];
			selectFor((zh ? '选项 ' : 'Option ') + letter, current, value => {
				if (value === undefined) delete mapping.options[letter];
				else mapping.options[letter] = value;
			});
		}
		const footer = root.createDiv({ cls: 'acl-quiz-line' });
		const cancel = footer.createEl('button', { text: zh ? '取消' : 'Cancel', type: 'button' });
		cancel.onclick = () => this.close();
		confirm = footer.createEl('button', { text: zh ? '按此映射导入' : 'Import with mapping', type: 'button' });
		confirm.addClass('mod-cta');
		confirm.disabled = mapping.stem === undefined;
		confirm.onclick = () => {
			this.done = true;
			this.close();
			this.onConfirm({ mapping, startRow: confirmStart });
		};
	}
}
