import { describe, expect, it } from 'vitest';
import { readXls } from '../src/core/xls-reader';

// Builds a minimal BIFF8 stream + OLE2 container to cover cell records that
// xlwt never writes (cached formula results, RK float, MULRK, BOOLERR, STRING).
function record(id: number, body: number[] | Uint8Array): number[] {
	const bytes = Array.from(body);
	return [id & 0xFF, id >> 8, bytes.length & 0xFF, bytes.length >> 8, ...bytes];
}

function u16(value: number): number[] {
	return [value & 0xFF, (value >> 8) & 0xFF];
}

function u32(value: number): number[] {
	return [value & 0xFF, (value >>> 8) & 0xFF, (value >>> 16) & 0xFF, (value >>> 24) & 0xFF];
}

function f64(value: number): number[] {
	const view = new DataView(new ArrayBuffer(8));
	view.setFloat64(0, value, true);
	return Array.from(new Uint8Array(view.buffer));
}

function cellHeader(row: number, col: number): number[] {
	return [...u16(row), ...u16(col), ...u16(0)];
}

function formula(row: number, col: number, result: number[]): number[] {
	return record(0x0006, [...cellHeader(row, col), ...result, 0, 0, 0, 0, 0, 0, 0, 0]);
}

function bof(dt: number): number[] {
	return record(0x0809, [0x00, 0x06, dt, 0x00, 0xBB, 0x0D, 0xCC, 0x07, 0, 0, 0, 0, 0, 0, 0, 0]);
}

function sheetStream(): number[] {
	const bytes: number[] = [...bof(0x0010)];
	bytes.push(...record(0x0204, [...cellHeader(0, 0), ...u16(2), 0, 0x48, 0x69])); // LABEL "Hi"
	bytes.push(...record(0x0203, [...cellHeader(0, 1), ...f64(3.14)])); // NUMBER
	bytes.push(...record(0x027E, [...cellHeader(0, 2), ...u32((42 << 2) | 0x02)])); // RK int 42
	bytes.push(...record(0x027E, [...cellHeader(0, 3), ...u32(0x40040000 | 0x01)])); // RK float 2.5 / 100
	bytes.push(...record(0x00BD, [...u16(1), ...u16(0),
		...u16(0), ...u32((100 << 2) | 0x02), ...u16(0), ...u32((200 << 2) | 0x02), ...u16(0), ...u32((300 << 2) | 0x02),
		...u16(2)])); // MULRK
	bytes.push(...record(0x0205, [...cellHeader(2, 0), 1, 0])); // BOOLERR TRUE
	bytes.push(...record(0x0205, [...cellHeader(2, 1), 0, 0])); // BOOLERR FALSE
	bytes.push(...record(0x0205, [...cellHeader(2, 2), 7, 1])); // error -> ignored
	bytes.push(...formula(3, 0, f64(6))); // numeric result
	bytes.push(...formula(3, 1, [0, 0, 0, 0, 0, 0, 0xFF, 0xFF])); // string result follows
	bytes.push(...record(0x0207, [...u16(2), 0, 0x4F, 0x4B])); // STRING "OK"
	bytes.push(...formula(3, 2, [1, 0, 1, 0, 0, 0, 0xFF, 0xFF])); // boolean TRUE
	bytes.push(...record(0x0204, [...cellHeader(4, 1), ...u16(1), 0, 0x4D])); // LABEL "M" at B5
	bytes.push(...record(0x00E5, [...u16(1), ...u16(4), ...u16(5), ...u16(1), ...u16(2)])); // merge B5:C6
	bytes.push(...record(0x000A, []));
	return bytes;
}

function directoryEntry(name: string, type: number, start: number, size: number): Uint8Array {
	const entry = new Uint8Array(128);
	const view = new DataView(entry.buffer);
	const length = Math.min(30, name.length) * 2;
	for (let i = 0; i < length; i += 2) view.setUint16(i, name.charCodeAt(i / 2), true);
	view.setUint16(64, length + 2, true);
	entry[66] = type;
	entry[67] = 1;
	view.setUint32(68, 0xFFFFFFFF, true);
	view.setUint32(72, 0xFFFFFFFF, true);
	view.setUint32(76, 0xFFFFFFFF, true);
	view.setUint32(116, start, true);
	view.setUint32(120, size, true);
	return entry;
}

function container(stream: number[]): Uint8Array {
	const sectorSize = 512;
	const payload = new Uint8Array(stream);
	const count = Math.max(1, Math.ceil(payload.length / sectorSize));
	const total = 512 + (2 + count) * sectorSize;
	const out = new Uint8Array(total);
	const view = new DataView(out.buffer);
	out.set([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1], 0);
	view.setUint16(24, 0x003E, true);
	view.setUint16(26, 0x0003, true);
	view.setUint16(28, 0xFFFE, true);
	view.setUint16(30, 9, true);
	view.setUint16(32, 6, true);
	view.setUint32(44, 1, true);
	view.setUint32(48, 1, true);
	view.setUint32(56, 4096, true);
	view.setUint32(60, 0xFFFFFFFE, true);
	view.setUint32(68, 0xFFFFFFFE, true);
	view.setUint32(76, 0, true);
	for (let i = 1; i < 109; i++) view.setUint32(76 + i * 4, 0xFFFFFFFF, true);
	// FAT sector 0.
	view.setUint32(512, 0xFFFFFFFD, true);
	view.setUint32(516, 0xFFFFFFFE, true);
	for (let i = 0; i < count; i++) view.setUint32(520 + i * 4, i + 1 === count ? 0xFFFFFFFE : i + 3, true);
	for (let i = 2 + count; i < 128; i++) view.setUint32(512 + i * 4, 0xFFFFFFFF, true);
	// Directory sector 1.
	const dirOffset = 512 + 512;
	out.set(directoryEntry('Root Entry', 5, 0xFFFFFFFE, 0), dirOffset);
	out.set(directoryEntry('Workbook', 2, 2, payload.length), dirOffset + 128);
	// Stream.
	out.set(payload, 512 + 2 * 512);
	return out;
}

function workbookStream(): number[] {
	const sheet = sheetStream();
	const name = [0x53, 0x68, 0x65, 0x65, 0x74, 0x31]; // "Sheet1"
	const header = (offset: number) => [...bof(0x0005), ...record(0x0085, [...u32(offset), ...u16(0), name.length, 0, ...name]), ...record(0x000A, [])];
	const offset = header(0).length;
	// Pad past the 4096-byte mini-stream cutoff so the stream lives in regular sectors.
	const stream = [...header(offset), ...sheet];
	while (stream.length < 4096) stream.push(0);
	return stream;
}

describe('xls cell record decoding', () => {
	it('decodes LABEL, NUMBER, RK, MULRK, BOOLERR, FORMULA results and merged cells', () => {
		const book = readXls(container(workbookStream()));
		const sheet = book.sheets[0];
		expect(sheet?.name).toBe('Sheet1');
		expect(sheet?.rows[0]).toEqual(['Hi', '3.14', '42', '0.025']);
		expect(sheet?.rows[1]?.slice(0, 3)).toEqual(['100', '200', '300']);
		expect(sheet?.rows[2]?.slice(0, 3)).toEqual(['TRUE', 'FALSE', '']);
		expect(sheet?.rows[3]?.slice(0, 3)).toEqual(['6', 'OK', 'TRUE']);
		// Merged B5:C6 propagates the master value to covered cells.
		expect(sheet?.rows[4]?.[1]).toBe('M');
		expect(sheet?.rows[4]?.[2]).toBe('M');
		expect(sheet?.rows[5]?.[1]).toBe('M');
		expect(sheet?.rows[5]?.[2]).toBe('M');
	});
});
