import { Modal, Notice, type App, type MarkdownView } from 'obsidian';
import type { AnkiCardLinkSettings } from '../types';
import { blankItem, letter, malformed, parseQuiz, parseQuizPages, quizImages, quizText, ready, type QuizItem } from '../core/quiz-import';
import { QuizDocument, readDocx, cropImage } from '../services/quiz-document';
import { captureSelection, writeQuiz, type QuizSelection } from '../services/quiz-save';
import { completeQuiz, quizConfig } from '../services/quiz-ai';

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

export class QuizModal extends Modal {
	private readonly selection?: QuizSelection;
	private readonly zh: boolean;
	private readonly abort = new AbortController();
	private doc = new QuizDocument();
	private file?: File;
	private attachments: File[] = [];
	private answers = false;
	private items: QuizItem[] = [];
	private index = 0;
	private model = '';
	private busy = false;
	private error = '';
	private cropPage = -1;

	constructor(app: App, private readonly prefs: AnkiCardLinkSettings, view: MarkdownView | null) {
		super(app);
		this.zh = prefs.language === 'zh-CN';
		this.selection = captureSelection(view);
		this.modalEl.addClass('acl-quiz');
	}

	private t = (zh: string, en: string) => this.zh ? zh : en;

	override onOpen(): void {
		const root = this.contentEl;
		const t = this.t;
		root.empty();
		this.setTitle(t('整理为选择题', 'Organize multiple-choice questions'));
		const source = root.createDiv({ cls: 'acl-quiz-line' });
		const info = source.createSpan();
		const file = root.createEl('input', { type: 'file', attr: { accept: '.md,.txt,.docx,.pdf,.markdown,.png,.jpg,.jpeg,.webp,.gif,.bmp' } });
		file.multiple = true;
		file.hidden = true;
		const refresh = () => info.setText(this.file?.name ?? (this.selection
			? t('当前选区 · ', 'Selection · ') + this.selection.text.length : 'PDF · DOCX · TXT · Markdown'));
		refresh();
		button(source, t('选择文件', 'Choose file'), () => file.click());
		if (this.selection) button(source, t('使用选区', 'Use selection'), () => {
			this.file = undefined;
			file.value = '';
			refresh();
		});
		file.onchange = () => {
			const files = Array.from(file.files ?? []);
			const docs = files.filter(f => /\.(?:md|txt|docx|pdf|markdown)$/iu.test(f.name));
			if (docs.length !== 1) {
				new Notice(t('请选择一份文档，可同时选择关联图片。', 'Select one document and optional images.'));
				return;
			}
			this.file = docs[0];
			this.attachments = files.filter(f => f !== this.file);
			refresh();
		};
		root.createDiv({ cls: 'setting-item-description', text: t('导入外部 Markdown 时，请同时选择引用的本地图片。', 'Include linked local images when choosing a Markdown file.') });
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
		root.createEl('p', { cls: 'setting-item-description', text: this.prefs.quizAI
			? t('云端 AI 已开启。两种模式都会自动发送识别异常的题目和相关图片，可能产生费用。', 'Cloud AI is on. Both modes may send unclear questions and images for paid processing.')
			: t('仅本地处理。可在插件设置中启用 AI，也可手动补齐。', 'Local only. Enable AI in settings or complete questions manually.') });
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
		this.contentEl.createEl('p', { text: message });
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
				if (this.items.length) this.preview();
				else this.onOpen();
			}
		}
	}

	private async load(): Promise<void> {
		const file = this.file;
		if (!file && !this.selection) throw Error(this.t('请选择文件或先选中笔记内容。', 'Select text or choose a file.'));
		this.progress(this.t('正在提取题目…', 'Reading questions…'));
		this.doc.close();
		this.doc = new QuizDocument();
		const ext = file?.name.split('.').pop()?.toLowerCase();
		if (file && ext === 'pdf') {
			this.items = await this.doc.pdf(new Uint8Array(await file.arrayBuffer()), this.answers, msg => this.progress(msg));
		} else {
			let text = this.selection?.text ?? '';
			if (file) {
				if (ext === 'docx') text = readDocx(new Uint8Array(await file.arrayBuffer()), url => this.doc.add(url));
				else if (['md', 'txt', 'markdown'].includes(ext ?? '')) text = await file.text();
				else throw Error(this.t('请选择 PDF、DOCX、TXT 或 MD 文件。', 'Choose PDF, DOCX, TXT or MD.'));
			}
			if (!file || ext === 'md' || ext === 'markdown') {
				text = await this.doc.markdown(this.app, text, file ? '' : this.selection?.file.path ?? '', this.attachments);
			}
			this.items = parseQuizPages([text], this.answers);
		}
		if (!this.items.length) throw Error(this.t('没有读到可整理的内容。', 'No readable content.'));
		for (const [index, item] of this.items.entries()) {
			this.abort.signal.throwIfAborted();
			if (ready(item, this.answers) || item.manualOnly || !this.prefs.quizAI) continue;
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

	private async ai(item: QuizItem): Promise<void> {
		const key = this.prefs.quizSecret ? this.app.secretStorage.getSecret(this.prefs.quizSecret) : '';
		const config = quizConfig(this.prefs, key ?? '');
		if (!config || key === null) throw Error(this.t('请检查 AI 模型及 API 设置。', 'Check model and API settings.'));
		const index = this.index;
		if (ready(item, this.answers)) return;
		const result = await completeQuiz(item, this.answers, this.doc.images, config, this.abort.signal,
			attempt => this.progress('AI · ' + (index + 1) + ' / ' + this.items.length + (attempt ? ' · ' + this.t('重试 ', 'Retry ') + attempt + '/3' : '')), this.model);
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
			const image = this.doc.images[id];
			if (image) parent.createEl('img', { cls: 'acl-quiz-thumb', attr: { src: image.url, alt: '⟦img:' + id + '⟧' } });
		}
	}

	private preview(): void {
		const q = this.items[this.index];
		if (!q) return;
		const root = this.contentEl, t = this.t;
		root.empty();
		this.setTitle(t('逐题校对', 'Review questions') + ' · ' + (this.index + 1) + ' / ' + this.items.length);
		const nav = root.createDiv({ cls: 'acl-quiz-line' });
		button(nav, t('上一题', 'Previous'), () => this.select(this.index - 1)).disabled = !this.index;
		const jump = nav.createEl('select');
		jump.onchange = () => this.select(jump.selectedIndex);
		button(nav, t('下一题', 'Next'), () => this.select(this.index + 1)).disabled = this.index === this.items.length - 1;
		const pending = button(nav, '', () => {
			const start = this.index + 1;
			const next = this.items.findIndex((v, i) => i >= start && !ready(v, this.answers));
			this.select(next >= 0 ? next : this.items.findIndex(v => !ready(v, this.answers)));
		});
		this.message();
		const grid = root.createDiv({ cls: 'acl-quiz-grid' });
		const original = grid.createDiv({ cls: 'acl-quiz-source' });
		original.createEl('strong', { text: t('原文', 'Source') });
		original.createEl('pre', { text: q.source });
		const editor = grid.createDiv();
		const footer = root.createDiv({ cls: 'acl-quiz-line' });
		footer.createSpan({ cls: 'setting-item-description', text: this.file
			? t('新建笔记 · ', 'Create note · ') + this.file.name.replace(/\.[^.]+$/u, '.md')
			: t('将替换原选区', 'Replace selection') });
		button(footer, t('放弃', 'Discard'), () => this.close());
		const save = button(footer, t('确认写入', 'Save'), () => void this.task(async () => {
			const source = this.file?.name ?? this.selection;
			if (!source) return;
			this.progress(t('正在写入…', 'Saving…'));
			const file = await writeQuiz(this.app, this.items, this.answers, this.doc.images, source, this.abort.signal, this.zh);
			this.close();
			new Notice(t('已整理题目 · ', 'Questions saved · ') + this.items.length);
			if (file) await this.app.workspace.getLeaf(false).openFile(file);
		}), true);
		const status = editor.createDiv({ cls: 'acl-quiz-status' });
		const update = () => {
			const count = this.items.filter(v => !ready(v, this.answers)).length;
			pending.setText(t('待检查 ', 'Review ') + count);
			pending.disabled = !count;
			save.disabled = !!count;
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
		if (this.prefs.quizAI && !q.manualOnly) {
			field(editor, t('切换模型 ID（选填）', 'Override model ID'), this.model, v => { this.model = v.trim(); });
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
		if (page !== undefined && this.doc.pages[page]) {
			const select = parent.createEl('select');
			this.doc.pages.forEach((_, i) => select.createEl('option', { text: t('原始页 ', 'Page ') + (i + 1) }));
			select.selectedIndex = page;
			select.onchange = () => { this.cropPage = select.selectedIndex; this.preview(); };
			urls.set('', this.doc.pages[page]);
		}
		for (const id of quizImages(q.source + '\n' + quizText(q))) {
			const image = this.doc.images[id];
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
				const value = cropped && rect ? this.doc.add(cropImage(img, ...rect)) : token;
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
					const lines = await this.doc.recognize(region);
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
		this.doc.close();
		this.contentEl.empty();
	}
}
