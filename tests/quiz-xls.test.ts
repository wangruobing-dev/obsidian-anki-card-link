import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readXls } from '../src/core/xls-reader';

function load(name: string) {
	return readXls(new Uint8Array(readFileSync(new URL('../test-data/' + name, import.meta.url))));
}

describe('xls (BIFF8) reader', () => {
	it('reads shared strings, numbers, merged cells and formulas from every worksheet', () => {
		const book = load('bank.xls');
		expect(book.sheets.map(sheet => sheet.name)).toEqual(['单选', '多选']);
		const first = book.sheets[0];
		expect(first?.rows[0]?.slice(0, 9)).toEqual(['题号', '题型', '题干', '选项A', '选项B', '选项C', '选项D', '答案', '解析']);
		expect(first?.rows[1]).toEqual(['1', '单选题', 'Excel 2003 文件的扩展名是？', '.xls', '.xlsx', '.doc', '.ppt', 'A', 'BIFF8 格式。']);
		expect(first?.rows[2]?.slice(2, 8)).toEqual(['下列属于编程语言的有？', 'Python', 'Java', 'HTML', 'SQL', 'ABD']);
		// Merged 题型 cell covers both judgement rows.
		expect(first?.rows[3]?.[1]).toBe('判断题');
		expect(first?.rows[4]?.[1]).toBe('判断题');
		expect(first?.rows[3]?.slice(2, 9)).toEqual(['3. 判断：水的沸点是 100℃。', '', '', '', '', '对', '标准大气压下。']);
		expect(first?.rows[4]?.[7]).toBe('×');
		// RK / NUMBER encoded numbers.
		expect(first?.rows[5]?.slice(3, 8)).toEqual(['5', '6', '7', '8', 'C']);
		// xlwt writes formulas without a cached result; the cell stays empty (same as xlrd).
		expect(first?.rows[6]?.slice(3, 8)).toEqual(['3', '4', '5', '', 'D']);
		expect(first?.warning).toContain('.xlsx');
	});

	it('reads a second worksheet with a combined options column', () => {
		const second = load('bank.xls').sheets[1];
		expect(second?.rows[0]).toEqual(['题干', '选项', '答案', '解析']);
		expect(second?.rows[1]).toEqual(['多选：下列是偶数的是？', 'A、2 B、3 C、4 D、5', 'AC', '2 和 4 是偶数。']);
	});

	it('rejects non-OLE2 input', () => {
		expect(() => readXls(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]))).toThrow('不是有效');
	});
});
