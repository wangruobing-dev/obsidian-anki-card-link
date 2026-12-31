import { strFromU8, unzipSync } from 'fflate';
import { buildGrid, cellRange, columnIndex, imageMime, toDataUrl, trimGrid, type QuizWorkbook, type SheetGrid, type SheetImage, type SheetMerge } from './quiz-grid';

const MAX_UNZIPPED = 256 * 1024 * 1024;
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

type Files = Record<string, Uint8Array>;

interface RawSheet {
	cells: Map<number, Map<number, string>>;
	merges: SheetMerge[];
	images: SheetImage[];
}

function readFiles(bytes: Uint8Array): Files {
	let size = 0;
	return unzipSync(bytes, {
		filter: file => {
			if (!/^(?:xl\/|\[Content_Types\])/u.test(file.name)) return false;
			size += file.originalSize;
			if (size > MAX_UNZIPPED) throw Error('XLSX > 256 MB');
			return true;
		},
	});
}

function xml(files: Files, path: string): Document | undefined {
	const data = files[path];
	if (!data) return undefined;
	const text = strFromU8(data);
	if (/<!DOCTYPE/iu.test(text)) throw Error('Invalid XML');
	const doc = new DOMParser().parseFromString(text, 'application/xml');
	if (doc.getElementsByTagName('parsererror').length) throw Error('Invalid XML');
	return doc;
}

function normalizePath(path: string): string {
	const out: string[] = [];
	for (const part of path.split('/')) {
		if (!part || part === '.') continue;
		if (part === '..') out.pop();
		else out.push(part);
	}
	return out.join('/');
}

function resolvePath(baseDir: string, target: string): string {
	return target.startsWith('/') ? normalizePath(target) : normalizePath(baseDir + '/' + target);
}

function rels(files: Files, partPath: string): Map<string, string> {
	const slash = partPath.lastIndexOf('/');
	const dir = slash < 0 ? '' : partPath.slice(0, slash);
	const name = partPath.slice(slash + 1);
	const doc = xml(files, (dir ? dir + '/' : '') + '_rels/' + name + '.rels');
	const map = new Map<string, string>();
	if (!doc) return map;
	for (const rel of Array.from(doc.getElementsByTagNameNS('*', 'Relationship'))) {
		const id = rel.getAttribute('Id') ?? '';
		const target = rel.getAttribute('Target') ?? '';
		if (!id || !target || rel.getAttribute('TargetMode') === 'External') continue;
		map.set(id, resolvePath(dir, target));
	}
	return map;
}

function blipId(blip: Element): string {
	return blip.getAttribute('r:embed') ?? blip.getAttributeNS(REL_NS, 'embed') ?? '';
}

function relId(element: Element): string {
	return element.getAttribute('r:id') ?? element.getAttributeNS(REL_NS, 'id') ?? '';
}

// Shared strings and inline strings may contain rich text runs; phonetic
// hints (`rPh`) are not part of the visible text.
function richText(el: Element): string {
	let value = '';
	for (const child of Array.from(el.children)) {
		if (child.localName === 't') value += child.textContent ?? '';
		else if (child.localName === 'r') {
			for (const part of Array.from(child.children)) {
				if (part.localName === 't') value += part.textContent ?? '';
			}
		}
	}
	return value;
}

function readSharedStrings(files: Files): string[] {
	const doc = xml(files, 'xl/sharedStrings.xml');
	if (!doc) return [];
	return Array.from(doc.getElementsByTagNameNS('*', 'si')).map(richText);
}

// WPS in-cell images: the cell formula is DISPIMG("ID", 1) and the ID points
// into xl/cellimages.xml.
function readCellImages(files: Files): Map<string, string> {
	const map = new Map<string, string>();
	const doc = xml(files, 'xl/cellimages.xml');
	if (!doc) return map;
	const targets = rels(files, 'xl/cellimages.xml');
	for (const pic of Array.from(doc.getElementsByTagNameNS('*', 'pic'))) {
		const name = pic.getElementsByTagNameNS('*', 'cNvPr')[0]?.getAttribute('name') ?? '';
		const blip = pic.getElementsByTagNameNS('*', 'blip')[0];
		const target = blip ? targets.get(blipId(blip)) : undefined;
		if (!name || !target) continue;
		const mime = imageMime(target);
		const data = files[target];
		if (mime && data) map.set(name, toDataUrl(data, mime));
	}
	return map;
}

function setCell(cells: Map<number, Map<number, string>>, row: number, col: number, value: string): void {
	let line = cells.get(row);
	if (!line) {
		line = new Map();
		cells.set(row, line);
	}
	line.set(col, value);
}

function readDrawing(files: Files, path: string, images: SheetImage[]): void {
	const doc = xml(files, path);
	if (!doc) return;
	const targets = rels(files, path);
	for (const anchor of Array.from(doc.documentElement?.children ?? [])) {
		if (!/[Aa]nchor$/u.test(anchor.localName)) continue;
		const from = Array.from(anchor.children).find(child => child.localName === 'from');
		if (!from) continue;
		const colText = Array.from(from.children).find(child => child.localName === 'col')?.textContent ?? '';
		const rowText = Array.from(from.children).find(child => child.localName === 'row')?.textContent ?? '';
		const row = Number(rowText);
		const col = Number(colText);
		if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0) continue;
		const blip = anchor.getElementsByTagNameNS('*', 'blip')[0];
		const target = blip ? targets.get(blipId(blip)) : undefined;
		if (!target) continue;
		const mime = imageMime(target);
		const data = files[target];
		if (!mime || !data) continue;
		const ext = Array.from(anchor.children).find(child => child.localName === 'ext');
		const cx = Number(ext?.getAttribute('cx') ?? NaN);
		images.push({ row, col, url: toDataUrl(data, mime), width: Number.isFinite(cx) ? Math.round(cx / 9525) : undefined });
	}
}

function readSheet(files: Files, path: string, shared: string[], cellImages: Map<string, string>): RawSheet | undefined {
	const doc = xml(files, path);
	if (!doc) return undefined;
	const cells = new Map<number, Map<number, string>>();
	const images: SheetImage[] = [];
	let rowIndex = -1;
	for (const rowEl of Array.from(doc.getElementsByTagNameNS('*', 'row'))) {
		const rowAttr = Number(rowEl.getAttribute('r') ?? NaN);
		rowIndex = Number.isInteger(rowAttr) && rowAttr > 0 ? rowAttr - 1 : rowIndex + 1;
		let colIndex = -1;
		for (const cellEl of Array.from(rowEl.children)) {
			if (cellEl.localName !== 'c') continue;
			const refCol = /^([A-Za-z]+)\d+$/u.exec(cellEl.getAttribute('r') ?? '')?.[1];
			colIndex = refCol ? columnIndex(refCol) : colIndex + 1;
			const type = cellEl.getAttribute('t') ?? '';
			const v = cellEl.getElementsByTagNameNS('*', 'v')[0]?.textContent ?? '';
			const formula = cellEl.getElementsByTagNameNS('*', 'f')[0]?.textContent ?? '';
			let value = '';
			if (/DISPIMG\s*\(/iu.test(formula)) {
				const id = /DISPIMG\s*\(\s*"([^"]+)"/iu.exec(formula)?.[1];
				const url = id ? cellImages.get(id) : undefined;
				if (url) images.push({ row: rowIndex, col: colIndex, url });
			} else if (type === 's') {
				value = shared[Number(v)] ?? '';
			} else if (type === 'inlineStr') {
				const inline = cellEl.getElementsByTagNameNS('*', 'is')[0];
				value = inline ? richText(inline) : '';
			} else if (type === 'b') {
				value = v === '1' ? 'TRUE' : 'FALSE';
			} else if (type !== 'e') {
				value = v;
			}
			if (value) setCell(cells, rowIndex, colIndex, value);
		}
	}
	const merges: SheetMerge[] = [];
	for (const mergeCell of Array.from(doc.getElementsByTagNameNS('*', 'mergeCell'))) {
		const range = cellRange(mergeCell.getAttribute('ref') ?? '');
		if (range) merges.push({ row: range.row, col: range.col, lastRow: range.lastRow, lastCol: range.lastCol });
	}
	const sheetRels = rels(files, path);
	for (const drawing of Array.from(doc.getElementsByTagNameNS('*', 'drawing'))) {
		const drawingPath = sheetRels.get(relId(drawing));
		if (drawingPath) readDrawing(files, drawingPath, images);
	}
	images.sort((a, b) => a.row - b.row || a.col - b.col);
	return { cells, merges, images };
}

export function readXlsx(bytes: Uint8Array): QuizWorkbook {
	const files = readFiles(bytes);
	const workbook = xml(files, 'xl/workbook.xml');
	if (!workbook) throw Error('XLSX 缺少工作簿 / Missing workbook');
	const targets = rels(files, 'xl/workbook.xml');
	const shared = readSharedStrings(files);
	const cellImages = readCellImages(files);
	const sheets: SheetGrid[] = [];
	for (const sheet of Array.from(workbook.getElementsByTagNameNS('*', 'sheet'))) {
		const name = sheet.getAttribute('name') ?? '';
		const path = targets.get(relId(sheet));
		if (!path) continue;
		const raw = readSheet(files, path, shared, cellImages);
		if (!raw) continue;
		sheets.push(trimGrid(buildGrid(name, raw.cells, raw.merges, raw.images)));
	}
	return { sheets };
}
