import { describe, expect, it } from 'vitest';
import {
	buildAnkiMediaFilename,
	encodeArrayBufferAsBase64,
	extractObsidianImageReferences,
	extractObsidianImageReferencesInOrder,
	findObsidianImageEmbeds,
	isExternalImageReference,
	isUnresolvedNoteEmbed,
	splitEmbedSubpath,
} from '../src/core/anki-media';

describe('Anki media helpers', () => {
	it('extracts unique Obsidian image references and ignores display-size aliases', () => {
		expect(
			extractObsidianImageReferences('前 ![[one.png|320]] 后 ![[folder/two.jpg]] 再次 ![[one.png]]'),
		).toEqual(['one.png', 'folder/two.jpg']);
	});

	it('extracts standard Markdown image destinations used by Obsidian', () => {
		expect(
			extractObsidianImageReferences(
				'![](<20260808224611081-46aab726.png>)\n![图](附件/Pasted%20image.png "标题")\n![远程](https://example.com/a.png)',
			),
		).toEqual(['20260808224611081-46aab726.png', '附件/Pasted image.png']);
	});

	it('uses a stable media filename and Base64-encodes image bytes', () => {
		expect(buildAnkiMediaFilename('附件/Pasted image.png', 'png')).toBe(buildAnkiMediaFilename('附件/Pasted image.png', 'PNG'));
		expect(encodeArrayBufferAsBase64(new Uint8Array([0, 255, 192]).buffer)).toBe('AP/A');
	});

	it('keeps repeated local image references in Markdown order for rendered-image matching', () => {
		expect(
			extractObsidianImageReferencesInOrder(
				'![[one.png]] ![远程](https://example.com/a.png) ![[folder/two.jpg]] ![[one.png|320]]',
			),
		).toEqual(['one.png', 'folder/two.jpg', 'one.png']);
	});
});

describe('Embed classification', () => {
	it('distinguishes wiki embeds from standard Markdown images', () => {
		const embeds = findObsidianImageEmbeds('![[test1#^8f3453]] ![](a.png)');
		expect(embeds.map((embed) => [embed.reference, embed.style])).toEqual([
			['test1#^8f3453', 'wiki'],
			['a.png', 'markdown'],
		]);
	});

	it('splits note target and subpath from embed references', () => {
		expect(splitEmbedSubpath('test1#^8f3453')).toEqual({ target: 'test1', subpath: '^8f3453' });
		expect(splitEmbedSubpath('test1#标题')).toEqual({ target: 'test1', subpath: '标题' });
		expect(splitEmbedSubpath('test1')).toEqual({ target: 'test1' });
		expect(splitEmbedSubpath('test1#')).toEqual({ target: 'test1' });
	});

	it('preserves missing note embeds without hiding missing image errors', () => {
		const embeds = findObsidianImageEmbeds('![[missing#^block]] ![[missing.md]] ![[missing.png]] ![](missing.md)');
		expect(embeds.map(isUnresolvedNoteEmbed)).toEqual([true, true, false, false]);
	});

	it('recognizes external and anchor references as non-local', () => {
		expect(isExternalImageReference('https://example.com/a.png')).toBe(true);
		expect(isExternalImageReference('#section')).toBe(true);
		expect(isExternalImageReference('附件/a.png')).toBe(false);
	});
});
