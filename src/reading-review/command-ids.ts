import type { Command } from 'obsidian';

// Only filter palette checks. Direct calls still use the original context checks.
export function withPaletteVisibility(command: Command, visible: () => boolean): Command {
	const { editorCallback, callback, checkCallback, ...metadata } = command;
	if (editorCallback) {
		return {
			...metadata,
			editorCheckCallback(checking, editor, context) {
				if (checking) return visible();
				editorCallback(editor, context);
				return true;
			},
		};
	}
	return {
		...metadata,
		checkCallback(checking) {
			if (checking && !visible()) return false;
			if (checkCallback) return checkCallback(checking);
			if (!checking) callback?.();
			return true;
		},
	};
}

export const READING_REVIEW_COMMAND_IDS = [
	'reveal-next-reading-cloze',
	'toggle-all-reading-clozes',
	'reveal-next-reading-back',
	'toggle-all-reading-backs',
] as const;

export const LOCALIZED_COMMAND_IDS = [
	'organize-quiz',
	'block-backlinks',
	'insert-link',
	'open-link',
	'sync-current-card',
	'sync-current-file',
	'delete-current-anki-note',
	'delete-anki-notes-in-file',
	'cloze-next-number',
	'cloze-current-number',
	'insert-cloze-region',
	'toggle-editor-review',
	'export-pdf',
	'export-word',
	'sync-current-note-to-feishu',
	'sync-multiple-notes-to-feishu',
	...READING_REVIEW_COMMAND_IDS,
] as const;
