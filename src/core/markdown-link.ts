export interface MarkdownLink {
	index: number;
	length: number;
	label: string;
	/** 无有效目标时保留整段原文，避免把错误嵌套链接的内层误当成来源。 */
	destination?: string;
	/** 原始目标（已反转义）；非 http 目标保留供本地笔记链接解析。 */
	rawDestination?: string;
	title?: string;
}

export interface WikiLink {
	index: number;
	length: number;
	/** 笔记目标；本文件链接（[[#标题]]）为空字符串。 */
	target: string;
	/** `#` 后的子路径：`^blockId` 或标题文本。 */
	subpath?: string;
	/** 显示文字：别名优先，否则为去掉别名后的链接原文。 */
	label: string;
}

const ESCAPED_PUNCTUATION = /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/gu;

/** 扫描单行内联链接；用括号深度读取目标，避免截断带括号的 URL。 */
export function findMarkdownLinks(markdown: string): MarkdownLink[] {
	const links: MarkdownLink[] = [];
	for (let index = 0; index < markdown.length; index += 1) {
		if (isMarkdownEscape(markdown, index)) {
			index += 1;
			continue;
		}
		if (markdown[index] !== '[') continue;
		const labelEnd = findClosingDelimiter(markdown, index, '[', ']');
		if (labelEnd === undefined || markdown[labelEnd + 1] !== '(') continue;
		const target = readTarget(markdown, labelEnd + 2);
		if (target === undefined) continue;
		const label = markdown.slice(index + 1, labelEnd);
		links.push({
			index,
			length: target.end - index + 1,
			label,
			destination: findMarkdownLinks(label).some((inner) => label[inner.index - 1] !== '!')
				? undefined : toHttpDestination(target.destination),
			rawDestination: unescapeMarkdownLinkText(target.destination),
			title: target.title === undefined ? undefined : unescapeMarkdownLinkText(target.title),
		});
		index = target.end;
	}
	return links;
}

/** 扫描单行 wiki 链接；跳过 `![[...]]` 嵌入，支持 `\|` 转义别名，不跨行。 */
export function findWikiLinks(markdown: string): WikiLink[] {
	const links: WikiLink[] = [];
	for (let index = 0; index < markdown.length; index += 1) {
		if (isMarkdownEscape(markdown, index)) {
			index += 1;
			continue;
		}
		if (markdown[index] !== '[' || markdown[index + 1] !== '[') continue;
		if (index > 0 && markdown[index - 1] === '!') continue;
		const end = findWikiLinkEnd(markdown, index + 2);
		if (end === undefined) continue;
		const inner = markdown.slice(index + 2, end);
		const aliasSplit = splitWikiLinkAlias(inner);
		const reference = aliasSplit.reference.trim();
		if (reference.length === 0 && aliasSplit.alias === undefined) continue;
		const hashIndex = reference.indexOf('#');
		const target = (hashIndex === -1 ? reference : reference.slice(0, hashIndex)).trim();
		const subpath = hashIndex === -1 ? undefined : reference.slice(hashIndex + 1).trim();
		links.push({
			index,
			length: end + 2 - index,
			target,
			subpath: subpath === undefined || subpath.length === 0 ? undefined : subpath,
			label: aliasSplit.alias ?? reference,
		});
		index = end + 1;
	}
	return links;
}

/** 找到未转义的 `]]` 结束位置；跨行视为无效链接。 */
function findWikiLinkEnd(value: string, start: number): number | undefined {
	for (let index = start; index < value.length - 1; index += 1) {
		const character = value[index];
		if (character === '\n' || character === '\r') return undefined;
		if (isMarkdownEscape(value, index)) {
			index += 1;
			continue;
		}
		if (character === ']' && value[index + 1] === ']') return index;
	}
	return undefined;
}

/** 按首个未转义 `|` 分离别名；表格中的 `\|` 同样作为别名分隔符。 */
function splitWikiLinkAlias(inner: string): { reference: string; alias?: string } {
	for (let index = 0; index < inner.length; index += 1) {
		if (inner[index] === '\\' && inner[index + 1] === '|') {
			return { reference: inner.slice(0, index), alias: inner.slice(index + 2) };
		}
		if (isMarkdownEscape(inner, index)) {
			index += 1;
			continue;
		}
		if (inner[index] === '|') {
			return { reference: inner.slice(0, index), alias: inner.slice(index + 1) };
		}
	}
	return { reference: inner };
}

export function unescapeMarkdownLinkText(value: string): string {
	return value.replace(ESCAPED_PUNCTUATION, '$1');
}

function isMarkdownEscape(value: string, index: number): boolean {
	return value[index] === '\\' && /^[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]$/u.test(value[index + 1] ?? '');
}

function findClosingDelimiter(value: string, start: number, open: string, close: string): number | undefined {
	let depth = 1;
	for (let index = start + 1; index < value.length; index += 1) {
		const character = value[index];
		if (character === '\n' || character === '\r') return undefined;
		if (isMarkdownEscape(value, index)) {
			index += 1;
		} else if (character === close) {
			depth -= 1;
			if (depth === 0) return index;
		} else if (character === open) {
			depth += 1;
		}
	}
	return undefined;
}

function readTarget(value: string, start: number): { destination: string; title?: string; end: number } | undefined {
	let index = skipSpaces(value, start);
	let destination: string;
	if (value[index] === '<') {
		const end = findClosingDelimiter(value, index, '<', '>');
		if (end === undefined) return undefined;
		destination = value.slice(index + 1, end);
		index = end + 1;
	} else {
		const destinationStart = index;
		let depth = 0;
		for (; index < value.length; index += 1) {
			const character = value[index] ?? '';
			if (isMarkdownEscape(value, index)) {
				index += 1;
			} else if (character === '(') {
				depth += 1;
			} else if (character === ')') {
				if (depth === 0) break;
				depth -= 1;
			} else if (/\s/u.test(character)) {
				break;
			}
		}
		if (depth !== 0) return undefined;
		destination = value.slice(destinationStart, index);
	}
	const afterDestination = index;
	index = skipSpaces(value, index);
	if (value[index] === ')') return { destination, end: index };
	const delimiter = value[index];
	if (index === afterDestination || (delimiter !== '"' && delimiter !== "'" && delimiter !== '(')) return undefined;
	const titleEnd = findClosingDelimiter(value, index, delimiter, delimiter === '(' ? ')' : delimiter);
	if (titleEnd === undefined) return undefined;
	const title = value.slice(index + 1, titleEnd);
	index = skipSpaces(value, titleEnd + 1);
	return value[index] === ')' ? { destination, title, end: index } : undefined;
}

function skipSpaces(value: string, start: number): number {
	let index = start;
	while (value[index] === ' ' || value[index] === '\t') index += 1;
	return index;
}

function toHttpDestination(raw: string): string | undefined {
	const destination = unescapeMarkdownLinkText(raw).replaceAll(' ', '%20');
	const hasControlCharacter = Array.from(destination).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
	if (!/^https?:\/\//iu.test(destination) || hasControlCharacter || /[<>]/u.test(destination)) return undefined;
	try {
		new URL(destination);
		return destination;
	} catch {
		return undefined;
	}
}
