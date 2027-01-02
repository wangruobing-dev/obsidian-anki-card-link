export interface QuizItem {
	stem: string;
	options: string[];
	answer: string;
	explanation: string;
	source: string;
	page?: number;
	region?: string;
	manualOnly?: boolean;
	figure?: boolean;
	transcribedImages?: number[];
	editedAnswer?: boolean;
	review: boolean;
	ai: string[];
}

export const picture = /⟦img:(\d+)⟧/gu;
const question = /^(?:(?:第\s*)?\d{1,5}\s*(?:[.．、)）:：](?!\d)|题)|[（(]\d+[）)]|[【[]例?\d+[】\]])/u;
const option = /^(?:[（(]?([A-Ga-g])\s*[.．、)）:：]|([A-G])\s+|[-*]\s+)\s*(.*)$/u;
const answerLabel = /^(?:【\s*(?:参考|正确)?答案\s*】|(?:参考|正确)?答案(?:是|为)?|Answer\b)\s*[:：]?\s*/iu;
const explanationLabel = /^(?:【(?:答案)?解析】|(?:答案)?解析|解答|Explanation\b)\s*[:：]?\s*/iu;
const nested = /[\s，,]+(?=[A-Ga-g]\s*[.．、)）:：]|[（(][A-Ga-g][）)]\s*\S)/gu;

export function normalizeAnswer(text: string): string {
	const value = text.toUpperCase().replace(/[\s,，、;；/【】()（）]+/gu, '');
	return /^[A-G]+$/u.test(value) && new Set(value).size === value.length ? [...value].sort().join('') : '';
}

export function blankItem(source = '', page?: number): QuizItem {
	return { stem: '', options: [], answer: '', explanation: '', source, page, review: false, ai: [] };
}

export function malformed(item: QuizItem): boolean {
	return !item.stem.trim() || item.options.length < 2 || item.options.length > 7 || item.options.some(v => !v.trim());
}

export function validAnswer(item: QuizItem): boolean {
	const value = normalizeAnswer(item.answer);
	return !!value && [...value].every(letter => letter.charCodeAt(0) - 65 < item.options.length);
}

export function ready(item: QuizItem, answers: boolean): boolean {
	return !item.review && !malformed(item) && (!answers || (validAnswer(item) && !!item.explanation.trim()));
}

export function letter(i: number): string {
	return String.fromCharCode(65 + i);
}

function cleanStem(value: string): string {
	return value.replace(/^#{1,6}\s+/u, '').replace(/^(\d+)[.．)](?!\d)\s*/u, '$1、')
		.replace(/[（(【]\s*[a-gA-G,、，\s]*[）)】]/u, '').trim();
}

// A numbered key may live on a different page. Never infer a match from
// the array position: duplicated question numbers need manual review.
export function parseQuizPages(pages: string[], answers: boolean): QuizItem[] {
	const keys = new Map<number, string>();
	const items: QuizItem[] = [];
	let readingKeys = false;
	for (const [index, text] of pages.entries()) {
		const body: string[] = [];
		for (const raw of text.split(/\r?\n/u)) {
			const heading = /^(?:#+\s*)?(?:参考答案|答案汇总|答案速查|Answer key)\s*[:：]?\s*/iu;
			const line = raw.trim();
			const data = line.replace(heading, '');
			const entry = /(?:^|[\s,，;；])(\d+)\s*[.．、:：)）-]?\s*([A-Ga-g]+)(?=$|[\s,，;；])/gu;
			const matches = Array.from(data.matchAll(entry));
			if (heading.test(line) && !data) { readingKeys = true; continue; }
			if ((readingKeys || heading.test(line) || matches.length > 1) && matches.length && !data.replace(entry, '').trim()) {
				for (const match of matches) {
					const id = Number(match[1]);
					keys.set(id, keys.has(id) ? '' : normalizeAnswer(match[2] ?? ''));
				}
				readingKeys = true;
				continue;
			}
			if (data) readingKeys = false;
			body.push(raw);
		}
		// Discard a document title and instructions only before a clear numbered first question.
		const start = body.findIndex(line => question.test(line.trim()));
		if (!index && start > 0 && !body.slice(0, start).some(line => option.test(line.trim()) || line.includes('⟦img:'))
			&& body.slice(start + 1).some(line => option.test(line.trim()))) body.splice(0, start);
		const batch = parseQuiz(body.join('\n'), answers, index);
		const previous = items.at(-1), continuation = batch[0];
		if (previous && continuation && !continuation.stem && continuation.options.length
			&& continuation.source.trim().startsWith(letter(previous.options.length))) {
			previous.options.push(...continuation.options);
			previous.source += '\n' + continuation.source;
			previous.answer ||= continuation.answer;
			previous.explanation ||= continuation.explanation;
			previous.review = true;
			batch.shift();
		}
		items.push(...batch);
	}
	const byNumber = new Map<number, QuizItem[]>();
	for (const item of items) {
		const id = Number(/^(?:第\s*|[（(])?(\d+)/u.exec(item.stem)?.[1]);
		if (Number.isFinite(id)) byNumber.set(id, [...byNumber.get(id) ?? [], item]);
	}
	for (const [id, key] of keys) {
		const matches = byNumber.get(id) ?? [];
		for (const item of matches) {
			item.source += '\n' + id + '. ' + key;
			if (!answers) continue;
			if (!key || matches.length > 1 || (item.answer && item.answer !== key)) {
				item.review = true;
				item.manualOnly = true;
			}
			else {
				item.answer = key;
				if (!validAnswer(item)) item.review = true;
			}
		}
	}
	return items;
}

export function parseQuiz(text: string, answers: boolean, page?: number): QuizItem[] {
	const items: QuizItem[] = [];
	let q = blankItem('', page);
	let explaining = false;
	const finish = () => {
		if (!q.source.trim()) return;
		q.source = q.source.trim();
		q.stem = q.stem.trim();
		q.review ||= malformed(q) || (answers && !!q.answer && !validAnswer(q));
		items.push(q);
		q = blankItem('', page);
		explaining = false;
	};
	const lines = text.replace(/\r\n?/gu, '\n')
		.replace(/[ \t]+(?=【(?:参考答案|答案|解析)】|(?:参考答案|答案|解析)[:：])/gu, '\n')
		.split('\n');
	for (const [i, raw] of lines.entries()) {
		const line = raw.trim().replace(/^\*\*(.+?)\*\*/u, '$1').replace(/[Ａ-Ｇ]/gu, c => String.fromCharCode(c.charCodeAt(0) - 65248));
		if (!line) continue;
		if (/^---+$/u.test(line)) { finish(); continue; }
		const nextLine = lines[i + 1]?.trim() || lines[i + 2]?.trim() || '';
		const nextStem = q.options.length >= 2 && !option.test(line) && !answerLabel.test(line)
			&& !line.startsWith('⟦img:')
			&& !explanationLabel.test(line) && /^(?:A[.．、)）:：]|[-*]\s)/u.test(nextLine);
		if (nextStem || ((question.test(line) || /^#{3,6}\s/u.test(line)) && (q.options.length || explaining || q.answer))) finish();
		q.source += raw + '\n';
		let rest = line;
		if (answerLabel.test(rest)) {
			rest = rest.replace(answerLabel, '');
			const m = /^[【（(]?\s*([a-gA-G](?:[\s、,，]*[a-gA-G])*)[】）)]?\s*[。.]?\s*/u.exec(rest);
			if (answers && m) q.answer = normalizeAnswer(m[1] ?? '');
			rest = rest.slice(m?.[0].length ?? 0);
			explaining = true;
		}
		if (explanationLabel.test(rest)) {
			rest = rest.replace(explanationLabel, '');
			explaining = true;
		}
		if (explaining) {
			if (answers && rest) q.explanation += (q.explanation ? '\n' : '') + rest;
			continue;
		}
		for (const part of rest.replace(/^[-*]\s+(?=[A-G][.．、)）:：])/u, '').replace(nested, '\n').split('\n')) {
			const piece = part.trim();
			if (!piece) continue;
			const match = option.exec(piece);
			if (match) {
				const label = match[1] ?? match[2];
				if (label && label.toUpperCase() !== letter(q.options.length)) q.review = true;
				q.options.push((match[3] ?? '').trim());
			} else if (q.options.length) {
				const last = q.options.length - 1;
				q.options[last] = ((q.options[last] ?? '') + ' ' + piece).trim();
			} else {
				const key = /[【（(]\s*([A-Ga-g](?:[\s、,，]*[A-Ga-g])*)\s*[】）)]/u.exec(piece);
				if (answers && key?.[1]) q.answer = normalizeAnswer(key[1]);
				q.stem = (q.stem + ' ' + cleanStem(piece)).trim();
			}
		}
	}
	finish();
	return items;
}

export function formatQuiz(items: QuizItem[], answers: boolean): string {
	const single = (value: string) => value.trim().replace(/\s*[\r\n]+\s*/gu, ' ');
	return items.map(item => {
		const original = single(item.stem).replace(/^(\d+)[.)]\s+/u, '$1、');
		const block = /\s+\^[a-zA-Z0-9-]+(?=\s|$)/u.exec(original)?.[0] ?? '';
		const stem = block ? original.replace(block, '') : original;
		const key = answers ? normalizeAnswer(item.answer) : '';
		const figure = item.figure ? /⟦img:\d+⟧$/u.exec(stem)?.[0] : undefined;
		const front = (figure ? stem.slice(0, -figure.length) : stem) + '【' + key + '】' + block + (figure ? '<br>' + figure : '');
		return [front, ...item.options.map(v => '- ' + single(v)), '',
			'【解析】' + (answers ? item.explanation.trim() : '')].join('\n');
	}).join('\n\n---\n\n');
}

export function quizText(item: QuizItem): string {
	return [item.stem, ...item.options, item.explanation].join('\n');
}

export function quizImages(text: string): number[] {
	return [...new Set(Array.from(text.matchAll(picture), m => Number(m[1])))];
}
