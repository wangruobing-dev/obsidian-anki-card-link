export interface SheetImage {
	row: number;
	col: number;
	url: string;
	width?: number;
}

export interface SheetMerge {
	row: number;
	col: number;
	lastRow: number;
	lastCol: number;
}

export interface SheetGrid {
	name: string;
	rows: string[][];
	merges: SheetMerge[];
	images: SheetImage[];
	warning?: string;
}

export interface QuizWorkbook {
	sheets: SheetGrid[];
}

export function toDataUrl(bytes: Uint8Array, type: string): string {
	let result = '';
	for (let i = 0; i < bytes.length; i += 16384) result += String.fromCharCode(...bytes.subarray(i, i + 16384));
	return 'data:image/' + type + ';base64,' + btoa(result);
}

export function imageMime(path: string): string | undefined {
	const ext = path.split('.').pop()?.toLowerCase() ?? '';
	const mime = ext === 'jpg' ? 'jpeg' : ext;
	return /^(?:jpeg|png|gif|webp|bmp)$/u.test(mime) ? mime : undefined;
}

export function columnName(index: number): string {
	let n = index + 1;
	let name = '';
	while (n > 0) {
		const rem = (n - 1) % 26;
		name = String.fromCharCode(65 + rem) + name;
		n = Math.floor((n - 1) / 26);
	}
	return name;
}

export function columnIndex(name: string): number {
	let value = 0;
	for (const char of name.toUpperCase()) {
		const code = char.charCodeAt(0);
		if (code < 65 || code > 90) break;
		value = value * 26 + (code - 64);
	}
	return value - 1;
}

export function cellRange(ref: string): { row: number; col: number; lastRow: number; lastCol: number } | undefined {
	const match = /^([A-Za-z]+)(\d+)(?::([A-Za-z]+)(\d+))?$/u.exec(ref.trim());
	if (!match?.[1] || !match[2]) return undefined;
	const col = columnIndex(match[1]);
	const row = Number(match[2]) - 1;
	const lastCol = match[3] ? columnIndex(match[3]) : col;
	const lastRow = match[4] ? Number(match[4]) - 1 : row;
	if (![row, col, lastRow, lastCol].every(n => Number.isInteger(n) && n >= 0)) return undefined;
	return { row, col, lastRow, lastCol };
}

// Turns a sparse cell map into a dense grid, propagating the top-left value of
// every merged range to the cells it covers.
export function buildGrid(sheetName: string, cells: Map<number, Map<number, string>>, merges: SheetMerge[], images: SheetImage[], warning?: string): SheetGrid {
	let maxRow = 0;
	let maxCol = 0;
	for (const [row, cols] of cells) {
		maxRow = Math.max(maxRow, row);
		for (const col of cols.keys()) maxCol = Math.max(maxCol, col);
	}
	for (const merge of merges) {
		maxRow = Math.max(maxRow, merge.lastRow);
		maxCol = Math.max(maxCol, merge.lastCol);
	}
	for (const image of images) maxCol = Math.max(maxCol, image.col);
	const rows: string[][] = [];
	for (let row = 0; row <= maxRow; row++) {
		const line: string[] = [];
		for (let col = 0; col <= maxCol; col++) line.push(cells.get(row)?.get(col) ?? '');
		rows.push(line);
	}
	for (const merge of merges) {
		const master = rows[merge.row]?.[merge.col] ?? '';
		if (!master) continue;
		for (let row = merge.row; row <= merge.lastRow; row++) {
			for (let col = merge.col; col <= merge.lastCol; col++) {
				const line = rows[row];
				if (line && !line[col]?.trim()) line[col] = master;
			}
		}
	}
	return { name: sheetName, rows, merges, images, warning };
}

export function trimGrid(grid: SheetGrid): SheetGrid {
	// Removes trailing empty rows and columns that some writers append.
	let last = grid.rows.length - 1;
	while (last >= 0 && (grid.rows[last] ?? []).every(cell => !cell.trim())) last--;
	const rows = grid.rows.slice(0, last + 1);
	let width = 0;
	for (const row of rows) {
		let c = row.length - 1;
		while (c >= 0 && !(row[c] ?? '').trim()) c--;
		width = Math.max(width, c + 1);
	}
	return { ...grid, rows: rows.map(row => row.slice(0, width)) };
}
