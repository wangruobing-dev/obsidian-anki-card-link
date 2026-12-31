// Word export smoke test: loads the built word-export-runtime.cjs by absolute path
// (the same way src/platform/export-word.ts does) and converts HTML with an
// embedded image, then verifies the DOCX contains real word/media/* entries.
//
// Run after a production build: node scripts/word-export-smoke.mjs [--runtime=path]
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import path from 'node:path';
import process from 'node:process';

const args = Object.fromEntries(process.argv.slice(2).map(arg => {
	const [key, ...rest] = arg.replace(/^--/u, '').split('=');
	return [key, rest.join('=') || '1'];
}));
const runtimePath = path.resolve(args.runtime ?? 'word-export-runtime.cjs');
if (!existsSync(runtimePath)) throw Error('Word runtime bundle not found (run npm run build first): ' + runtimePath);

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAASUlEQVR42u3PMQEAAAgDoJnc6BpjDyQgd5cAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHwGkAAB6Y3WAAAAAElFTkSuQmCC';
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Word 导出冒烟</title></head><body>
<h1>Word 导出冒烟测试</h1>
<p>题干：下列属于水果的有？【AB】</p>
<ul><li>A. 苹果</li><li>B. 香蕉</li><li>C. 土豆</li></ul>
<p><img src="data:image/png;base64,${PNG_BASE64}" width="160" height="160" alt="题图"></p>
<table><tr><th>字段</th><th>值</th></tr><tr><td>来源</td><td>Excel 题库导入</td></tr></table>
</body></html>`;

const require = createRequire(import.meta.url);
const loaded = require(runtimePath);
if (typeof loaded?.default !== 'function') throw Error('Runtime does not export a default converter function');
const output = await loaded.default(html, null, { title: 'Word 导出冒烟测试', creator: 'Anki Card Link' });
const bytes = output instanceof Uint8Array
	? output
	: output instanceof ArrayBuffer
		? new Uint8Array(output)
		: output?.arrayBuffer
			? new Uint8Array(await output.arrayBuffer())
			: undefined;
if (!bytes?.length) throw Error('Converter returned no bytes');
const files = unzipSync(bytes);
const names = Object.keys(files);
const media = names.filter(name => /^word\/media\/[^/]+$/u.test(name));
const documentXml = new TextDecoder().decode(files['word/document.xml'] ?? new Uint8Array(0));
const rels = new TextDecoder().decode(files['word/_rels/document.xml.rels'] ?? new Uint8Array(0));
const contentTypes = new TextDecoder().decode(files['[Content_Types].xml'] ?? new Uint8Array(0));
const checks = {
	documentXml: !!files['word/document.xml'],
	textPreserved: documentXml.includes('Word 导出冒烟测试') && documentXml.includes('苹果'),
	mediaEntries: media.length > 0,
	mediaNonEmpty: media.every(name => (files[name]?.length ?? 0) > 0),
	mediaReferenced: media.every(name => rels.includes(name.replace(/^word\//u, ''))),
	mediaContentType: /image\/png/iu.test(contentTypes) || contentTypes.includes('png'),
};
const outFile = path.resolve(args.out ?? 'node_modules/.cache/acl-word-smoke/smoke.docx');
mkdirSync(path.dirname(outFile), { recursive: true });
writeFileSync(outFile, bytes);
console.log('runtime:', runtimePath, '| size:', readFileSync(runtimePath).length, 'bytes');
console.log('docx:', outFile, '| size:', bytes.length, 'bytes');
console.log('media entries:', media.map(name => `${name} (${files[name]?.length ?? 0} bytes)`).join(', ') || '(none)');
console.log('checks:', JSON.stringify(checks));
const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([key]) => key);
if (failed.length) {
	console.error('Word export smoke test failed:', failed.join(', '));
	process.exit(1);
}
console.log('Word export smoke test passed.');
