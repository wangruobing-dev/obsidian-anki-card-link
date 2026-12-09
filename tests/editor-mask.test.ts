import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { DEFAULT_CARD_SYNTAX } from '../src/core/card-syntax';
import { createEditorReviewState, toggleEditorReview, toggleEditorReviewMask } from '../src/reading-review/editor-mask';

describe('editor review', () => {
	it('toggles automatic masks for all recognized answers without changing the note', () => {
		const doc = 'Q::Answer\n\n{{c1::Cloze}}\n\n### Question【B】\n- A\n- B\n【解析】\n![[image.png]]';
		const field = createEditorReviewState(() => DEFAULT_CARD_SYNTAX);
		let state = EditorState.create({ doc, extensions: [field] });
		expect(state.field(field).masks).toHaveLength(0);
		state = state.update({ effects: toggleEditorReview.of(null) }).state;
		expect(state.field(field).masks.map((mask) => mask.answer)).toEqual(['Answer', 'Cloze', 'B', '【解析】\n![[image.png]]']);
		state = state.update({ effects: toggleEditorReviewMask.of(state.field(field).masks[0]!.id) }).state;
		expect(state.field(field).masks[0]?.revealed).toBe(true);
		state = state.update({ changes: { from: 0, insert: 'X' } }).state;
		expect(state.field(field).masks[0]?.revealed).toBe(true);
		state = state.update({ effects: toggleEditorReview.of(null) }).state;
		expect(state.field(field).masks).toHaveLength(0);
		expect(state.doc.toString()).toBe('X' + doc);
	});
});
