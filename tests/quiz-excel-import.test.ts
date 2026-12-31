// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readCsv } from '../src/core/csv-reader';
import { readXls } from '../src/core/xls-reader';
import { readXlsx } from '../src/core/xlsx-reader';
import { detectHeader, hasConfidentHeader, parseSheetItems, type ColumnMap } from '../src/core/quiz-excel';
import { formatQuiz, ready, quizImages, type QuizItem } from '../src/core/quiz-import';
import type { SheetGrid } from '../src/core/quiz-grid';
import { planQuizNotes } from '../src/services/quiz-save';

function fixture(name: string): Uint8Array {
	return new Uint8Array(readFileSync(new URL('../test-data/' + name, import.meta.url)));
}

function importSheet(sheet: SheetGrid): { items: QuizItem[]; urls: string[] } {
	const detection = detectHeader(sheet.rows);
	if (!hasConfidentHeader(detection)) throw Error('Header not recognized: ' + sheet.name);
	const urls: string[] = [];
	const items = parseSheetItems(sheet, detection.mapping, {
		answers: true,
		startRow: detection.headerRow + 1,
		addImage: url => {
			urls.push(url);
			return '⟦img:' + (urls.length - 1) + '⟧';
		},
	});
	return { items, urls };
}

describe('xlsx question bank import', () => {
	it('imports every worksheet with a standard header, merged cells and combined options', () => {
		const book = readXlsx(fixture('excel-standard.xlsx'));
		const singles = importSheet(book.sheets[0]!);
		expect(singles.items).toHaveLength(3);
		expect(singles.items[0]).toMatchObject({
			stem: '1、中国的首都是？', options: ['北京', '上海', '广州', '深圳'], answer: 'A', explanation: '北京是中华人民共和国首都。', review: false,
		});
		expect(singles.items[1]).toMatchObject({
			stem: '2、下列属于水果的有？\n（多选）', options: ['苹果', '香蕉', '胡萝卜', '土豆'], answer: 'AB',
			explanation: '苹果和香蕉是水果。\n胡萝卜和土豆是蔬菜。', review: false,
		});
		expect(singles.items[2]).toMatchObject({ stem: '3、1 + 1 = ?\n计算题', options: ['1', '2', '3', '4'], answer: 'B' });
		expect(singles.items.every(item => ready(item, true))).toBe(true);

		const judged = importSheet(book.sheets[1]!);
		expect(judged.items).toHaveLength(6);
		expect(judged.items.map(item => item.answer)).toEqual(['A', 'B', 'C', 'AB', 'A', 'B']);
		expect(judged.items[0]).toMatchObject({ stem: '1、地球是圆的。', options: ['正确', '错误'], explanation: '常识。', review: false });
		expect(judged.items[2]).toMatchObject({ options: ['红色', '黄色', '绿色', '蓝色'] });
		expect(judged.items[3]).toMatchObject({ options: ['质量', '能量', '速度'] });
		// Merged 类型 cell is inherited by both judgement rows.
		expect(judged.items[4]).toMatchObject({ stem: '1、水在标准大气压下 100℃ 沸腾。', options: ['正确', '错误'], answer: 'A' });
		expect(judged.items[5]).toMatchObject({ stem: '2、声音在真空中可以传播。', answer: 'B' });
		expect(judged.items.every(item => ready(item, true))).toBe(true);

		const mixed = importSheet(book.sheets[2]!);
		expect(mixed.items).toHaveLength(3);
		expect(mixed.items[0]).toMatchObject({ stem: '1、我国最长的河流是？', options: ['黄河', '长江', '珠江', '黑龙江'], answer: 'B' });
		expect(mixed.items[1]).toMatchObject({ stem: '2、下列属于哺乳动物的是（ ）', options: ['鲸鱼', '鲨鱼', '鳄鱼'], answer: 'A' });
		expect(mixed.items[2]).toMatchObject({ stem: '3、判断：光的传播不需要介质。', options: ['正确', '错误'], answer: 'A' });
		expect(mixed.items.every(item => ready(item, true))).toBe(true);
	});

	it('uses manual column mapping when the header cannot be recognised', () => {
		const sheet = readXlsx(fixture('excel-standard.xlsx')).sheets[3]!;
		expect(hasConfidentHeader(detectHeader(sheet.rows))).toBe(false);
		const mapping: ColumnMap = { stem: 1, options: { A: 2, B: 3, C: 4 }, answer: 5 };
		const graded = parseSheetItems(sheet, mapping, { answers: true, startRow: 1, addImage: () => '' });
		expect(graded.map(item => [item.stem, item.answer, item.review])).toEqual([
			['1、下列哪项是浏览器？', 'A', true],
			['2、下列哪项是数据库？', 'B', true],
			['3、下列哪项是操作系统？', 'A', true],
		]);
		expect(graded[0]?.options).toEqual(['Chrome', 'Linux', 'MySQL']);
		expect(graded.every(item => !ready(item, true))).toBe(true);
		const practice = parseSheetItems(sheet, mapping, { answers: false, startRow: 1, addImage: () => '' });
		expect(practice.every(item => ready(item, false))).toBe(true);
	});

	it('keeps embedded images with their stem, option and explanation fields', () => {
		const sheet = readXlsx(fixture('excel-images.xlsx')).sheets[0]!;
		const { items, urls } = importSheet(sheet);
		expect(urls).toHaveLength(3);
		expect(urls.every(url => url.startsWith('data:image/png;base64,'))).toBe(true);
		expect(items).toHaveLength(4);
		expect(items[0]).toMatchObject({ stem: '1、观察下图，问号处应填？ ⟦img:0⟧', figure: true, answer: 'A', review: false });
		expect(items[1]).toMatchObject({ stem: '2、下列图形中对称轴最多的是？', answer: 'C' });
		expect(items[1]?.figure).toBeUndefined();
		expect(items[2]).toMatchObject({ options: ['甲', '⟦img:1⟧', '丙', '丁'], answer: 'B', review: false });
		expect(items[3]).toMatchObject({ stem: '4、图 3 中阴影部分面积为 4。', options: ['正确', '错误'], explanation: '由图可知。 ⟦img:2⟧', answer: 'A' });
		expect(items.every(item => ready(item, true))).toBe(true);
		expect(quizImages(items[0]?.stem ?? '')).toEqual([0]);
		const markdown = formatQuiz(items, true);
		expect(markdown).toContain('1、观察下图，问号处应填？ 【A】<br>⟦img:0⟧');
		expect(markdown).toContain('- ⟦img:1⟧');
		expect(markdown).toContain('【解析】由图可知。 ⟦img:2⟧');
	});
});

describe('xls and csv question bank import', () => {
	it('imports BIFF8 worksheets with numeric cells and judgement rows', () => {
		const book = readXls(fixture('bank.xls'));
		const first = importSheet(book.sheets[0]!);
		expect(first.items).toHaveLength(6);
		expect(first.items[0]).toMatchObject({ stem: '1、Excel 2003 文件的扩展名是？', options: ['.xls', '.xlsx', '.doc', '.ppt'], answer: 'A', review: false });
		expect(first.items[1]).toMatchObject({ options: ['Python', 'Java', 'HTML', 'SQL'], answer: 'ABD', review: false });
		expect(first.items[2]).toMatchObject({ stem: '3、判断：水的沸点是 100℃。', options: ['正确', '错误'], answer: 'A', review: false });
		expect(first.items[3]).toMatchObject({ stem: '4、判断：地球是宇宙的中心。', answer: 'B', review: false });
		expect(first.items[4]).toMatchObject({ stem: '5、数值题：2 × 3 = ?', options: ['5', '6', '7', '8'], answer: 'C', review: false });
		// Formula without cached result leaves option D empty -> needs review.
		expect(first.items[5]).toMatchObject({ stem: '6、公式题：2 + 2 = ?', options: ['3', '4', '5'], answer: 'D', review: true });
		expect(ready(first.items[5]!, true)).toBe(false);
		const second = importSheet(book.sheets[1]!);
		expect(second.items).toHaveLength(1);
		expect(second.items[0]).toMatchObject({
			stem: '1、多选：下列是偶数的是？', options: ['2', '3', '4', '5'], answer: 'AC', review: false,
		});
	});

	it('imports csv files with BOM/CRLF and GB18030 semicolon variants', () => {
		const csv = importSheet(readCsv(fixture('bank.csv'), 'bank.csv').sheets[0]!);
		expect(csv.items).toHaveLength(2);
		expect(csv.items[0]).toMatchObject({
			stem: '1、植物进行光合作用的主要场所是？', options: ['叶绿体', '线粒体', '细胞核', '液泡'], answer: 'A',
			explanation: '叶绿体含叶绿素，\n可进行光合作用。', review: false,
		});
		expect(csv.items[1]).toMatchObject({ stem: '2、下列属于\n天体的是？', options: ['太阳', '月球', '地球', '以上都是'], answer: 'ABCD', explanation: '三者均为天体，答案全选。' });
		expect(csv.items.every(item => ready(item, true))).toBe(true);

		const gbk = importSheet(readCsv(fixture('bank-gbk.csv'), 'bank-gbk.csv').sheets[0]!);
		expect(gbk.items).toHaveLength(2);
		expect(gbk.items[0]).toMatchObject({ stem: '1、我国最大的淡水湖是？', options: ['洞庭湖', '鄱阳湖', '太湖'], answer: 'AB', review: false });
		expect(gbk.items[1]).toMatchObject({ stem: '2、下列属于直辖市的是？', options: ['北京', '上海', '深圳'], answer: 'AB', review: false });
		expect(gbk.items.every(item => ready(item, true))).toBe(true);
	});
});

describe('excel note assembly', () => {
	it('combines worksheets into one note with file-name level-one headings or writes separate notes', () => {
		const book = readXlsx(fixture('excel-standard.xlsx'));
		const groups = [
			{ name: 'excel-standard.xlsx · 单选多选', items: importSheet(book.sheets[0]!).items, images: [] },
			{ name: 'excel-standard.xlsx · 判断与合并', items: importSheet(book.sheets[1]!).items, images: [] },
		];
		const combined = planQuizNotes(groups, true, '合并题库.md', true);
		expect(combined).toHaveLength(1);
		expect(combined[0]?.source).toBe('合并题库.md');
		expect(combined[0]?.text).toContain('# excel-standard.xlsx · 单选多选\n\n1、中国的首都是？【A】\n- 北京\n- 上海\n- 广州\n- 深圳\n\n【解析】北京是中华人民共和国首都。');
		expect(combined[0]?.text).toContain('\n\n---\n\n# excel-standard.xlsx · 判断与合并\n\n1、地球是圆的。【A】');
		expect(combined[0]?.text).not.toContain('# excel-standard\n');
		const separate = planQuizNotes(groups, true, undefined, true);
		expect(separate.map(note => note.source)).toEqual(['excel-standard.xlsx · 单选多选', 'excel-standard.xlsx · 判断与合并']);
		expect(separate[0]?.text.startsWith('1、中国的首都是？【A】')).toBe(true);
	});

	it('remaps embedded images when worksheets from several workbooks are merged', () => {
		const images = importSheet(readXlsx(fixture('excel-images.xlsx')).sheets[0]!);
		const text = importSheet(readXlsx(fixture('excel-standard.xlsx')).sheets[0]!);
		const notes = planQuizNotes([
			{ name: 'excel-standard.xlsx · 单选多选', items: text.items, images: [] },
			{ name: 'excel-images.xlsx · 图形题', items: images.items, images: images.urls.map(url => ({ url })) },
		], true, '含图题库.md', true);
		expect(notes[0]?.images).toHaveLength(3);
		expect(notes[0]?.text).toContain('# excel-images.xlsx · 图形题\n\n1、观察下图，问号处应填？ 【A】<br>⟦img:0⟧');
		expect(notes[0]?.text).toContain('- ⟦img:1⟧');
		expect(notes[0]?.text).toContain('【解析】由图可知。 ⟦img:2⟧');
	});
});
