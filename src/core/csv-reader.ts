import { trimGrid, type QuizWorkbook } from './quiz-grid';

export function decodeText(bytes: Uint8Array): string {
	if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return new TextDecoder('utf-8').decode(bytes.subarray(3));
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		try {
			return new TextDecoder('gb18030').decode(bytes);
		} catch {
			return new TextDecoder().decode(bytes);
		}
	}
}

function sniffDelimiter(text: string): string {
	const line = text.split(/\r?\n/u).find(row => row.trim()) ?? '';
	const counts = [',', ';', '\t', '|'].map(delimiter => [delimiter, line.split(delimiter).length] as const);
	counts.sort((a, b) => b[1] - a[1]);
	return counts[0] && counts[0][1] > 1 ? counts[0][0] : ',';
}

export function parseCsv(text: string, delimiter = ','): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = '';
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const char = text[i] ?? '';
		if (quoted) {
			if (char === '"') {
				if (text[i + 1] === '"') {
					cell += '"';
					i++;
				} else quoted = false;
			} else cell += char;
		} else if (char === '"' && cell === '') {
			quoted = true;
		} else if (char === delimiter) {
			row.push(cell);
			cell = '';
		} else if (char === '\n' || char === '\r') {
			if (char === '\r' && text[i + 1] === '\n') i++;
			row.push(cell);
			cell = '';
			rows.push(row);
			row = [];
		} else cell += char;
	}
	if (cell !== '' || row.length) {
		row.push(cell);
		rows.push(row);
	}
	return rows;
}

export function readCsv(bytes: Uint8Array, name: string): QuizWorkbook {
	const text = decodeText(bytes);
	const rows = parseCsv(text, sniffDelimiter(text));
	const sheetName = name.replace(/\.[^.]+$/u, '') || name;
	return { sheets: [trimGrid({ name: sheetName, rows, merges: [], images: [] })] };
}
