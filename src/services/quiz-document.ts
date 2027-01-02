import { continuationLength, extractExamples, figureBoxes } from '../core/quiz-figures';
import { unzipSync } from 'fflate';
import { loadPdfJs, type App } from 'obsidian';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import { parseQuiz, malformed, quizImages, quizText, parseQuizPages, type QuizItem } from '../core/quiz-import';

declare const ACL_OCR_WORKER: string;
declare const ACL_OCR_DATA: { code: string; data: string }[];

// Tesseract.js 6 accepts embedded data when loading, but its initializer
// uses the data bytes as filenames unless it receives just the language IDs.
const languageIds = `self.addEventListener('message', ({data}) => {
	if (data.action === 'initialize' && Array.isArray(data.payload.langs)) {
		data.payload.langs = data.payload.langs.map(lang => lang.code || lang);
	}
});\n`;

export interface QuizImage {
	url: string;
	link?: string;
	width?: number;
}

export function decodeImage(url: string): ArrayBuffer {
	const base64 = url.slice(url.indexOf(',') + 1);
	return Uint8Array.from(atob(base64), c => c.charCodeAt(0)).buffer;
}

export function dataUrl(bytes: Uint8Array, type: string): string {
	let result = '';
	for (let i = 0; i < bytes.length; i += 16384) result += String.fromCharCode(...bytes.subarray(i, i + 16384));
	return 'data:image/' + type + ';base64,' + btoa(result);
}

const mime = (path: string) => path.split('.').pop()?.toLowerCase().replace(/^jpg$/u, 'jpeg') ?? '';
const supported = /^(?:jpeg|png|gif|webp|bmp)$/u;

export function readDocx(bytes: Uint8Array, add: (url: string) => string): string {
	let size = 0;
	const files = unzipSync(bytes, { filter: file => {
		if (!/^word\/(?:document\.xml|_rels\/document\.xml\.rels|media\/[^/]+)$/u.test(file.name)) return false;
		size += file.originalSize;
		if (size > 128 * 1024 * 1024) throw Error('DOCX > 128 MB');
		return true;
	} });
	const xml = (name: string) => {
		const value = new TextDecoder().decode(files['word/' + name]);
		if (/<!DOCTYPE/iu.test(value)) throw Error('Invalid XML');
		return new DOMParser().parseFromString(value, 'application/xml');
	};
	const media = new Map<string, string>();
	for (const rel of Array.from(xml('_rels/document.xml.rels').getElementsByTagNameNS('*', 'Relationship'))) {
		const path = rel.getAttribute('Target') ?? '';
		if (path.startsWith('media/')) media.set(rel.getAttribute('Id') ?? '', path);
	}
	const doc = xml('document.xml');
	const lines: string[] = [];
	for (const paragraph of Array.from(doc.getElementsByTagNameNS('*', 'p'))) {
		let line = '';
		for (const el of Array.from(paragraph.getElementsByTagName('*'))) {
			if (el.localName === 't') line += el.textContent;
			if (el.localName === 'br') line += '\n';
			if (el.localName === 'tab') line += ' ';
			if (el.localName !== 'blip' && el.localName !== 'imagedata') continue;
			const id = el.getAttribute('r:embed') ?? el.getAttribute('r:id') ?? '';
			const path = media.get(id) ?? '';
			const image = files['word/' + path];
			if (!image || !supported.test(mime(path))) throw Error('Unsupported DOCX image: ' + path);
			line += ' ' + add(dataUrl(image, mime(path))) + ' ';
		}
		lines.push(line);
	}
	return lines.join('\n');
}

export function cropImage(source: HTMLImageElement | HTMLCanvasElement, x: number, y: number, w: number, h: number): string {
	const canvas = createEl('canvas');
	canvas.width = Math.max(1, Math.round(w));
	canvas.height = Math.max(1, Math.round(h));
	const context = canvas.getContext('2d');
	if (!context) throw Error('Canvas unavailable');
	context.drawImage(source, x, y, w, h, 0, 0, canvas.width, canvas.height);
	return canvas.toDataURL('image/png');
}

interface Row { x: number; top: number; bottom: number; text: string; weak?: boolean; confidence?: number }

async function textRows(page: PDFPageProxy, scale: number): Promise<Row[]> {
	const viewport = page.getViewport({ scale });
	const content = await page.getTextContent();
	const rows: Row[] = [];
	for (const part of content.items) {
		if (!('str' in part) || !part.str.trim()) continue;
		const point = viewport.convertToViewportPoint(Number(part.transform[4]), Number(part.transform[5]));
		const x = Number(point[0]), y = Number(point[1]);
		if (!Number.isFinite(x + y)) continue;
		const height = Math.max(5, part.height * scale);
		rows.push({ x, top: y - height, bottom: y + 2, text: part.str });
	}
	rows.sort((a, b) => a.bottom - b.bottom);
	const grouped: Row[][] = [];
	for (const row of rows) {
		const last = grouped.at(-1);
		if (last && Math.abs(row.bottom - (last[0]?.bottom ?? 0)) < 6) last.push(row);
		else grouped.push([row]);
	}
	return grouped.flatMap(group => {
		group.sort((a, b) => a.x - b.x);
		const first = group[0];
		if (!first) return [];
		let text = '';
		for (const row of group) {
			if (/^[A-G][.、．)]/u.test(row.text)) text += ' ';
			text += row.text;
		}
		return [{ ...first, text, top: Math.min(...group.map(row => row.top)) }];
	});
}

// Preserve non-text bands (diagrams, tables and formulas) in reading order.
function pageText(canvas: HTMLCanvasElement, rows: Row[], add: (url: string) => string): string {
	const ctx = canvas.getContext('2d');
	if (!ctx) throw Error('Canvas unavailable');
	const result: string[] = [];
	let cursor = 0;
	for (const row of [...rows, { top: canvas.height, bottom: canvas.height, text: '' }]) {
		const end = Math.min(canvas.height, Math.floor(row.top) - 2);
		if (end - cursor > 32) {
			const pixels = ctx.getImageData(0, cursor, canvas.width, end - cursor).data;
			let left = canvas.width, right = 0, top = end, bottom = 0, count = 0;
			for (let i = 0; i < pixels.length; i += 12) {
				if ((pixels[i] ?? 255) > 180 || !pixels[i + 3]) continue;
				const x = (i / 4) % canvas.width, y = cursor + Math.floor(i / 4 / canvas.width);
				left = Math.min(left, x);
				right = Math.max(right, x);
				top = Math.min(top, y);
				bottom = Math.max(bottom, y);
				count++;
			}
			if (count > 90 && bottom - top > 20) result.push(add(cropImage(canvas, left - 4, top - 4, right - left + 9, bottom - top + 9)));
		}
		if (row.text.trim()) result.push(row.text.trim());
		cursor = Math.max(cursor, Math.ceil(row.bottom) + 2);
	}
	return result.join('\n');
}

declare const ACL_PDF_CMAPS: Record<string, string>;

export class QuizCMapReader {
	async fetch({ name }: { name: string }) {
		const data = ACL_PDF_CMAPS[name];
		if (typeof data !== 'string') throw Error('Missing PDF CMap');
		return { cMapData: new Uint8Array(decodeImage(data)), isCompressed: true };
	}
}

function pdfApi(value: unknown): value is { getDocument: (args: { data: Uint8Array; isEvalSupported: false; CMapReaderFactory: typeof QuizCMapReader; useWorkerFetch: false }) => { promise: Promise<PDFDocumentProxy> } } {
	return !!value && typeof value === 'object' && 'getDocument' in value && typeof value.getDocument === 'function';
}

function bodyRows(rows: Row[], height: number): Row[] {
	return rows.filter(row => {
		const text = row.text.trim();
		if (row.top < height * 0.12 && /^第.{1,8}[篇章]\s*[\u4e00-\u9fff]+$/u.test(text)) return false;
		if (row.top > height * 0.94 && /\.indd|20\d\d[/.-]\d{1,2}[/.-]\d{1,2}|\d\d:\d\d:\d\d/iu.test(text)) return false;
		return !((row.top > height * 0.85 || row.bottom < height * 0.1) && /^[-—]?\s*\d{1,4}\s*[-—]?$/u.test(text));
	});
}

interface Cell { x: number; y: number; size: number }

// Detect two rows of light square cells separated by dark rules. Do not
// flatten arbitrary diagrams, matrices or multi-row layouts into sequences.
function characterGrid(image: HTMLImageElement) {
	const w = image.naturalWidth, h = image.naturalHeight;
	if (w < h || h < 60 || w * h > 4000000) return;
	const canvas = createEl('canvas');
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext('2d');
	if (!ctx) return;
	ctx.drawImage(image, 0, 0);
	const pixels = ctx.getImageData(0, 0, w, h).data;
	const light = (x: number, y: number) => {
		const i = (y * w + x) * 4;
		return (pixels[i + 3] ?? 0) > 150 && (pixels[i] ?? 0) > 180;
	};
	const runs = (length: number, test: (i: number) => boolean) => {
		const result: number[][] = [];
		let start = -1;
		for (let i = 0; i <= length; i++) {
			if (i < length && test(i)) {
				if (start < 0) start = i;
			} else if (start >= 0) {
				if (i - start > 15) result.push([start, i]);
				start = -1;
			}
		}
		return result;
	};
	const rows = runs(h, y => {
		let count = 0;
		for (let x = 0; x < w; x++) if (light(x, y)) count++;
		return count > w * 0.24;
	});
	if (rows.length !== 2) return;
	const [top, bottom] = rows.map(([a = 0, b = 0]) => runs(w, x => {
		let count = 0;
		for (let y = a; y < b; y++) if (light(x, y)) count++;
		return count > (b - a) * 0.15;
	}).map(([l = 0, r = 0]) => ({ x: (l + r) / 2, y: (a + b) / 2, size: r - l }))
		.filter(cell => Math.abs(cell.size / (b - a) - 1) < 0.12));
	if (!top || !bottom || top.length < 3 || top.length > 12 || bottom.length < 2 || bottom.length > 7) return;
	const breaks = top.flatMap((c, i) => c.x - (top[i - 1]?.x ?? c.x) > c.size * 1.15 ? [i] : []);
	return { top, bottom, breaks };
}

function joinCells(image: HTMLImageElement, cells: Cell[], ratio: number) {
	const canvas = createEl('canvas');
	const width = Math.round(108 * ratio / 4) * 4;
	canvas.width = width * cells.length;
	canvas.height = 96;
	const ctx = canvas.getContext('2d');
	if (!ctx) throw Error('Canvas unavailable');
	cells.forEach(({ x, y, size }, i) => {
		const w = Math.round(size * ratio / 4) * 4, h = Math.round(size * 0.225) * 4;
		ctx.drawImage(image, Math.floor(x - w / 2), Math.floor(y - h / 2), w, h, i * width, 0, width, 96);
	});
	return canvas.toDataURL();
}

export class QuizDocument {
	constructor(private readonly debug = false) {}

	readonly images: QuizImage[] = [];
	readonly pages: string[] = [];
	readonly pageHints: string[] = [];
	readonly examples: QuizItem[] = [];
	private worker?: Worker;
	private workerUrl?: string;
	private closed = false;

	add(url: string, link?: string, width?: number): string {
		return '⟦img:' + (this.images.push({ url, link, width }) - 1) + '⟧';
	}

	async markdown(app: App, source: string, path: string, attachments: File[] = []): Promise<string> {
		let text = source;
		for (const match of source.matchAll(/!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]|!\[[^\]]*\]\(([^)]+)\)/gu)) {
			const name = match[1] ?? match[2] ?? '';
			if (!supported.test(mime(name)) || name.includes('://')) continue;
			let decoded = name;
			try { decoded = decodeURI(name); } catch { continue; }
			// External Markdown must never cause a vault image to be sent to a model.
			if (!path) {
				const attached = attachments.find(v => v.name === decoded.split('/').pop());
				if (attached) text = text.replace(match[0], this.add(dataUrl(new Uint8Array(await attached.arrayBuffer()), mime(name))));
				continue;
			}
			const file = app.metadataCache.getFirstLinkpathDest(decoded, path);
			if (!file) continue;
			const data = await app.vault.readBinary(file);
			text = text.replace(match[0], this.add(dataUrl(new Uint8Array(data), mime(name)), match[0]));
		}
		return text;
	}

	async recognize(url: string): Promise<Row[]> {
		if (!this.worker) {
			this.workerUrl = URL.createObjectURL(new Blob([languageIds, ACL_OCR_WORKER], { type: 'application/javascript' }));
			const languages = ACL_OCR_DATA.map(lang => ({ code: lang.code, data: new Uint8Array(decodeImage(lang.data)) }));
			this.worker = await createWorker(languages, OEM.LSTM_ONLY, {
				workerPath: this.workerUrl, workerBlobURL: false, cacheMethod: 'none',
				errorHandler: () => undefined,
			});
			if (this.closed) {
				this.close();
				throw Error('OCR cancelled');
			}
			await this.worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
		}
		const { data } = await this.worker.recognize(url, {}, { blocks: true });
		return (data.blocks ?? []).flatMap(block => block.paragraphs.flatMap(p => p.lines.map(line => ({
			x: line.bbox.x0, top: line.bbox.y0, bottom: line.bbox.y1, weak: line.confidence < 60, confidence: line.confidence,
			text: line.text.trim().replace(/(\p{Script=Han}) +(?=\p{Script=Han})/gu, '$1'),
		}))));
	}

	// Offline OCR proposals always require confirmation against the original.
	async transcribeImages(items: QuizItem[], answers: boolean, signal: AbortSignal) {
		try {
			for (const item of items) {
				for (const id of quizImages(quizText(item))) {
					signal.throwIfAborted();
					const url = this.images[id]?.url;
					if (!url) continue;
					const token = '⟦img:' + id + '⟧';
					try {
						const rows = await this.recognize(url);
						const image = createEl('img');
						image.src = url;
						await image.decode();
						const line = rows[0];
						let text = '';
						if (line && rows.length === 1 && (line.confidence ?? 0) >= 75 &&
							line.bottom - line.top >= image.naturalHeight * 0.32 &&
							/^[\p{L}\p{N} ，。？！、（）()：,.!?-]+$/u.test(line.text)) {
							text = line.text.replace(/\s+([，。])/gu, '$1').replace(/([，。])\s+/gu, '$1');
						} else if (!item.options.length && item.stem.includes(token)) {
							const grid = await this.readGrid(image);
							if (grid) {
								text = grid.stem;
								item.options = grid.options;
							} else if (rows.length >= 3 && rows.every(r => (r.confidence ?? 0) >= 80)) {
								const parsed = parseQuiz(rows.map(r => r.text).join('\n'), answers);
								const q = parsed[0];
								if (parsed.length === 1 && q && !malformed(q) && !/[⟦⟧<>[\]]/u.test(quizText(q))) {
									text = q.stem;
									item.options = q.options;
									item.answer ||= q.answer;
									item.explanation ||= q.explanation;
								}
							}
						}
						if (!text) continue;
						if (!item.source.includes(token)) item.source += '\n' + token;
						item.stem = item.stem.replaceAll(token, text);
						item.options = item.options.map(v => v.replaceAll(token, text));
						item.explanation = item.explanation.replaceAll(token, text);
						item.review = true;
					} catch {
						signal.throwIfAborted();
						item.review = true;
					}
				}
			}
		} finally {
			this.releaseWorker();
		}
	}

	private async readGrid(image: HTMLImageElement) {
		const worker = this.worker;
		if (!worker) return;
		const grid = characterGrid(image);
		if (!grid) return;
		try {
			await worker.setParameters({ tessedit_pageseg_mode: PSM.RAW_LINE });
			const read = async (cells: Cell[], ratio: number) => {
				const { data } = await worker.recognize(joinCells(image, cells, ratio));
				const text = data.text.replace(/\s/gu, '');
				return data.confidence >= 70 && text.length === cells.length ? text : '';
			};
			const stem = await read(grid.top, 0.6);
			if (!/^\p{Script=Han}+[?？]$/u.test(stem)) return;
			const options = await read(grid.bottom, 2 / 3);
			if (!/^\p{Script=Han}+$/u.test(options)) return;
			return { stem: [...stem].map((v, i) => (grid.breaks.includes(i) ? '｜ ' : '') + v).join(' '), options: [...options] };
		} finally {
			await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
		}
	}

	async pdf(bytes: Uint8Array, answers: boolean, progress: (message: string) => void, renderOnly = false): Promise<QuizItem[]> {
		const api: unknown = await loadPdfJs();
		if (!pdfApi(api)) throw Error('PDF.js unavailable');
		const pdf = await api.getDocument({ data: bytes, isEvalSupported: false, CMapReaderFactory: QuizCMapReader, useWorkerFetch: false }).promise;
		const texts: string[] = [];
		const positions: Row[][] = [];
		let pending: ((next: Row[]) => void) | undefined;
		try {
			for (let i = 1; i <= pdf.numPages; i++) {
				progress('PDF ' + i + ' / ' + pdf.numPages);
				const page = await pdf.getPage(i);
				const base = page.getViewport({ scale: 1 });
				const scale = Math.min(3, 2200 / Math.max(base.width, base.height));
				const viewport = page.getViewport({ scale });
				const canvas = createEl('canvas');
				canvas.width = Math.ceil(viewport.width);
				canvas.height = Math.ceil(viewport.height);
				const canvasContext = canvas.getContext('2d', { willReadFrequently: true });
				if (!canvasContext) throw Error('Canvas unavailable');
				await page.render({ canvasContext, viewport }).promise;
				const url = canvas.toDataURL('image/jpeg', 0.88);
				this.pages.push(url);
				let rows = await textRows(page, scale).catch(() => []);
				if (!renderOnly && rows.map(r => r.text).join('').trim().length < 12) {
					progress('OCR ' + i + ' / ' + pdf.numPages);
					try {
						rows = await this.recognize(url);
					} catch (error) {
						if (this.closed) throw error;
						throw Error('PDF ' + i + ' · OCR 失败 / OCR failed');
					}
					if (!rows.length && !this.closed) progress('PDF ' + i + ' · OCR 未识别文字 / no text');
				}
				rows = bodyRows(rows, canvas.height);
				if (pending) pending(rows);
				pending = next => {
					const length = continuationLength(rows, next);
					const end = rows.at(-1)?.bottom ?? 0;
					// Continued text belongs to the next page. Bound the crop by the last
					// diagram labels on this page instead of using next-page coordinates.
					const boundary = /[①-⑳]/u.test(rows.at(-1)?.text ?? '') ? end + 5 : Math.max(end + 4, canvas.height * 0.86);
					const joined = rows.concat(next.slice(0, length).map(r => ({ ...r, top: boundary, bottom: boundary })));
					const extracted = extractExamples(joined, i - 1, answers, (from, to, count) => {
						const boxes = figureBoxes(canvasContext, from, to, count);
						if (this.debug) console.debug('[Anki Card Link] PDF crop', { page: i, from, to, count, boxes });
						return boxes.map((box, n) => this.add(cropImage(canvas, box.x, box.y, box.w, box.h), undefined, n ? 100 : box.w / box.h < 1.6 ? 360 : 560));
					});
					const useExamples = extracted.some(q => q.figure) ||
						(extracted.length > 0 && rows.some(row => /^ABC[D-G]*$/u.test(row.text.replace(/\s/gu, ''))));
					if (this.debug) console.debug('[Anki Card Link] PDF split', { page: i, rows: rows.length, useExamples,
						continuationRows: length, items: extracted.map(q => ({ options: q.options.length, review: q.review })) });
					if (useExamples) {
						this.examples.push(...extracted);
						if (!renderOnly) next.splice(0, length);
					}
					if (renderOnly) this.pageHints.push(rows.map(row => row.text).join('\n'));
					else texts.push(useExamples ? '' : pageText(canvas, rows, value => this.add(value)));
					positions.push(rows);
					canvas.width = canvas.height = 0;
				};
				page.cleanup();
			}
			pending?.([]);
			if (renderOnly) return [];
			const items = parseQuizPages(texts, answers);
			if (this.examples.length) {
				for (let i = items.length - 1; i >= 0; i--) {
					const q = items[i];
					if (!q) continue;
					if (!q.options.length && /学习任务|课程内容|教学目标|目录/u.test(q.source) && !/【例/u.test(q.source)) items.splice(i, 1);
				}
			}
			for (const item of items) {
				const page = item.page ?? 0;
				const rows = positions[page] ?? [];
				// Smart mode never sends an unsegmented PDF page.
				if (!rows.length) {
					item.manualOnly = true;
					item.review = true;
					continue;
				}
				const lines = item.source.split('\n');
				const matched = rows.filter(row => lines.includes(row.text.trim()));
				item.review ||= matched.some(row => row.weak);
				if (!item.review || matched.length < 2) continue;
				const top = matched[0]?.top ?? 0;
				const bottom = matched.at(-1)?.bottom ?? 0;
				if (bottom <= top || !rows.filter(r => r.top >= top && r.bottom <= bottom).every(r => matched.includes(r))) continue;
				const image = createEl('img');
				image.src = this.pages[page] ?? '';
				await image.decode();
				item.region = cropImage(image, 0, Math.floor(top), image.naturalWidth, Math.ceil(bottom - top));
			}
			return [...items, ...this.examples].sort((a, b) => (a.page ?? 0) - (b.page ?? 0));
		} finally {
			this.releaseWorker();
			await pdf.destroy();
		}
	}

	async cropPageRegion(page: number, bounds: number[], option: boolean): Promise<string> {
		return this.cropRegion(this.pages[page], bounds, option);
	}

	cropSource = (id: number, bounds: number[], option: boolean) =>
		this.cropRegion(this.images[id]?.url, bounds, option);

	private async cropRegion(url: string | undefined, bounds: number[], option: boolean): Promise<string> {
		const [left, top, right, bottom] = bounds;
		if (!url || left === undefined || top === undefined || right === undefined || bottom === undefined ||
			left < 0 || top < 0 || right > 1000 || bottom > 1000 || right - left < 5 || bottom - top < 5) throw Error('Invalid region');
		const image = createEl('img');
		image.src = url;
		await image.decode();
		const x = image.naturalWidth / 1000, y = image.naturalHeight / 1000;
		return this.add(cropImage(image, left * x, top * y, (right - left) * x, (bottom - top) * y), undefined, option ? 100 : 560);
	}

	close(): void {
		this.closed = true;
		this.releaseWorker();
	}

	private releaseWorker(): void {
		if (this.worker) void this.worker.terminate();
		if (this.workerUrl) URL.revokeObjectURL(this.workerUrl);
		this.worker = undefined;
		this.workerUrl = undefined;
	}
}
