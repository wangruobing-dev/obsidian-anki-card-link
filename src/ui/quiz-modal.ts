import { Modal, Notice, Setting, type App, type MarkdownView, type TFile } from 'obsidian';
import { isQuizEffort, type AnkiCardLinkSettings, type QuizEffort, type QuizModel, type QuizModelRef, type QuizVendor } from '../types';
import { blankItem, letter, malformed, parseQuiz, parseQuizPages, quizImages, quizText, ready, type QuizItem } from '../core/quiz-import';
import { QuizDocument, readDocx, cropImage } from '../services/quiz-document';
import { captureSelection, planQuizNotes, writeQuiz, type QuizSelection, type QuizAppend, type QuizNote } from '../services/quiz-save';
import { completeQuiz, quizConfig, recognizeQuiz } from '../services/quiz-ai';
import { defaultModel, providerOf, resolveModel } from '../services/quiz-vendors';
import { fillEffortSelect } from './quiz-effort';
import { fillModelSelect, modelChoiceValue, type ModelChoice } from './quiz-model-select';
import { readXlsx } from '../core/xlsx-reader';
import { readXls } from '../core/xls-reader';
import { readCsv } from '../core/csv-reader';
import { detectHeader, hasConfidentHeader, parseSheetItems, type ColumnMap } from '../core/quiz-excel';
import type { SheetGrid } from '../core/quiz-grid';
import { QuizSheetsModal, type SheetChoice } from './quiz-sheets-modal';
import { QuizColumnModal, type ColumnChoice } from './quiz-column-modal';

const EXCEL_FILE = /\.(?:xlsx|xls|csv)$/iu;
const CANCELLED = '__acl_cancelled__';

function isExcel(name: string): boolean {
	return EXCEL_FILE.test(name);
}

function button(parent: HTMLElement, text: string, run: () => void, primary = false): HTMLButtonElement {
	const btn = parent.createEl('button', { text, type: 'button' });
	if (primary) btn.addClass('mod-cta');
	btn.onclick = run;
	return btn;
}

function field(parent: HTMLElement, name: string, value: string, update: (text: string) => void, rows = 1): HTMLTextAreaElement {
	const label = parent.createEl('label', { cls: 'acl-quiz-field' });
	label.createSpan({ text: name });
	const input = label.createEl('textarea');
	input.rows = rows;
	input.value = value;
	input.oninput = () => update(input.value);
	return input;
}

function splitSelector(row: HTMLElement, q: QuizItem, zh: boolean): HTMLSelectElement {
	const select = row.createEl('select');
	for (const [index, line] of q.source.split('\n').slice(1).entries()) {
		select.createEl('option', { text: (zh ? '从第 ' : 'From line ') + (index + 2) + (zh ? ' 行 · ' : ' · ') + line.slice(0, 18) });
	}
	select.hidden = !select.options.length;
	return select;
}

interface QuizBatchEntry {
	file: File;
	name: string;
	doc: QuizDocument;
	items: QuizItem[];
	warning: string;
}

export class QuizModal extends Modal {
	private readonly quizSelection?: QuizSelection;
	private readonly zh: boolean;
	private readonly abort = new AbortController();
	// Modal.doc is a read-only getter in Obsidian.
	private quizDocument: QuizDocument;
	private quizFiles: File[] = [];
	private entries: QuizBatchEntry[] = [];
	private failures = new Map<File, string>();
	private combined = true;
	private readonly target?: QuizAppend;
	private noteName = '';
	private fileProgress = '';
	private attachments: File[] = [];
	private answers = false;
	private recognitionMode: 'local' | 'smart' | 'full';
	private items: QuizItem[] = [];
	private index = 0;
	private sessionModel: { vendor: QuizVendor; model: QuizModel } | undefined;
	private sessionEffort: QuizEffort = 'default';
	private busy = false;
	private error = '';
	private cropPage = -1;

	constructor(app: App, private readonly prefs: AnkiCardLinkSettings, view: MarkdownView | null) {
		super(app);
		this.quizDocument = new QuizDocument(prefs.debugLogging);
		this.recognitionMode = prefs.quizAI ? 'smart' : 'local';
		this.sessionModel = defaultModel(prefs);
		this.sessionEffort = this.sessionModel?.model.effort ?? 'default';
		this.zh = prefs.language === 'zh-CN';
		this.quizSelection = captureSelection(view);
		if (view?.file) this.target = { view, file: view.file, append: true };
		this.modalEl.addClass('acl-quiz');
	}

	private t = (zh: string, en: string) => this.zh ? zh : en;

	private currentRef(): QuizModelRef | null {
		const current = this.sessionModel;
		return current ? { vendorId: current.vendor.id, modelId: current.model.id } : null;
	}

	private effortPicker(parent: HTMLElement): void {
		const panel = parent.createDiv();
		const render = () => {
			panel.empty();
			const modelRow = new Setting(panel).setName(this.t('使用模型', 'Model'));
			const select = modelRow.controlEl.createEl('select', { cls: 'dropdown acl-quiz-model' });
			const choices = fillModelSelect(select, this.prefs, {
				withVendor: true,
				empty: this.t('请先在设置中添加模型', 'Add a model in settings first'),
				defaultRef: this.prefs.quizDefaultModel,
				defaultSuffix: this.t('（默认）', ' (default)'),
			});
			select.value = modelChoiceValue(choices, this.currentRef());
			select.disabled = !choices.length;
			select.onchange = () => {
				const choice = choices.find(item => item.value === select.value);
				if (choice) this.applyChoice(choice);
				render();
			};
			const model = this.sessionModel?.model;
			if (!model || model.style === 'plain') return;
			const effortRow = new Setting(panel).setName(this.t('推理强度', 'Reasoning effort'));
			const effortSelect = effortRow.controlEl.createEl('select', { cls: 'dropdown acl-quiz-effort' });
			fillEffortSelect(effortSelect, this.zh, model.style, this.sessionEffort, model.effort);
			effortSelect.onchange = () => {
				if (isQuizEffort(effortSelect.value)) this.sessionEffort = effortSelect.value;
			};
		};
		render();
	}

	private applyChoice(choice: ModelChoice): void {
		const resolved = resolveModel(this.prefs, choice.ref);
		if (!resolved) return;
		this.sessionModel = resolved;
		this.sessionEffort = resolved.model.effort;
	}

	override onOpen(): void {
		const root = this.contentEl;
		const t = this.t;
		root.empty();
		this.setTitle(t('整理为选择题', 'Organize multiple-choice questions'));
		const source = root.createDiv({ cls: 'acl-quiz-line' });
		const info = source.createSpan();
		const file = root.createEl('input', { type: 'file', attr: { accept: '.md,.txt,.docx,.pdf,.markdown,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.webp,.gif,.bmp' } });
		file.multiple = true;
		file.hidden = true;
		const batch = root.createDiv();
		const refresh = () => {
			const docs = this.quizFiles;
			info.setText(docs.length > 1 ? docs.length + t(' 份文档', ' documents') : docs[0]?.name ?? (this.quizSelection
				? t('当前选区 · ', 'Selection · ') + this.quizSelection.text.length : 'PDF · DOCX · TXT · Markdown'));
			batch.empty();
			if (!docs.length) return;
			if (docs.length < 2) return;
			const list = batch.createEl('details');
			list.createEl('summary', { text: t('查看文件顺序', 'File order') });
			const names = list.createEl('ol');
			for (const doc of docs) names.createEl('li', { text: doc.name });
			const row = batch.createEl('label', { cls: 'acl-quiz-line' });
			row.createSpan({ text: t('新建笔记时', 'When creating notes') });
			const output = row.createEl('select', { cls: 'dropdown' });
			output.createEl('option', { text: t('合并为一篇笔记（按一级标题分组）', 'One note with level-one headings') });
			output.createEl('option', { text: t('每个文件单独生成笔记', 'One note per file') });
			output.selectedIndex = this.combined ? 0 : 1;
			const name = batch.createEl('label', { cls: 'acl-quiz-field' });
			name.createSpan({ text: t('合并笔记名称', 'Combined note name') });
			const input = name.createEl('input', { type: 'text' });
			input.value = this.noteName;
			input.oninput = () => { this.noteName = input.value; };
			name.hidden = !this.combined;
			output.onchange = () => {
				this.combined = output.selectedIndex === 0;
				name.hidden = !this.combined;
			};
		};
		refresh();
		button(source, t('选择文件（可多选）', 'Choose files'), () => file.click());
		if (this.quizSelection) button(source, t('使用选区', 'Use selection'), () => {
			this.quizFiles = [];
			this.attachments = [];
			file.value = '';
			refresh();
		});
		file.onchange = () => {
			const files = Array.from(file.files ?? []);
			const docs = files.filter(f => /\.(?:md|txt|docx|pdf|markdown|xlsx|xls|csv)$/iu.test(f.name));
			if (!docs.length) {
				new Notice(t('请至少选择一份文档。', 'Select at least one document.'));
				return;
			}
			this.quizFiles = docs;
			this.attachments = files.filter(f => !docs.includes(f));
			this.noteName = (docs[0]?.name.replace(/\.[^.]+$/u, '') ?? '') + t('等题集', ' collection');
			refresh();
		};
		root.createDiv({ cls: 'setting-item-description', text: t('可同时选择多份文档或 Excel 题库（.xlsx / .xls / .csv）。导入 Markdown 时请一并选择引用的本地图片。', 'Select one or more documents or Excel question banks (.xlsx / .xls / .csv). Include local images for Markdown.') });
		for (const [answer, title, desc] of [
			[false, t('无答案', 'Practice without answers'), t('清空答案及解析，保留【解析】位置。', 'Leave the answer and explanation blank.')],
			[true, t('有答案及解析', 'With answers and explanations'), t('保留原文，补全所有缺项后才能写入。', 'Keep the source key. Complete missing fields before saving.')],
		] as const) {
			const row = root.createEl('label', { cls: 'acl-quiz-mode' });
			const radio = row.createEl('input', { type: 'radio', attr: { name: 'quiz-mode' } });
			radio.checked = answer === this.answers;
			radio.onchange = () => { this.answers = answer; };
			const body = row.createDiv();
			body.createEl('strong', { text: title });
			body.createDiv({ text: desc, cls: 'setting-item-description' });
		}
		const modeRow = root.createEl('label', { cls: 'acl-quiz-line' });
		modeRow.createSpan({ text: t('识别方式', 'Recognition') });
		const mode = modeRow.createEl('select', { cls: 'dropdown' });
		for (const [value, text] of [
			['smart', t('智能识别（推荐）', 'Smart (recommended)')],
			['full', t('全程 AI 识别', 'Full AI')],
			['local', t('仅本地识别', 'Local only')],
		] as const) {
			const option = mode.createEl('option', { text });
			option.value = value;
			option.disabled = !this.prefs.quizAI && value !== 'local';
		}
		mode.value = this.recognitionMode;
		const detail = root.createEl('p', { cls: 'setting-item-description' });
		const effort = root.createDiv();
		const renderMode = () => {
			this.recognitionMode = mode.value === 'local' || !this.prefs.quizAI ? 'local' : mode.value === 'full' ? 'full' : 'smart';
			effort.empty();
			if (this.recognitionMode !== 'local') this.effortPicker(effort);
			detail.setText(this.recognitionMode === 'full'
				? t('将发送全部 PDF 页面和文字，或完整选区、文档及关联图片。每批 4 页，可能附下一页。调用和重试可能收费。', 'Sends all PDF pages and text, or the entire selection or document and images. Four pages per batch plus possible overlap. Charges may apply.')
				: this.recognitionMode === 'smart'
					? t('先在本地识别，将含图、异常或需补答的题目及相关图片交给 AI，优先转成文字，可能收费。', 'Local first. Illustrated, unclear or incomplete questions and related images go to AI for text-first recognition. Charges may apply.')
					: t('不调用云端 AI。使用本地解析和 OCR，缺项需手动补齐。可在插件设置中启用云端模式。', 'Local parsing and OCR only. Complete missing fields manually. Enable cloud modes in settings.'));
		};
		mode.onchange = renderMode;
		renderMode();
		this.message();
		const footer = root.createDiv({ cls: 'acl-quiz-line' });
		button(footer, t('取消', 'Cancel'), () => this.close());
		button(footer, t('开始整理', 'Start'), () => void this.task(() => this.load()), true);
	}

	private message(): void {
		if (this.error) this.contentEl.createDiv({ cls: 'mod-warning', text: this.error });
	}

	private progress(message: string): void {
		this.abort.signal.throwIfAborted();
		this.contentEl.empty();
		this.contentEl.createEl('p', { text: this.fileProgress + message });
		button(this.contentEl, this.t('取消并关闭', 'Cancel and close'), () => this.close());
	}

	private async task(run: () => Promise<void>): Promise<void> {
		if (this.busy) return;
		this.error = '';
		this.busy = true;
		try {
			await run();
		} catch (e) {
			this.error = e instanceof Error ? e.message : this.t('处理失败', 'Processing failed');
		} finally {
			this.busy = false;
			if (!this.abort.signal.aborted) {
				if (this.failures.size) this.showFailures();
				else if (this.items.length) this.preview();
				else this.onOpen();
			}
		}
	}

	private async load(): Promise<void> {
		if (this.quizFiles.length < 2) {
			const single = this.quizFiles[0];
			if (single && isExcel(single.name)) {
				await this.readBatch([single]);
				return;
			}
			return this.loadOne(single);
		}
		this.index = 0;
		if (this.combined && !this.noteName.trim().replace(/\.md$/iu, '').trim()) throw Error(this.t('请填写合并笔记名称', 'Enter a note name'));
		await this.readBatch(this.quizFiles);
	}

	private async readBatch(files: File[]): Promise<void> {
		this.failures.clear();
		for (const [i, file] of files.entries()) {
			this.abort.signal.throwIfAborted();
			this.fileProgress = (i + 1) + '/' + files.length + ' · ' + file.name + ' · ';
			this.progress(this.t('正在读取…', 'Reading…'));
			this.error = '';
			this.items = [];
			try {
				if (isExcel(file.name)) {
					await this.loadExcel(file);
				} else {
					await this.loadOne(file);
					this.entries.push({ file, name: file.name, items: this.items, doc: this.quizDocument, warning: this.error });
					this.quizDocument = new QuizDocument(this.prefs.debugLogging);
				}
			} catch (error) {
				this.abort.signal.throwIfAborted();
				if (error instanceof Error && error.message === CANCELLED) {
					this.close();
					return;
				}
				this.failures.set(file, error instanceof Error ? error.message : 'Error');
			}
		}
		this.fileProgress = '';
		this.error = '';
		this.entries.sort((a, b) => this.quizFiles.indexOf(a.file) - this.quizFiles.indexOf(b.file));
		this.items = [];
		if (!this.failures.size) this.activateEntry();
	}

	private pickSheets(choices: SheetChoice[]): Promise<SheetChoice[]> {
		return new Promise((resolve, reject) => {
			const modal = new QuizSheetsModal(this.app, choices, this.zh, resolve, () => reject(Error(CANCELLED)));
			modal.open();
		});
	}

	private pickMapping(sheet: SheetGrid): Promise<ColumnChoice> {
		return new Promise((resolve, reject) => {
			const modal = new QuizColumnModal(this.app, sheet, this.zh, resolve, () => reject(Error(CANCELLED)));
			modal.open();
		});
	}

	private async loadExcel(file: File): Promise<void> {
		const t = this.t;
		const bytes = new Uint8Array(await file.arrayBuffer());
		const ext = file.name.split('.').pop()?.toLowerCase();
		this.progress(t('正在读取表格…', 'Reading spreadsheet…'));
		const workbook = ext === 'csv' ? readCsv(bytes, file.name) : ext === 'xls' ? readXls(bytes) : readXlsx(bytes);
		const sheets = workbook.sheets.filter(sheet => sheet.rows.length > 0);
		if (!sheets.length) throw Error(t('表格中没有可读取的内容。', 'The spreadsheet is empty.'));
		let picked: SheetChoice[] = sheets.map((sheet, index) => ({
			key: String(index), workbook: file.name, index, sheet: sheet.name, rows: sheet.rows.length, images: sheet.images.length,
		}));
		if (picked.length > 1) {
			this.progress(t('请选择需要导入的工作表…', 'Choose the worksheets to import…'));
			picked = await this.pickSheets(picked);
		}
		const errors: string[] = [];
		const produced: QuizBatchEntry[] = [];
		for (const [i, choice] of picked.entries()) {
			this.abort.signal.throwIfAborted();
			const sheet = sheets[choice.index];
			if (!sheet) continue;
			this.fileProgress = file.name + ' · ' + sheet.name + ' · ';
			this.progress(t('Excel ', 'Excel ') + (i + 1) + '/' + picked.length + ' · ' + sheet.name);
			try {
				const entry = await this.parseExcelSheet(file, sheet, i, picked.length);
				if (!entry.items.length) throw Error(t('未识别到题目', 'No questions found'));
				produced.push(entry);
			} catch (error) {
				this.abort.signal.throwIfAborted();
				if (error instanceof Error && error.message === CANCELLED) throw error;
				errors.push(sheet.name + ' · ' + (error instanceof Error ? error.message : 'Error'));
			}
		}
		if (!produced.length) throw Error(errors.join('；') || t('未识别到题目', 'No questions found'));
		const first = produced[0];
		if (first && errors.length) first.warning = [first.warning, t('未导入的工作表：', 'Skipped worksheets: ') + errors.join('；')].filter(Boolean).join(' ');
		this.entries.push(...produced);
		this.fileProgress = '';
	}

	private async parseExcelSheet(file: File, sheet: SheetGrid, sheetIndex: number, total: number): Promise<QuizBatchEntry> {
		const t = this.t;
		this.error = '';
		const detection = detectHeader(sheet.rows);
		let mapping: ColumnMap;
		let startRow: number;
		if (hasConfidentHeader(detection)) {
			mapping = detection.mapping;
			startRow = detection.headerRow + 1;
		} else {
			this.progress(t('请确认列映射…', 'Confirm column mapping…'));
			const choice = await this.pickMapping(sheet);
			mapping = choice.mapping;
			startRow = choice.startRow;
		}
		const doc = new QuizDocument(this.prefs.debugLogging);
		const tag = 'Excel ' + (sheetIndex + 1) + '/' + total + ' · ' + sheet.name;
		let items: QuizItem[];
		if (this.recognitionMode === 'full') {
			const config = this.aiConfig();
			const lines = sheet.rows.map(row => row.join(' | '));
			for (const image of sheet.images) {
				const token = doc.add(image.url);
				const index = Math.max(0, Math.min(image.row, lines.length - 1));
				lines[index] = ((lines[index] ?? '') + ' ' + token).trim();
			}
			items = await recognizeQuiz({ pages: [], images: doc.images, cropImage: doc.cropSource, text: lines.join('\n') }, this.answers, config, this.abort.signal,
				(batch, all, attempt) => this.progress(tag + ' · AI ' + batch + '/' + all + (attempt ? t(' · 重试', ' · Retry') : '')));
		} else {
			this.progress(tag + ' · ' + t('本地解析中…', 'Local parsing…'));
			await new Promise<void>(resolve => { window.setTimeout(resolve, 16); });
			items = parseSheetItems(sheet, mapping, { answers: this.answers, addImage: url => doc.add(url), startRow });
		}
		if (!items.length) throw Error(t('未识别到题目', 'No questions found'));
		if (this.recognitionMode === 'local') await doc.transcribeImages(items, this.answers, this.abort.signal);
		if (this.recognitionMode === 'smart') {
			this.quizDocument = doc;
			this.items = items;
			for (const [i, item] of items.entries()) {
				this.abort.signal.throwIfAborted();
				if (!this.needsAI(item)) continue;
				this.index = i;
				try {
					await this.ai(item);
				} catch (e) {
					this.error = t('部分题目需检查。', 'Review incomplete items. ') + (e instanceof Error ? e.message : '');
					if (e instanceof Error && /HTTP (401|403|404)|API|HTTPS/u.test(e.message)) break;
				}
			}
		}
		this.index = Math.max(0, items.findIndex(item => !ready(item, this.answers)));
		return { file, name: file.name + ' · ' + sheet.name, items, doc, warning: this.error };
	}

	private activateEntry(entry = this.entries.find(e => e.items.some(q => !ready(q, this.answers))) ?? this.entries[0]): void {
		if (!entry) return;
		this.quizDocument = entry.doc;
		this.items = entry.items;
		this.index = Math.max(0, this.items.findIndex(q => !ready(q, this.answers)));
		this.cropPage = -1;
		this.error = entry.warning;
	}

	private showFailures(): void {
		const root = this.contentEl, t = this.t;
		root.empty();
		this.setTitle(t('未能整理的文件 · ', 'Failed files · ') + this.failures.size);
		for (const [file, reason] of this.failures) root.createEl('p', { text: file.name + ' · ' + reason });
		const actions = root.createDiv({ cls: 'acl-quiz-line' });
		button(actions, t('重试失败文件', 'Retry failed files'), () => void this.task(() => this.readBatch([...this.failures.keys()])), true);
		if (this.entries.length) button(actions, t('跳过失败文件，校对成功的 ', 'Skip failures and review ') + this.entries.length + t(' 份', ' files'), () => {
			this.failures.clear();
			this.activateEntry();
			this.preview();
		});
		button(actions, t('返回重新选择', 'Back to selection'), () => {
			for (const entry of this.entries) entry.doc.close();
			this.entries = [];
			this.failures.clear();
			this.onOpen();
		});
	}

	private async loadOne(file?: File): Promise<void> {
		if (!file && !this.quizSelection) throw Error(this.t('请选择文件或先选中笔记内容。', 'Select text or choose a file.'));
		this.progress(this.t('正在提取题目…', 'Reading questions…'));
		this.quizDocument.close();
		this.quizDocument = new QuizDocument(this.prefs.debugLogging);
		const ext = file?.name.split('.').pop()?.toLowerCase();
		const full = this.recognitionMode === 'full';
		const config = full ? this.aiConfig() : undefined;
		let text = this.quizSelection?.text ?? '';
		if (file && ext === 'pdf') {
			text = '';
			this.items = await this.quizDocument.pdf(new Uint8Array(await file.arrayBuffer()), this.answers, msg => this.progress(msg), full);
		} else {
			if (file) {
				if (ext === 'docx') text = readDocx(new Uint8Array(await file.arrayBuffer()), url => this.quizDocument.add(url));
				else if (['md', 'txt', 'markdown'].includes(ext ?? '')) text = await file.text();
				else throw Error(this.t('请选择 PDF、DOCX、TXT 或 MD 文件。', 'Choose PDF, DOCX, TXT or MD.'));
			}
			if (!file || ext === 'md' || ext === 'markdown') {
				text = await this.quizDocument.markdown(this.app, text, file ? '' : this.quizSelection?.file.path ?? '', this.attachments);
			}
			if (!full) this.items = parseQuizPages([text], this.answers);
		}
		if (config) {
			const { pages, images, pageHints } = this.quizDocument;
			this.items = await recognizeQuiz({ pages, images, text, pageHints, cropImage: this.quizDocument.cropSource, examples: this.quizDocument.examples,
				crop: (page, box, option) => this.quizDocument.cropPageRegion(page, box, option) }, this.answers, config, this.abort.signal,
				(batch, total, attempt) => this.progress('AI · ' + batch + ' / ' + total + (attempt ? this.t(' · 重试', ' · Retry') : '')));
		}
		if (this.recognitionMode === 'local') await this.quizDocument.transcribeImages(this.items, this.answers, this.abort.signal);
		if (!this.items.length) throw Error(this.t('本地未能分题，请检查文字或改用全程 AI 识别。', 'No local questions detected. Check the source or try Full AI.'));
		for (const [index, item] of this.items.entries()) {
			this.abort.signal.throwIfAborted();
			if (this.recognitionMode !== 'smart' || !this.needsAI(item)) continue;
			this.index = index;
			try {
				await this.ai(item);
			} catch (e) {
				this.error = this.t('部分题目需检查。', 'Review incomplete items. ') + (e instanceof Error ? e.message : '');
				if (e instanceof Error && /HTTP (401|403|404)|API|HTTPS/u.test(e.message)) break;
			}
		}
		this.index = Math.max(0, this.items.findIndex(item => !ready(item, this.answers)));
	}

	private aiConfig() {
		if (this.recognitionMode === 'local') throw Error('Local only');
		const current = this.sessionModel;
		if (!current) throw Error(this.t('请检查 AI 模型及 API 设置。', 'Check model and API settings.'));
		const provider = providerOf(current.vendor, current.model, this.sessionEffort);
		const key = provider.quizSecret ? this.app.secretStorage.getSecret(provider.quizSecret) : '';
		const config = quizConfig(this.prefs, key ?? '', provider);
		if (!config || key === null) throw Error(this.t('请检查 AI 模型及 API 设置。', 'Check model and API settings.'));
		return config;
	}

	private needsAI(item: QuizItem): boolean {
		return !item.manualOnly && (!ready(item, this.answers) || quizImages(quizText(item)).length > 0);
	}

	private async ai(item: QuizItem): Promise<void> {
		const config = this.aiConfig();
		const index = this.index;
		if (!this.needsAI(item)) return;
		const result = await completeQuiz(item, this.answers, this.quizDocument.images, config, this.abort.signal,
			attempt => this.progress('AI · ' + (index + 1) + ' / ' + this.items.length + (attempt ? ' · ' + this.t('重试 ', 'Retry ') + attempt + '/3' : '')),
			'', undefined, undefined, this.quizDocument.cropSource);
		this.items[index] = result;
	}

	private select(index: number): void {
		this.index = Math.max(0, Math.min(index, this.items.length - 1));
		this.error = '';
		this.cropPage = -1;
		this.preview();
		this.contentEl.scrollTop = 0;
	}

	private thumbnails(parent: HTMLElement, text: string): void {
		for (const id of quizImages(text)) {
			const image = this.quizDocument.images[id];
			if (image) parent.createEl('img', { cls: 'acl-quiz-thumb', attr: { src: image.url, alt: '⟦img:' + id + '⟧' } });
		}
	}

	private switchEntry(entry: QuizBatchEntry): void {
		this.activateEntry(entry);
		this.preview();
	}

	private async saveNotes(append?: QuizAppend): Promise<void> {
		const t = this.t;
		const batch = this.entries.length > 0;
		const groups = batch ? this.entries.map(entry => ({
			file: entry.file, name: entry.name, items: entry.items, images: entry.doc.images,
		})) : [{ name: this.quizFiles[0]?.name ?? '', items: this.items, images: this.quizDocument.images }];
		const destination = append ?? (batch && this.combined ? this.noteName : undefined);
		const notes: QuizNote[] = planQuizNotes(groups, this.answers, destination, this.zh);
		if (!this.quizFiles.length && this.quizSelection && notes[0]) notes[0].source = this.quizSelection;
		let firstFile: TFile | undefined;
		for (const [i, note] of notes.entries()) {
			this.progress(t('正在写入 ', 'Saving ') + (i + 1) + '/' + notes.length);
			try {
				const file = await writeQuiz(this.app, note, this.abort.signal, this.zh);
				firstFile ??= file;
			} catch (error) {
				if (i > 0) {
					for (const entry of this.entries.splice(0, i)) entry.doc.close();
					this.activateEntry();
					throw Error(t('已写入 ', 'Saved ') + i + t(' 篇，重试仅写入剩余文件。', ' notes. Retry saves remaining files only. ') +
						(error instanceof Error ? error.message : ''));
				}
				throw error;
			}
		}
		this.close();
		new Notice(t('已整理题目 · ', 'Questions saved · ') + groups.reduce((sum, group) => sum + group.items.length, 0));
		if (firstFile) await this.app.workspace.getLeaf(false).openFile(firstFile);
	}

	private preview(): void {
		const q = this.items[this.index];
		if (!q) return;
		const root = this.contentEl, t = this.t;
		root.empty();
		this.setTitle(t('逐题校对', 'Review questions') + ' · ' + (this.index + 1) + ' / ' + this.items.length);
		const current = this.entries.findIndex(entry => entry.items === this.items);
		const picker = this.entries.length ? root.createEl('select', { cls: 'dropdown' }) : undefined;
		if (picker) {
			picker.setAttribute('aria-label', t('切换文件', 'Switch file'));
			for (const entry of this.entries) picker.createEl('option', { text: entry.name });
			picker.selectedIndex = current;
			picker.onchange = () => {
				const entry = this.entries[picker.selectedIndex];
				if (entry) this.switchEntry(entry);
			};
		}
		const nav = root.createDiv({ cls: 'acl-quiz-line' });
		nav.createSpan({ text: this.t('共 ', 'Total ') + this.items.length + this.t(' 题', ' questions') });
		button(nav, t('上一题', 'Previous'), () => this.select(this.index - 1)).disabled = !this.index;
		const jump = nav.createEl('select');
		jump.onchange = () => this.select(jump.selectedIndex);
		button(nav, t('下一题', 'Next'), () => this.select(this.index + 1)).disabled = this.index === this.items.length - 1;
		const pending = button(nav, '', () => {
			const start = this.index + 1;
			const next = this.items.findIndex((v, i) => i >= start && !ready(v, this.answers));
			if (next >= 0) return this.select(next);
			for (let offset = 1; offset < this.entries.length; offset++) {
				const entry = this.entries[(current + offset) % this.entries.length];
				if (entry?.items.some(item => !ready(item, this.answers))) return this.switchEntry(entry);
			}
			this.select(this.items.findIndex(v => !ready(v, this.answers)));
		});
		this.message();
		const grid = root.createDiv({ cls: 'acl-quiz-grid' });
		const original = grid.createDiv({ cls: 'acl-quiz-source' });
		original.createEl('strong', { text: q.figure ? t('图文题 · 原页可核对和裁剪', 'Illustrated item · check original below') : this.recognitionMode === 'full' ? t('AI 转录', 'AI transcript') : t('原文', 'Source') });
		original.createEl('pre', { text: q.source });
		const editor = grid.createDiv();
		const footer = root.createDiv({ cls: 'acl-quiz-line' });
		const file = this.quizFiles[0];
		const target = this.target;
		const destination = footer.createDiv({ cls: 'acl-quiz-destinations setting-item-description' });
		if (file) {
			const name = this.entries.length
				? this.combined ? this.noteName.trim().replace(/\.md$/iu, '') + '.md' : this.entries.length + t(' 篇笔记', ' notes')
				: file.name.replace(/\.[^.]+$/u, '.md');
			destination.createDiv({ text: t('新建 · ', 'New · ') + name });
			destination.createDiv({ text: target ? t('追加 · ', 'Append · ') + target.file.path
				: t('如需追加，请先打开目标笔记再运行整理命令。', 'Open a note before starting to enable append.') });
		} else destination.setText(t('将替换原选区', 'Replace selection'));
		button(footer, t('放弃', 'Discard'), () => this.close());
		const save = button(footer, file ? t('新建笔记', 'New note') : t('确认写入', 'Save'),
			() => void this.task(() => this.saveNotes()), !file || !target);
		const append = file ? button(footer, t('追加到当前笔记末尾', 'Append to current note'), () => {
			if (target) void this.task(() => this.saveNotes(target));
		}, !!target) : undefined;
		const status = editor.createDiv({ cls: 'acl-quiz-status' });
		const update = () => {
			let count = this.items.filter(v => !ready(v, this.answers)).length;
			if (picker) {
				count = 0;
				for (const [i, entry] of this.entries.entries()) {
					const missing = entry.items.filter(v => !ready(v, this.answers)).length;
					count += missing;
					picker.options[i]?.setText((i + 1) + '. ' + entry.name + ' · ' + entry.items.length + (missing ? ' ⚠ ' + missing : ''));
				}
			}
			pending.setText(t('待检查 ', 'Review ') + count);
			pending.disabled = !count;
			save.disabled = !!count;
			if (append) append.disabled = !target || !!count;
			const tags = [...new Set(q.ai)].map(k => k === 'answer' ? t('AI 答案', 'AI answer') : k === 'explanation' ? t('AI 解析', 'AI explanation') : 'AI OCR');
			if (q.answer && !q.ai.includes('answer') && !q.editedAnswer) tags.push(t('原文答案', 'Source answer'));
			status.setText([malformed(q) ? t('需要题干和 2–7 个非空选项', 'Need a stem and 2–7 options') :
				q.review ? t('请核对识别结果', 'Check recognition') : !ready(q, this.answers) ? t('请补全有效答案和解析', 'Check answer and explanation') :
					t('已就绪', 'Ready'), ...tags].join(' · '));
		};
		for (const [i, v] of this.items.entries()) jump.createEl('option', { text: (i + 1) + (ready(v, this.answers) ? ' ' : ' ⚠ ') + v.stem.slice(0, 16) });
		jump.selectedIndex = this.index;
		const actions = original.createDiv({ cls: 'acl-quiz-line' });
		this.structure(q, actions);
		if (q.review) button(editor, t('已核对识别结果', 'Mark reviewed'), () => { q.review = false; this.preview(); });
		const edit = (name: string, value: string, change: (v: string) => void, rows = 1) =>
			field(editor, name, value, v => { change(v); update(); }, rows);
		const stem = edit(t('题干', 'Question'), q.stem, v => { q.stem = v; }, 3);
		this.thumbnails(editor, q.stem);
		button(editor, t('从题干光标处拆分', 'Split at cursor'), () => {
			const pos = stem.selectionStart;
			if (!pos || pos >= q.stem.length) return;
			const first = blankItem(q.source, q.page);
			first.stem = q.stem.slice(0, pos).trim();
			q.stem = q.stem.slice(pos).trim();
			this.items.splice(this.index, 0, first);
			this.preview();
		});
		for (const [i, value] of q.options.entries()) {
			const row = editor.createDiv({ cls: 'acl-quiz-line' });
			field(row, letter(i), value, v => { q.options[i] = v; update(); });
			button(row, '− ' + letter(i), () => {
				q.options.splice(i, 1);
				q.answer = '';
				q.ai = q.ai.filter(v => v !== 'answer');
				this.preview();
			});
			this.thumbnails(editor, value);
		}
		button(editor, t('＋ 添加选项', '+ Add option'), () => { q.options.push(''); this.preview(); }).disabled = q.options.length >= 7;
		if (this.answers) {
			edit(t('答案（如 B 或 AC）', 'Answer (B or AC)'), q.answer, v => {
				q.answer = v;
				q.editedAnswer = true;
				q.ai = q.ai.filter(k => k !== 'answer');
			});
			edit(t('解析', 'Explanation'), q.explanation, v => {
				q.explanation = v;
				q.ai = q.ai.filter(k => k !== 'explanation');
			}, 4);
			this.thumbnails(editor, q.explanation);
		}
		this.pictures(q, original);
		if (this.recognitionMode !== 'local' && !q.manualOnly) {
			this.effortPicker(editor);
			const ai = editor.createDiv({ cls: 'acl-quiz-line' });
			button(ai, t('AI 重新识别', 'AI recognize'), () => void this.task(() => this.ai({ ...q, review: true })));
			if (this.answers) button(ai, t('AI 补全缺项', 'Fill missing fields'), () => {
				if (ready(q, true)) new Notice(t('答案和解析已完整。', 'Answer and explanation are complete.'));
				else void this.task(() => this.ai(q));
			});
		}
		update();
	}

	private structure(q: QuizItem, row: HTMLElement): void {
		const move = (offset: number) => {
			this.items.splice(this.index, 1);
			this.items.splice(this.index + offset, 0, q);
			this.select(this.index + offset);
		};
		button(row, this.t('前移', 'Move up'), () => move(-1)).disabled = this.index === 0;
		button(row, this.t('后移', 'Move down'), () => move(1)).disabled = this.index + 1 === this.items.length;
		button(row, this.t('合并下一题', 'Merge next'), () => {
			const next = this.items.splice(this.index + 1, 1)[0];
			if (!next) return;
			q.source += '\n' + next.source;
			q.stem += ' ' + next.stem;
			q.options.push(...next.options);
			q.answer ||= next.answer;
			q.explanation = [q.explanation, next.explanation].filter(Boolean).join('\n');
			q.ai.push(...next.ai);
			q.review = true;
			this.preview();
		}).disabled = this.index + 1 === this.items.length;
		const split = splitSelector(row, q, this.zh);
		button(row, this.t('按原文拆分', 'Split source'), () => {
			const pos = split.selectedIndex + 1;
			const lines = q.source.split('\n');
			const parts = [lines.slice(0, pos), lines.slice(pos)].flatMap(group => parseQuiz(group.join('\n'), this.answers, q.page));
			if (parts.length < 2) return;
			this.items.splice(this.index, 1, ...parts);
			this.preview();
		}).disabled = split.options.length === 0;
		const remove = button(row, this.t('删除此题', 'Delete question'), () => {
			remove.setText(this.t('确认删除', 'Confirm deletion'));
			remove.onclick = () => { this.items.splice(this.index, 1); this.select(this.index); };
		});
		remove.disabled = this.items.length < 2;
	}

	private pictures(q: QuizItem, parent: HTMLElement): void {
		const t = this.t;
		const urls = new Map<string, string>();
		const page = this.cropPage < 0 ? q.page : this.cropPage;
		if (page !== undefined && this.quizDocument.pages[page]) {
			const select = parent.createEl('select');
			this.quizDocument.pages.forEach((_, i) => select.createEl('option', { text: t('原始页 ', 'Page ') + (i + 1) }));
			select.selectedIndex = page;
			select.onchange = () => { this.cropPage = select.selectedIndex; this.preview(); };
			urls.set('', this.quizDocument.pages[page]);
		}
		for (const id of quizImages(q.source + '\n' + quizText(q))) {
			const image = this.quizDocument.images[id];
			if (image) urls.set('⟦img:' + id + '⟧', image.url);
		}
		for (const [token, url] of urls) {
			const box = parent.createDiv({ cls: 'acl-quiz-picture' });
			box.createDiv({ text: token + ' ' + t('拖动框选裁剪范围', 'Drag to crop') });
			const img = box.createEl('img', { attr: { src: url, alt: token, draggable: 'false' } });
			const canvas = box.createEl('canvas');
			const ctx = canvas.getContext('2d');
			if (!ctx) continue;
			let start: number[] | undefined;
			let rect: [number, number, number, number] | undefined;
			img.onload = () => {
				canvas.width = img.naturalWidth;
				canvas.height = img.naturalHeight;
				ctx.drawImage(img, 0, 0);
			};
			img.hidden = true;
			const point = (e: PointerEvent) => {
				const bounds = canvas.getBoundingClientRect();
				return [Math.max(0, Math.min(1, (e.clientX - bounds.left) / bounds.width)) * canvas.width,
					Math.max(0, Math.min(1, (e.clientY - bounds.top) / bounds.height)) * canvas.height];
			};
			canvas.onpointerdown = e => {
				canvas.setPointerCapture(e.pointerId);
				start = point(e);
				rect = undefined;
				ctx.drawImage(img, 0, 0);
			};
			canvas.onpointermove = e => {
				if (!start) return;
				const [sx = 0, sy = 0] = start, [x = 0, y = 0] = point(e);
				rect = [Math.min(sx, x), Math.min(sy, y), Math.abs(x - sx), Math.abs(y - sy)];
				ctx.drawImage(img, 0, 0);
				ctx.strokeStyle = '#1677ff';
				ctx.lineWidth = Math.max(2, canvas.width / 220);
				ctx.strokeRect(...rect);
			};
			canvas.onpointerup = canvas.onpointercancel = () => { start = undefined; };
			const row = box.createDiv({ cls: 'acl-quiz-line' });
			const dest = row.createEl('select');
			this.items.forEach((_, i) => dest.createEl('option', { text: '#' + (i + 1) }));
			dest.selectedIndex = this.index;
			const fieldSelect = row.createEl('select');
			const fields = () => {
				fieldSelect.empty();
				fieldSelect.createEl('option', { text: t('题干', 'Stem') });
				this.items[dest.selectedIndex]?.options.forEach((_, i) => fieldSelect.createEl('option', { text: letter(i) }));
				if (this.answers) fieldSelect.createEl('option', { text: t('解析', 'Explanation') });
			};
			fields();
			dest.onchange = fields;
			const detach = () => {
				if (!token) return;
				q.stem = q.stem.replaceAll(token, '').trim();
				q.options = q.options.map(v => v.replaceAll(token, '').trim());
				q.explanation = q.explanation.replaceAll(token, '').trim();
			};
			button(row, t('放入', 'Assign'), () => {
				const target = this.items[dest.selectedIndex];
				if (!target) return;
				const cropped = rect && rect[2] > 3 && rect[3] > 3;
				if (!token && !cropped) {
					new Notice(t('请先框选题图。', 'Select a region first.'));
					return;
				}
				const value = cropped && rect ? this.quizDocument.add(cropImage(img, ...rect)) : token;
				detach();
				const i = fieldSelect.selectedIndex - 1;
				if (i < 0) target.stem = (target.stem + ' ' + value).trim();
				else if (i < target.options.length) target.options[i] = ((target.options[i] ?? '') + ' ' + value).trim();
				else target.explanation = (target.explanation + ' ' + value).trim();
				this.preview();
			});
			if (token) button(row, t('移除', 'Remove'), () => { detach(); this.preview(); });
			if (!token) button(row, t('框选单题重新识别', 'Read cropped question'), () => {
				if (!rect || rect[2] < 8 || rect[3] < 8) {
					new Notice(t('请先框选一道完整题目。', 'Select a complete question first.'));
					return;
				}
				const region = cropImage(img, ...rect);
				void this.task(async () => {
					this.progress('OCR');
					const lines = await this.quizDocument.recognize(region);
					const parsed = parseQuiz(lines.map(line => line.text).join('\n'), this.answers, page);
					const result = parsed[0];
					if (parsed.length !== 1 || !result || malformed(result)) {
						throw Error(t('未识别出一道完整题，已保留原内容。', 'No complete question found. Original kept.'));
					}
					this.items[this.index] = { ...result, source: q.source, region, review: true,
						answer: q.answer || result.answer, explanation: q.explanation || result.explanation, ai: q.ai };
				});
			});
		}
	}

	override onClose(): void {
		this.abort.abort();
		for (const entry of this.entries) entry.doc.close();
		this.quizDocument.close();
		this.contentEl.empty();
	}
}
