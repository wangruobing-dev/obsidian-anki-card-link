// @vitest-environment jsdom
import { maskNestedClozes } from '../src/reading-review/nested-cloze';
import { describe, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { DEFAULT_CARD_SYNTAX } from '../src/core/card-syntax';
import { createEditorReviewExtension, toggleEditorReview } from '../src/reading-review/editor-mask';

describe('editor review interaction', () => {
	it('masks recognized answers and toggles a single answer, then turns off', () => {
		const doc = 'Q::Answer\n\n### Question【B】\n- A\n- B\n【解析】\n![[image.png]]';
		const extension = createEditorReviewExtension(() => DEFAULT_CARD_SYNTAX, (mask, el) => { el.textContent = mask.answer; });
		const view = new EditorView({ parent: document.body, state: EditorState.create({ doc, extensions: extension }) });
		try {
			view.dispatch({ effects: toggleEditorReview.of(null) });
			expect(view.dom.querySelectorAll('.acl-review-mask')).toHaveLength(3);
			const first = view.dom.querySelector<HTMLElement>('.acl-review-mask');
			first?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
			expect(view.dom.querySelector('.acl-review-mask--revealed')?.textContent).toBe('Answer');
			view.dom.querySelector('.acl-review-mask--revealed')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
			expect(view.dom.querySelector('.acl-review-mask--revealed')).toBeNull();
			view.dispatch({ effects: toggleEditorReview.of(null) });
			expect(view.dom.querySelectorAll('.acl-review-mask')).toHaveLength(0);
			expect(view.state.doc.toString()).toBe(doc);
		} finally { view.destroy(); }
	});
});

it('toggles nested answers independently without modifying the Markdown', () => {
	vi.stubGlobal('createEl', (tag: string) => document.createElementNS('http://www.w3.org/1999/xhtml', tag));
	const doc = '题目【B】\n- 联接\n- 联结\n【解析】联接={{c1::连接}}，多用于{{c1::具体}}的事物';
	const extension = createEditorReviewExtension(() => DEFAULT_CARD_SYNTAX, (mask, el) => {
		el.textContent = mask.answer;
		maskNestedClozes(el, mask, '填空');
	});
	const view = new EditorView({ parent: document.body, state: EditorState.create({ doc, extensions: extension }) });
	try {
		view.dispatch({ effects: toggleEditorReview.of(null) });
		const outer = () => view.dom.querySelector<HTMLElement>('.acl-review-mask--block');
		outer()?.click();
		const inner = outer()?.querySelectorAll<HTMLElement>('[data-acl-review-kind="cloze"]');
		expect(inner).toHaveLength(2);
		inner?.[0]?.click();
		expect(inner?.[0]?.getAttribute('aria-pressed')).toBe('true');
		expect(inner?.[1]?.getAttribute('aria-pressed')).toBe('false');
		expect(outer()?.getAttribute('aria-pressed')).toBe('true');
		expect(view.state.doc.toString()).toBe(doc);
	} finally {
		view.destroy();
		vi.unstubAllGlobals();
	}
});
