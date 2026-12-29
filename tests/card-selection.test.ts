// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { parseCards } from '../src/core/card-parser';
import { bindCardSelection } from '../src/ui/card-selection';

function picker(source: string) {
	const cards = parseCards(source);
	const checkbox = () => Object.assign(document.createElement('input'), { type: 'checkbox' });
	const toggle = checkbox();
	const boxes = cards.map(checkbox);
	document.body.replaceChildren(toggle, ...boxes);
	const count = vi.fn();
	const selection = bindCardSelection(cards, toggle, boxes, count);
	selection.update();
	return { cards, boxes, toggle, count, items: selection.items };
}

describe('card selection', () => {
	it('preselects a single new card and allows clearing it', () => {
		const { cards, items, toggle } = picker('{{c1::a}}');
		expect(toggle.checked).toBe(true);
		expect(items()).toEqual(cards);
		toggle.click();
		expect(items()).toEqual([]);
	});

	it('selects individual cards in source order and supports selecting and clearing all', () => {
		const { cards, boxes, toggle, count, items } = picker('{{c1::a}}\n---\n{{c1::b}}\n---\n{{c1::a}}');
		expect(items()).toEqual([]);
		boxes[2]!.click();
		expect(items()).toEqual([cards[2]]);
		boxes[0]!.click();
		expect(items()).toEqual([cards[0], cards[2]]);
		expect(toggle.indeterminate).toBe(true);
		toggle.click();
		expect(items()).toEqual(cards);
		expect(toggle.indeterminate).toBe(false);
		toggle.click();
		expect(items()).toEqual([]);
		expect(count.mock.calls).toEqual([[0], [1], [2], [3], [0]]);
	});
});
