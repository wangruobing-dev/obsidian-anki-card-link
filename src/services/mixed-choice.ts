import type { ParsedCard, ParsedChoiceCard } from '../core/card-parser';
import { getFencedLines } from '../core/markdown-fence';
import { stripClozeOutsideFences } from '../core/share-markdown';
import { AnkiCardLinkError } from '../types';

export interface SyncTarget {
	card: ParsedCard;
	label: string;
}

// A pre-upgrade button may belong to either model. Resolve it before creating anything.
export function choiceTargets(card: ParsedChoiceCard, legacyType?: 'choice' | 'cloze'): SyncTarget[] {
	const oldCloze = legacyType === 'cloze';
	const linked = oldCloze ? card : card.clozeLink;
	if (oldCloze && card.clozeLink) throw new AnkiCardLinkError('INVALID_CARD', 'Conflicting cloze links.');
	const lines = card.back.split('\n');
	stripClozeOutsideFences(lines, getFencedLines(lines));
	const choice = { ...card, back: lines.join('\n') };
	if (oldCloze) {
		delete choice.uid;
		delete choice.noteId;
		delete choice.linkLine;
	}
	const targets: SyncTarget[] = [{ card: choice, label: 'Anki-选择题' }];
	if (card.mixedContent !== undefined) {
		targets.push({
			label: 'Anki-填空题',
			card: {
				type: 'cloze', content: card.mixedContent, explicitRegion: false,
				startLine: card.startLine, contentStartLine: card.startLine,
				contentEndLine: card.contentEndLine, endLine: card.endLine,
				uid: linked?.uid, noteId: linked?.noteId,
				linkLine: oldCloze ? card.linkLine : card.clozeLink?.line,
			},
		});
	}
	return targets;
}
