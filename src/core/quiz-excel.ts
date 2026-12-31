import { normalizeAnswer, validAnswer, type QuizItem } from './quiz-import';
import type { SheetGrid } from './quiz-grid';

export type OptionLetter = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';
const LETTERS: OptionLetter[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export interface ColumnMap {
	number?: number;
	type?: number;
	stem?: number;
	options: Partial<Record<OptionLetter, number>>;
	combined?: number;
	answer?: number;
	explanation?: number;
}

export interface HeaderDetection {
	headerRow: number;
	mapping: ColumnMap;
	confidence: number;
}

const SEMANTIC: Record<'number' | 'type' | 'stem' | 'answer' | 'explanation' | 'combined', string[]> = {
	number: ['题号', '序号', '编号', '题目编号', '试题编号', 'no', 'no.', 'number', 'index', 'id', 'num'],
	type: ['题型', '题目类型', '试题类型', '类型', '类别', 'questiontype', 'type'],
	stem: ['题干', '题目', '试题', '问题', '题目内容', '试题内容', '题面', '内容', 'question', 'stem', 'title', '题目文本', '题干内容'],
	answer: ['答案', '正确答案', '参考答案', '标准答案', '正确选项', '答案选项', 'answer', 'key', 'correctanswer', 'rightanswer', 'answerkey'],
	explanation: ['解析', '答案解析', '答题解析', '题目解析', '试题解析', '解答', '说明', '详解', 'explanation', 'analysis', 'explain', 'solution'],
	combined: ['选项', '全部选项', '选项内容', '选项文本', '所有选项', 'options', 'choices', 'option', '选项列表', 'optionlist'],
};

const HEADER_KEYS: Array<'number' | 'type' | 'stem' | 'answer' | 'explanation' | 'combined'> = ['number', 'type', 'stem', 'answer', 'explanation', 'combined'];

export function normalizeHeader(value: string): string {
	return value.trim().toLowerCase().replace(/[\s_\-.:：、，,()（）【】[\]／/\\'"]/gu, '');
}

export function optionColumn(header: string): OptionLetter | undefined {
	const text = normalizeHeader(header);
	const match = /^(?:选项|option|choice)?([a-h])(?:项|选项)?$/u.exec(text);
	if (match?.[1]) return match[1].toUpperCase() as OptionLetter;
	const numeric = /^(?:选项|option|choice)([1-8])$/u.exec(text);
	if (numeric?.[1]) return LETTERS[Number(numeric[1]) - 1];
	return undefined;
}

export function detectHeader(rows: string[][]): HeaderDetection {
	let best: HeaderDetection = { headerRow: -1, mapping: { options: {} }, confidence: 0 };
	const limit = Math.min(12, rows.length);
	for (let r = 0; r < limit; r++) {
		const row = rows[r] ?? [];
		const mapping: ColumnMap = { options: {} };
		for (const [col, raw] of row.entries()) {
			const header = normalizeHeader(raw);
			if (!header) continue;
			const option = optionColumn(header);
			if (option) {
				if (mapping.options[option] === undefined) mapping.options[option] = col;
				continue;
			}
			for (const key of HEADER_KEYS) {
				if (mapping[key] === undefined && SEMANTIC[key].includes(header)) {
					mapping[key] = col;
					break;
				}
			}
		}
		if (mapping.stem === undefined) continue;
		const categories = [
			mapping.number !== undefined,
			mapping.type !== undefined,
			true,
			Object.keys(mapping.options).length > 0 || mapping.combined !== undefined,
			mapping.answer !== undefined,
			mapping.explanation !== undefined,
		];
		const confidence = categories.filter(Boolean).length / categories.length;
		if (confidence > best.confidence) best = { headerRow: r, mapping, confidence };
	}
	return best;
}

export function hasConfidentHeader(detection: HeaderDetection): boolean {
	return detection.headerRow >= 0 && detection.confidence >= 0.34;
}

const JUDGE_TRUE = new Set(['对', '正确', '√', '✓', '是', 'T', 'TRUE', 'Y', 'YES', 'A']);
const JUDGE_FALSE = new Set(['错', '错误', '×', '✗', 'X', 'B', 'F', 'FALSE', 'N', 'NO']);

function judgeLetter(value: string): 'A' | 'B' | undefined {
	const text = value.trim().toUpperCase().replace(/[\s。.!！]+$/gu, '');
	if (JUDGE_TRUE.has(text)) return 'A';
	if (JUDGE_FALSE.has(text)) return 'B';
	return undefined;
}

function cleanAnswer(value: string): string {
	return value.trim().replace(/^(?:【?\s*(?:参考|正确|标准|我的)?答案\s*】?\s*[:：]?|正确答案\s*[:：]?)\s*/u, '');
}

export interface SplitOptions {
	prefix: string;
	options: string[];
}

interface OptionMarker {
	letter: string;
	index: number;
	end: number;
}

function scanMarkers(text: string, mode: 'primary' | 'spaced'): OptionMarker[] {
	const markers: OptionMarker[] = [];
	const boundary = (i: number): boolean => i === 0 || /[\s;；:：]/u.test(text[i - 1] ?? '');
	const paren = /^[（(]([A-H])[)）]\s*/u;
	const dotted = /^([A-H])\s*[.．、:：)）]\s*/u;
	const spaced = /^([A-H])[ \t]+(?=\S)/u;
	for (let i = 0; i < text.length; i++) {
		if (!boundary(i)) continue;
		const slice = text.slice(i);
		const char = text[i] ?? '';
		const match = mode === 'spaced'
			? (/[A-H]/u.test(char) ? spaced.exec(slice) : null)
			: char === '(' || char === '（'
				? paren.exec(slice)
				: /[A-H]/u.test(char) ? dotted.exec(slice) : null;
		const letter = match?.[1];
		if (!match || !letter) continue;
		markers.push({ letter, index: i, end: i + match[0].length });
		i += match[0].length - 1;
	}
	return markers;
}

// Splits "A. 甲  B. 乙  C. 丙" or "A、甲\nB、乙" into option texts, keeping the
// text before the first marker as the prefix (the stem when options are
// embedded in the stem cell).
export function splitOptions(text: string): SplitOptions {
	let matches = scanMarkers(text, 'primary');
	if (!matches.some(match => match.letter === 'A')) matches = scanMarkers(text, 'spaced');
	const start = matches.findIndex(match => match.letter === 'A');
	const first = matches[start];
	if (!first) return { prefix: text, options: [] };
	const sequence = [first];
	for (let i = start + 1; i < matches.length && sequence.length < LETTERS.length; i++) {
		const expected = LETTERS[sequence.length];
		const next = matches[i];
		if (next && next.letter === expected) sequence.push(next);
	}
	if (sequence.length < 2) return { prefix: text, options: [] };
	const options = sequence.map((match, i) => {
		const end = sequence[i + 1]?.index ?? text.length;
		return text.slice(match.end, end).trim().replace(/[\s;；,，]+$/u, '');
	});
	return { prefix: text.slice(0, first.index).trim(), options };
}

interface Draft {
	row: number;
	number: string;
	type: string;
	stem: string;
	options: string[];
	answer: string;
	explanation: string;
	figure: boolean;
	review: boolean;
}

export interface ParseOptions {
	answers: boolean;
	addImage: (url: string) => string;
	startRow?: number;
}

function cellText(row: string[] | undefined, column: number | undefined): string {
	if (column === undefined) return '';
	return (row?.[column] ?? '').trim();
}

function buildSource(draft: Draft): string {
	const lines = [draft.stem, ...draft.options.map((value, i) => (LETTERS[i] ?? '?') + '. ' + value)];
	if (draft.answer) lines.push('答案：' + draft.answer);
	if (draft.explanation) lines.push('【解析】' + draft.explanation);
	return lines.join('\n');
}

export function parseSheetItems(grid: SheetGrid, mapping: ColumnMap, options: ParseOptions): QuizItem[] {
	const startRow = options.startRow ?? 0;
	const drafts: Draft[] = [];
	for (let r = startRow; r < grid.rows.length; r++) {
		const row = grid.rows[r];
		if (!row || row.every(value => !value.trim())) continue;
		let stem = cellText(row, mapping.stem);
		const number = cellText(row, mapping.number);
		const type = cellText(row, mapping.type);
		const explanation = cellText(row, mapping.explanation).replace(/^【解析】\s*/u, '');
		let answerRaw = cleanAnswer(cellText(row, mapping.answer));
		// Keep option letters aligned with their mapped columns: an empty
		// option in the middle stays as a gap so images and answers map to the
		// right letter; trailing unmapped/empty columns are dropped.
		let values: string[] = LETTERS
			.filter(letter => mapping.options[letter] !== undefined)
			.map(letter => cellText(row, mapping.options[letter]));
		while (values.length && !values[values.length - 1]?.trim()) values.pop();
		if (!values.length) {
			const combined = cellText(row, mapping.combined);
			if (combined) values = splitOptions(combined).options;
		}
		if (!values.length && stem) {
			const inline = splitOptions(stem);
			if (inline.options.length >= 2) {
				values = inline.options;
				stem = inline.prefix;
			}
		}
		if (!stem && !values.length) continue;
		const answerJudge = judgeLetter(answerRaw);
		const judge = /判断/u.test(type) || (answerJudge !== undefined && (values.length === 0 || values.every(value => judgeLetter(value) !== undefined)));
		let answer = '';
		if (judge) {
			if (!values.length) values = ['正确', '错误'];
			answer = answerJudge ?? normalizeAnswer(answerRaw);
		} else {
			answer = normalizeAnswer(answerRaw);
		}
		answerRaw = answer;
		drafts.push({
			row: r, number, type, stem, options: values.slice(0, LETTERS.length), answer: answerRaw,
			explanation, figure: false, review: /单选|单项/u.test(type) && answer.length > 1,
		});
	}
	// Attach embedded images to the nearest question row above the anchor.
	for (const image of grid.images) {
		let target: Draft | undefined;
		for (const draft of drafts) {
			if (draft.row <= image.row) target = draft;
			else break;
		}
		if (!target) continue;
		const token = options.addImage(image.url);
		const letter = LETTERS.find(key => mapping.options[key] === image.col);
		if (letter) {
			const index = LETTERS.indexOf(letter);
			while (target.options.length <= index) target.options.push('');
			target.options[index] = ((target.options[index] ?? '') + ' ' + token).trim();
		} else if (mapping.explanation !== undefined && mapping.explanation === image.col) {
			target.explanation = (target.explanation + ' ' + token).trim();
		} else {
			target.stem = (target.stem + ' ' + token).trim();
			target.figure = true;
		}
	}
	return drafts.map((draft, index) => {
		let stem = draft.stem.trim();
		let number = draft.number.replace(/[^\d]/gu, '');
		const lead = /^(?:第\s*)?(\d{1,5})\s*[.．、)）:：]\s*/u.exec(stem);
		if (lead?.[1]) {
			if (!number) number = lead[1];
			stem = stem.slice(lead[0].length);
		}
		if (!number) number = String(index + 1);
		const finalStem = number + '、' + stem.trim();
		const item: QuizItem = {
			stem: finalStem,
			options: draft.options,
			answer: options.answers ? draft.answer : '',
			explanation: options.answers ? draft.explanation : '',
			source: '',
			figure: draft.figure || undefined,
			review: draft.review,
			ai: [],
		};
		if (!finalStem.replace(/^\d+、/u, '').trim() || item.options.length < 2 || item.options.length > 7 || item.options.some(value => !value.trim())) {
			item.review = true;
		}
		if (options.answers && (!item.answer || !validAnswer(item) || !item.explanation.trim())) item.review = true;
		item.source = buildSource({ ...draft, stem: finalStem, options: item.options, answer: item.answer, explanation: item.explanation });
		return item;
	});
}

// Heuristic prefill for the manual column-mapping dialog.
export function guessMapping(rows: string[][], headerRow: number): ColumnMap {
	const start = headerRow >= 0 ? headerRow + 1 : 0;
	const sample = rows.slice(start, start + 60);
	const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
	const mapping: ColumnMap = { options: {} };
	if (headerRow >= 0) {
		const detected = detectHeader(rows);
		if (detected.headerRow === headerRow) return detected.mapping;
	}
	const used = new Set<number>();
	const score = (col: number, test: (value: string) => boolean): number => {
		let hit = 0;
		let filled = 0;
		for (const row of sample) {
			const value = (row[col] ?? '').trim();
			if (!value) continue;
			filled++;
			if (test(value)) hit++;
		}
		return filled ? hit / filled : 0;
	};
	const pick = (test: (value: string) => boolean, min: number, averageMin = 0): number | undefined => {
		let best: number | undefined;
		let bestScore = 0;
		for (let col = 0; col < width; col++) {
			if (used.has(col)) continue;
			const rate = score(col, test);
			if (rate < min) continue;
			const average = averageLength(sample, col);
			if (average < averageMin) continue;
			if (rate > bestScore) {
				bestScore = rate;
				best = col;
			}
		}
		if (best !== undefined) used.add(best);
		return best;
	};
	for (let col = 0; col < width; col++) {
		const header = normalizeHeader(rows[headerRow]?.[col] ?? '');
		if (!header) continue;
		const option = optionColumn(header);
		if (option && mapping.options[option] === undefined) {
			mapping.options[option] = col;
			used.add(col);
			continue;
		}
		for (const key of HEADER_KEYS) {
			if (mapping[key] === undefined && SEMANTIC[key].includes(header)) {
				mapping[key] = col;
				used.add(col);
				break;
			}
		}
	}
	const longest = (minAverage: number): number | undefined => {
		let best: number | undefined;
		let bestLength = 0;
		for (let col = 0; col < width; col++) {
			if (used.has(col)) continue;
			const average = averageLength(sample, col);
			if (average >= minAverage && average > bestLength) {
				bestLength = average;
				best = col;
			}
		}
		if (best !== undefined) used.add(best);
		return best;
	};
	if (mapping.number === undefined) mapping.number = pick(value => /^\d{1,5}$/u.test(value), 0.6);
	if (mapping.answer === undefined) mapping.answer = pick(value => /^(?:[A-Ha-h]{1,8}|对|错|正确|错误|√|×|✓|✗|T|F)$/u.test(cleanAnswer(value)), 0.5);
	if (mapping.type === undefined) mapping.type = pick(value => /^(?:单选|多选|判断|不定项|多项选择|单项选择)/u.test(value), 0.5);
	if (mapping.explanation === undefined) mapping.explanation = longest(12);
	if (mapping.stem === undefined) mapping.stem = longest(3);
	return mapping;
}

function averageLength(rows: string[][], col: number): number {
	let total = 0;
	let count = 0;
	for (const row of rows) {
		const value = (row[col] ?? '').trim();
		if (!value) continue;
		total += value.length;
		count++;
	}
	return count ? total / count : 0;
}
