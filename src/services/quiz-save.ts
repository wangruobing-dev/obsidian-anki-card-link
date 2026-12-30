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

export async function writeQuiz(app: App, items: QuizItem[], answers: boolean, images: QuizImage[],
	source: QuizSelection | string, signal: AbortSignal, zh: boolean): Promise<TFile | undefined> {
	if (!items.length || !items.every(item => ready(item, answers))) throw Error(zh ? '请先完成检查' : 'Review unfinished');
	const { fileManager, vault } = app;
	const check = () => {
		signal.throwIfAborted();
		if (typeof source !== 'string' && (source.view.file !== source.file || source.view.getMode() !== 'source'
			|| source.view.editor.getRange(source.from, source.to) !== source.text)) {
			throw Error(zh ? '原选区已变化，请重新整理。' : 'Selection changed. Start again.');
		}
	};
	check();
	let path: string;
	if (typeof source === 'string') {
		const folder = fileManager.getNewFileParent(app.workspace.getActiveFile()?.path ?? '').path;
		const base = source.replace(/\.[^.]+$/u, '').replace(/[\\/:*?"<>|#^[\]]/gu, '-').trim() || 'Quiz';
		path = normalizePath(folder + '/' + base + '.md');
		for (let suffix = 1; vault.getAbstractFileByPath(path); suffix++) {
			path = normalizePath(folder + '/' + base + ' (' + suffix + ').md');
		}
	} else path = source.file.path;
	const text = formatQuiz(items, answers);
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
			const link = fileManager.generateMarkdownLink(file, path);
			links.set(id, link.startsWith('!') ? link : '!' + link);
		}
		check();
		const result = text.replace(picture, (_, id: string) => links.get(Number(id)) ?? '');
		if (typeof source === 'string') return await vault.create(path, result + '\n');
		source.view.editor.replaceRange(result + (source.text.endsWith('\n') ? '\n' : ''), source.from, source.to);
		return undefined;
	} catch (error) {
		await Promise.allSettled(created.map(file => fileManager.trashFile(file)));
		throw error;
	}
}
