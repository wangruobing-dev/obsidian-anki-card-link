import { blankItem, parseQuiz, type QuizItem } from './quiz-import';

export interface FigureRow { top: number; bottom: number; text: string; weak?: boolean }
export interface Rect { x: number; y: number; w: number; h: number }
type Band = { start: number; end: number };

function bands(counts: number[], threshold: number, bridge: number): Band[] {
	const result: Band[] = [];
	for (const [i, count] of counts.entries()) {
		if (count < threshold) continue;
		const last = result.at(-1);
		if (last && i - last.end <= bridge) last.end = i + 1;
		else result.push({ start: i, end: i + 1 });
	}
	return result;
}

// Use rendered pixels: a PDF can store the same grid as paths, tiles or a single bitmap.
export function figureBoxes(ctx: CanvasRenderingContext2D, from: number, to: number, choices: number): Rect[] {
	const width = ctx.canvas.width;
	const left = Math.floor(width * 0.06);
	const top = Math.max(0, Math.ceil(from));
	const w = width - 2 * left, h = Math.min(ctx.canvas.height, Math.floor(to)) - top;
	if (h < width * 0.025) return [];
	const pixels = ctx.getImageData(left, top, w, h).data;
	const counts = Array<number>(h).fill(0);
	const ink = (i: number) => (pixels[i + 3] ?? 0) > 80 && Math.min(pixels[i] ?? 255, pixels[i + 1] ?? 255, pixels[i + 2] ?? 255) < 165;
	for (let y = 0; y < h; y++) {
		let n = 0;
		for (let x = 0; x < w; x++) if (ink(4 * (y * w + x))) n++;
		counts[y] = n;
	}
	const runs = bands(counts, 3, Math.max(1, Math.round(w / 500))).filter(b => b.end - b.start > width * 0.015);
	const first = runs[0], last = runs.at(-1);
	if (!first || !last) return [];
	const pad = Math.max(2, Math.round(width / 400));
	const span = (start: number, end: number) => {
		const cols = Array<number>(w).fill(0);
		for (let x = 0; x < w; x++) {
			let n = 0;
			for (let y = start; y < end; y++) if (ink(4 * (y * w + x))) n++;
			cols[x] = n;
		}
		const lines = bands(cols, 3, 2);
		const a = lines[0]?.start ?? 0, b = lines.at(-1)?.end ?? 0;
		return { a, b, cols };
	};
	const stemEnd = choices ? runs.at(-2)?.end : h;
	if (!stemEnd) return [];
	const stem = span(first.start, stemEnd);
	if (stem.b - stem.a < width * 0.08) return [];
	const rect = (x: number, right: number, y: number, bottom: number): Rect => ({
		x: left + x - pad, y: top + y - pad, w: right - x + pad * 2, h: bottom - y + pad * 2,
	});
	const result = [rect(stem.a, stem.b, first.start, stemEnd)];
	if (!choices) return result;
	const { a, b, cols } = span(last.start, last.end);
	const pitch = (b - a) / choices;
	if (pitch < width * 0.03) return [];
	const height = last.end - last.start;
	const dividers = Array.from({ length: choices - 1 }, (_, i) => {
		const x = Math.round(a + pitch * (i + 1));
		const delta = Math.round(pitch * 0.075);
		return cols.slice(x - delta, x + delta + 1).some(n => n >= height * 0.92);
	}).every(Boolean);
	const clusters = bands(cols, Math.ceil(height * 0.1), Math.round(pitch * 0.13))
		.filter(band => band.end - band.start > pitch * 0.24);
	if (!dividers && clusters.length === choices && clusters.every(c => c.end - c.start < pitch * 1.25)) {
		const frame = (counts[last.start] ?? 0) > (b - a) * 0.9 && clusters[0] && clusters[0].start - a > pad * 2;
		for (const c of clusters) result.push(rect(c.start, c.end, last.start + (frame ? pad * 3 : 0), last.end - (frame ? pad * 3 : 0)));
		return result;
	}
	const cuts = [a];
	for (let i = 1; i < choices; i++) {
		const mid = Math.round(a + pitch * i);
		// A shared outer frame has horizontal rules but no internal vertical rules.
		const spaces = bands(cols.map(n => n <= height * 0.09 ? 1 : 0), 1, 0)
			.filter(g => Math.abs((g.start + g.end) / 2 - mid) < pitch * 0.42 && g.end - g.start > pitch * 0.055);
		const gap = spaces.sort((l, r) => (r.end - r.start) - (l.end - l.start))[0];
		let cut = mid;
		for (let x = mid - Math.round(pitch * 0.08); x <= mid + pitch * 0.08; x++) {
			if ((cols[x] ?? 0) > (cols[cut] ?? 0)) cut = x;
		}
		if (!dividers && gap && ((cols[cut] ?? 0) < height * 0.85 || gap.end - gap.start >= pitch * 0.19)) cut = Math.round((gap.start + gap.end) / 2);
		cuts.push(cut);
	}
	cuts.push(b);
	for (let i = 0; i < choices; i++) {
		const x = cuts[i] ?? a, right = cuts[i + 1] ?? b;
		if (!cols.slice(x + pad, right - pad).some(v => v > 2)) return [];
		result.push(rect(x, right, last.start, last.end));
	}
	return result;
}

const example = /^【(?:例题?|示例)\s*\d*】/u;
const labels = /^AB(?:C(?:D(?:E(?:F(?:G)?)?)?)?)?$/u;
const option = /^A[.．、)）:：]/u;
const numberedFigures = /^[①-⑳\d\s（）()]+$/u;
const choiceLine = /^[A-G][.．、)）:：]/u;

// Only take an uninterrupted run of choices before the next question or section.
export function continuationLength(rows: FigureRow[], next: FigureRow[]): number {
	const start = rows.map(r => example.test(r.text.trim())).lastIndexOf(true);
	if (start < 0) return 0;
	const block = rows.slice(start);
	if (block.some(r => labels.test(r.text.replace(/\s/gu, '')))) return 0;
	const letters = (line: string) => [...line.matchAll(/(?:^|\s)([A-G])[.．、)）:：]/gu)].map(m => m[1]).join('');
	let found = block.filter(r => choiceLine.test(r.text.trim())).map(r => letters(r.text.trim())).join('');
	if (found && !choiceLine.test(block.at(-1)?.text.trim() ?? '')) return 0;
	let i = 0;
	if (!found) {
		while (i < next.length && i < 4) {
			const text = next[i]?.text.trim() ?? '';
			if (choiceLine.test(text)) break;
			if (example.test(text) || /^(?:第.+[章节篇]|\d+[、.]|[一二三四五六七八九十]+、|【|考点|解析|答案)/u.test(text)) return 0;
			if (!numberedFigures.test(text) && /[）)。]$/u.test(block.at(-1)?.text.trim() ?? '')) return 0;
			i++;
		}
	}
	const first = i;
	while (i < next.length) {
		const text = next[i]?.text.trim() ?? '';
		if (!choiceLine.test(text)) break;
		found += letters(text);
		if (!'ABCDEFG'.startsWith(found)) return 0;
		i++;
	}
	return i > first && found.length >= 2 ? i : 0;
}

export function extractExamples(rows: FigureRow[], page: number, answers: boolean,
	crop: (from: number, to: number, choices: number) => string[]): QuizItem[] {
	const starts = rows.flatMap((r, i) => example.test(r.text.trim()) ? [i] : []);
	const items: QuizItem[] = [];
	for (const [index, start] of starts.entries()) {
		const block = rows.slice(start, starts[index + 1]);
		const at = block.findIndex(r => option.test(r.text.trim()) || labels.test(r.text.replace(/\s/gu, '')));
		const marker = block[at];
		const label = marker?.text.replace(/\s/gu, '') ?? '';
		const count = labels.test(label) ? label.length : 0;
		const lines = marker ? block.slice(0, at) : [...block];
		while (lines.length > 1 && numberedFigures.test(lines.at(-1)?.text.trim() ?? '')) lines.pop();
		if (!marker || at < 1) {
			const q = blankItem(block.map(r => r.text).join('\n'), page);
			q.stem = lines.map(r => r.text.trim()).join('');
			const end = lines.at(-1);
			const numbers = block.at(-1);
			if (end && numbers && lines.length < block.length) {
				const token = crop(end.bottom, numbers.bottom, 0)[0];
				if (token) {
					q.stem += token;
					q.figure = true;
				}
			}
			q.review = true;
			items.push(q);
			continue;
		}
		const end = lines.at(-1);
		if (!end) continue;
		const stem = lines.map(r => r.text.trim()).join('').replace(/[（(]\s*[）)]。?$/u, '');
		const tokens = crop(end.bottom, marker.top, count);
		const options: string[] = [];
		if (!count) {
			for (const row of block.slice(at)) {
				if (!choiceLine.test(row.text.trim())) break;
				options.push(row.text.trim());
			}
		}
		const source = [stem, ...options].join('\n');
		const q = count ? blankItem(source, page) : parseQuiz(source, answers, page)[0] ?? blankItem(source, page);
		if (count) {
			q.stem = stem;
			q.options = tokens.slice(1);
		}
		if (tokens[0]) q.stem += tokens[0];
		q.figure = !!tokens[0];
		q.source = block.slice(0, at + Math.max(1, options.length)).map(r => r.text).join('\n');
		q.review ||= !tokens.length || block.slice(0, at + Math.max(1, options.length)).some(r => r.weak) || (count > 0 && q.options.length !== count);
		items.push(q);
	}
	return items;
}
