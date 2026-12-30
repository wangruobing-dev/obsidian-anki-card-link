// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { withSyncProgress } from '../src/ui/sync-progress';

const makeElement = (tag: string) => document.createElementNS('http://www.w3.org/1999/xhtml', tag);
vi.stubGlobal('createEl', makeElement);
vi.stubGlobal('createDiv', () => makeElement('div'));

vi.mock('obsidian', () => ({
	Notice: class {
		private root = createDiv();
		constructor(fragment: DocumentFragment, duration: number) {
			expect(duration).toBe(0);
			this.root.append(fragment);
			document.body.append(this.root);
		}
		hide() {
			this.root.remove();
		}
	},
}));

describe('sync progress', () => {
	it.each([1, 3])('shows live progress for %i selected cards and closes after writeback', async total => {
		const result = await withSyncProgress('Anki', async advance => {
			const meter = document.querySelector('progress');
			expect(meter?.max).toBe(total);
			expect(meter?.value).toBe(0);
			for (let i = 1; i <= total; i++) {
				advance();
				expect(meter?.value).toBe(i);
			}
			await Promise.resolve();
			expect(document.querySelector('.anki-card-link-sync-active')?.textContent).toContain('100%');
			return 'saved';
		}, total);
		expect(result).toBe('saved');
		expect(document.body.childElementCount).toBe(0);
	});

	it('shows activity without a guessed percentage and closes on failure', async () => {
		await expect(withSyncProgress('Feishu', async () => {
			expect(document.querySelector('.anki-card-link-sync-active')?.textContent).toBe('Feishu');
			expect(document.querySelector('progress')).toBeNull();
			throw new Error('offline');
		})).rejects.toThrow('offline');
		expect(document.body.childElementCount).toBe(0);
	});
});
