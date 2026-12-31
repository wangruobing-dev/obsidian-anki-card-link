import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeText, parseCsv, readCsv } from '../src/core/csv-reader';
import {
	detectHeader, guessMapping, hasConfidentHeader, optionColumn, parseSheetItems, splitOptions, type ColumnMap,
} from '../src/core/quiz-excel';
import { ready } from '../src/core/quiz-import';
import type { SheetGrid, SheetImage } from '../src/core/quiz-grid';

function fixture(name: string): Uint8Array {
	return new Uint8Array(readFileSync(new URL('../test-data/' + name, import.meta.url)));
}

function grid(rows: string[][], images: SheetImage[] = []): SheetGrid {
	return { name: 'T', rows, merges: [], images };
}

function parse(sheet: SheetGrid, mapping: ColumnMap, answers = true) {
	const added: string[] = [];
	const items = parseSheetItems(sheet, mapping, { answers, addImage: url => { added.push(url); return '⟦img:' + (added.length - 1) + '⟧'; } });
	return { items, added };
}

describe('csv reader', () => {
	it('handles quotes, escaped quotes, embedded newlines and CRLF', () => {
		expect(parseCsv('a,"b,""c""\nline2",d\r\n1,2,3,4\r\n')).toEqual([['a', 'b,"c"\nline2', 'd'], ['1', '2', '3', '4']]);
		expect(parseCsv('a;b;"c;d"\n1;2;3', ';')).toEqual([['a', 'b', 'c;d'], ['1', '2', '3']]);
		expect(parseCsv('a\tb\n1\t2', '\t')).toEqual([['a', 'b'], ['1', '2']]);
	});

	it('reads a UTF-8 BOM file with multiline cells', () => {
		const book = readCsv(fixture('bank.csv'), 'bank.csv');
		expect(book.sheets).toHaveLength(1);
		const sheet = book.sheets[0];
		expect(sheet?.name).toBe('bank');
		expect(sheet?.rows).toHaveLength(3);
		expect(sheet?.rows[0]).toEqual(['题号', '题干', 'A', 'B', 'C', 'D', '答案', '解析']);
		expect(sheet?.rows[1]?.[7]).toBe('叶绿体含叶绿素，\n可进行光合作用。');
		expect(sheet?.rows[2]?.[1]).toBe('下列属于\n天体的是？');
		expect(sheet?.rows[2]?.[6]).toBe('A,B,C,D');
	});

	it('sniffs semicolons and decodes GB18030 when UTF-8 is invalid', () => {
		const sheet = readCsv(fixture('bank-gbk.csv'), 'bank-gbk.csv').sheets[0];
		expect(sheet?.rows[0]).toEqual(['序号', '题目', '选项1', '选项2', '选项3', '正确答案', '解析']);
		expect(sheet?.rows[1]?.[5]).toBe('AB');
		expect(sheet?.rows[2]?.[5]).toBe('AB');
		expect(decodeText(new Uint8Array([0xEF, 0xBB, 0xBF, 0x41]))).toBe('A');
	});
});

describe('header detection', () => {
	it('matches Chinese and English synonyms in any column order', () => {
		const zh = detectHeader([['题号', '题型', '题干', '选项A', '选项B', '选项C', '选项D', '正确答案', '答案解析']]);
		expect(zh.headerRow).toBe(0);
		expect(zh.confidence).toBe(1);
		expect(zh.mapping).toEqual({ number: 0, type: 1, stem: 2, options: { A: 3, B: 4, C: 5, D: 6 }, answer: 7, explanation: 8 });
		const en = detectHeader([['Question', 'A', 'B', 'C', 'Answer', 'Explanation']]);
		expect(en.mapping).toEqual({ stem: 0, options: { A: 1, B: 2, C: 3 }, answer: 4, explanation: 5 });
		const combined = detectHeader([['编号', '类别', '题目内容', '选项', '参考答案', '解析']]);
		expect(combined.mapping).toEqual({ number: 0, type: 1, stem: 2, options: {}, combined: 3, answer: 4, explanation: 5 });
		expect(hasConfidentHeader(combined)).toBe(true);
	});

	it('skips a title row and accepts partial headers above the confidence threshold', () => {
		const rows = [['2026 职测题库'], ['序号', '题目', '选项1', '选项2', '正确答案'], ['1', '题干', '甲', '乙', 'A']];
		const detection = detectHeader(rows);
		expect(detection.headerRow).toBe(1);
		expect(detection.mapping).toEqual({ number: 0, stem: 1, options: { A: 2, B: 3 }, answer: 4 });
		expect(hasConfidentHeader(detection)).toBe(true);
	});

	it('reports low confidence for unknown layouts and still suggests columns', () => {
		const rows = [['列1', '列2', '列3', '列4', '列5', '列6'], ['1', '下列哪项是浏览器？', 'Chrome', 'Linux', 'MySQL', 'A'], ['2', '下列哪项是数据库？', 'Nginx', 'Redis', 'Windows', 'B']];
		const detection = detectHeader(rows);
		expect(detection.headerRow).toBe(-1);
		expect(hasConfidentHeader(detection)).toBe(false);
		const single = detectHeader([['题干', '随意一', '随意二']]);
		expect(hasConfidentHeader(single)).toBe(false);
		const guessed = guessMapping(rows, -1);
		expect(guessed.answer).toBe(5);
		expect(guessed.stem).toBe(1);
	});

	it('recognises option column labels', () => {
		expect(['选项A', 'B选项', '选项 3', 'F', 'G项', '选项8'].map(optionColumn)).toEqual(['A', 'B', 'C', 'F', 'G', 'H']);
		expect(optionColumn('column')).toBeUndefined();
		expect(optionColumn('答案')).toBeUndefined();
	});
});

describe('combined option splitting', () => {
	it('splits common marker styles and keeps the prefix', () => {
		expect(splitOptions('A. 甲 B. 乙 C. 丙')).toEqual({ prefix: '', options: ['甲', '乙', '丙'] });
		expect(splitOptions('题干：A、甲\nB、乙')).toEqual({ prefix: '题干：', options: ['甲', '乙'] });
		expect(splitOptions('(A) 甲 (B) 乙 (C) 丙')).toEqual({ prefix: '', options: ['甲', '乙', '丙'] });
		expect(splitOptions('A 甲 B 乙 C 丙')).toEqual({ prefix: '', options: ['甲', '乙', '丙'] });
		expect(splitOptions('A. 只有一项')).toEqual({ prefix: 'A. 只有一项', options: [] });
		expect(splitOptions('没有选项标记的文本')).toEqual({ prefix: '没有选项标记的文本', options: [] });
		expect(splitOptions('请选择：A．甲；B．乙；C．丙').options).toEqual(['甲', '乙', '丙']);
	});
});

describe('row parsing', () => {
	const mapping: ColumnMap = { number: 0, type: 1, stem: 2, options: { A: 3, B: 4, C: 5 }, combined: 6, answer: 7, explanation: 8 };

	it('parses single, multi and true/false rows into ready items', () => {
		const sheet = grid([
			['1', '单选题', '中国的首都是？', '北京', '上海', '广州', '', 'A', '北京是首都。'],
			['2', '多选题', '下列属于水果的有？', '苹果', '香蕉', '土豆', '', 'A,C', '苹果香蕉是水果。'],
			['', '', '', '', '', '', '', '', ''],
			['', '判断题', '地球是圆的。', '', '', '', '', '对', '常识。'],
			['', '判断题', '太阳从西边升起。', '', '', '', 'A. 红 B. 蓝', '错', '东升西落。'],
			['', '判断题', '声音可以在真空中传播。', '', '', '', '', 'F', '需要介质。'],
			['', '', '水在标准大气压下 100℃ 沸腾。', '', '', '', '', '√', '标准。'],
		]);
		const { items } = parse(sheet, mapping);
		expect(items).toHaveLength(6);
		expect(items[0]).toMatchObject({ stem: '1、中国的首都是？', options: ['北京', '上海', '广州'], answer: 'A', explanation: '北京是首都。', review: false });
		expect(items[0]?.source).toBe('1、中国的首都是？\nA. 北京\nB. 上海\nC. 广州\n答案：A\n【解析】北京是首都。');
		expect(items[1]).toMatchObject({ stem: '2、下列属于水果的有？', answer: 'AC', review: false });
		expect(items[2]).toMatchObject({ stem: '3、地球是圆的。', options: ['正确', '错误'], answer: 'A', review: false });
		expect(items[3]).toMatchObject({ stem: '4、太阳从西边升起。', options: ['红', '蓝'], answer: 'B' });
		expect(items[4]).toMatchObject({ stem: '5、声音可以在真空中传播。', options: ['正确', '错误'], answer: 'B' });
		expect(items[5]).toMatchObject({ stem: '6、水在标准大气压下 100℃ 沸腾。', answer: 'A', review: false });
		for (const item of items) expect(ready(item, true)).toBe(true);
	});

	it('uses the leading stem number, the number column first, and falls back to row order', () => {
		const sheet = grid([
			['', '单选题', '3. 题目甲', '甲', '乙', '', '', 'A', '解'],
			['7', '单选题', '3. 题目乙', '甲', '乙', '', '', 'B', '解'],
			['', '单选题', '题目丙', '甲', '乙', '', '', 'A', '解'],
		]);
		const { items } = parse(sheet, mapping);
		expect(items.map(item => item.stem)).toEqual(['3、题目甲', '7、题目乙', '3、题目丙']);
	});

	it('splits options embedded in the stem cell', () => {
		const sheet = grid([['21', '单选题', '下列属于哺乳动物的是（ ）\nA. 鲸鱼 B. 鲨鱼 C. 鳄鱼', '', '', '', '', 'A', '鲸鱼是哺乳动物。']]);
		const { items } = parse(sheet, mapping);
		expect(items[0]).toMatchObject({ stem: '21、下列属于哺乳动物的是（ ）', options: ['鲸鱼', '鲨鱼', '鳄鱼'], answer: 'A', review: false });
	});

	it('marks incomplete, inconsistent or oversized rows for review', () => {
		const sheet = grid([
			['1', '单选题', '缺解析', '甲', '乙', '', '', 'A', ''],
			['2', '单选题', '单选却多答案', '甲', '乙', '丙', '', 'AB', '解析'],
			['3', '单选题', '八个选项', '1', '2', '3', '4', '', 'A', '解析'],
			['4', '单选题', '只给一个选项', '甲', '', '', '', 'A', '解析'],
			['5', '单选题', '答案无效', '甲', '乙', '', '', 'Z', '解析'],
		]);
		const { items } = parse(sheet, mapping);
		expect(items[0]?.review).toBe(true);
		expect(items[1]?.review).toBe(true);
		expect(items[2]?.options).toHaveLength(3); // only mapped columns A-C; option H needs its own mapping
		expect(items[3]?.review).toBe(true);
		expect(items[4]?.review).toBe(true);
		const eight: ColumnMap = { stem: 0, options: { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8 }, answer: 9, explanation: 10 };
		const wide = parse(grid([['题目', '1', '2', '3', '4', '5', '6', '7', '8', 'A', '解析']]), eight);
		expect(wide.items[0]?.options).toHaveLength(8);
		expect(wide.items[0]?.review).toBe(true);
	});

	it('drops answers and explanations in practice mode without flagging review', () => {
		const sheet = grid([['1', '单选题', '题干', '甲', '乙', '', '', '', '']]);
		const { items } = parse(sheet, mapping, false);
		expect(items[0]).toMatchObject({ answer: '', explanation: '', review: false });
		expect(ready(items[0]!, false)).toBe(true);
		expect(items[0]?.source).not.toContain('答案');
	});

	it('attaches embedded images to the nearest question and the matching field', () => {
		const sheet = grid([
			['1', '单选题', '看图回答', '甲', '乙', '', '', 'A', '解析一'],
			['2', '多选题', '第二题', '甲', '乙', '', '', 'AB', '解析二'],
		], [
			{ row: 0, col: 2, url: 'stem-1' },
			{ row: 0, col: 3, url: 'option-a' },
			{ row: 1, col: 8, url: 'explain-2' },
			{ row: 1, col: 6, url: 'combined' },
			{ row: 4, col: 0, url: 'after-last' },
		]);
		const { items, added } = parse(sheet, mapping);
		expect(added).toEqual(['stem-1', 'option-a', 'explain-2', 'combined', 'after-last']);
		expect(items[0]).toMatchObject({ figure: true, stem: '1、看图回答 ⟦img:0⟧', options: ['甲 ⟦img:1⟧', '乙'] });
		expect(items[0]?.options).toHaveLength(2);
		expect(items[1]?.stem).toBe('2、第二题 ⟦img:3⟧ ⟦img:4⟧');
		expect(items[1]?.explanation).toBe('解析二 ⟦img:2⟧');
		expect(items[1]?.figure).toBe(true);
		// A blank trailing column is not an option.
		expect(items[0]?.options.some(value => !value.trim())).toBe(false);
	});
});
