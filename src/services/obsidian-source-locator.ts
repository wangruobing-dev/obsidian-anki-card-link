import { findCardsByUid } from '../core/card-parser';
import { getFencedLines } from '../core/markdown-fence';
import type { CardLocationIndex } from './card-location-index';
import { AnkiCardLinkError } from '../types';
import { DEFAULT_CARD_SYNTAX, type CardSyntax } from '../core/card-syntax';

export interface OpenSourceRequest {
	vaultName: string;
	filePath: string;
	uid?: string;
	block?: string;
	heading?: string;
}

export interface SourceFile {
	path: string;
}

export interface SourceEditor {
	setCursor(position: { line: number; ch: number }): void;
	scrollIntoView(range: { from: { line: number; ch: number }; to: { line: number; ch: number } }, center?: boolean): void;
}

export interface ObsidianSourceHost {
	getVaultName(): string;
	getFile(path: string): SourceFile | undefined;
	readFile(file: SourceFile): Promise<string>;
	openFile(file: SourceFile): Promise<SourceEditor | undefined>;
}

export interface OpenSourceResult {
	path: string;
	line: number;
	positioned: boolean;
}

export class ObsidianSourceLocator {
	constructor(
		private readonly host: ObsidianSourceHost,
		private readonly index: CardLocationIndex,
		private readonly syntax: CardSyntax = DEFAULT_CARD_SYNTAX,
	) {}

	async open(request: OpenSourceRequest): Promise<OpenSourceResult> {
		const currentVault = this.host.getVaultName();
		if (currentVault !== request.vaultName) {
			throw new AnkiCardLinkError(
				'VAULT_MISMATCH',
				`Source URI requests vault "${request.vaultName}", but the current vault is "${currentVault}".`,
			);
		}
		const indexedPath = request.uid === undefined ? undefined : this.index.get(request.uid)?.path;
		// Try literal + first: after protocol decoding it can also be a real filename character.
		const candidatePaths = new Set([
			request.filePath,
			...(indexedPath === undefined ? [] : [indexedPath]),
			request.filePath.replaceAll('+', ' '),
		]);
		let firstExistingFile: SourceFile | undefined;
		for (const path of candidatePaths) {
			const file = this.host.getFile(path);
			if (file === undefined) continue;
			firstExistingFile ??= file;
			const markdown = await this.host.readFile(file);
			let targetLine: number;
			if (request.uid !== undefined) {
				const matches = findCardsByUid(markdown, request.uid, this.syntax);
				if (matches.length === 0) continue;
				if (matches.length > 1) {
					throw new AnkiCardLinkError('DUPLICATE_CARD_UID', `More than one card in ${file.path} uses UID ${request.uid}.`);
				}
				const card = matches[0];
				if (card === undefined) {
					throw new AnkiCardLinkError('SOURCE_POSITION_FAILED', 'The source card position could not be determined.');
				}
				targetLine = card.type === 'cloze' ? card.contentStartLine : card.startLine;
			} else {
				const anchorLine = findAnchorLine(markdown, request.block, request.heading);
				if (anchorLine === undefined) continue;
				targetLine = anchorLine;
			}
			const editor = await this.host.openFile(file);
			if (editor === undefined) {
				return { path: file.path, line: targetLine, positioned: false };
			}
			try {
				const position = { line: targetLine, ch: 0 };
				editor.setCursor(position);
				editor.scrollIntoView({ from: position, to: position }, true);
				return { path: file.path, line: targetLine, positioned: true };
			} catch (error) {
				throw new AnkiCardLinkError('SOURCE_POSITION_FAILED', 'The file was opened, but the card position could not be shown.', { cause: error });
			}
		}
		if (firstExistingFile !== undefined) {
			if (request.uid !== undefined) {
				throw new AnkiCardLinkError('CARD_UID_NOT_FOUND', `Card UID ${request.uid} was not found in ${firstExistingFile.path}.`);
			}
			// 块/标题不存在时仍打开笔记，只提示未定位，不阻断跳转。
			await this.host.openFile(firstExistingFile);
			return { path: firstExistingFile.path, line: 0, positioned: false };
		}
		throw new AnkiCardLinkError(
			'SOURCE_FILE_NOT_FOUND',
			'The source file was not found at the URI path or in the local card index.',
		);
	}
}

/** 按行定位块 ID 或标题；跳过代码围栏，标题先精确匹配再忽略大小写回退。 */
function findAnchorLine(markdown: string, block?: string, heading?: string): number | undefined {
	const lines = markdown.split(/\r?\n/u);
	const fenced = getFencedLines(lines);
	if (block !== undefined) {
		const pattern = new RegExp(`(?:^|\\s)\\^${escapeRegExp(block)}\\s*$`, 'u');
		const index = lines.findIndex((line, lineNumber) => !fenced.has(lineNumber) && pattern.test(line));
		return index === -1 ? undefined : index;
	}
	if (heading !== undefined) {
		const expected = normalizeHeadingText(heading);
		let fallback: number | undefined;
		for (let index = 0; index < lines.length; index += 1) {
			if (fenced.has(index)) continue;
			const match = /^\s{0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?\s*$/u.exec(lines[index] ?? '');
			if (match?.[1] === undefined) continue;
			const text = normalizeHeadingText(match[1]);
			if (text === expected) return index;
			if (fallback === undefined && text.toLowerCase() === expected.toLowerCase()) fallback = index;
		}
		return fallback;
	}
	return undefined;
}

function normalizeHeadingText(value: string): string {
	return value.trim().replace(/\s+/gu, ' ');
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}
