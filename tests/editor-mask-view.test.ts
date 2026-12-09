// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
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
