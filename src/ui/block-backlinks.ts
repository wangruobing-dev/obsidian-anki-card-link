import { EditorView } from '@codemirror/view';
import { editorInfoField, Notice, SuggestModal, type App, type TFile } from 'obsidian';
import { blockIdAt, findBlockBacklinks, type BlockBacklink } from '../core/block-backlinks';
import type { getStrings } from '../strings';

type Labels = ReturnType<typeof getStrings>['backlinks'];

export function blockBacklinkClicks(open: (file: TFile, id: string) => void) {
	return EditorView.domEventHandlers({
		click(event, view) {
			if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
				!view.state.selection.main.empty || event.defaultPrevented) return false;
			const file = view.state.field(editorInfoField, false)?.file;
			const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
			if (!file || pos === null) return false;
			const line = view.state.doc.lineAt(pos);
			const id = blockIdAt(line.text, pos - line.from);
			if (!id) return false;
			// CodeMirror maps clicks in the blank margin to the end of the line.
			const end = line.from + line.text.trimEnd().length;
			const start = end - id.length - 1;
			const rect = view.coordsForChar(Math.min(pos, end - 1));
			const previous = pos > start ? view.coordsForChar(pos - 1) : null;
			if (![rect, previous].some(box => box && event.clientX >= box.left && event.clientX <= box.right
				&& event.clientY >= box.top && event.clientY <= box.bottom)) return false;
			open(file, id);
			return true;
		},
	});
}

export function showBlockBacklinks(app: App, file: TFile, id: string, labels: Labels): void {
	const metadata = app.metadataCache;
	const sources = new Set([file.path]);
	for (const [path, links] of Object.entries(metadata.resolvedLinks)) {
		if (links[file.path] && path.endsWith('.md')) sources.add(path);
	}
	const results = findBlockBacklinks(file.path, id, sources,
		path => metadata.getCache(path),
		(path, source) => metadata.getFirstLinkpathDest(path, source)?.path);
	if (!results.length) {
		new Notice(`${labels.empty} ^${id}`);
		return;
	}
	new BacklinkPicker(app, results, id, labels).open();
}

class BacklinkPicker extends SuggestModal<BlockBacklink> {
	constructor(app: App, private readonly results: BlockBacklink[], id: string, private readonly labels: Labels) {
		super(app);
		this.limit = results.length;
		this.setPlaceholder(`${labels.title} ^${id} (${results.length})`);
	}

	getSuggestions(query: string): BlockBacklink[] {
		const term = query.trim().toLowerCase();
		return this.results.filter(item => item.path.toLowerCase().includes(term));
	}

	renderSuggestion({ path, line, col }: BlockBacklink, el: HTMLElement): void {
		const split = path.lastIndexOf('/');
		el.createDiv({ text: `${path.slice(split + 1, -3)}  ·  ${line + 1}:${col + 1}` });
		if (split >= 0) el.createDiv({ cls: 'suggestion-note', text: path.slice(0, split) });
	}

	onChooseSuggestion({ path, line, col }: BlockBacklink): void {
		const file = this.app.vault.getFileByPath(path);
		if (!file) {
			new Notice(this.labels.failed);
			return;
		}
		const point = { line, ch: col };
		void this.app.workspace.getLeaf(false).openFile(file, {
			active: true, eState: { line, cursor: { from: point, to: point } },
		}).catch(() => new Notice(this.labels.failed));
	}
}
