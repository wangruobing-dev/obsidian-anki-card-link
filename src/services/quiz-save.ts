import { normalizePath, type App, type EditorPosition, type MarkdownView, type TFile } from 'obsidian';
import { formatQuiz, picture, quizImages, ready, type QuizItem } from '../core/quiz-import';
import { decodeImage, type QuizImage } from './quiz-document';

export interface QuizSelection {
	view: MarkdownView;
	file: TFile;
	from: EditorPosition;
	to: EditorPosition;
	text: string;
}

export function captureSelection(view: MarkdownView | null): QuizSelection | undefined {
	if (!view?.file || view.getMode() !== 'source') return;
	const editor = view.editor;
	const text = editor.getSelection();
	if (text.trim()) return { view, file: view.file, text, from: editor.getCursor('from'), to: editor.getCursor('to') };
	return undefined;
}

export interface QuizAppend {
	view: MarkdownView;
	file: TFile;
	append: true;
}

export interface QuizGroup {
	file?: File;
	name: string;
	items: QuizItem[];
	images: QuizImage[];
}

export interface QuizNote {
	source: QuizSelection | QuizAppend | string;
	text: string;
	images: QuizImage[];
}

const EXTENSION = /\.(?:md|markdown|txt|docx|pdf|xlsx|xls|csv)$/iu;

function stripExtension(name: string): string {
	return name.replace(EXTENSION, '');
}

export function planQuizNotes(groups: QuizGroup[], answers: boolean, combined: string | QuizAppend | undefined, zh: boolean): QuizNote[] {
	if (!groups.length || groups.some(g => !g.items.length || g.items.some(item => !ready(item, answers)))) {
		throw Error(zh ? '请先完成检查' : 'Review unfinished');
	}
	const images: QuizImage[] = [];
	const used = new Set<string>();
	const notes = groups.map((group, index) => {
		const text = formatQuiz(group.items, answers);
		for (const id of quizImages(text)) {
			if (!group.images[id]) throw Error(group.name + (zh ? ' · 找不到题图 ' : ' · Missing image ') + id);
		}
		if (combined === undefined) return { source: group.name, text, images: group.images };
		const offset = images.length;
		for (const image of group.images) images.push(image);
		const file = typeof combined === 'object' ? group.file : undefined;
		const title = stripExtension(file?.name ?? group.name).replace(/[\r\n⟦⟧]/gu, ' ').trim() || 'Quiz';
		let heading = title;
		let prefix = '';
		if (!file || groups[index - 1]?.file !== file) {
			for (let n = 2; used.has(heading); n++) heading = title + ' (' + n + ')';
			used.add(heading);
			prefix = '# ' + heading + '\n\n';
		}
		if (file && group.name.startsWith(file.name + ' · ')) {
			prefix += '## ' + group.name.slice(file.name.length + 3).replace(/[\r\n⟦⟧]/gu, ' ') + '\n\n';
		}
		const body = text.replace(picture, (_, id: string) => '⟦img:' + (offset + Number(id)) + '⟧');
		return { source: group.name, text: prefix + body, images };
	});
	if (combined === undefined) return notes;
	const text = notes.map(note => note.text).join('\n\n---\n\n');
	if (typeof combined !== 'string') return [{ source: combined, text, images }];
	const name = combined.trim().replace(/\.md$/iu, '').trim();
	if (!name) throw Error(zh ? '请填写合并笔记名称' : 'Enter a note name');
	return [{ source: name + '.md', text, images }];
}

export function quizSuffix(existing: string, text: string): string {
	const separator = existing.trim() && !/(?:^|\n)---\s*$/u.test(existing) ? '---\n\n' : '';
	const gap = !existing || existing.endsWith('\n\n') ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
	return gap + separator + text + '\n';
}

export async function writeQuiz(app: App, note: QuizNote, signal: AbortSignal, zh: boolean): Promise<TFile | undefined> {
	const { source, images, text } = note;
	const { fileManager, vault } = app;
	const check = () => {
		signal.throwIfAborted();
		if (typeof source === 'string') return;
		if ('append' in source) {
			if (source.view.file !== source.file || vault.getAbstractFileByPath(source.file.path) !== source.file) {
				throw Error(zh ? '目标笔记已切换或删除，请重新整理。' : 'Target note changed or deleted. Start again.');
			}
			return;
		}
		if (source.view.file !== source.file || source.view.getMode() !== 'source'
			|| source.view.editor.getRange(source.from, source.to) !== source.text) {
			throw Error(zh ? '原选区已变化，请重新整理。' : 'Selection changed. Start again.');
		}
	};
	check();
	let path: string;
	if (typeof source === 'string') {
		const folder = fileManager.getNewFileParent(app.workspace.getActiveFile()?.path ?? '').path;
		const base = stripExtension(source).replace(/[\\/:*?"<>|#^[\]]/gu, '-').trim() || 'Quiz';
		path = normalizePath(folder + '/' + base + '.md');
		for (let suffix = 1; vault.getAbstractFileByPath(path); suffix++) {
			path = normalizePath(folder + '/' + base + ' (' + suffix + ').md');
		}
	} else path = source.file.path;
	const links = new Map<number, string>();
	const created: TFile[] = [];
	try {
		for (const id of quizImages(text)) {
			check();
			const image = images[id];
			if (!image) throw Error(zh ? '找不到题图 ' + id : 'Missing image ' + id);
			if (image.link) {
				links.set(id, image.link);
				continue;
			}
			const ext = /^data:image\/(\w+);base64,/u.exec(image.url)?.[1];
			if (!ext) throw Error('Invalid image');
			const name = await fileManager.getAvailablePathForAttachment('quiz-' + Date.now() + '-' + id + '.' + ext, path);
			const file = await vault.createBinary(name, decodeImage(image.url));
			created.push(file);
			let link = fileManager.generateMarkdownLink(file, path);
			if (image.width) {
				if (link.endsWith(']]')) link = link.slice(0, -2) + '|' + image.width + ']]';
				else link = link.replace(/^(!?\[)[^\]]*\]/u, '$1' + image.width + ']');
			}
			links.set(id, link.startsWith('!') ? link : '!' + link);
		}
		check();
		const result = text.replace(picture, (_, id: string) => links.get(Number(id)) ?? '');
		if (typeof source === 'string') return await vault.create(path, result + '\n');
		if ('append' in source) {
			if (source.view.getMode() === 'source') {
				const editor = source.view.editor;
				const existing = editor.getValue();
				editor.replaceRange(quizSuffix(existing, result), editor.offsetToPos(existing.length));
			} else {
				await vault.process(source.file, existing => {
					check();
					return existing + quizSuffix(existing, result);
				});
			}
			return undefined;
		}
		source.view.editor.replaceRange(result + (source.text.endsWith('\n') ? '\n' : ''), source.from, source.to);
		return undefined;
	} catch (error) {
		await Promise.allSettled(created.map(file => fileManager.trashFile(file)));
		throw error;
	}
}
