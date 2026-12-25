import { parseCardsForReadingReview, type ParsedCard } from '../core/card-parser';
import type { CardSyntax } from '../core/card-syntax';
import { getFencedLines } from '../core/markdown-fence';
import { parseCardLinkLine } from '../core/card-link';

export type ReadingReviewMaskKind = 'cloze' | 'back';

export interface ReadingReviewMask {
	id: string;
	kind: ReadingReviewMaskKind;
	display: 'inline' | 'block';
	cardType: ParsedCard['type'];
	startLine: number;
	endLine: number;
	startColumn: number;
	endColumn: number;
	answer: string;
	matchText: string;
	continuation?: boolean;
	wholeSection?: boolean;
	hint?: string;
	renderAsCode?: boolean;
	mixedGroup?: string;
}

type Section = { lineStart: number; lineEnd: number };

export interface ReadingReviewModel {
	forSection(section: Section): ReadingReviewMask[];
	cards: ParsedCard[];
	masks: ReadingReviewMask[];
}

export interface ReadingReviewMaskState {
	id: string;
	kind: ReadingReviewMaskKind;
	revealed: boolean;
}

const CLOZE_TOKEN = /\{\{c([1-9]\d*)::([^{}]+?)(?:::([^{}]*?))?\}\}/gu;

export function hasAnkiCardLinkTag(tags: readonly string[] | null | undefined): boolean {
	return tags?.some((tag) => tag.replace(/^#/u, '').toLowerCase() === 'anki-card-link') ?? false;
}

export function shouldProcessReadingReview(
	enabled: boolean,
	tags: readonly string[] | null | undefined,
): boolean {
	return enabled && hasAnkiCardLinkTag(tags);
}

export function buildReadingReviewModel(
	markdown: string,
	syntax: CardSyntax,
	enabled = true,
): ReadingReviewModel {
	if (!enabled) {
		return { cards: [], masks: [], forSection: () => [] };
	}
	const cards = parseCardsForReadingReview(markdown, syntax);
	const lines = markdown.split(/\r?\n/u);
	const fencedLines = getFencedLines(lines);
	const masks = cards
		.flatMap((card, cardIndex) => buildCardMasks(lines, fencedLines, card, cardIndex))
		.sort((left, right) => left.startLine - right.startLine || left.startColumn - right.startColumn);
	// Index only the start line, except for explanations that can span sections.
	const byLine = new Map<number, ReadingReviewMask[]>();
	for (const mask of masks) {
		const last = mask.cardType === 'choice' && mask.kind === 'back' ? mask.endLine : mask.startLine;
		for (let line = mask.startLine; line <= last; line += 1) {
			const row = byLine.get(line);
			if (row) row.push(mask);
			else byLine.set(line, [mask]);
		}
	}
	return {
		cards,
		masks,
		forSection({ lineStart, lineEnd }) {
			const candidates: ReadingReviewMask[] = [];
			for (let line = lineStart; line <= lineEnd && line < lines.length; line += 1) {
				const row = byLine.get(line);
				if (!row) continue;
				for (const mask of row) {
					if (line === lineStart || mask.startLine === line) candidates.push(mask);
				}
			}
			return clipMasks(candidates, lines, { lineStart, lineEnd });
		},
	};
}

export function createMaskStates(masks: readonly ReadingReviewMask[]): ReadingReviewMaskState[] {
	return masks.map(({ id, kind }) => ({ id, kind, revealed: false }));
}

/** Choice explanations can span several independently rendered Markdown sections. */
function clipMasks(
	masks: readonly ReadingReviewMask[],
	lines: string[],
	section: Section,
): ReadingReviewMask[] {
	return masks.flatMap((mask) => {
		if (mask.startLine >= section.lineStart && mask.endLine <= section.lineEnd) {
			return [mask];
		}
		if (mask.cardType !== 'choice' || mask.kind !== 'back') {
			return [];
		}
		let startLine = Math.max(mask.startLine, section.lineStart);
		let endLine = Math.min(mask.endLine, section.lineEnd);
		while (startLine <= endLine && (lines[startLine] ?? '').trim().length === 0) startLine += 1;
		while (endLine >= startLine && (lines[endLine] ?? '').trim().length === 0) endLine -= 1;
		if (startLine > endLine) {
			return [];
		}
		const answer = lines.slice(startLine, endLine + 1).join('\n');
		return [{
			...mask,
			continuation: startLine > mask.startLine,
			wholeSection: lines.slice(section.lineStart, startLine).every(line => !line.trim())
				&& lines.slice(endLine + 1, section.lineEnd + 1).every(line => !line.trim()),
			startLine,
			endLine,
			startColumn: 0,
			endColumn: (lines[endLine] ?? '').length,
			answer,
			matchText: answer,
		}];
	});
}

export function revealNextMask(
	states: readonly ReadingReviewMaskState[],
	kind: ReadingReviewMaskKind,
): ReadingReviewMaskState[] {
	const index = states.findIndex((state) => state.kind === kind && !state.revealed);
	return states.map((state, stateIndex) => stateIndex === index ? { ...state, revealed: true } : state);
}

export function toggleAllMasks(
	states: readonly ReadingReviewMaskState[],
	kind: ReadingReviewMaskKind,
): ReadingReviewMaskState[] {
	const matching = states.filter((state) => state.kind === kind);
	const reveal = matching.some((state) => !state.revealed);
	return states.map((state) => state.kind === kind ? { ...state, revealed: reveal } : state);
}

function buildCardMasks(lines: string[], fencedLines: ReadonlySet<number>, card: ParsedCard, cardIndex: number): ReadingReviewMask[] {
	if (card.type === 'cloze') {
		return buildClozeMasks(lines, fencedLines, card, cardIndex);
	}
	if (card.type === 'choice') {
		const masks: ReadingReviewMask[] = [];
		const heading = lines[card.startLine] ?? '';
		const startColumn = card.answerStartColumn ?? Math.max(0, heading.indexOf('【') + 1);
		const endColumn = card.answerEndColumn ?? heading.indexOf('】', startColumn);
		if (endColumn >= startColumn) {
			masks.push({
				id: `card-${cardIndex}-choice-answer`,
				kind: 'cloze',
				display: 'inline',
				cardType: 'choice',
				startLine: card.startLine,
				endLine: card.startLine,
				startColumn,
				endColumn,
				answer: heading.slice(startColumn, endColumn),
				matchText: `【${heading.slice(startColumn, endColumn)}】`,
			});
		}
		if (card.back.length > 0 && card.backStartLine !== undefined) {
			let segmentStart = card.backStartLine;
			for (let line = segmentStart; line <= card.contentEndLine + 1; line += 1) {
				if (line <= card.contentEndLine && (fencedLines.has(line) || parseCardLinkLine(lines[line] ?? '') === undefined)) {
					continue;
				}
				let segmentEnd = line - 1;
				while (segmentStart <= segmentEnd && (lines[segmentStart] ?? '').trim().length === 0) segmentStart += 1;
				while (segmentEnd >= segmentStart && (lines[segmentEnd] ?? '').trim().length === 0) segmentEnd -= 1;
				if (segmentStart <= segmentEnd) {
					const back = lines.slice(segmentStart, segmentEnd + 1).join('\n');
					const mask = buildBackMask({ ...card, back, contentEndLine: segmentEnd }, cardIndex, segmentStart, 0);
					mask.id += `-${segmentStart}`;
					if (card.mixedContent) mask.mixedGroup = 'mixed-' + cardIndex;
					masks.push(mask);
				}
				segmentStart = line + 1;
			}
		}
		return masks;
	}
	if (card.backStartLine === undefined || card.backStartColumn === undefined) {
		return [];
	}
	return [buildBackMask(card, cardIndex, card.backStartLine, card.backStartColumn)];
}

function buildBackMask(
	card: Exclude<ParsedCard, { type: 'cloze' }>,
	cardIndex: number,
	startLine: number,
	startColumn: number,
): ReadingReviewMask {
	const lines = card.back.split('\n');
	return {
		id: `card-${cardIndex}-back`,
		kind: 'back',
		display: card.type === 'basic' && startLine === card.startLine ? 'inline' : 'block',
		cardType: card.type,
		startLine,
		endLine: card.contentEndLine,
		startColumn,
		endColumn: lines.length === 1 ? startColumn + (lines[0]?.length ?? 0) : (lines.at(-1)?.length ?? 0),
		answer: card.back,
		matchText: card.back,
	};
}

function buildClozeMasks(lines: string[], fencedLines: ReadonlySet<number>, card: Extract<ParsedCard, { type: 'cloze' }>, cardIndex: number): ReadingReviewMask[] {
	const content = lines.slice(card.contentStartLine, card.contentEndLine + 1).join('\n');
	const masks: ReadingReviewMask[] = [];
	// Matches are ordered. Advance once through the lines even for a single
	// implicit card containing thousands of deletions.
	let line = card.contentStartLine;
	let lineOffset = 0;
	function positionAt(offset: number) {
		while (line < card.contentEndLine && offset > lineOffset + (lines[line]?.length ?? 0)) {
			lineOffset += (lines[line]?.length ?? 0) + 1;
			line += 1;
		}
		return { line, column: offset - lineOffset };
	}
	for (const match of content.matchAll(CLOZE_TOKEN)) {
		const raw = match[0];
		const answer = match[2];
		if (answer === undefined) {
			continue;
		}
		const start = positionAt(match.index);
		const end = positionAt(match.index + raw.length);
		const startLine = start.line;
		const endLine = end.line;
		masks.push({
			id: `card-${cardIndex}-cloze-${masks.length}`,
			kind: 'cloze',
			display: startLine === endLine ? 'inline' : 'block',
			cardType: 'cloze',
			startLine,
			endLine,
			startColumn: start.column,
			endColumn: end.column,
			answer,
			matchText: raw,
			hint: match[3]?.trim() || undefined,
			renderAsCode: fencedLines.has(startLine) || undefined,
		});
	}
	return masks;
}
