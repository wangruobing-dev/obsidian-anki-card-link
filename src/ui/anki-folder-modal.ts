import { App, MarkdownView, Modal, TFile, TFolder } from 'obsidian';
import { countTasks, runFolder, visibleRows, type FolderRow } from '../services/anki-folder';
import type { Language } from '../types';
import { getSyncReportStrings } from '../strings';
import type { SyncReportEntry } from './sync-report-notice';

type Options = Parameters<typeof runFolder>[1];

export class AnkiFolderModal extends Modal {
	running = false;
	private stopped = false;
	private disposed = false;
	private hidden = false;
	private toast?: HTMLButtonElement;
	private root = createDiv({ cls: 'acl-folder' });
	private started = false;
	private t: (cn: string, en: string) => string;

	constructor(app: App, private folder: TFolder, private language: Language,
		private parse: Options['parse'], private sync: Options['sync'], private message: Options['message']) {
		super(app);
		this.t = (cn, en) => language === 'zh-CN' ? cn : en;
	}

	override onOpen() {
		this.hidden = false;
		this.toast?.remove();
		this.toast = undefined;
		this.modalEl.addClass('acl-folder-modal');
		this.contentEl.appendChild(this.root);
		if (!this.started) {
			this.started = true;
			void this.scan();
		}
	}

	override onClose() {
		this.hidden = true;
		if (!this.running) {
			this.disposed = true;
			this.root.empty();
			return;
		}
		if (this.disposed) return;
		this.toast?.remove();
		this.toast = document.body.createEl('button', { cls: 'anki-card-link-feishu-batch-toast', text: this.summary });
		this.toast.onclick = () => this.restore();
	}

	restore() {
		if (this.hidden && !this.disposed) this.open();
	}

	dispose() {
		this.disposed = this.stopped = true;
		this.toast?.remove();
		if (!this.hidden) this.close();
	}

	private editor(file: TFile) {
		for (const { view } of this.app.workspace.getLeavesOfType('markdown')) {
			if (view instanceof MarkdownView && view.file === file && view.getMode() === 'source') return view.editor;
		}
		return undefined;
	}

	private async read(file: TFile) {
		return this.editor(file)?.getValue() ?? this.app.vault.read(file);
	}

	private async scan() {
		const t = this.t;
		this.setTitle(t('同步多个文件到 Anki', 'Sync multiple files to Anki'));
		this.root.createDiv({ text: this.folder.path, cls: 'acl-folder-path' });
		const prefix = this.folder.isRoot() ? '' : this.folder.path + '/';
		const files = this.app.vault.getMarkdownFiles().filter(f => f.path.startsWith(prefix))
			.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
		const status = this.root.createDiv();
		const rows: FolderRow[] = [];
		for (const [i, file] of files.entries()) {
			if (this.disposed) return;
			status.setText(t('扫描中 ', 'Scanning ') + (i + 1) + '/' + files.length);
			const path = file.path;
			try {
				const text = await this.read(file);
				const count = this.parse(text).filter(c => c.card || c.error).length;
				rows.push({ file, path, relative: path.slice(prefix.length), text, count });
			} catch (error) {
				this.root.createDiv({ cls: 'acl-folder-error', text: path + ' · ' + this.message(error) });
			}
		}
		if (this.disposed) return;
		status.remove();
		this.picker(rows);
	}

	private check(parent: HTMLElement, text: string, checked: boolean, action: (value: boolean) => void) {
		const label = parent.createEl('label');
		const input = label.createEl('input', { type: 'checkbox' });
		input.checked = checked;
		input.onchange = () => action(input.checked);
		label.createSpan({ text });
		return input;
	}

	private picker(rows: FolderRow[]) {
		const t = this.t;
		const selected = new Set<FolderRow>();
		const search = this.root.createEl('input', { type: 'search', placeholder: t('搜索文件或路径', 'Search files or paths') });
		const filters = this.root.createDiv({ cls: 'acl-folder-actions' });
		const recursive = this.check(filters, t('包含子文件夹', 'Include subfolders'), true, () => {
			for (const row of selected) if (row.relative.includes('/')) selected.delete(row);
			render();
		});
		const only = this.check(filters, t('仅显示包含卡片的文件', 'Only files with cards'), true, () => render());
		const list = this.root.createDiv({ cls: 'acl-folder-list' });
		const footer = this.root.createDiv({ cls: 'acl-folder-actions' });
		const summary = footer.createSpan();
		footer.createEl('button', { text: t('取消', 'Cancel') }).onclick = () => this.close();
		const start = footer.createEl('button', { text: t('开始同步', 'Start sync'), cls: 'mod-cta' });
		start.onclick = () => void this.run(rows.filter(row => selected.has(row)));
		const collapsed = new Set<string>();
		const render = () => {
			list.empty();
			const shown = visibleRows(rows, recursive.checked, search.value, only.checked);
			const refreshers: (() => void)[] = [];
			const refresh = () => {
				for (const update of refreshers) update();
				start.disabled = !selected.size;
				summary.setText(t('已选 ', 'Selected ') + selected.size + t(' 个文件 · ', ' files · ')
					+ [...selected].reduce((sum, row) => sum + row.count, 0) + t(' 张卡片', ' cards'));
			};
			const group = (parent: HTMLElement, name: string, items: FolderRow[]) => {
				const valid = items.filter(row => row.count);
				const box = this.check(parent, name, false, value => {
					for (const row of valid) {
						if (value) selected.add(row);
						else selected.delete(row);
					}
					refresh();
				});
				box.disabled = !valid.length;
				refreshers.push(() => {
					const n = valid.filter(row => selected.has(row)).length;
					box.checked = n > 0 && n === valid.length;
					box.indeterminate = n > 0 && n < valid.length;
				});
			};
			group(list, t('全选当前列表', 'Select visible files'), shown);
			const folders = new Map<string, { el: HTMLElement; rows: FolderRow[] }>();
			for (const row of shown) {
				const parts = row.relative.split('/');
				parts.pop();
				let parent: HTMLElement = list;
				let path = '';
				for (const part of parts) {
					path += '/' + part;
					const key = path;
					let folder = folders.get(key);
					if (!folder) {
						const el = parent.createEl('details');
						el.open = !collapsed.has(key);
						el.ontoggle = () => {
							if (el.open) collapsed.delete(key);
							else collapsed.add(key);
						};
						folder = { el, rows: [] };
						folders.set(key, folder);
					}
					folder.rows.push(row);
					parent = folder.el;
				}
				group(parent, row.file.name + '  ·  ' + row.count, [row]);
			}
			for (const [path, { el, rows: items }] of folders) {
				const header = el.createEl('summary');
				el.prepend(header);
				group(header, path.slice(path.lastIndexOf('/') + 1), items);
			}
			if (!shown.length) list.createEl('p', { text: t('没有匹配的文件', 'No matching files') });
			refresh();
		};
		search.oninput = render;
		render();
	}

	private summary = '';

	private async run(rows: FolderRow[]) {
		if (this.running || !rows.length) return;
		this.running = true;
		this.stopped = false;
		const t = this.t;
		const strings = getSyncReportStrings(this.language);
		const changed = t('文件已变化，请重新扫描并核对 Anki 笔记。', 'File changed. Check Anki notes and rescan.');
		this.root.empty();
		this.setTitle(t('同步进度', 'Sync progress'));
		const state = this.root.createEl('strong', { text: t('正在同步到 Anki…', 'Syncing to Anki…') });
		state.addClass('anki-card-link-sync-active');
		const pathEl = this.root.createDiv({ cls: 'acl-folder-path' });
		const count = this.root.createDiv();
		const bar = this.root.createEl('progress');
		const total = rows.reduce((sum, row) => sum + countTasks(row), 0);
		bar.max = total;
		const totals = this.root.createDiv();
		this.root.createEl('strong', { text: t('已处理的任务', 'Processed tasks') });
		const list = this.root.createDiv({ cls: 'acl-folder-list' });
		const actions = this.root.createDiv({ cls: 'acl-folder-actions' });
		actions.createEl('button', { text: t('隐藏', 'Hide') }).onclick = () => this.close();
		const stop = actions.createEl('button', { text: t('停止同步', 'Stop sync'), cls: 'mod-warning' });
		stop.onclick = () => {
			this.stopped = true;
			stop.disabled = true;
			state.setText(t('正在完成当前批次…', 'Finishing current batch…'));
		};
		const retry: FolderRow[] = [];
		const stats = { created: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0 };
		let completed = 0;
		let errors = 0;
		const format = (s: typeof stats) => [
			strings.created + ' ' + s.created, strings.updated + ' ' + s.updated,
			t('无变化 ', 'Unchanged ') + s.unchanged, strings.skipped + ' ' + s.skipped, strings.failed + ' ' + s.failed,
		].join(' · ');
		await runFolder(rows, {
			parse: this.parse, sync: this.sync, message: this.message, changed,
			stopped: () => this.stopped,
			read: async row => {
				if (this.app.vault.getAbstractFileByPath(row.path) !== row.file) throw new Error(changed);
				return this.read(row.file);
			},
			write: async (row, updated) => {
				if (this.app.vault.getAbstractFileByPath(row.path) !== row.file) throw new Error(changed);
				const editor = this.editor(row.file);
				if (editor) {
					if (editor.getValue() !== row.text) throw new Error(changed);
					editor.setValue(updated);
				} else {
					await this.app.vault.process(row.file, current => {
						if (current !== row.text || row.file.path !== row.path || this.editor(row.file)) throw new Error(changed);
						return updated;
					});
				}
			},
			progress: (path, done) => {
				pathEl.setText(path);
				bar.value = done;
				this.summary = 'Anki · ' + completed + '/' + rows.length + t(' 文件 · ', ' files · ')
					+ done + '/' + total + t(' 卡片 · ', ' cards · ') + Math.floor(done * 100 / total) + '%';
				count.setText(this.summary);
				this.toast?.setText(this.summary);
			},
			finish: ({ row, entries, error, partial }) => {
				if (!partial) completed++;
				if (row.retry?.length) retry.push(row);
				const local = { created: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0 };
				const detail = list.createEl('details');
				list.prepend(detail);
				const header = detail.createEl('summary');
				const record = (entry: SyncReportEntry) => {
					const key = entry.status === 'skipped' && entry.reason === 'NO_CHANGES' ? 'unchanged' : entry.status;
					stats[key]++;
					local[key]++;
					if (key === 'failed' || key === 'skipped' || error) {
						detail.createDiv({ text: entry.card + ' · ' + (entry.reason ?? entry.noteId ?? '') });
					}
				};
				entries.forEach(record);
				if (error !== undefined) {
					errors++;
					detail.createDiv({ text: error });
				}
				const bad = error !== undefined || local.failed > 0;
				if (bad) header.addClass('acl-folder-error');
				header.setText((partial ? '◐ ' : bad ? '⚠ ' : '✓ ') + row.path + ' · ' + format(local));
				totals.setText(format(stats) + (errors ? t(' · 文件错误 ', ' · File errors ') + errors : ''));
			},
		});
		this.running = false;
		if (this.disposed) return;
		pathEl.empty();
		state.removeClass('anki-card-link-sync-active');
		state.setText(this.stopped ? t('同步已停止', 'Sync stopped') : t('同步结束', 'Sync finished'));
		actions.empty();
		if (retry.length) actions.createEl('button', { text: t('仅重试失败卡片', 'Retry failed cards') }).onclick = () => void this.run(retry);
		actions.createEl('button', { text: t('关闭', 'Close'), cls: 'mod-cta' }).onclick = () => this.close();
		this.restore();
	}
}
