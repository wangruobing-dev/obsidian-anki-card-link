// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readDocx, dataUrl, decodeImage } from '../src/services/quiz-document';
import { parseQuiz } from '../src/core/quiz-import';

describe('quiz documents', () => {
	it('keeps embedded Word images next to the right option and flattens split runs', () => {
		const image = new Uint8Array([137, 80, 78, 71, 0, 255]);
		const archive = zipSync({
			'word/document.xml': strToU8('<w:document xmlns:w="word" xmlns:a="art" xmlns:r="rel"><w:body>' +
				'<w:p><w:r><w:t>1. Which </w:t></w:r><w:r><w:t>image?</w:t></w:r></w:p>' +
				'<w:p><w:t>A.</w:t><a:blip r:embed="rId42"/></w:p><w:p><w:t>B. None</w:t></w:p>' +
				'<w:p><w:t>答案：A</w:t></w:p></w:body></w:document>'),
			'word/_rels/document.xml.rels': strToU8('<Relationships><Relationship Id="rId42" Target="media/pic.png"/></Relationships>'),
			'word/media/pic.png': image,
		});
		const urls: string[] = [];
		const result = readDocx(archive, url => '⟦img:' + (urls.push(url) - 1) + '⟧');
		expect(parseQuiz(result, true)).toMatchObject([{ stem: '1、Which image?', options: ['⟦img:0⟧', 'None'], answer: 'A' }]);
		expect(urls).toEqual([dataUrl(image, 'png')]);
		expect([...new Uint8Array(decodeImage(urls[0] ?? ''))]).toEqual([...image]);
	});
	it('rejects documents with an external entity declaration', () => {
		const archive = zipSync({ 'word/document.xml': strToU8('<!DOCTYPE xml><xml/>') });
		expect(() => readDocx(archive, () => '')).toThrow('Invalid XML');
	});
});
