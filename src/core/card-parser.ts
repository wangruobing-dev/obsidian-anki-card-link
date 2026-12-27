import { isCardUid } from './card-identity';
import { parseCardLinkLine, type ParsedCardLink } from './card-link';
import { getFencedLines, hasUnclosedCodeFence } from './markdown-fence';
import { AnkiCardLinkError } from '../types';
import { DEFAULT_CARD_SYNTAX, type CardSyntax } from './card-syntax';
import {
	getMarkdownBodyRange,
	hasValidClozeOutsideFences,
	parseClozeRegions,
	type ClozeRegion,
	type ClozeRegionIssue,
} from './cloze-region';

export type ChoiceOptionId = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
export type ParsedCardType = 'basic' | 'cloze' | 'choice';

interface ParsedCardBase {
	startLine: number;
	endLine: number;
	contentEndLine: number;
	uid?: string;
	noteId?: number;
	linkLine?: number;
	legacyBlockId?: string;
	legacyBlockIdInline?: boolean;
}

export interface ParsedBasicCard extends ParsedCardBase {
	type: 'basic';
	front: string;
	back: string;
	separatorLine?: number;
	separatorStartColumn?: number;
	separatorEndColumn?: number;
	backStartLine?: number;
	backStartColumn?: number;
}

export interface ParsedClozeCard extends ParsedCardBase {
	type: 'cloze';
	content: string;
	contentStartLine: number;
	clozeRegionStartLine?: number;
	clozeRegionEndLine?: number;
	clozeRegionStyle?: 'paired' | 'single';
	explicitRegion: boolean;
	extractedChoices?: LineBlock[];
}

export interface ParsedChoiceCard extends ParsedCardBase {
	type: 'choice';
	clozeLink?: ParsedCardLink;
	mixedContent?: string;
	front: string;
	back: string;
	options: string[];
	correctAnswers: ChoiceOptionId[];
	answerStartColumn?: number;
	answerEndColumn?: number;
	lastOptionLine?: number;
	backStartLine?: number;
}

export type ParsedCard = ParsedBasicCard | ParsedClozeCard | ParsedChoiceCard;

export interface CardParseCandidate {
	startLine: number;
	endLine: number;
	card?: ParsedCard;
	error?: AnkiCardLinkError;
}

interface LineBlock {
	startLine: number;
	endLine: number;
}

interface BlockContent {
	lines: string[];
	contentEndLine: number;
	legacyBlockId?: string;
	legacyBlockIdInline?: boolean;
}

const BLOCK_ID = /^\^?(acl-[a-z0-9]{8})$/u;
const INLINE_BLOCK_ID = /\s+\^(acl-[a-z0-9]{8})$/u;
const CLOZE_TOKEN = /\{\{c([1-9]\d*)::([^{}]+?)(?:::[^{}]*?)?\}\}/gu;
const CLOZE_MARKER = /\{\{c\d+::/u;
const CLOZE_SYNTAX = /\{\{c\d+::.*?\}\}/gu;
const CHOICE_HEADING = /^\s{0,3}###\s+(.*?)\s*【([^】]*)】(.*?)\s*$/u;
const CHOICE_TEXT = /^\s{0,3}(?![#>\-*+]|\d+[.)]\s)(.*?)【([A-Ga-g\s,，、;；/\\]+)】(.*?)\s*$/u;
const CHOICE_OPTION = /^\s{0,3}-[ \t]+(.+)$/u;
const CHOICE_OPTION_PREFIX = /^\s{0,3}-[ \t]*(.*)$/u;
const TASK_LIST_OPTION = /^\s{0,3}-[ \t]+\[[ xX]\](?:[ \t]+|$)/u;
const CHOICE_BOUNDARY_HEADING = /^\s{0,3}###(?:\s+|$)/u;
const ANY_HEADING = /^\s{0,3}#{1,6}(?:\s+|$)/u;
const CHOICE_IDS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;

export function parseCards(markdown: string, syntax: CardSyntax = DEFAULT_CARD_SYNTAX): ParsedCard[] {
	return parseCardCandidates(markdown, syntax).flatMap((candidate) =>
		candidate.card === undefined ? [] : [candidate.card],
	);
}

/**
 * 阅读模式需要继续遮挡旧混合笔记中的 Basic/Choice 背面。
 * 同步解析仍保持“无边界 Cloze 优先整篇笔记”的兼容规则；这里仅额外读取同一文件中
 * 明确的 Basic/Choice 语法，避免整篇 Cloze 兼容模式让这些背面直接暴露。
 */
export function parseCardsForReadingReview(markdown: string, syntax: CardSyntax = DEFAULT_CARD_SYNTAX): ParsedCard[] {
	const cards = parseCards(markdown, syntax);
	const implicitCloze = cards.some(card => card.type === 'cloze' && !card.explicitRegion);
	if (!implicitCloze) {
		return cards;
	}

	const companionCards = parseCardCandidatesInternal(markdown, true, syntax, false, false)
		.flatMap((candidate) => candidate.card?.type === 'basic' ? [candidate.card] : []);
	return [...cards, ...companionCards].sort((left, right) => left.startLine - right.startLine);
}

export function parseCardCandidates(markdown: string, syntax: CardSyntax = DEFAULT_CARD_SYNTAX): CardParseCandidate[] {
	return parseCardCandidatesInternal(markdown, true, syntax, true, true);
}

function parseCardCandidatesInternal(
	markdown: string,
	rejectDuplicateUids: boolean,
	syntax: CardSyntax,
	allowImplicitWholeNoteCloze: boolean,
	allowBlockCloze: boolean,
): CardParseCandidate[] {
	const lines = markdown.split(/\r?\n/u);
	const clozeScan = parseClozeRegions(markdown);
	const bodyStartLine = getMarkdownBodyRange(lines)?.startLine ?? lines.length;
	const fencedLines = getFencedLines(lines);
	const excluded = new Uint8Array(lines.length);
	// Explicit paired regions always win. Separator-delimited regions may contain a choice.
	const singles = new Set(clozeScan.regions.filter((region) => region.style === 'single').map((region) => region.startLine));
	for (const range of clozeScan.protectedRanges) {
		if (!singles.has(range.startLine)) excluded.fill(1, range.startLine, range.endLine + 1);
	}
	const choices = findChoiceCandidates(lines, fencedLines, excluded, bodyStartLine);
	const extracted = choices.filter(choice => choice.card?.type === 'choice');
	const remaining = lines.slice();
	for (const choice of extracted) remaining.fill('', choice.startLine, choice.endLine + 1);
	const scan = extracted.length && clozeScan.explicitMode ? parseClozeRegions(remaining.join('\n')) : clozeScan;
	const regions = scan.regions;
	for (const range of regions) excluded.fill(1, range.startLine, range.endLine + 1);
	const choiceCandidates = choices.filter(choice => choice.card || !excluded[choice.startLine]);
	function withChoices(candidate: CardParseCandidate): CardParseCandidate {
		const card = candidate.card;
		if (card?.type === 'cloze') {
			const inside = extracted.filter(choice => choice.startLine >= card.startLine && choice.endLine <= card.endLine);
			if (inside.length) {
				card.extractedChoices = inside.map(({ startLine, endLine }) => ({ startLine, endLine }));
				card.content = card.content.split('\n').filter((_, index) => {
					const line = card.contentStartLine + index;
					return !inside.some(choice => line >= choice.startLine && line <= choice.endLine);
				}).join('\n');
			}
		}
		return candidate;
	}
	if (!clozeScan.explicitMode && allowImplicitWholeNoteCloze) {
		const implicit = parseImplicitCloze(remaining);
		if (implicit) {
			const candidates = [withChoices(implicit), ...extracted].sort((a, b) => a.startLine - b.startLine);
			if (rejectDuplicateUids) markDuplicateUids(candidates);
			return candidates;
		}
	}

	for (const range of choiceCandidates) excluded.fill(1, range.startLine, range.endLine + 1);
	const blocks = findLineBlocks(lines, bodyStartLine);
	const candidates: CardParseCandidate[] = clozeScan.explicitMode
		? [
			...regions.map((region) => withChoices(parseExplicitCloze(remaining, region, fencedLines))),
			...clozeScan.issues.map((issue) => buildClozeIssueCandidate(issue)),
			...choiceCandidates,
		]
		: [...choiceCandidates];

	for (let index = 0; index < blocks.length; index += 1) {
		const originalBlock = blocks[index];
		if (originalBlock === undefined) {
			continue;
		}
		let block = originalBlock;
		if (overlapsExcludedLines(originalBlock, excluded)) {
			continue;
		}
		if (getStandaloneCardLink(lines, block) !== undefined) {
			continue;
		}

		const inlineFollowingLink = block.startLine < block.endLine && !hasUnclosedCodeFence(lines, block.startLine, block.endLine)
			? parseCardLinkLine(lines[block.endLine] ?? '', block.endLine)
			: undefined;
		if (inlineFollowingLink !== undefined) {
			block = { startLine: block.startLine, endLine: block.endLine - 1 };
		}
		const nextBlock = blocks[index + 1];
		const link = nextBlock === undefined ? undefined : getStandaloneCardLink(lines, nextBlock);
		const separateLink = link !== undefined && nextBlock !== undefined && nextBlock.startLine - block.endLine <= 2
			? link
			: undefined;
		const attachedLink = inlineFollowingLink ?? separateLink;
		try {
			const card = parseBlock(lines, block, attachedLink, syntax, allowBlockCloze && !clozeScan.explicitMode);
			candidates.push(card === null
				? { ...block }
				: { startLine: card.startLine, endLine: card.endLine, card });
		} catch (error) {
			if (error instanceof AnkiCardLinkError) {
				candidates.push({ ...block, error });
				continue;
			}
			throw error;
		}
	}

	if (rejectDuplicateUids) {
		candidates.sort((left, right) => left.startLine - right.startLine);
		markDuplicateUids(candidates);
	}
	return candidates;
}

export function normalizeChoiceAnswers(rawAnswer: string): ChoiceOptionId[] {
	const upper = rawAnswer.toUpperCase();
	const compact = upper.replace(/[\s,，、;；/\\]+/gu, '');
	if (compact.length === 0) {
		throw new AnkiCardLinkError('CHOICE_EMPTY_ANSWER', 'Multiple-choice correct answer cannot be empty.');
	}
	if (/[^A-G]/u.test(compact)) {
		throw new AnkiCardLinkError('CHOICE_INVALID_ANSWER', 'Multiple-choice correct answer can contain only A-G and supported separators.');
	}
	const answers = [...compact] as ChoiceOptionId[];
	if (new Set(answers).size !== answers.length) {
		throw new AnkiCardLinkError('CHOICE_DUPLICATE_ANSWER', 'Multiple-choice correct answer contains a duplicate option.');
	}
	return answers.sort((left, right) => CHOICE_IDS.indexOf(left) - CHOICE_IDS.indexOf(right));
}

export function findCardAtLine(markdown: string, line: number, syntax: CardSyntax = DEFAULT_CARD_SYNTAX): ParsedCard | undefined {
	return parseCards(markdown, syntax).find((card) => line >= card.startLine && line <= card.endLine
		&& !(card.type === 'cloze' && card.extractedChoices?.some(range => line >= range.startLine && line <= range.endLine)));
}

export function findCardsByUid(markdown: string, uid: string, syntax: CardSyntax = DEFAULT_CARD_SYNTAX): ParsedCard[] {
	return parseCardCandidatesInternal(markdown, false, syntax, true, true).flatMap((candidate) =>
		candidate.card && cardUids(candidate.card).includes(uid) ? [candidate.card] : [],
	);
}

export function parseCardBlock(markdown: string, syntax: CardSyntax = DEFAULT_CARD_SYNTAX): ParsedCard | null {
	const candidates = parseCardCandidates(markdown, syntax);
	if (candidates.length !== 1) {
		return null;
	}
	const candidate = candidates[0];
	if (candidate?.error !== undefined) {
		throw candidate.error;
	}
	return candidate?.card ?? null;
}

export function hasValidCloze(value: string): boolean {
	CLOZE_TOKEN.lastIndex = 0;
	return CLOZE_TOKEN.test(value);
}

export function getClozeNumbers(value: string): number[] {
	const numbers: number[] = [];
	CLOZE_TOKEN.lastIndex = 0;
	for (const match of value.matchAll(CLOZE_TOKEN)) {
		const number = Number(match[1]);
		if (Number.isSafeInteger(number)) {
			numbers.push(number);
		}
	}
	return numbers;
}

export function getCardTitle(filePath: string): string {
	return filePath.replaceAll('\\', '/').replace(/^\/+|\.md$/giu, '').trim();
}

export { hasUnclosedCodeFence } from './markdown-fence';

function parseExplicitCloze(lines: string[], region: ClozeRegion, fencedLines: ReadonlySet<number>): CardParseCandidate {
	if (region.style === 'single') {
		return parseSingleMarkerCloze(lines, region, fencedLines);
	}
	const link = findAttachedCardLink(lines, region.endLine + 1);
	const card: ParsedClozeCard = {
		type: 'cloze',
		startLine: region.startLine,
		endLine: link?.line ?? region.endLine,
		contentStartLine: region.contentStartLine,
		contentEndLine: region.contentEndLine,
		clozeRegionStartLine: region.startLine,
		clozeRegionEndLine: region.endLine,
		clozeRegionStyle: 'paired',
		explicitRegion: true,
		content: region.content,
		uid: link?.uid,
		noteId: link?.noteId,
		linkLine: link?.line,
	};
	return { startLine: card.startLine, endLine: card.endLine, card };
}

function parseSingleMarkerCloze(lines: string[], region: ClozeRegion, fencedLines: ReadonlySet<number>): CardParseCandidate {
	const contentLines = lines.slice(region.startLine, region.endLine + 1);
	const links: ParsedCardLink[] = [];
	let legacyBlockId: string | undefined;
	let legacyBlockIdInline: boolean | undefined;

	for (let line = region.startLine; line <= region.endLine; line += 1) {
		if (fencedLines.has(line)) {
			continue;
		}
		const localIndex = line - region.startLine;
		const value = contentLines[localIndex] ?? '';
		const link = parseCardLinkLine(value, line);
		if (link !== undefined) {
			links.push(link);
			contentLines[localIndex] = '';
			continue;
		}
		const standaloneId = BLOCK_ID.exec(value.trim());
		if (standaloneId?.[1] !== undefined && isCardUid(standaloneId[1])) {
			legacyBlockId = standaloneId[1];
			legacyBlockIdInline = false;
			contentLines[localIndex] = '';
		}
	}
	if (links.length > 1) {
		return {
			startLine: region.startLine,
			endLine: region.endLine,
			error: new AnkiCardLinkError('INVALID_CARD', 'Cloze note region contains more than one synchronized Anki button.'),
		};
	}

	let localEnd = contentLines.length - 1;
	while (localEnd >= 0 && (contentLines[localEnd] ?? '').trim().length === 0) localEnd -= 1;
	const finalLine = contentLines[localEnd] ?? '';
	const inlineId = INLINE_BLOCK_ID.exec(finalLine);
	if (inlineId?.[1] !== undefined && isCardUid(inlineId[1])) {
		legacyBlockId = inlineId[1];
		legacyBlockIdInline = true;
		contentLines[localEnd] = finalLine.slice(0, inlineId.index).trimEnd();
	}
	let localStart = 0;
	while (localStart < contentLines.length && (contentLines[localStart] ?? '').trim().length === 0) localStart += 1;
	localEnd = contentLines.length - 1;
	while (localEnd >= localStart && (contentLines[localEnd] ?? '').trim().length === 0) localEnd -= 1;
	if (localStart > localEnd || !hasValidClozeOutsideFences(contentLines, localStart, localEnd)) {
		return {
			startLine: region.startLine,
			endLine: region.endLine,
			error: new AnkiCardLinkError('CLOZE_REGION_NO_CLOZE', 'Cloze note region does not contain a valid cloze deletion.'),
		};
	}

	const link = links[0];
	if (link?.uid !== undefined && legacyBlockId !== undefined && link.uid !== legacyBlockId) {
		return {
			startLine: region.startLine,
			endLine: region.endLine,
			error: new AnkiCardLinkError('INVALID_CARD', 'Card link UID does not match the legacy block ID.'),
		};
	}
	const card: ParsedClozeCard = {
		type: 'cloze',
		startLine: region.startLine,
		endLine: region.endLine,
		contentStartLine: region.startLine + localStart,
		contentEndLine: region.startLine + localEnd,
		clozeRegionStartLine: region.startLine,
		clozeRegionStyle: 'single',
		explicitRegion: true,
		content: contentLines.slice(localStart, localEnd + 1).join('\n'),
		uid: link?.uid ?? legacyBlockId,
		noteId: link?.noteId,
		linkLine: link?.line,
		legacyBlockId,
		legacyBlockIdInline,
	};
	return { startLine: card.startLine, endLine: card.endLine, card };
}

function parseImplicitCloze(lines: string[]): CardParseCandidate | undefined {
	const body = getMarkdownBodyRange(lines);
	if (body === undefined) {
		return undefined;
	}
	const fencedLines = getFencedLines(lines);
	const contentLines = lines.slice(body.startLine, body.endLine + 1);
	const links: ParsedCardLink[] = [];
	let legacyBlockId: string | undefined;
	let legacyBlockIdInline: boolean | undefined;

	for (let line = body.startLine; line <= body.endLine; line += 1) {
		if (fencedLines.has(line)) {
			continue;
		}
		const localIndex = line - body.startLine;
		const value = contentLines[localIndex] ?? '';
		const link = parseCardLinkLine(value, line);
		if (link !== undefined) {
			links.push(link);
			contentLines[localIndex] = '';
			continue;
		}
		const standaloneId = BLOCK_ID.exec(value.trim());
		if (standaloneId?.[1] !== undefined && isCardUid(standaloneId[1])) {
			legacyBlockId = standaloneId[1];
			legacyBlockIdInline = false;
			contentLines[localIndex] = '';
		}
	}

	let localEnd = contentLines.length - 1;
	while (localEnd >= 0 && (contentLines[localEnd] ?? '').trim().length === 0) localEnd -= 1;
	const finalLine = contentLines[localEnd] ?? '';
	const inlineId = INLINE_BLOCK_ID.exec(finalLine);
	if (inlineId?.[1] !== undefined && isCardUid(inlineId[1])) {
		legacyBlockId = inlineId[1];
		legacyBlockIdInline = true;
		contentLines[localEnd] = finalLine.slice(0, inlineId.index).trimEnd();
	}
	if (!hasValidClozeOutsideFences(contentLines)) {
		return undefined;
	}
	if (links.length > 1) {
		return {
			...body,
			error: new AnkiCardLinkError(
				'INVALID_CARD',
				'Implicit Cloze note contains more than one synchronized Anki button.',
			),
		};
	}

	let localStart = 0;
	while (localStart < contentLines.length && (contentLines[localStart] ?? '').trim().length === 0) localStart += 1;
	localEnd = contentLines.length - 1;
	while (localEnd >= localStart && (contentLines[localEnd] ?? '').trim().length === 0) localEnd -= 1;
	if (localStart > localEnd) {
		return {
			...body,
			error: new AnkiCardLinkError('INVALID_CLOZE', 'Cloze card does not contain content.'),
		};
	}

	const link = links[0];
	if (link?.uid !== undefined && legacyBlockId !== undefined && link.uid !== legacyBlockId) {
		return {
			...body,
			error: new AnkiCardLinkError('INVALID_CARD', 'Card link UID does not match the legacy block ID.'),
		};
	}
	const card: ParsedClozeCard = {
		type: 'cloze',
		startLine: body.startLine,
		endLine: body.endLine,
		contentStartLine: body.startLine + localStart,
		contentEndLine: body.startLine + localEnd,
		content: contentLines.slice(localStart, localEnd + 1).join('\n'),
		explicitRegion: false,
		uid: link?.uid ?? legacyBlockId,
		noteId: link?.noteId,
		linkLine: link?.line,
		legacyBlockId,
		legacyBlockIdInline,
	};
	return { startLine: card.startLine, endLine: card.endLine, card };
}

function buildClozeIssueCandidate(issue: ClozeRegionIssue): CardParseCandidate {
	const messages: Record<ClozeRegionIssue['code'], string> = {
		CLOZE_REGION_UNMATCHED_START: 'Cloze start marker is missing its matching end marker.',
		CLOZE_REGION_UNMATCHED_END: 'Cloze end marker is missing its matching start marker.',
		CLOZE_REGION_NESTED: 'Cloze note regions cannot be nested.',
		CLOZE_REGION_EMPTY: 'Cloze note region cannot be empty.',
		CLOZE_REGION_NO_CLOZE: 'Cloze note region does not contain a valid cloze deletion.',
	};
	return {
		startLine: issue.startLine,
		endLine: issue.endLine,
		error: new AnkiCardLinkError(issue.code, messages[issue.code]),
	};
}

function findAttachedCardLink(lines: string[], startLine: number): ParsedCardLink | undefined {
	const direct = parseCardLinkLine(lines[startLine] ?? '', startLine);
	if (direct !== undefined) {
		return direct;
	}
	return (lines[startLine] ?? '').trim().length === 0
		? parseCardLinkLine(lines[startLine + 1] ?? '', startLine + 1)
		: undefined;
}

function choiceStart(lines: string[], line: number, bodyStart: number): { match: RegExpExecArray; legacy: boolean } | undefined {
	const value = lines[line] ?? '';
	const heading = CHOICE_HEADING.exec(value);
	if (heading === null && line > bodyStart && (lines[line - 1] ?? '').trim().length !== 0) return undefined;
	const match = heading ?? CHOICE_TEXT.exec(value);
	if (match === null) return undefined;
	if (heading !== null) return { match: selectChoiceAnswer(value, match, true), legacy: true };
	let optionLine = line + 1;
	if ((lines[optionLine] ?? '').trim().length === 0) optionLine += 1;
	for (let index = 0; index < 2; index += 1) {
		const option = lines[optionLine + index] ?? '';
		if (!CHOICE_OPTION.test(option) || TASK_LIST_OPTION.test(option)) return undefined;
	}
	const selected = selectChoiceAnswer(value, match, false);
	try {
		normalizeChoiceAnswers(selected[2] ?? '');
	} catch {
		return undefined;
	}
	return { match: selected, legacy: false };
}

function selectChoiceAnswer(value: string, match: RegExpExecArray, legacy: boolean): RegExpExecArray {
	for (const marker of [...value.matchAll(/【([^】]*)】/gu)].reverse()) {
		try {
			normalizeChoiceAnswers(marker[1] ?? '');
		} catch {
			continue;
		}
		const index = marker.index;
		match[1] = legacy ? value.slice(0, index).replace(/^\s{0,3}###\s+/u, '') : value.slice(0, index);
		match[2] = marker[1] ?? '';
		match[3] = value.slice(index + marker[0].length);
		return match;
	}
	return match;
}

function findChoiceCandidates(
	lines: string[],
	fencedLines: ReadonlySet<number>,
	excluded: Uint8Array,
	startAtLine = 0,
): CardParseCandidate[] {
	const candidates: CardParseCandidate[] = [];
	for (let startLine = startAtLine; startLine < lines.length; startLine += 1) {
		if (fencedLines.has(startLine) || excluded[startLine] === 1) {
			continue;
		}
		const start = choiceStart(lines, startLine, startAtLine);
		if (start === undefined) {
			continue;
		}
		const candidate = parseChoiceCandidate(lines, startLine, start.match, start.legacy, fencedLines, excluded, startAtLine);
		if (overlapsExcludedLines(candidate, excluded)) {
			continue;
		}
		candidates.push(candidate);
		startLine = candidate.endLine;
	}
	return candidates;
}

function parseChoiceCandidate(
	lines: string[],
	startLine: number,
	heading: RegExpExecArray,
	legacy: boolean,
	fencedLines: ReadonlySet<number>,
	excluded: Uint8Array,
	bodyStart: number,
): CardParseCandidate {
	let optionLine = startLine + 1;
	if ((lines[optionLine] ?? '').trim().length === 0) {
		optionLine += 1;
	}
	const options: string[] = [];
	let emptyOption = false;
	let cursor = optionLine;
	while (cursor < lines.length) {
		const line = lines[cursor] ?? '';
		if (TASK_LIST_OPTION.test(line)) {
			break;
		}
		const option = CHOICE_OPTION.exec(line);
		if (option?.[1] !== undefined) {
			const value = option[1].trim();
			if (value.length === 0) {
				emptyOption = true;
				cursor += 1;
				break;
			}
			options.push(value);
			cursor += 1;
			continue;
		}
		const optionPrefix = CHOICE_OPTION_PREFIX.exec(line);
		if (optionPrefix !== null && (optionPrefix[1] ?? '').trim().length === 0) {
			emptyOption = true;
			cursor += 1;
		}
		break;
	}

	const lastOptionLine = Math.max(startLine, cursor - 1);
	let contentEndLine = lastOptionLine;
	let endLine = lastOptionLine;
	let link: ParsedCardLink | undefined;
	let clozeLink: ParsedCardLink | undefined;
	let conflictingLinks = false;
	let backStartLine: number | undefined;
	const backLines: string[] = [];
	while (cursor < lines.length) {
		const line = lines[cursor] ?? '';
		const fenced = fencedLines.has(cursor);
		if (excluded[cursor] === 1
			|| (!fenced && ((legacy ? CHOICE_BOUNDARY_HEADING : ANY_HEADING).test(line)
				|| line.trim() === '---' || choiceStart(lines, cursor, bodyStart) !== undefined))) {
			break;
		}
		const currentLink = fenced ? undefined : parseCardLinkLine(line, cursor);
		if (currentLink !== undefined) {
			if (currentLink.label === 'Anki-填空题') {
				if (clozeLink) conflictingLinks = true;
				clozeLink = currentLink;
			} else {
				if (link && (link.uid !== currentLink.uid || link.noteId !== currentLink.noteId)) conflictingLinks = true;
				link ??= currentLink;
			}
			endLine = cursor;
		} else {
			backLines.push(line);
			if (line.trim().length > 0) {
				backStartLine ??= cursor;
				contentEndLine = cursor;
				endLine = cursor;
			}
		}
		cursor += 1;
	}

	try {
		if (conflictingLinks || (clozeLink && link && (clozeLink.noteId === link.noteId || (link.uid && link.uid === clozeLink.uid)))) {
			throw new AnkiCardLinkError('INVALID_CARD', 'Multiple-choice card contains conflicting Anki links. Separate cards with a level-three heading or standalone ---.');
		}
		if (emptyOption) {
			throw new AnkiCardLinkError('CHOICE_EMPTY_OPTION', 'Multiple-choice option content cannot be empty.');
		}
		if (options.length < 2) {
			throw new AnkiCardLinkError('CHOICE_TOO_FEW_OPTIONS', 'Multiple-choice card must contain at least 2 options.');
		}
		if (options.length > 7) {
			throw new AnkiCardLinkError('CHOICE_TOO_MANY_OPTIONS', 'Multiple-choice card cannot contain more than 7 options.');
		}
		const correctAnswers = normalizeChoiceAnswers(heading[2] ?? '');
		const highestAnswer = Math.max(...correctAnswers.map((answer) => CHOICE_IDS.indexOf(answer)));
		if (highestAnswer >= options.length) {
			throw new AnkiCardLinkError('CHOICE_ANSWER_OUT_OF_RANGE', 'Multiple-choice correct answer is outside the available option range.');
		}
		const question = (heading[1] ?? '').trim();
		const trailingText = heading[3] ?? '';
		const back = backLines.join('\n').trim();
		const mixedContent = hasValidCloze(backLines.map((line, index) => fencedLines.has(lastOptionLine + 1 + index) ? '{}' : line).join('\n'))
			? [...lines.slice(startLine, lastOptionLine + 1), back].join('\n')
			: undefined;
		const card: ParsedChoiceCard = {
			mixedContent,
			clozeLink,
			type: 'choice',
			startLine,
			endLine,
			contentEndLine,
			front: `${question}【\u3000】${trailingText}`,
			back,
			options,
			correctAnswers,
			answerStartColumn: heading[0].lastIndexOf(`【${heading[2] ?? ''}】`) + 1,
			answerEndColumn: heading[0].lastIndexOf(`【${heading[2] ?? ''}】`) + 1 + (heading[2]?.length ?? 0),
			lastOptionLine,
			backStartLine: back.length > 0 ? backStartLine : undefined,
			uid: link?.uid,
			noteId: link?.noteId,
			linkLine: link?.line,
		};
		return { startLine, endLine, card };
	} catch (error) {
		if (error instanceof AnkiCardLinkError) {
			return { startLine, endLine, error };
		}
		throw error;
	}
}

function overlapsExcludedLines(block: LineBlock, excluded: Uint8Array): boolean {
	for (let line = block.startLine; line <= block.endLine; line += 1) {
		if (excluded[line] === 1) return true;
	}
	return false;
}

function findLineBlocks(lines: string[], startAtLine = 0): LineBlock[] {
	const blocks: LineBlock[] = [];
	let startLine: number | undefined;
	let fence: { marker: '`' | '~'; length: number } | undefined;

	for (let index = startAtLine; index <= lines.length; index += 1) {
		const line = lines[index] ?? '';
		const fenceMatch = /^\s*(`{3,}|~{3,})/u.exec(line);
		const wasInsideFence = fence !== undefined;
		if (fenceMatch?.[1] !== undefined) {
			const marker = fenceMatch[1][0];
			if (marker === '`' || marker === '~') {
				if (fence === undefined) {
					fence = { marker, length: fenceMatch[1].length };
				} else if (marker === fence.marker && fenceMatch[1].length >= fence.length) {
					fence = undefined;
				}
			}
		}
		const isBoundary = index === lines.length || (!wasInsideFence && fence === undefined && (
			line.trim().length === 0 || line.trim() === '---' || /^#{1,6}\s+/u.test(line)
		));
		if (!isBoundary) {
			startLine ??= index;
			continue;
		}
		if (startLine !== undefined) {
			blocks.push({ startLine, endLine: index - 1 });
			startLine = undefined;
		}
	}
	return blocks;
}

function getStandaloneCardLink(lines: string[], block: LineBlock): ParsedCardLink | undefined {
	if (block.startLine !== block.endLine) {
		return undefined;
	}
	return parseCardLinkLine(lines[block.startLine] ?? '', block.startLine);
}

function parseBlock(
	lines: string[],
	block: LineBlock,
	link: ParsedCardLink | undefined,
	syntax: CardSyntax,
	allowCloze: boolean,
): ParsedCard | null {
	const details = getBlockContent(lines, block);
	const content = details.lines.join('\n').trim();
	if (content.length === 0) {
		return null;
	}
	if (link?.uid !== undefined && details.legacyBlockId !== undefined && link.uid !== details.legacyBlockId) {
		throw new AnkiCardLinkError('INVALID_CARD', 'Card link UID does not match the legacy block ID.');
	}
	const identity = {
		uid: link?.uid ?? details.legacyBlockId,
		noteId: link?.noteId,
		linkLine: link?.line,
		legacyBlockId: details.legacyBlockId,
		legacyBlockIdInline: details.legacyBlockIdInline,
	};
	const endLine = link?.line ?? block.endLine;

	const fencedLines = getFencedLines(details.lines);
	const clozeDetectionText = details.lines
		.map((line, index) => fencedLines.has(index) ? '' : line)
		.join('\n');
	if (allowCloze && CLOZE_MARKER.test(clozeDetectionText)) {
		if (!hasValidCloze(clozeDetectionText)) {
			throw new AnkiCardLinkError('INVALID_CLOZE', 'Cloze card does not contain a valid cloze deletion.');
		}
		return {
			type: 'cloze',
			startLine: block.startLine,
			endLine,
			contentStartLine: block.startLine,
			contentEndLine: details.contentEndLine,
			content,
			explicitRegion: false,
			...identity,
		};
	}

	const separatorLines = details.lines
		.map((line, index) => (syntax.multiLineSeparators.includes(line.trim()) ? index : -1))
		.filter((index) => index >= 0);
	if (separatorLines.length === 1) {
		const separator = separatorLines[0];
		if (separator === undefined) {
			return null;
		}
		const front = details.lines.slice(0, separator).join('\n').trim();
		const back = details.lines.slice(separator + 1).join('\n').trim();
		validateBasicFields(front, back);
		return {
			type: 'basic',
			startLine: block.startLine,
			endLine,
			contentEndLine: details.contentEndLine,
			front,
			back,
			separatorLine: block.startLine + separator,
			separatorStartColumn: 0,
			separatorEndColumn: details.lines[separator]?.length ?? 0,
			backStartLine: block.startLine + separator + 1,
			backStartColumn: 0,
			...identity,
		};
	}

	const firstLine = details.lines[0] ?? '';
	const separator = findSingleLineSeparator(firstLine, syntax.singleLineSeparators);
	if (separator === undefined) {
		return null;
	}
	const front = firstLine.slice(0, separator.index).trim();
	const rawFirstBackLine = firstLine.slice(separator.index + separator.value.length);
	const back = [rawFirstBackLine, ...details.lines.slice(1)].join('\n').trim();
	const leadingBackWhitespace = rawFirstBackLine.length - rawFirstBackLine.trimStart().length;
	validateBasicFields(front, back);
	return {
		type: 'basic',
		startLine: block.startLine,
		endLine,
		contentEndLine: details.contentEndLine,
		front,
		back,
		separatorLine: block.startLine,
		separatorStartColumn: separator.index,
		separatorEndColumn: separator.index + separator.value.length,
		backStartLine: block.startLine,
		backStartColumn: separator.index + separator.value.length + leadingBackWhitespace,
		...identity,
	};
}

function findSingleLineSeparator(line: string, separators: readonly string[]): { index: number; value: string } | undefined {
	let result: { index: number; value: string } | undefined;
	const clozeRanges = [...line.matchAll(CLOZE_SYNTAX)].map((match) => ({
		start: match.index,
		end: match.index + match[0].length,
	}));
	const clozeOpeningSeparators = [...line.matchAll(/\{\{c[1-9]\d*(::)/gu)].map((match) => ({
		start: match.index + match[0].length - (match[1]?.length ?? 0),
		end: match.index + match[0].length,
	}));
	for (const value of separators) {
		let index = line.indexOf(value);
		while (index >= 0 && [...clozeRanges, ...clozeOpeningSeparators]
			.some((range) => index >= range.start && index < range.end)) {
			index = line.indexOf(value, index + value.length);
		}
		if (index >= 0 && (result === undefined || index < result.index || (index === result.index && value.length > result.value.length))) {
			result = { index, value };
		}
	}
	return result;
}

function getBlockContent(lines: string[], block: LineBlock): BlockContent {
	const blockLines = lines.slice(block.startLine, block.endLine + 1);
	const finalIndex = blockLines.length - 1;
	const finalLine = blockLines[finalIndex] ?? '';
	const standaloneId = BLOCK_ID.exec(finalLine.trim());
	if (standaloneId?.[1] !== undefined && isCardUid(standaloneId[1])) {
		return {
			lines: blockLines.slice(0, -1),
			contentEndLine: block.endLine - 1,
			legacyBlockId: standaloneId[1],
			legacyBlockIdInline: false,
		};
	}
	const inlineId = INLINE_BLOCK_ID.exec(finalLine);
	if (inlineId?.[1] !== undefined && isCardUid(inlineId[1])) {
		blockLines[finalIndex] = finalLine.slice(0, inlineId.index).trimEnd();
		return {
			lines: blockLines,
			contentEndLine: block.endLine,
			legacyBlockId: inlineId[1],
			legacyBlockIdInline: true,
		};
	}
	return { lines: blockLines, contentEndLine: block.endLine };
}

function validateBasicFields(front: string, back: string): void {
	if (front.length === 0) {
		throw new AnkiCardLinkError('EMPTY_FRONT', 'Card front cannot be empty.');
	}
	if (back.length === 0) {
		throw new AnkiCardLinkError('EMPTY_BACK', 'Card back cannot be empty.');
	}
}

function cardUids(card?: ParsedCard): string[] {
	return [card?.uid, card?.type === 'choice' ? card.clozeLink?.uid : undefined].filter((uid): uid is string => !!uid);
}

function markDuplicateUids(candidates: CardParseCandidate[]): void {
	const counts = new Map<string, number>();
	for (const candidate of candidates) {
		for (const uid of cardUids(candidate.card)) {
			counts.set(uid, (counts.get(uid) ?? 0) + 1);
		}
	}
	for (const candidate of candidates) {
		const uid = cardUids(candidate.card).find((id) => (counts.get(id) ?? 0) > 1);
		if (uid !== undefined && (counts.get(uid) ?? 0) > 1) {
			candidate.card = undefined;
			candidate.error = new AnkiCardLinkError('DUPLICATE_CARD_UID', `More than one card in this file uses UID ${uid}.`);
		}
	}
}
