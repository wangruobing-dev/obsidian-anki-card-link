import { getFencedLines } from './markdown-fence';

/**
 * 提取嵌入引用的原文：块 ID 取所在段落，标题取所属小节，无子路径取整篇（去掉 frontmatter）。
 * 找不到目标时返回 undefined，调用方保留嵌入原文，不让同步失败。
 */
export function extractTransclusion(markdown: string, subpath: string | undefined): string | undefined {
	const lines = stripFrontmatter(markdown.split(/\r?\n/u));
	if (subpath === undefined || subpath.length === 0) {
		return lines.join('\n');
	}
	if (subpath.startsWith('^')) {
		return extractBlockParagraph(lines, subpath.slice(1));
	}
	return extractHeadingSection(lines, subpath);
}

/** 块嵌入与 Obsidian 一致显示整段原文，并隐藏行尾块 ID。 */
function extractBlockParagraph(lines: string[], blockId: string): string | undefined {
	if (blockId.length === 0) return undefined;
	const fenced = getFencedLines(lines);
	const pattern = new RegExp(`(?:^|\\s)\\^${escapeRegExp(blockId)}\\s*$`, 'u');
	const anchor = lines.findIndex((line, index) => !fenced.has(index) && pattern.test(line));
	if (anchor === -1) return undefined;
	let start = anchor;
	let end = anchor;
	while (start > 0 && (lines[start - 1] ?? '').trim().length > 0 && !fenced.has(start - 1)) start -= 1;
	while (end + 1 < lines.length && (lines[end + 1] ?? '').trim().length > 0 && !fenced.has(end + 1)) end += 1;
	const paragraph: string[] = [];
	for (let index = start; index <= end; index += 1) {
		const line = index === anchor ? (lines[index] ?? '').replace(pattern, '').replace(/\s+$/u, '') : (lines[index] ?? '');
		// 独占一行的块 ID 去掉后不留空行。
		if (index === anchor && line.trim().length === 0) continue;
		paragraph.push(line);
	}
	return paragraph.join('\n');
}

/** 标题嵌入包含标题行本身，到下一个同级或更高级标题前结束。 */
function extractHeadingSection(lines: string[], heading: string): string | undefined {
	const fenced = getFencedLines(lines);
	const expected = normalizeHeading(heading);
	let start = -1;
	let level = 0;
	let fallback = -1;
	let fallbackLevel = 0;
	for (let index = 0; index < lines.length; index += 1) {
		if (fenced.has(index)) continue;
		const match = /^\s{0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?\s*$/u.exec(lines[index] ?? '');
		if (match?.[1] === undefined || match[2] === undefined) continue;
		const text = normalizeHeading(match[2]);
		if (text === expected) {
			start = index;
			level = match[1].length;
			break;
		}
		if (fallback === -1 && text.toLowerCase() === expected.toLowerCase()) {
			fallback = index;
			fallbackLevel = match[1].length;
		}
	}
	if (start === -1) {
		start = fallback;
		level = fallbackLevel;
	}
	if (start === -1) return undefined;
	let end = lines.length;
	for (let index = start + 1; index < lines.length; index += 1) {
		if (fenced.has(index)) continue;
		const match = /^\s{0,3}(#{1,6})[ \t]+/u.exec(lines[index] ?? '');
		if (match?.[1] !== undefined && match[1].length <= level) {
			end = index;
			break;
		}
	}
	const section = lines.slice(start, end);
	while (section.length > 0 && (section.at(-1) ?? '').trim().length === 0) section.pop();
	return section.join('\n');
}

function stripFrontmatter(lines: string[]): string[] {
	if ((lines[0] ?? '').trim() !== '---') return lines;
	for (let index = 1; index < lines.length; index += 1) {
		const trimmed = (lines[index] ?? '').trim();
		if (trimmed === '---' || trimmed === '...') return lines.slice(index + 1);
	}
	return lines;
}

function normalizeHeading(value: string): string {
	return value.trim().replace(/\s+/gu, ' ');
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}