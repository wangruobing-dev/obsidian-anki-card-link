import { StateEffect, StateField, type EditorState } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { buildReadingReviewModel, type ReadingReviewMask } from './mask-model';
import type { CardSyntax } from '../core/card-syntax';

interface EditorMask extends ReadingReviewMask { from: number; to: number; revealed: boolean }
interface EditorReviewState { enabled: boolean; masks: EditorMask[] }
export const toggleEditorReview = StateEffect.define<null>();
export const clearEditorReview = StateEffect.define<null>();
export const toggleEditorReviewMask = StateEffect.define<string>();

function makeMasks(state: EditorState, syntax: CardSyntax, previous: readonly EditorMask[]): EditorMask[] {
	return buildReadingReviewModel(state.doc.toString(), syntax).masks.flatMap((mask) => {
		if (mask.startLine >= state.doc.lines || mask.endLine >= state.doc.lines) return [];
		const start = state.doc.line(mask.startLine + 1);
		const end = state.doc.line(mask.endLine + 1);
		const from = Math.min(start.to, start.from + mask.startColumn);
		const to = Math.min(end.to, end.from + mask.endColumn);
		if (from >= to) return [];
		const old = previous.find((item) => item.from === from && item.to === to && item.answer === mask.answer && item.kind === mask.kind);
		return [{ ...mask, from, to, revealed: old?.revealed ?? false }];
	});
}

export function createEditorReviewState(getSyntax: () => CardSyntax): StateField<EditorReviewState> {
	return StateField.define<EditorReviewState>({
		create: () => ({ enabled: false, masks: [] }),
		update(value, transaction) {
			let { enabled, masks } = value;
			if (transaction.docChanged && enabled) {
				const previous = masks.map((mask) => ({ ...mask, from: transaction.changes.mapPos(mask.from, 1), to: transaction.changes.mapPos(mask.to, -1) }));
				masks = makeMasks(transaction.state, getSyntax(), previous);
			}
			for (const effect of transaction.effects) {
				if (effect.is(clearEditorReview)) { enabled = false; masks = []; }
				if (effect.is(toggleEditorReview)) {
					enabled = !enabled;
					masks = enabled ? makeMasks(transaction.state, getSyntax(), []) : [];
				}
				if (effect.is(toggleEditorReviewMask)) masks = masks.map((mask) => mask.id === effect.value ? { ...mask, revealed: !mask.revealed } : mask);
			}
			return { enabled, masks };
		},
	});
}

type RenderAnswer = (mask: ReadingReviewMask, element: HTMLElement, view: EditorView) => void | (() => void);
class MaskWidget extends WidgetType {
	private cleanup?: () => void;
	constructor(readonly mask: EditorMask, readonly render: RenderAnswer) { super(); }
	override eq(other: MaskWidget): boolean {
		return this.mask.id === other.mask.id && this.mask.answer === other.mask.answer && this.mask.revealed === other.mask.revealed;
	}
	override toDOM(view: EditorView): HTMLElement {
		const el = document.createElement('span');
		el.className = `acl-review-mask acl-review-mask--${this.mask.display}${this.mask.revealed ? ' acl-review-mask--revealed' : ''}`;
		el.dataset.aclEditorMask = this.mask.id;
		el.setAttribute('role', 'button');
		el.setAttribute('tabindex', '0');
		el.setAttribute('aria-pressed', String(this.mask.revealed));
		const content = document.createElement('span');
		content.className = 'acl-review-mask__content';
		content.dataset.aclReviewRendering = 'true';
		el.append(content);
		if (this.mask.revealed) this.cleanup = this.render(this.mask, content, view) || undefined;
		else if (this.mask.hint !== undefined) {
			const hint = document.createElement('span');
			hint.className = 'acl-review-mask__hint';
			hint.textContent = this.mask.hint;
			el.append(hint);
		}
		return el;
	}
	override ignoreEvent(): boolean { return false; }
	override destroy(): void { this.cleanup?.(); }
}

export function createEditorReviewExtension(getSyntax: () => CardSyntax, render: RenderAnswer) {
	const state = createEditorReviewState(getSyntax);
	const decorations = StateField.define<DecorationSet>({
		create: () => Decoration.none,
		update(_value, transaction) {
			const ranges = transaction.state.field(state).masks.map((mask) => Decoration.replace({ widget: new MaskWidget(mask, render) }).range(mask.from, mask.to));
			return Decoration.set(ranges, true);
		},
		provide: (field) => EditorView.decorations.from(field),
	});
	const activate = (event: Event, view: EditorView): boolean => {
		if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return false;
		const target = event.target;
		if (!(target instanceof Element)) return false;
		const element = target.closest<HTMLElement>('[data-acl-editor-mask]');
		const id = element?.dataset.aclEditorMask;
		if (id === undefined) return false;
		event.preventDefault();
		const nested = target.closest<HTMLElement>('[data-acl-review-kind="cloze"]');
		if (nested && element?.contains(nested)) {
			nested.setAttribute('aria-pressed', String(nested.classList.toggle('acl-review-mask--revealed')));
		} else {
			view.dispatch({ effects: toggleEditorReviewMask.of(id) });
		}
		return true;
	};
	return [state, decorations, EditorView.domEventHandlers({ click: activate, keydown: activate })];
}
