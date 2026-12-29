import type { TFile } from 'obsidian';
import type { CardParseCandidate, ParsedCard } from '../core/card-parser';
import type { SyncReportEntry } from '../ui/sync-report-notice';

export interface FolderRow {
	file: TFile;
	path: string;
	relative: string;
	text: string;
	count: number;
	retry?: number[];
}

export interface FolderJob {
	stopped: () => boolean;
	complete: (source: ParsedCard, failed: boolean) => void;
	write: (updated: string) => Promise<void>;
}

export interface FolderResult {
	row: FolderRow;
	entries: SyncReportEntry[];
	error?: string;
	partial: boolean;
}

export function visibleRows(rows: FolderRow[], recursive: boolean, query: string, cardsOnly: boolean) {
	return rows.filter(row => (recursive || !row.relative.includes('/'))
		&& (!cardsOnly || row.count > 0) && row.relative.toLowerCase().includes(query.trim().toLowerCase()));
}

export function countTasks(row: FolderRow) {
	return row.retry?.length ?? row.count;
}

export async function runFolder(rows: FolderRow[], options: {
	read: (row: FolderRow) => Promise<string>;
	write: (row: FolderRow, updated: string) => Promise<void>;
	parse: (text: string) => CardParseCandidate[];
	sync: (row: FolderRow, cards: ParsedCard[], entries: SyncReportEntry[], job: FolderJob) => Promise<void>;
	stopped: () => boolean;
	progress: (path: string, done: number) => void;
	finish: (result: FolderResult) => void;
	message: (error: unknown) => string;
	changed: string;
}) {
	let done = 0;
	for (const row of rows) {
		if (options.stopped()) break;
		const start = done;
		const total = countTasks(row);
		const entries: SyncReportEntry[] = [];
		const failed: number[] = [];
		options.progress(row.path, done);
		try {
			if (await options.read(row) !== row.text) throw new Error(options.changed);
			const candidates = options.parse(row.text).filter(item => item.card || item.error);
			if (candidates.length !== row.count) throw new Error(options.changed);
			const indexes = new Map<ParsedCard, number>();
			const retry = row.retry && new Set(row.retry);
			candidates.forEach(({ card, error, startLine }, i) => {
				if (retry && !retry.has(i)) return;
				if (card) indexes.set(card, i);
				else {
					entries.push({ status: 'failed', card: '#' + (startLine + 1), reason: options.message(error) });
					failed.push(i);
					done++;
				}
			});
			if (indexes.size) await options.sync(row, [...indexes.keys()], entries, {
				stopped: options.stopped,
				complete: (card, failure) => {
					const index = indexes.get(card);
					if (failure && index !== undefined) failed.push(index);
					options.progress(row.path, ++done);
				},
				write: async updated => {
					await options.write(row, updated);
					row.text = updated;
				},
			});
			row.retry = failed;
			options.finish({ row, entries, partial: done - start < total });
		} catch (error) {
			// Never replay a possibly committed Anki write after a source conflict.
			row.retry = [];
			done = start + total;
			options.finish({ row, entries, partial: false, error: options.message(error) });
		}
		options.progress(row.path, done);
	}
}
