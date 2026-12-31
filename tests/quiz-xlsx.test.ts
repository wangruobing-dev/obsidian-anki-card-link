// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readXlsx } from '../src/core/xlsx-reader';

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function load(name: string) {
	return readXlsx(new Uint8Array(readFileSync(new URL('../test-data/' + name, import.meta.url))));
}

function archive(files: Record<string, string | Uint8Array>): Uint8Array {
	const zip: Record<string, Uint8Array> = {};
	for (const [path, value] of Object.entries(files)) zip[path] = typeof value === 'string' ? strToU8(value) : value;
	return zipSync(zip);
}

describe('xlsx reader', () => {
	it('reads every worksheet with shared strings, numbers and multiline text', () => {
		const book = load('excel-standard.xlsx');
		expect(book.sheets.map(sheet => sheet.name)).toEqual(['单选多选', '判断与合并', '混合布局', '杂乱表']);
		const first = book.sheets[0];
		expect(first?.rows[0]).toContain('选项A');
		expect(first?.rows[1]?.slice(0, 8)).toEqual(['1', '单选题', '中国的首都是？', '北京', '上海', '广州', '深圳', 'A']);
		expect(first?.rows[3]?.[2]).toBe('下列属于水果的有？\n（多选）');
		expect(first?.rows[4]?.slice(2, 8)).toEqual(['1 + 1 = ?\n计算题', '1', '2', '3', '4', 'B']);
	});

	it('propagates merged cells to every covered row', () => {
		const sheet = load('excel-standard.xlsx').sheets[1];
		expect(sheet?.rows[5]?.[1]).toBe('判断题');
		expect(sheet?.rows[6]?.[1]).toBe('判断题');
		expect(sheet?.rows[5]?.[2]).toBe('1. 水在标准大气压下 100℃ 沸腾。');
		expect(sheet?.rows[5]?.[4]).toBe('√');
		expect(sheet?.rows[6]?.[4]).toBe('×');
		expect(sheet?.rows[3]?.[3]).toBe('A. 红色 B. 黄色 C. 绿色 D. 蓝色');
		const mixed = load('excel-standard.xlsx').sheets[2];
		expect(mixed?.rows[0]?.[0]).toBe('2026 年事业单位职测题库');
		expect(mixed?.rows[1]?.[0]).toBe('题目');
	});

	it('extracts embedded images with anchor rows, columns, data URLs and widths', () => {
		const sheet = load('excel-images.xlsx').sheets[0];
		expect(sheet?.images).toHaveLength(3);
		expect(sheet?.images.map(image => [image.row, image.col])).toEqual([[1, 2], [3, 4], [4, 8]]);
		for (const image of sheet?.images ?? []) {
			expect(image.url.startsWith('data:image/png;base64,')).toBe(true);
			expect(image.width).toBeGreaterThan(0);
		}
	});

	it('reads inline strings, rich text, DISPIMG cell images and two-cell drawings', () => {
		const files = archive({
			'[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
			'xl/workbook.xml': '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="表1" sheetId="1" r:id="rId1"/></sheets></workbook>',
			'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
			'xl/sharedStrings.xml': '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><r><t>题</t></r><r><rPr><b/></rPr><t>号</t></r><rPh sb="0" eb="1"><t>phonetic</t></rPh></si><si><t>1</t></si></sst>',
			'xl/cellimages.xml': '<cellImages xmlns:etc="http://www.wps.cn/officeDocument/2017/etCustomData" xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><etc:cellImage><xdr:pic><xdr:nvPicPr><xdr:cNvPr name="ID_1"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId2"/></xdr:blipFill></xdr:pic></etc:cellImage></cellImages>',
			'xl/_rels/cellimages.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Target="media/image2.png"/></Relationships>',
			'xl/worksheets/sheet1.xml': '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetData>'
				+ '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>题干</t></is></c></row>'
				+ '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="str"><f>"x"</f><v>公式字符串</v></c><c r="C2"><f>DISPIMG("ID_1", 1)</f></c></row>'
				+ '<row r="3"><c r="A3" t="inlineStr"><is><t>合并</t></is></c><c r="B3" t="inlineStr"><is><r><t>富</t></r><r><t>文本</t></r></is></c></row>'
				+ '<row r="4"><c r="C4" t="b"><v>1</v></c><c r="D4" t="e"><v>#DIV/0!</v></c></row>'
				+ '</sheetData><mergeCells count="1"><mergeCell ref="A3:A4"/></mergeCells><drawing r:id="rId1"/></worksheet>',
			'xl/worksheets/_rels/sheet1.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="../drawings/drawing1.xml"/></Relationships>',
			'xl/drawings/drawing1.xml': '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:twoCellAnchor><xdr:from><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>2</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>4</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>3</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:pic><xdr:blipFill><a:blip r:embed="rId1"/></xdr:blipFill></xdr:pic><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>',
			'xl/drawings/_rels/drawing1.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="../media/image1.png"/></Relationships>',
			'xl/media/image1.png': new Uint8Array(Buffer.from(PNG_BASE64, 'base64')),
			'xl/media/image2.png': new Uint8Array(Buffer.from(PNG_BASE64, 'base64')),
		});
		const book = readXlsx(files);
		const sheet = book.sheets[0];
		expect(sheet?.name).toBe('表1');
		expect(sheet?.rows[0]?.[0]).toBe('题号');
		expect(sheet?.rows[0]?.[1]).toBe('题干');
		expect(sheet?.rows[1]?.[1]).toBe('公式字符串');
		expect(sheet?.rows[2]?.[0]).toBe('合并');
		expect(sheet?.rows[3]?.[0]).toBe('合并');
		expect(sheet?.rows[2]?.[1]).toBe('富文本');
		expect(sheet?.rows[3]?.[1]).toBe('');
		expect(sheet?.rows[3]?.[2]).toBe('TRUE');
		expect(sheet?.rows[3]?.[3]).toBeUndefined();
		expect(sheet?.images.map(image => [image.row, image.col])).toEqual([[1, 2], [2, 3]]);
		expect(sheet?.images.every(image => image.url.startsWith('data:image/png;base64,'))).toBe(true);
	});

	it('rejects non-archives and doctype XML', () => {
		expect(() => readXlsx(new Uint8Array([1, 2, 3, 4]))).toThrow();
		const hostile = archive({
			'xl/workbook.xml': '<!DOCTYPE x [<!ENTITY a "b">]><workbook/>',
		});
		expect(() => readXlsx(hostile)).toThrow('Invalid XML');
	});
});
