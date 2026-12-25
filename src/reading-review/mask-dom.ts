import { maskNestedClozes } from './nested-cloze';
import { MarkdownRenderer, type App, type Component } from 'obsidian';
import type { ReadingReviewMask } from './mask-model';

export interface ReadingReviewMaskLabels {
	cloze: string;
	back: string;
}

export function isPlainCloze(mask: ReadingReviewMask): boolean {
	return mask.cardType === 'cloze' && mask.display === 'inline' && !mask.renderAsCode
		&& !/[[\]*_~<>#=|$^&\\%:\x60@]|www\.|^\s*(?:[-+]|\d+[.)])\s/iu.test(mask.answer);
}

// Clone a detached shell in the target window. Never cache answers or reveal state.
const plainTemplates = new WeakMap<Document, HTMLElement>();

function isSpan(node: Node): node is HTMLSpanElement {
	return node.nodeType === Node.ELEMENT_NODE && node.nodeName === 'SPAN';
}

function createPlainShell(doc: Document, mask: ReadingReviewMask, labels: ReadingReviewMaskLabels): HTMLElement {
	if (mask.hint !== undefined) return createMaskShell(mask, labels, 'span');
	let template = plainTemplates.get(doc);
	if (!template || template.getAttribute('aria-label') !== labels.cloze) {
		template = createMaskShell(mask, labels, 'span');
		template.removeAttribute('data-acl-review-mask-id');
		doc.adoptNode(template);
		plainTemplates.set(doc, template);
	}
	const shell = template.cloneNode(true);
	if (!isSpan(shell)) return createMaskShell(mask, labels, 'span');
	shell.dataset.aclReviewMaskId = mask.id;
	return shell;
}

// Only keep a bounded first batch for the most recently prepared note.
// A prepared node is consumed once, never moved between views.
let prepared = new WeakMap<ReadingReviewMask, HTMLElement>();

export function preparePlainClozes(masks: readonly ReadingReviewMask[], labels: ReadingReviewMaskLabels): void {
	prepared = new WeakMap();
	for (const mask of masks.slice(0, 512)) {
		if (!isPlainCloze(mask)) continue;
		prepared.set(mask, buildPlainCloze(document, mask, labels));
	}
}

function buildPlainCloze(doc: Document, mask: ReadingReviewMask, labels: ReadingReviewMaskLabels): HTMLElement {
	const shell = createPlainShell(doc, mask, labels);
	const content = shell.firstElementChild;
	if (content) content.textContent = mask.answer;
	return shell;
}

function takePlainCloze(doc: Document, mask: ReadingReviewMask, labels: ReadingReviewMaskLabels): HTMLElement {
	const shell = prepared.get(mask);
	if (shell && shell.ownerDocument === doc && shell.getAttribute('aria-label') === labels.cloze) {
		prepared.delete(mask);
		return shell;
	}
	return buildPlainCloze(doc, mask, labels);
}

// Consume exact plain-text matches in document order. Keep split nodes and
// formatted answers on the range matcher so repeated answers stay ordered.
export function replacePlainClozes(
	root: HTMLElement,
	masks: readonly ReadingReviewMask[],
	labels: ReadingReviewMaskLabels,
	rendered: Map<string, WeakRef<HTMLElement>>,
): number {
	const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	const replacements: Array<{ node: Text; parts: (string | HTMLElement)[] }> = [];
	let index = 0;
	let node: Node | null;
	while (index < masks.length && (node = walker.nextNode()) !== null) {
		if (!isTextNode(node) || !node.data.includes('{{c') || node.parentElement?.closest('.acl-review-mask')) continue;
		const parts: (string | HTMLElement)[] = [];
		let offset = 0;
		while (index < masks.length) {
			const mask = masks[index];
			if (!mask || !isPlainCloze(mask)) break;
			const start = node.data.indexOf(mask.matchText, offset);
			if (start < 0) break;
			const shell = takePlainCloze(root.ownerDocument, mask, labels);
			if (start > offset) parts.push(node.data.slice(offset, start));
			parts.push(shell);
			rendered.set(mask.id, new WeakRef(shell));
			offset = start + mask.matchText.length;
			index += 1;
		}
		if (offset > 0) {
			if (offset < node.data.length) parts.push(node.data.slice(offset));
			replacements.push({ node, parts });
		}
	}
	for (const { node, parts } of replacements) node.replaceWith(...parts);
	return index;
}

export async function replaceTextWithMask(
	app: App,
	root: HTMLElement,
	text: string,
	mask: ReadingReviewMask,
	sourcePath: string,
	component: Component,
	labels: ReadingReviewMaskLabels,
): Promise<boolean> {
	const range = findCompactTextRange(root, text) ?? findCompactTextRange(root, markdownToRenderedText(text))
		?? findCompactTextRange(root, markdownToRenderedText(text, true));
	if (range === undefined) {
		return false;
	}
	const maskElement = await createMaskElement(app, mask, sourcePath, component, labels);
	range.deleteContents();
	range.insertNode(maskElement);
	return true;
}

export async function replaceCodeTextWithMask(
	app: App,
	root: HTMLElement,
	mask: ReadingReviewMask,
	sourcePath: string,
	component: Component,
	labels: ReadingReviewMaskLabels,
): Promise<boolean> {
	const codeElements = root.matches('code')
		? [root, ...Array.from(root.querySelectorAll<HTMLElement>('code'))]
		: Array.from(root.querySelectorAll<HTMLElement>('code'));
	for (const codeElement of codeElements) {
		const range = findCompactTextRange(codeElement, mask.matchText);
		if (range === undefined) {
			continue;
		}
		const maskElement = await createMaskElement(app, mask, sourcePath, component, labels);
		range.deleteContents();
		range.insertNode(maskElement);
		return true;
	}
	return false;
}

export function wrapRenderedTextWithMask(
	root: HTMLElement,
	mask: ReadingReviewMask,
	labels: ReadingReviewMaskLabels,
): boolean {
	// Keep whole blocks intact so table borders and list markers hide with their content.
	if (mask.wholeSection) {
		const shell = createMaskShell(mask, labels, 'div');
		const content = shell.querySelector<HTMLElement>('.acl-review-mask__content');
		if (!content) return false;
		while (root.firstChild) content.append(root.firstChild);
		root.append(shell);
		return true;
	}
	const text = mask.answer.replace(/!\[\[[^\]]+\]\]|!\[[^\]]*\]\([^)]*\)/gu, '\uFFFC');
	const hasEmbeds = text !== mask.answer;
	const exactElement = hasEmbeds ? undefined : findExactRenderedElement(root, mask.answer);
	if (exactElement !== undefined && exactElement !== root) {
		const shell = createMaskShell(mask, labels, 'div');
		const content = shell.querySelector<HTMLElement>('.acl-review-mask__content');
		if (content === null) {
			return false;
		}
		exactElement.before(shell);
		content.append(exactElement);
		maskNestedClozes(content, mask, labels.cloze);
		return true;
	}
	const range = findCompactTextRange(root, markdownToRenderedText(text), hasEmbeds)
		?? findCompactTextRange(root, markdownToRenderedText(text, true), hasEmbeds);
	if (range === undefined) return false;
	const shell = createMaskShell(mask, labels, 'span');
	const content = shell.querySelector<HTMLElement>('.acl-review-mask__content');
	if (content === null) {
		return false;
	}
	content.append(range.extractContents());
	maskNestedClozes(content, mask, labels.cloze);
	range.insertNode(shell);
	return true;
}

export async function createMaskElement(
	app: App,
	mask: ReadingReviewMask,
	sourcePath: string,
	component: Component,
	labels: ReadingReviewMaskLabels,
): Promise<HTMLElement> {
	const element = createMaskShell(mask, labels, mask.display === 'block' ? 'div' : 'span');
	const content = element.querySelector<HTMLElement>('.acl-review-mask__content');
	if (content === null) {
		return element;
	}
	content.dataset.aclReviewRendering = 'true';
	if (mask.renderAsCode) {
		content.textContent = mask.answer;
	} else {
		await MarkdownRenderer.render(app, mask.answer, content, sourcePath, component);
	}
	if (mask.kind === 'cloze') {
		flattenSingleParagraph(content);
	}

	return element;
}

function createMaskShell(
	mask: ReadingReviewMask,
	labels: ReadingReviewMaskLabels,
	tag: 'div' | 'span',
): HTMLElement {
	const element = createEl(tag);
	element.className = `acl-review-mask acl-review-mask--${mask.display}`;
	element.dataset.aclReviewKind = mask.kind;
	if (mask.mixedGroup) element.dataset.aclGroup = mask.mixedGroup;
	element.dataset.aclReviewMaskId = mask.id;
	if (mask.continuation) {
		element.classList.add('acl-review-mask--continuation');
	} else {
		element.setAttribute('role', 'button');
		element.tabIndex = 0;
		element.setAttribute('aria-label', mask.kind === 'cloze' ? labels.cloze : labels.back);
	}

	const content = createEl(tag);
	content.className = 'acl-review-mask__content';
	element.append(content);

	if (mask.hint !== undefined) {
		const hint = createSpan();
		hint.className = 'acl-review-mask__hint';
		hint.textContent = mask.hint;
		element.append(hint);
	}

	return element;
}

export function setMaskRevealed(element: HTMLElement, revealed: boolean): void {
	element.classList.toggle('acl-review-mask--revealed', revealed);
	if (element.hasAttribute('role')) element.setAttribute('aria-pressed', String(revealed));
}

function findCompactTextRange(root: HTMLElement, text: string, hasEmbeds = false): Range | undefined {
	const target = compactText(text);
	if (target.length === 0) {
		return undefined;
	}
	const characters: Array<{ node: Node; offset: number }> = [];
	let compact = '';
	// A rendered embed occupies one position regardless of when its contents load.
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
		acceptNode(node) {
			if (isTextNode(node)) return NodeFilter.FILTER_ACCEPT;
			if (node instanceof Element && node.matches('.acl-review-mask, .list-bullet, .collapse-indicator')) {
				return NodeFilter.FILTER_REJECT;
			}
			return hasEmbeds && node instanceof Element && node.matches('.internal-embed, img')
				? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
		},
	});
	let current = walker.nextNode();
	while (current !== null) {
		if (!isTextNode(current)) {
			compact += '\uFFFC';
			characters.push({ node: current, offset: 0 });
			current = walker.nextSibling();
			continue;
		}
		for (let offset = 0; offset < current.data.length; offset += 1) {
			const character = current.data[offset];
			if (character !== undefined && !/\s/u.test(character)) {
				compact += character;
				characters.push({ node: current, offset });
			}
		}
		current = walker.nextNode();
	}
	const start = compact.indexOf(target);
	const first = characters[start];
	const last = characters[start + target.length - 1];
	if (start < 0 || first === undefined || last === undefined) {
		return undefined;
	}
	const range = document.createRange();
	if (isTextNode(first.node)) range.setStart(first.node, first.offset);
	else range.setStartBefore(first.node);
	if (isTextNode(last.node)) range.setEnd(last.node, last.offset + 1);
	else range.setEndAfter(last.node);
	return range;
}

function isTextNode(node: Node): node is Text {
	return node.nodeType === 3;
}

function findExactRenderedElement(root: HTMLElement, markdown: string): HTMLElement | undefined {
	const target = compactText(markdownToRenderedText(markdown));
	if (target.length === 0) {
		return undefined;
	}
	const candidates = [root, ...Array.from(root.querySelectorAll<HTMLElement>('p, li, pre, blockquote, div'))];
	return candidates
		.filter((element) => element.closest('.acl-review-mask') === null && compactText(element.textContent) === target)
		.sort((left, right) => left.querySelectorAll('*').length - right.querySelectorAll('*').length)[0];
}

function compactText(value: string): string {
	return value.replace(/\s+/gu, '');
}

function markdownToRenderedText(value: string, stripHighlightColor = false): string {
	return value
		.replace(/^ *>[ \t]?/gmu, '')
		.replace(/^ *\|[-: |]+\| *$/gmu, '')
		.replace(/^ *\|.*\| *$/gmu, row => row.replace(/\|/gu, ''))
		.replace(/!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/gu, '$1')
		.replace(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
		.replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
		.replace(/==([^\n]+?)==/gu, (_match, content: string) => stripHighlightColor
			? content.replace(/^(?:🔴|🟥|🟠|🟧|🟡|🟨|🟢|🟩|🔵|🟦|🟣|🟪)/u, '')
			: content)
		.replace(/\*\*|__|~~|`/gu, '')
		.replace(/^\s{0,3}#{1,6}\s+/gmu, '')
		.replace(/^\s{0,3}-\s+/gmu, '');
}

function flattenSingleParagraph(element: HTMLElement): void {
	if (element.childElementCount !== 1 || element.firstElementChild?.tagName !== 'P') {
		return;
	}
	const paragraph = element.firstElementChild;
	if (paragraph !== null) {
		paragraph.replaceWith(...Array.from(paragraph.childNodes));
	}
}
