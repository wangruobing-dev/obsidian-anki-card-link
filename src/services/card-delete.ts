import { parseCardLinkLine } from '../core/card-link';
import { parseCards, type ParsedCard } from '../core/card-parser';
import { buildCardSyntax } from '../core/card-syntax';
import { OPEN_OBSIDIAN_PROTOCOL_ACTION } from '../core/open-source-uri';
import type { AnkiCardLinkSettings } from '../types';
import type { AnkiConnectService, AnkiNoteInfo } from './anki-connect';

export interface DeleteSource {
	path: string;
	text: string;
	read(): Promise<string>;
	replace(original: string, updated: string): Promise<boolean>;
}

export interface DeleteTarget {
	source: DeleteSource;
	card: ParsedCard;
	noteId: number;
	uid: string;
	line: number;
}

export function collectDeleteTargets(source: DeleteSource, settings: AnkiCardLinkSettings, cursor?: number): DeleteTarget[] {
	const lines = source.text.split(/\r?\n/u);
	const targets: DeleteTarget[] = [];
	const cards = parseCards(source.text, buildCardSyntax(settings));
	for (const card of cards.flatMap((item): ParsedCard[] => {
		if (item.type !== 'choice' || !item.clozeLink) return [item];
		const { noteId, uid, line } = item.clozeLink;
		return [item, {
			type: 'cloze', content: item.mixedContent ?? item.back, explicitRegion: false,
			startLine: item.startLine, contentStartLine: item.startLine,
			contentEndLine: item.contentEndLine, endLine: item.endLine,
			noteId, uid, linkLine: line,
		}];
	})) {
		if (cursor !== undefined && (cursor < card.startLine || cursor > card.endLine)) continue;
		if (cursor !== undefined && card.type === 'cloze' && card.extractedChoices?.some(range => cursor >= range.startLine && cursor <= range.endLine)) continue;
		const { noteId, uid, linkLine } = card;
		if (!uid || !noteId || noteId < 1 || !Number.isSafeInteger(noteId) || linkLine === undefined) continue;
		const link = parseCardLinkLine(lines[linkLine] ?? '');
		if (link?.uid !== uid || link.noteId !== noteId) continue;
		targets.push({ source, card, noteId, uid, line: linkLine });
	}
	return targets;
}

function matchesSource(note: AnkiNoteInfo, target: DeleteTarget, settings: AnkiCardLinkSettings, vault: string): boolean {
	const { card, uid, source } = target;
	const [model, field] = card.type === 'basic'
		? [settings.basicModelName, settings.basicObsidianUriField]
		: card.type === 'cloze'
			? [settings.clozeModelName, settings.clozeObsidianUriField]
			: [settings.choiceModelName, settings.choiceObsidianUrlField];
	if (note.modelName !== model || !field) return false;
	const value = note.fields[field]?.value;
	if (!value) return false;
	try {
		const url = new URL(value.replaceAll('&amp;', '&'));
		const params = url.searchParams;
		return url.protocol === 'obsidian:' && url.hostname === OPEN_OBSIDIAN_PROTOCOL_ACTION
			&& params.get('uid') === uid && params.get('vault') === vault && params.get('filePath') === source.path;
	} catch {
		return false;
	}
}

export async function deleteLinkedNotes(
	targets: DeleteTarget[],
	anki: Pick<AnkiConnectService, 'notesInfo' | 'deleteNotes'>,
	settings: AnkiCardLinkSettings,
	vault: string,
) {
	const deleted: DeleteTarget[] = [];
	const cleaned: DeleteTarget[] = [];
	const errors: string[] = [];
	const groups = new Map<DeleteSource, DeleteTarget[]>();
	const ids = new Set<number>();
	const duplicates = new Set<number>();
	for (const target of targets) {
		if (ids.has(target.noteId)) duplicates.add(target.noteId);
		ids.add(target.noteId);
		const group = groups.get(target.source) ?? [];
		group.push(target);
		groups.set(target.source, group);
	}
	for (const [source, group] of groups) {
		try {
			const unique = group.filter((item) => !duplicates.has(item.noteId));
			if (!unique.length) continue;
			const notes = await anki.notesInfo(unique.map((item) => item.noteId));
			const verified = unique.filter((item) => {
				const note = notes.find((entry) => entry.noteId === item.noteId);
				return note && matchesSource(note, item, settings, vault);
			});
			if (!verified.length || await source.read() !== source.text) continue;
			const noteIds = verified.map((item) => item.noteId);
			await anki.deleteNotes(noteIds);
			// AnkiConnect returns an empty object at the position of a missing note.
			const after = await anki.notesInfo(noteIds);
			if (after.length !== verified.length) throw new Error('Incomplete notesInfo response');
			const removed = verified.filter((_, index) => {
				const entry = after[index];
				return entry && typeof entry === 'object' && !Array.isArray(entry) && Object.keys(entry).length === 0;
			});
			if (!removed.length) continue;
			deleted.push(...removed);
			const buttons = new Set(removed.map((item) => item.line));
			const updated = source.text.split('\n').filter((_, index) => !buttons.has(index)).join('\n');
			if (await source.replace(source.text, updated)) cleaned.push(...removed);
		} catch (error) {
			errors.push(source.path + ' · ' + (error instanceof Error ? error.message : String(error)));
		}
	}
	return { deleted, cleaned, errors };
}
