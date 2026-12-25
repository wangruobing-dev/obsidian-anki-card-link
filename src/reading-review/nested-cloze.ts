import type { ReadingReviewMask } from './mask-model';

function isText(node: Node): node is Text {
	return node.nodeType === Node.TEXT_NODE;
}

// Read across text nodes because a single deletion can include rendered highlights.
export function maskNestedClozes(root: HTMLElement, mask: ReadingReviewMask, label: string): void {
	if (!mask.mixedGroup) return;
	const doc = root.ownerDocument;
	const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	const nodes: Array<{ node: Text; start: number }> = [];
	let text = '';
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		if (!isText(node) || node.parentElement?.closest('pre, .internal-embed')) continue;
		nodes.push({ node, start: text.length });
		text += node.data;
	}
	// Work backwards so earlier DOM offsets remain valid.
	const matches = [...text.matchAll(/\{\{c([1-9]\d*)::([^{}]+?)(?:::([^{}]*?))?\}\}/gu)];
	for (const match of matches.reverse()) {
		const [raw, number, answer, hint] = match;
		if (!number || !answer) continue;
		const end = match.index + raw.length;
		const first = nodes.find((item) => item.start + item.node.length > match.index);
		const last = nodes.find((item) => item.start + item.node.length >= end);
		if (!first || !last) continue;
		const full = doc.createRange();
		full.setStart(first.node, match.index - first.start);
		full.setEnd(last.node, end - last.start);
		const shell = createEl('span');
		shell.className = 'acl-review-mask acl-review-mask--inline';
		shell.dataset.aclReviewKind = 'cloze';
		shell.dataset.aclReviewMaskId = mask.id + '-inner-' + match.index;
		shell.setAttribute('role', 'button');
		shell.setAttribute('aria-label', label);
		shell.setAttribute('aria-pressed', 'false');
		shell.tabIndex = 0;
		const content = createEl('span');
		content.className = 'acl-review-mask__content';
		const fragment = full.cloneContents();
		const parts = doc.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
		let offset = 0;
		for (let part = parts.nextNode(); part; part = parts.nextNode()) {
			const value = part.textContent ?? '';
			const from = number.length + 5 - offset;
			part.textContent = value.slice(Math.max(0, from), Math.max(0, from + answer.length));
			offset += value.length;
		}
		content.append(fragment);
		shell.append(content);
		if (hint) {
			const tip = createEl('span');
			tip.className = 'acl-review-mask__hint';
			tip.textContent = hint;
			shell.append(tip);
		}
		full.deleteContents();
		full.insertNode(shell);
	}
}
