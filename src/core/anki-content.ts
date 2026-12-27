import { findObsidianImageEmbeds, splitEmbedSubpath } from './anki-media';
import { findMarkdownLinks, findWikiLinks, unescapeMarkdownLinkText } from './markdown-link';

/** 把 Obsidian 内部链接目标解析为可点击 href；无法解析时返回 undefined 保留原文。 */
export type InternalLinkResolver = (target: string, subpath: string | undefined) => string | undefined;

// Anki 高亮使用实色背景，在浅色和深色界面中保持区分度。
const highlightBackgrounds: ReadonlyMap<string, string> = new Map([
	['🔴', '#fb7b8c'], ['🟥', '#fb7b8c'],
	['🟠', '#ff9c47'], ['🟧', '#ff9c47'],
	['🟡', '#f6de55'], ['🟨', '#f6de55'],
	['🟢', '#5ed8a2'], ['🟩', '#5ed8a2'],
	['🔵', '#65b8fa'], ['🟦', '#65b8fa'],
	['🟣', '#c199f6'], ['🟪', '#c199f6'],
]);

/** 将第一版支持的 Markdown 文本转换为安全、简单的 Anki HTML。 */
export function toAnkiHtml(
	markdown: string,
	imageMedia?: ReadonlyMap<string, string>,
	resolveInternalLink?: InternalLinkResolver,
	embedMarkdown?: ReadonlyMap<string, string>,
): string {
	const lines = markdown.split(/\r?\n/u);
	const parts: string[] = [];
	const normalLines: string[] = [];
	let codeBlock: { marker: '`' | '~'; length: number; language?: string; lines: string[] } | undefined;

	const flushNormalLines = (): void => {
		if (normalLines.length > 0) {
			parts.push(renderNormalMarkdown(normalLines.join('\n'), imageMedia, false, resolveInternalLink, embedMarkdown));
			normalLines.length = 0;
		}
	};

	for (const line of lines) {
		const fence = /^\s*(`{3,}|~{3,})\s*([^\s`]*)\s*$/u.exec(line);
		if (codeBlock === undefined) {
			if (fence?.[1] === undefined) {
				normalLines.push(line);
				continue;
			}
			const marker = fence[1][0];
			if (marker !== '`' && marker !== '~') {
				normalLines.push(line);
				continue;
			}
			flushNormalLines();
			const rawLanguage = fence[2]?.trim();
			codeBlock = {
				marker,
				length: fence[1].length,
				language: rawLanguage !== undefined && /^[a-zA-Z0-9_-]+$/u.test(rawLanguage) ? rawLanguage : undefined,
				lines: [],
			};
			continue;
		}

		if (fence?.[1] !== undefined && fence[1][0] === codeBlock.marker && fence[1].length >= codeBlock.length) {
			parts.push(renderCodeBlock(codeBlock));
			codeBlock = undefined;
			continue;
		}
		codeBlock.lines.push(line);
	}

	if (codeBlock !== undefined) {
		parts.push(renderCodeBlock(codeBlock));
	}
	flushNormalLines();
	return parts.join('');
}

function renderNormalMarkdown(
	markdown: string,
	imageMedia?: ReadonlyMap<string, string>,
	inlineOnly = false,
	resolveInternalLink?: InternalLinkResolver,
	embedMarkdown?: ReadonlyMap<string, string>,
): string {
	const atomicHtml: Array<{ marker: string; html: string }> = [];
	const placeholder = (html: string, multiline = false): string => {
		// 多行原文保留不可跨越的边界，防止高亮借由占位符跨行配对。
		const marker = `\u0000${multiline ? '\u2028' : ''}anki-card-link-${atomicHtml.length}\u0000`;
		atomicHtml.push({ marker, html });
		return marker;
	};
	const tokens: Array<
		| { type: 'image'; index: number; length: number; reference: string }
		| { type: 'code'; index: number; length: number; content: string }
		| { type: 'math'; index: number; length: number; content: string }
		| { type: 'link'; index: number; length: number; content: string }
		| { type: 'wikilink'; index: number; length: number; content: string }
		| { type: 'text'; index: number; length: number; content: string }
	> = findObsidianImageEmbeds(markdown).map((embed) => ({ type: 'image', ...embed }));
	{
		// 高亮分隔符的转义先保存为普通文本；成对反斜杠不应转义后面的等号。
		const escapes = inlineOnly ? /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/gu : /\\([\\=])/gu;
		for (const match of markdown.matchAll(escapes)) {
			tokens.push({ type: 'text', index: match.index, length: match[0].length, content: escapeHtml(unescapeMarkdownLinkText(match[0])) });
		}
	}
	for (const match of markdown.matchAll(/(`+)([^\n]*?)\1/gu)) {
		if (match.index !== undefined) {
			tokens.push({ type: 'code', index: match.index, length: match[0].length, content: match[2] ?? '' });
		}
	}
	if (!inlineOnly) {
		for (const link of findMarkdownLinks(markdown)) {
			const end = link.index + link.length;
			// 外层代码和图片优先；链接内部的标记在标签中单独渲染，不能作用于 URL。
			if (tokens.some((token) => (token.index < link.index && token.index + token.length > link.index)
				|| (token.index < end && token.index + token.length > end))) continue;
			const title = link.title === undefined ? '' : ` title="${escapeHtml(link.title)}"`;
			const href = link.destination ?? (resolveInternalLink === undefined || link.rawDestination === undefined
				? undefined : resolveLocalMarkdownLink(link.rawDestination, resolveInternalLink));
			const content = href === undefined
				? escapeHtml(markdown.slice(link.index, end))
				: `<a href="${escapeHtml(href)}"${title}>${renderNormalMarkdown(link.label, imageMedia, true, resolveInternalLink, embedMarkdown)}</a>`;
			tokens.push({ type: 'link', index: link.index, length: link.length, content });
		}
		for (const wiki of findWikiLinks(markdown)) {
			const end = wiki.index + wiki.length;
			if (tokens.some((token) => (token.index < wiki.index && token.index + token.length > wiki.index)
				|| (token.index < end && token.index + token.length > end))) continue;
			const href = resolveInternalLink?.(wiki.target, wiki.subpath);
			const content = href === undefined
				? escapeHtml(markdown.slice(wiki.index, end))
				: `<a href="${escapeHtml(href)}">${renderNormalMarkdown(wiki.label, imageMedia, true, resolveInternalLink, embedMarkdown)}</a>`;
			tokens.push({ type: 'wikilink', index: wiki.index, length: wiki.length, content });
		}
	}
	// 屏蔽链接中的美元符号，避免 URL 或标题吞掉相邻公式的分隔符。外层公式仍读取原文。
	let mathOffset = 0;
	const mathParts: string[] = [];
	for (const token of tokens.filter((token) => token.type === 'link' || token.type === 'wikilink')) {
		mathParts.push(markdown.slice(mathOffset, token.index), ' '.repeat(token.length));
		mathOffset = token.index + token.length;
	}
	const mathSource = mathParts.join('') + markdown.slice(mathOffset);
	for (const match of mathSource.matchAll(/\$\$([\s\S]*?)\$\$/gu)) {
		if (!isOverlappingToken(tokens, match.index, match[0].length)) {
			const content = markdown.slice(match.index + 2, match.index + match[0].length - 2);
			tokens.push({ type: 'math', index: match.index, length: match[0].length, content: renderMath(content, true) });
		}
	}
	for (const match of mathSource.matchAll(/(?<!\$)\$(?!\$)([^$\n]+?)\$(?!\$)/gu)) {
		const content = markdown.slice(match.index + 1, match.index + match[0].length - 1);
		if (isLikelyInlineMath(content) && !isOverlappingToken(tokens, match.index, match[0].length)) {
			tokens.push({ type: 'math', index: match.index, length: match[0].length, content: renderMath(content, false) });
		}
	}
	tokens.sort((left, right) => left.index - right.index || right.length - left.length);

	const parts: string[] = [];
	let offset = 0;
	for (const token of tokens) {
		if (token.index < offset) {
			continue;
		}
		parts.push(markdown.slice(offset, token.index));
		const source = markdown.slice(token.index, token.index + token.length);
		if (token.type === 'image') {
			const mediaFilename = imageMedia?.get(token.reference);
			const transcluded = mediaFilename === undefined ? embedMarkdown?.get(token.reference) : undefined;
			if (mediaFilename !== undefined) {
				parts.push(placeholder(`<img src="${escapeHtml(mediaFilename)}">`));
			} else if (transcluded !== undefined) {
				// 保留内联格式及其中原有链接；普通文本链接到该嵌入的来源位置。
				const rendered = renderNormalMarkdown(transcluded, imageMedia, false, resolveInternalLink, embedMarkdown);
				const { target, subpath } = splitEmbedSubpath(token.reference);
				const href = resolveInternalLink?.(target, subpath);
				parts.push(placeholder(href === undefined ? rendered : linkTranscludedText(rendered, href), transcluded.includes('\n')));
			} else {
				parts.push(placeholder(escapeHtml(source), source.includes('\n')));
			}
		} else if (token.type === 'code') {
			parts.push(placeholder(`<code>${escapeHtml(token.content)}</code>`));
		} else {
			parts.push(placeholder(token.content, source.includes('\n')));
		}
		offset = token.index + token.length;
	}
	parts.push(markdown.slice(offset));

	let html = escapeHtml(parts.join(''))
		.replace(/&lt;[bB][rR][ \t]*\/?&gt;/gu, '<br>')
		// 只处理同一行的成对标记，代码、公式和链接地址已由占位符保护。
		.replace(/(?<!=)==(?!=)([^\n\u2028]+?)(?<!=)==(?!=)/gu, (_match, content: string) => {
			const marker = String.fromCodePoint(content.codePointAt(0) ?? 0);
			const background = highlightBackgrounds.get(marker);
			const text = background === undefined ? content : content.slice(marker.length);
			return `<mark style="background-color: ${background ?? '#ffe69a'}; color: #1f1f1f;">${text}</mark>`;
		})
		.replace(/\*\*([^*\n]+)\*\*/gu, '<strong>$1</strong>')
		.replace(/__([^_\n]+)__/gu, '<strong>$1</strong>')
		.replace(/~~([^~\n]+)~~/gu, '<s>$1</s>')
		.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/gu, '<em>$1</em>')
		.replace(/(?<!_)_([^_\n]+)_(?!_)/gu, '<em>$1</em>');
	if (!inlineOnly) html = renderMarkdownBlocks(html);
	for (const { marker, html: value } of atomicHtml) {
		html = html.replaceAll(marker, value);
	}
	return html;
}

/** 只给嵌入中的普通文本添加来源链接，避免包住已有链接或破坏块级结构。 */
function linkTranscludedText(html: string, href: string): string {
	let anchorDepth = 0;
	let codeDepth = 0;
	const safeHref = escapeHtml(href);
	return html.replace(/<[^>]*>|[^<]+/gu, (part) => {
		if (part.startsWith('<')) {
			if (/^<a(?:\s|>)/iu.test(part)) anchorDepth += 1;
			else if (/^<\/a\s*>/iu.test(part)) anchorDepth = Math.max(0, anchorDepth - 1);
			else if (/^<(?:code|pre)(?:\s|>)/iu.test(part)) codeDepth += 1;
			else if (/^<\/(?:code|pre)\s*>/iu.test(part)) codeDepth = Math.max(0, codeDepth - 1);
			return part;
		}
		return anchorDepth > 0 || codeDepth > 0 || part.trim().length === 0
			? part : `<a href="${safeHref}">${part}</a>`;
	});
}

function isOverlappingToken(tokens: Array<{ type: string; index: number; length: number }>, index: number, length: number): boolean {
	return tokens.some((token) => index < token.index + token.length && token.index < index + length
		// 完整公式优先于内部链接和转义文本，保留 LaTeX 中的反斜杠。
		&& !((token.type === 'link' || token.type === 'wikilink' || token.type === 'text') && index < token.index && index + length > token.index + token.length));
}

/** 本地 Markdown 链接目标：排除带 scheme 的 URI，拆分 # 子路径并解码百分号编码。 */
function resolveLocalMarkdownLink(rawDestination: string, resolve: InternalLinkResolver): string | undefined {
	if (rawDestination.length === 0 || /^[a-zA-Z][a-zA-Z0-9+.-]*:/u.test(rawDestination)) return undefined;
	let decoded: string;
	try {
		decoded = decodeURIComponent(rawDestination);
	} catch {
		decoded = rawDestination;
	}
	const hashIndex = decoded.indexOf('#');
	const target = hashIndex === -1 ? decoded : decoded.slice(0, hashIndex);
	const subpath = hashIndex === -1 ? '' : decoded.slice(hashIndex + 1);
	return resolve(target, subpath.length === 0 ? undefined : subpath);
}

/** Convert Markdown math delimiters to delimiters recognized by Anki's MathJax. */
function renderMath(content: string, display: boolean): string {
	const trimmed = content.trim();
	const open = display ? '\\[' : '\\('; 
	const close = display ? '\\]' : '\\)';
	const cloze = /^\{\{c(\d+)::([\s\S]*?)\}\}$/u.exec(trimmed);
	if (cloze?.[1] !== undefined && cloze[2] !== undefined) {
		const separator = cloze[2].indexOf('::');
		const answer = separator === -1 ? cloze[2] : cloze[2].slice(0, separator);
		const hint = separator === -1 ? '' : cloze[2].slice(separator + 2);
		return `{{c${cloze[1]}::${open}${answer.trim()}${close}${hint.length > 0 ? `::${hint}` : ''}}}`;
	}
	return `${open}${trimmed}${close}`;
}

function isLikelyInlineMath(content: string): boolean {
	const trimmed = content.trim();
	return trimmed.length > 0 && (/\\[a-zA-Z]+/u.test(trimmed) || /[=^_{}]/u.test(trimmed) || /^[a-zA-Z](?:\s*[+*/-]\s*[a-zA-Z0-9])?$/u.test(trimmed));
}

function renderMarkdownBlocks(markdown: string): string {
	if (markdown.length === 0) {
		return '';
	}
	const lines = markdown.split('\n');
	const result: string[] = [];
	let index = 0;
	while (index < lines.length) {
		const line = lines[index] ?? '';
		const table = parseMarkdownTable(lines, index);
		if (table !== undefined) {
			result.push(renderTable(table));
			index = table.endIndex;
			continue;
		}
		const heading = /^\s{0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?\s*$/u.exec(line);
		if (heading?.[1] !== undefined && heading[2] !== undefined) {
			const level = heading[1].length;
			result.push(`<h${level}>${heading[2]}</h${level}>`);
			index += 1;
			continue;
		}
		if (/^\s{0,3}[-*_](?:\s*[-*_]){2,}\s*$/u.test(line)) {
			result.push('<hr>');
			index += 1;
			continue;
		}
		const unordered = /^\s{0,3}[-+*][ \t]+(.+)$/u.exec(line);
		if (unordered !== null) {
			const items: string[] = [];
			while (index < lines.length) {
				const item = /^\s{0,3}[-+*][ \t]+(.+)$/u.exec(lines[index] ?? '');
				if (item?.[1] === undefined) break;
				items.push(`<li>${item[1]}</li>`);
				index += 1;
			}
			result.push(`<ul>${items.join('')}</ul>`);
			continue;
		}
		const ordered = /^\s{0,3}\d+[.)][ \t]+(.+)$/u.exec(line);
		if (ordered !== null) {
			const items: string[] = [];
			while (index < lines.length) {
				const item = /^\s{0,3}\d+[.)][ \t]+(.+)$/u.exec(lines[index] ?? '');
				if (item?.[1] === undefined) break;
				items.push(`<li>${item[1]}</li>`);
				index += 1;
			}
			result.push(`<ol>${items.join('')}</ol>`);
			continue;
		}
		const quote = /^\s{0,3}&gt;[ \t]?(.*)$/u.exec(line);
		if (quote !== null) {
			const quoteLines: string[] = [];
			while (index < lines.length) {
				const quoted = /^\s{0,3}&gt;[ \t]?(.*)$/u.exec(lines[index] ?? '');
				if (quoted?.[1] === undefined) break;
				quoteLines.push(quoted[1]);
				index += 1;
			}
			result.push(`<blockquote>${quoteLines.join('<br>')}</blockquote>`);
			continue;
		}
		if (line.length === 0) {
			result.push('<br>');
			index += 1;
			continue;
		}

		const paragraph: string[] = [];
		while (index < lines.length
			&& !isMarkdownBlockStart(lines[index] ?? '')
			&& parseMarkdownTable(lines, index) === undefined) {
			paragraph.push(lines[index] ?? '');
			index += 1;
		}
		result.push(paragraph.join('<br>'));
	}
	return result.join('');
}

function isMarkdownBlockStart(line: string): boolean {
	return line.length === 0
		|| parseTableSeparator(line) !== undefined
		|| /^\s{0,3}#{1,6}[ \t]+/u.test(line)
		|| /^\s{0,3}[-*_](?:\s*[-*_]){2,}\s*$/u.test(line)
		|| /^\s{0,3}[-+*][ \t]+/u.test(line)
		|| /^\s{0,3}\d+[.)][ \t]+/u.test(line)
		|| /^\s{0,3}&gt;(?:[ \t]|$)/u.test(line);
}

interface MarkdownTable {
	header: string[];
	alignments: Array<'left' | 'center' | 'right' | undefined>;
	rows: string[][];
	endIndex: number;
}

function parseMarkdownTable(lines: string[], startIndex: number): MarkdownTable | undefined {
	const header = splitTableRow(lines[startIndex] ?? '');
	const alignments = parseTableSeparator(lines[startIndex + 1] ?? '');
	if (header === undefined || alignments === undefined || header.length !== alignments.length) {
		return undefined;
	}

	const rows: string[][] = [];
	let index = startIndex + 2;
	while (index < lines.length) {
		const row = splitTableRow(lines[index] ?? '');
		if (row === undefined) {
			break;
		}
		rows.push(normalizeTableRow(row, header.length));
		index += 1;
	}
	return { header, alignments, rows, endIndex: index };
}

function parseTableSeparator(line: string): Array<'left' | 'center' | 'right' | undefined> | undefined {
	const cells = splitTableRow(line);
	if (cells === undefined || cells.some((cell) => !/^:?-{3,}:?$/u.test(cell.trim()))) {
		return undefined;
	}
	return cells.map((cell) => {
		const trimmed = cell.trim();
		if (trimmed.startsWith(':') && trimmed.endsWith(':')) return 'center';
		if (trimmed.endsWith(':')) return 'right';
		if (trimmed.startsWith(':')) return 'left';
		return undefined;
	});
}

function splitTableRow(line: string): string[] | undefined {
	const trimmed = line.trim();
	if (!trimmed.includes('|')) {
		return undefined;
	}
	const content = trimmed.replace(/^\|/u, '').replace(/\|$/u, '');
	const cells: string[] = [];
	let cell = '';
	for (let index = 0; index < content.length; index += 1) {
		const character = content[index] ?? '';
		if (character === '\\' && content[index + 1] === '|') {
			cell += '|';
			index += 1;
			continue;
		}
		if (character === '|') {
			cells.push(cell.trim());
			cell = '';
			continue;
		}
		cell += character;
	}
	cells.push(cell.trim());
	return cells.length >= 2 ? cells : undefined;
}

function normalizeTableRow(row: string[], columnCount: number): string[] {
	return Array.from({ length: columnCount }, (_, index) => row[index] ?? '');
}

function renderTable(table: MarkdownTable): string {
	const tableStyle = 'border-collapse: collapse; margin: 0.5em auto;';
	const cellStyle = (index: number): string => {
		const alignment = table.alignments[index];
		const textAlign = alignment === undefined ? '' : ` text-align: ${alignment};`;
		return `border: 1px solid currentColor; padding: 0.35em 0.6em;${textAlign}`;
	};
	const header = table.header.map((cell, index) => `<th style="${cellStyle(index)}">${cell}</th>`).join('');
	const body = table.rows
		.map((row) => `<tr>${row.map((cell, index) => `<td style="${cellStyle(index)}">${cell}</td>`).join('')}</tr>`)
		.join('');
	return `<table style="${tableStyle}"><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table>`;
}

function renderCodeBlock(codeBlock: { language?: string; lines: string[] }): string {
	const languageClass = codeBlock.language === undefined ? '' : ` class="language-${codeBlock.language}"`;
	return `<div style="text-align: center;"><pre style="display: inline-block; text-align: left;"><code${languageClass}>${escapeHtml(codeBlock.lines.join('\n'))}</code></pre></div>`;
}

export function escapeHtml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;');
}
