// PDF regression harness: bundles the real PDF pipeline (src/services/quiz-document.ts)
// with the same cmap/OCR defines as the plugin, runs it in headless Microsoft Edge
// (Chromium canvas + workers, like Obsidian's renderer) and checks both reference PDFs.
//
// Run: node scripts/pdf-regression.mjs [--timeout=540000] [--desk=path] [--edge=path]
import esbuild from 'esbuild';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const args = Object.fromEntries(process.argv.slice(2).map(arg => {
	const [key, ...rest] = arg.replace(/^--/u, '').split('=');
	return [key, rest.join('=') || '1'];
}));
const TIMEOUT = Number(args.timeout ?? 540000);
const DESK = args.desk ?? 'C:/Users/13309/Desktop/15道选择题.pdf';
const EDGE_PDF = args.edge ?? 'C:/UserFiles/Download/Edge/理论讲练-判断1.pdf';
const EDGE_EXE = args.browser ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const expected = Number(args.expected ?? 17);
const REPORT = args.report ?? 'test-data/pdf-regression-report.json';
const OUT = path.resolve('node_modules/.cache/acl-pdf-harness');
const ROOT = process.cwd();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

for (const file of [DESK, EDGE_PDF, EDGE_EXE]) {
	if (!existsSync(file)) throw Error('Missing file: ' + file);
}

// 1. Build the browser harness with the plugin's PDF/OCR defines.
mkdirSync(OUT, { recursive: true });
const cmapDir = 'node_modules/pdfjs-dist/cmaps/';
await esbuild.build({
	entryPoints: ['scripts/pdf-harness/entry.mjs'],
	bundle: true,
	format: 'iife',
	platform: 'browser',
	target: 'es2021',
	alias: { obsidian: path.resolve('scripts/pdf-harness/obsidian-stub.mjs') },
	define: {
		global: 'globalThis',
		ACL_PDF_CMAPS: JSON.stringify(Object.fromEntries(readdirSync(cmapDir)
			.filter(name => name.endsWith('.bcmap'))
			.map(name => [name.slice(0, -6), readFileSync(cmapDir + name, 'base64')]))),
		ACL_OCR_WORKER: JSON.stringify(['tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract.js/dist/worker.min.js']
			.map(file => readFileSync('node_modules/' + file, 'utf8')).join('\n;\n')),
		ACL_OCR_DATA: JSON.stringify(['chi_sim', 'eng'].map(code => ({
			code, data: readFileSync(`node_modules/@tesseract.js-data/${code}/4.0.0_best_int/${code}.traineddata.gz`, 'base64'),
		}))),
	},
	outfile: path.join(OUT, 'harness.js'),
	logLevel: 'warning',
});
copyFileSync('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs', path.join(OUT, 'pdf.worker.min.mjs'));
copyFileSync('scripts/pdf-harness/index.html', path.join(OUT, 'index.html'));

// 2. Static server for the harness and the two PDFs.
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.pdf': 'application/pdf' };
const server = createServer((request, response) => {
	const url = new URL(request.url, 'http://127.0.0.1');
	let file;
	if (url.pathname === '/pdf/desk') file = DESK;
	else if (url.pathname === '/pdf/edge') file = EDGE_PDF;
	else if (url.pathname === '/') file = path.join(OUT, 'index.html');
	else if (url.pathname === '/harness.js' || url.pathname === '/pdf.worker.min.mjs' || url.pathname === '/index.html') file = path.join(OUT, url.pathname.slice(1));
	if (!file || !existsSync(file)) {
		response.writeHead(404).end('not found');
		return;
	}
	response.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
	response.end(readFileSync(file));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const webPort = server.address().port;
const webOrigin = 'http://127.0.0.1:' + webPort;

// 3. Headless Edge with CDP.
const debugPort = await new Promise(resolve => {
	const probe = createServer();
	probe.listen(0, '127.0.0.1', () => {
		const port = probe.address().port;
		probe.close(() => resolve(port));
	});
});
const profileDir = path.join(tmpdir(), 'acl-pdf-regression-' + process.pid);
const browser = spawn(EDGE_EXE, [
	'--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
	'--user-data-dir=' + profileDir, '--remote-debugging-port=' + debugPort, '--window-size=1400,2000', 'about:blank',
], { stdio: 'ignore' });
const stopBrowser = () => {
	try { spawnSync('taskkill', ['/pid', String(browser.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* ignore */ }
};

async function waitForDebugger() {
	for (let i = 0; i < 150; i++) {
		try {
			const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
			if (response.ok) return;
		} catch { /* not up yet */ }
		await sleep(200);
	}
	throw Error('Edge DevTools endpoint did not start');
}

async function openPage(url) {
	const target = await (await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
	const socket = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(Error('CDP socket error')); });
	let nextId = 0;
	const pending = new Map();
	socket.onmessage = event => {
		const message = JSON.parse(event.data);
		if (message.id && pending.has(message.id)) {
			pending.get(message.id)(message);
			pending.delete(message.id);
		}
	};
	const send = (method, params = {}) => new Promise(resolve => {
		const id = ++nextId;
		pending.set(id, resolve);
		socket.send(JSON.stringify({ id, method, params }));
	});
	const evaluate = async expression => {
		const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
		if (reply.result?.exceptionDetails) {
			throw Error('Page exception: ' + JSON.stringify(reply.result.exceptionDetails.exception?.description ?? reply.result.exceptionDetails.text));
		}
		return reply.result?.result?.value;
	};
	for (let i = 0; i < 150; i++) {
		if (await evaluate('typeof window.aclRunPdf') === 'function') break;
		if (i === 149) throw Error('Harness did not load: typeof window.aclRunPdf !== function');
		await sleep(200);
	}
	return { evaluate, close: () => socket.close() };
}

function numbers(items) {
	return items.map(item => /【例\s*(\d+)】/u.exec(item.stem)?.[1] ?? /例\s*(\d+)/u.exec(item.stem)?.[1] ?? '?');
}
function summarize(label, result) {
	console.log(`\n[${label}] count=${result.count} figures=${result.figures} images=${result.images}`);
	for (const [index, item] of result.items.entries()) {
		console.log(`  ${String(index + 1).padStart(2)}. p${(item.page ?? -1) + 1}${item.figure ? ' 图' : '  '} ${item.review ? '⚠' : ' '} tokens=${item.tokens.length} ${item.stem.replace(/\s+/gu, ' ').slice(0, 64)} | opts=${item.options.length} ans=${item.answer || '-'}`);
	}
}

let exitCode = 0;
const report = { generatedAt: new Date().toISOString(), desk: null, edge: null, checks: {} };
try {
	await waitForDebugger();
	const page = await openPage(webOrigin + '/index.html');
	const started = Date.now();
	const desk = await page.evaluate("window.aclRunPdf('/pdf/desk', true)");
	summarize('15道选择题.pdf', desk);
	const deskAnswered = desk.items.filter(item => item.answer.length > 0).length;
	console.log(`  进度消息 ${desk.progress.length} 条，含答案 ${deskAnswered}/${desk.count}`);
	report.desk = desk;
	report.checks.deskCount15 = desk.count === 15;
	console.log('  check count===15:', report.checks.deskCount15);

	const edgeStarted = Date.now();
	const edge = await page.evaluate(`window.aclRunPdf('/pdf/edge', false, ${!!args.preview})`);
	if (edge.preview) {
		writeFileSync(args.preview, Buffer.from(edge.preview.split(',')[1], 'base64'));
		delete edge.preview;
	}
	summarize(path.basename(EDGE_PDF), edge);
	console.log(`  【例】编号: ${numbers(edge.items).join(',')}`);
	console.log(`  OCR/渲染耗时 ${((Date.now() - edgeStarted) / 1000).toFixed(1)}s`);
	report.edge = edge;
	report.checks.edgeCount = edge.count === expected;
	report.checks.edgeAllFigures = edge.count > 0 && edge.figures === edge.count;
	report.checks.edgeComplete = edge.items.every(q => !q.review && q.stem.includes('⟦img:') &&
		q.options.length === 4 && q.options.every(v => v.trim()) && !/\.indd/iu.test(q.stem));
	report.checks.edgeNumbers = numbers(edge.items);
	console.log('  check count===' + expected + ':', report.checks.edgeCount, '| all figures:', report.checks.edgeAllFigures);
	console.log(`  total ${((Date.now() - started) / 1000).toFixed(1)}s`);
	page.close();
	if (!report.checks.deskCount15 || !report.checks.edgeCount || !report.checks.edgeAllFigures || !report.checks.edgeComplete) exitCode = 1;
} catch (error) {
	console.error('PDF regression failed:', error);
	exitCode = 1;
} finally {
	stopBrowser();
	server.close();
	try {
		mkdirSync(path.dirname(REPORT), { recursive: true });
		writeFileSync(REPORT, JSON.stringify(report, null, 2));
	} catch { /* ignore */ }
}
process.exit(exitCode);
