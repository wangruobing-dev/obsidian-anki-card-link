import { describe, expect, it, vi } from 'vitest';
import { parseCardCandidates } from '../src/core/card-parser';
import { runFolder, visibleRows, type FolderRow } from '../src/services/anki-folder';

import { TFile } from 'obsidian';

vi.mock('obsidian', () => ({ TFile: class {} }));

function row(relative: string): FolderRow {
	return { file: new TFile(), path: 'root/' + relative, relative, text: '{{c1::one}}\n---\n{{c1::two}}', count: 2 };
}

function options(): Parameters<typeof runFolder>[1] {
	return {
		read: item => Promise.resolve(item.text), write: vi.fn(), changed: 'changed',
		parse: parseCardCandidates, stopped: () => false, message: String,
		sync: async (_, cards, entries, job) => {
			for (const card of cards) job.complete(card, card.startLine === 2);
			await job.write('{{c1::one}}\n---\n{{c1::updated}}');
		},
		progress: vi.fn(), finish: vi.fn(),
	};
}

describe('Anki folder sync', () => {
	it('filters nested paths, empty files and search terms', () => {
		const rows = [row('A.md'), row('nested/B.md'), { ...row('empty.md'), count: 0 }];
		expect(visibleRows(rows, false, '', true)).toEqual([rows[0]]);
		expect(visibleRows(rows, true, ' b.MD ', true)).toEqual([rows[1]]);
		expect(visibleRows(rows, true, '', false)).toHaveLength(3);
	});

	it('tracks progress and retries only failed cards after writeback', async () => {
		const item = row('a.md');
		const opts = options();
		await runFolder([item], opts);
		expect(opts.progress).toHaveBeenCalledWith(item.path, 1);
		expect(opts.progress).toHaveBeenLastCalledWith(item.path, 2);
		expect(item.retry).toEqual([1]);
		expect(item.text).toContain('updated');
		const sync = vi.fn(opts.sync);
		await runFolder([item], { ...opts, sync });
		expect(sync.mock.calls[0]?.[1].map(card => card.startLine)).toEqual([2]);
	});

	it('skips a stale source and continues with the next file', async () => {
		const opts = options();
		const first = row('a.md');
		const second = row('b.md');
		await runFolder([first, second], { ...opts, read: item => Promise.resolve(item === first ? '' : item.text) });
		expect(opts.finish).toHaveBeenCalledWith(expect.objectContaining({ row: first, error: 'Error: changed' }));
		expect(opts.write).toHaveBeenCalledTimes(1);
		expect(opts.progress).toHaveBeenLastCalledWith(second.path, 4);
	});

	it('keeps partial writes and stops before opening another file', async () => {
		const opts = options();
		let stopped = false;
		await runFolder([row('a.md'), row('b.md')], {
			...opts, stopped: () => stopped,
			sync: async (_, cards, entries, job) => {
				if (cards[0]) job.complete(cards[0], false);
				stopped = true;
				await job.write('partial');
			},
		});
		expect(opts.finish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ partial: true }));
		expect(opts.write).toHaveBeenCalledTimes(1);
	});
});
