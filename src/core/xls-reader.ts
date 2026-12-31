import { buildGrid, trimGrid, type QuizWorkbook, type SheetGrid, type SheetImage, type SheetMerge } from './quiz-grid';

const END_OF_CHAIN = 0xFFFFFFFE;

function u16(data: Uint8Array, offset: number): number {
	return (data[offset] ?? 0) | ((data[offset + 1] ?? 0) << 8);
}

function u32(data: Uint8Array, offset: number): number {
	return ((data[offset] ?? 0) | ((data[offset + 1] ?? 0) << 8) | ((data[offset + 2] ?? 0) << 16) | ((data[offset + 3] ?? 0) << 24)) >>> 0;
}

function f64(data: Uint8Array, offset: number): number {
	return new DataView(data.buffer, data.byteOffset + offset, 8).getFloat64(0, true);
}

interface DirectoryEntry {
	name: string;
	type: number;
	start: number;
	size: number;
}

interface Cfb {
	entries: DirectoryEntry[];
	stream: (start: number, size: number) => Uint8Array;
}

// Minimal OLE2 compound file reader (enough to extract the Workbook stream).
function readCfb(bytes: Uint8Array): Cfb {
	if (bytes.length < 512 || bytes[0] !== 0xD0 || bytes[1] !== 0xCF || bytes[2] !== 0x11 || bytes[3] !== 0xE0
		|| bytes[4] !== 0xA1 || bytes[5] !== 0xB1 || bytes[6] !== 0x1A || bytes[7] !== 0xE1) {
		throw Error('不是有效的 .xls 文件 / Not an .xls file');
	}
	const sectorSize = 1 << u16(bytes, 30);
	const miniSize = 1 << u16(bytes, 32);
	const cutoff = u32(bytes, 56);
	const firstDir = u32(bytes, 48);
	const miniFatStart = u32(bytes, 60);
	const firstDifat = u32(bytes, 68);
	const difat: number[] = [];
	for (let i = 0; i < 109; i++) {
		const sector = u32(bytes, 76 + i * 4);
		if (sector < 0xFFFFFFF0) difat.push(sector);
	}
	let nextDifat = firstDifat;
	let guard = 0;
	while (nextDifat < 0xFFFFFFF0 && guard++ < 100000) {
		const offset = (nextDifat + 1) * sectorSize;
		if (offset + sectorSize > bytes.length) break;
		const perSector = sectorSize / 4 - 1;
		for (let i = 0; i < perSector; i++) {
			const sector = u32(bytes, offset + i * 4);
			if (sector < 0xFFFFFFF0) difat.push(sector);
		}
		nextDifat = u32(bytes, offset + perSector * 4);
	}
	const fat: number[] = [];
	for (const sector of difat) {
		const offset = (sector + 1) * sectorSize;
		if (offset + sectorSize > bytes.length) continue;
		for (let i = 0; i < sectorSize / 4; i++) fat.push(u32(bytes, offset + i * 4));
	}
	const chain = (start: number): Uint8Array[] => {
		const parts: Uint8Array[] = [];
		let sector = start;
		let count = 0;
		while (sector < 0xFFFFFFF0 && count++ < 1_000_000) {
			const offset = (sector + 1) * sectorSize;
			if (offset + sectorSize > bytes.length) break;
			parts.push(bytes.subarray(offset, offset + sectorSize));
			const next = fat[sector];
			if (next === undefined || next === END_OF_CHAIN) break;
			sector = next;
		}
		return parts;
	};
	const rawStream = (start: number, size: number): Uint8Array => {
		const out = new Uint8Array(size);
		let pos = 0;
		for (const part of chain(start)) {
			if (pos >= size) break;
			const take = Math.min(part.length, size - pos);
			out.set(part.subarray(0, take), pos);
			pos += take;
		}
		return out.subarray(0, pos);
	};
	const decoder = new TextDecoder('utf-16le');
	const entries: DirectoryEntry[] = [];
	for (const sector of chain(firstDir)) {
		for (let offset = 0; offset + 128 <= sector.length; offset += 128) {
			const nameLength = u16(sector, offset + 64);
			const type = sector[offset + 66] ?? 0;
			if (type !== 1 && type !== 2 && type !== 5) continue;
			const nameBytes = sector.subarray(offset, offset + Math.max(0, Math.min(64, nameLength - 2)));
			entries.push({ name: decoder.decode(nameBytes), type, start: u32(sector, offset + 116), size: u32(sector, offset + 120) });
		}
	}
	const root = entries.find(entry => entry.type === 5);
	const miniStream = root ? rawStream(root.start, root.size) : new Uint8Array(0);
	const miniFat: number[] = [];
	{
		let sector = miniFatStart;
		let count = 0;
		while (sector < 0xFFFFFFF0 && count++ < 100000) {
			const offset = (sector + 1) * sectorSize;
			if (offset + sectorSize > bytes.length) break;
			for (let i = 0; i < sectorSize / 4; i++) miniFat.push(u32(bytes, offset + i * 4));
			const next = fat[sector];
			if (next === undefined || next === END_OF_CHAIN) break;
			sector = next;
		}
	}
	const readMini = (start: number, size: number): Uint8Array => {
		const out = new Uint8Array(size);
		let pos = 0;
		let sector = start;
		let count = 0;
		while (sector < 0xFFFFFFF0 && pos < size && count++ < 1_000_000) {
			const offset = sector * miniSize;
			if (offset + miniSize <= miniStream.length) {
				const take = Math.min(miniSize, size - pos);
				out.set(miniStream.subarray(offset, offset + take), pos);
				pos += take;
			}
			const next = miniFat[sector];
			if (next === undefined || next === END_OF_CHAIN) break;
			sector = next;
		}
		return out.subarray(0, pos);
	};
	return { entries, stream: (start, size) => size < cutoff ? readMini(start, size) : rawStream(start, size) };
}

function workbookStream(bytes: Uint8Array): Uint8Array {
	const cfb = readCfb(bytes);
	const entry = cfb.entries.find(row => row.type === 2 && row.name.toLowerCase() === 'workbook');
	if (!entry) {
		if (cfb.entries.some(row => row.name.toLowerCase() === 'book')) {
			throw Error('旧版 .xls（BIFF5）不受支持，请另存为 .xlsx / Save as .xlsx first');
		}
		throw Error('.xls 缺少 Workbook 流 / Missing workbook stream');
	}
	return cfb.stream(entry.start, entry.size);
}

interface BiffRecord {
	id: number;
	data: Uint8Array;
}

function* records(stream: Uint8Array, start = 0): Generator<BiffRecord> {
	let pos = start;
	while (pos + 4 <= stream.length) {
		const id = u16(stream, pos);
		const length = u16(stream, pos + 2);
		yield { id, data: stream.subarray(pos + 4, pos + 4 + length) };
		pos += 4 + length;
	}
}

function formatNumber(value: number): string {
	if (!Number.isFinite(value)) return '';
	if (Number.isInteger(value)) return String(value);
	return String(Number(value.toPrecision(12)));
}

function decodeRk(rk: number): number {
	let value: number;
	if (rk & 0x02) {
		value = (rk | 0) >> 2;
	} else {
		const view = new DataView(new ArrayBuffer(8));
		view.setUint32(0, 0, true);
		view.setUint32(4, (rk & 0xFFFFFFFC) >>> 0, true);
		value = view.getFloat64(0, true);
	}
	if (rk & 0x01) value /= 100;
	return value;
}

// XLUnicodeString with a 16-bit character count (LABEL, STRING, ...).
function unicodeString(data: Uint8Array, offset: number): string {
	const count = u16(data, offset);
	const flags = data[offset + 2] ?? 0;
	let text = '';
	let pos = offset + 3;
	if (flags & 0x01) {
		for (let i = 0; i < count; i++, pos += 2) text += String.fromCharCode(u16(data, pos));
	} else {
		for (let i = 0; i < count; i++, pos++) text += String.fromCharCode(data[pos] ?? 0);
	}
	return text;
}

interface SharedStringTable {
	values: string[];
}

// SST spans CONTINUE records; when a string's characters are split, the
// first byte of the CONTINUE record is a new option-flags byte.
function parseSst(segments: Uint8Array[]): SharedStringTable {
	let total = 0;
	for (const segment of segments) total += segment.length;
	const data = new Uint8Array(total);
	const boundaries: number[] = [];
	let pos = 0;
	for (const [index, segment] of segments.entries()) {
		if (index > 0) boundaries.push(pos);
		data.set(segment, pos);
		pos += segment.length;
	}
	const unique = u32(data, 4);
	const values: string[] = [];
	let cursor = 8;
	const nextBoundary = (at: number): number => {
		for (const boundary of boundaries) if (boundary > at) return boundary;
		return data.length;
	};
	for (let n = 0; n < unique && cursor + 3 <= data.length; n++) {
		const count = u16(data, cursor);
		const flags = data[cursor + 2] ?? 0;
		cursor += 3;
		let high = (flags & 0x01) === 1;
		let remaining = count;
		let text = '';
		while (remaining > 0) {
			if (boundaries.includes(cursor)) {
				high = ((data[cursor] ?? 0) & 0x01) === 1;
				cursor += 1;
			}
			const limit = nextBoundary(cursor);
			const bytesPerChar = high ? 2 : 1;
			let chars = Math.min(remaining, Math.floor((limit - cursor) / bytesPerChar));
			if (chars <= 0) {
				if (limit >= data.length) break;
				cursor = limit;
				continue;
			}
			if (high) {
				for (let i = 0; i < chars; i++) text += String.fromCharCode(u16(data, cursor + i * 2));
			} else {
				for (let i = 0; i < chars; i++) text += String.fromCharCode(data[cursor + i] ?? 0);
			}
			cursor += chars * bytesPerChar;
			remaining -= chars;
		}
		if (flags & 0x08) {
			const runs = u16(data, cursor);
			cursor += 2 + runs * 4;
		}
		if (flags & 0x04) {
			const size = u32(data, cursor);
			cursor += 4 + size;
		}
		values.push(text);
	}
	return { values };
}

interface BoundSheet {
	name: string;
	offset: number;
	type: number;
}

function parseBoundSheet(data: Uint8Array): BoundSheet {
	const offset = u32(data, 0);
	const type = (u16(data, 4) >> 8) & 0xFF;
	const count = data[6] ?? 0;
	const flags = data[7] ?? 0;
	let name = '';
	if (flags & 0x01) {
		for (let i = 0; i < count; i++) name += String.fromCharCode(u16(data, 8 + i * 2));
	} else {
		for (let i = 0; i < count; i++) name += String.fromCharCode(data[8 + i] ?? 0);
	}
	return { name, offset, type };
}

interface ParsedSheet {
	cells: Map<number, Map<number, string>>;
	merges: SheetMerge[];
}

function parseSheet(stream: Uint8Array, start: number, sst: SharedStringTable): ParsedSheet {
	const cells = new Map<number, Map<number, string>>();
	const merges: SheetMerge[] = [];
	let depth = 0;
	let pendingString: { row: number; col: number } | undefined;
	const set = (row: number, col: number, value: string): void => {
		if (!value) return;
		let line = cells.get(row);
		if (!line) {
			line = new Map();
			cells.set(row, line);
		}
		line.set(col, value);
	};
	for (const record of records(stream, start)) {
		const data = record.data;
		if (record.id === 0x0809) {
			depth++;
			continue;
		}
		if (record.id === 0x000A) {
			depth--;
			if (depth <= 0) break;
			continue;
		}
		switch (record.id) {
			case 0x00FD: // LABELSST
				set(u16(data, 0), u16(data, 2), sst.values[u32(data, 6)] ?? '');
				break;
			case 0x0204: // LABEL
				set(u16(data, 0), u16(data, 2), unicodeString(data, 6));
				break;
			case 0x027E: // RK
				set(u16(data, 0), u16(data, 2), formatNumber(decodeRk(u32(data, 6))));
				break;
			case 0x00BD: { // MULRK
				const row = u16(data, 0);
				const first = u16(data, 2);
				const count = Math.floor((data.length - 6) / 6);
				for (let i = 0; i < count; i++) set(row, first + i, formatNumber(decodeRk(u32(data, 4 + i * 6 + 2))));
				break;
			}
			case 0x0203: // NUMBER
				set(u16(data, 0), u16(data, 2), formatNumber(f64(data, 6)));
				break;
			case 0x0205: { // BOOLERR
				const isError = data[7] ?? 0;
				if (!isError) set(u16(data, 0), u16(data, 2), data[6] ? 'TRUE' : 'FALSE');
				break;
			}
			case 0x0006: { // FORMULA (cached result)
				const row = u16(data, 0);
				const col = u16(data, 2);
				if (data[12] === 0xFF && data[13] === 0xFF) {
					const kind = data[6] ?? 0;
					if (kind === 0) pendingString = { row, col };
					else if (kind === 1) set(row, col, data[8] ? 'TRUE' : 'FALSE');
				} else if (data.length >= 14) {
					set(row, col, formatNumber(f64(data, 6)));
				}
				break;
			}
			case 0x0207: // STRING (result of the previous FORMULA)
				if (pendingString) {
					set(pendingString.row, pendingString.col, unicodeString(data, 0));
					pendingString = undefined;
				}
				break;
			case 0x00E5: { // MERGEDCELLS
				const count = u16(data, 0);
				for (let i = 0; i < count; i++) {
					const base = 2 + i * 8;
					merges.push({ row: u16(data, base), lastRow: u16(data, base + 2), col: u16(data, base + 4), lastCol: u16(data, base + 6) });
				}
				break;
			}
			default:
				break;
		}
	}
	return { cells, merges };
}

const IMAGE_WARNING = '旧版 .xls 不支持提取内嵌图片，可将文件另存为 .xlsx 后重新导入';

export function readXls(bytes: Uint8Array): QuizWorkbook {
	const stream = workbookStream(bytes);
	const sheets: BoundSheet[] = [];
	let sst: SharedStringTable = { values: [] };
	let sstSegments: Uint8Array[] | undefined;
	let globalDepth = 0;
	for (const record of records(stream)) {
		const data = record.data;
		if (record.id === 0x0809) {
			globalDepth++;
			continue;
		}
		if (record.id === 0x000A) {
			globalDepth--;
			if (globalDepth <= 0) break;
			continue;
		}
		if (record.id === 0x002F) throw Error('加密的 .xls 不受支持 / Encrypted .xls files are not supported');
		if (record.id === 0x00FC) {
			sstSegments = [data];
			continue;
		}
		if (record.id === 0x003C && sstSegments) {
			sstSegments.push(data);
			continue;
		}
		if (sstSegments) {
			sst = parseSst(sstSegments);
			sstSegments = undefined;
		}
		if (record.id === 0x0085) sheets.push(parseBoundSheet(data));
	}
	if (sstSegments) sst = parseSst(sstSegments);
	const result: SheetGrid[] = [];
	for (const sheet of sheets) {
		if (sheet.type !== 0) continue;
		const parsed = parseSheet(stream, sheet.offset, sst);
		const images: SheetImage[] = [];
		result.push(trimGrid(buildGrid(sheet.name, parsed.cells, parsed.merges, images, IMAGE_WARNING)));
	}
	return { sheets: result };
}
