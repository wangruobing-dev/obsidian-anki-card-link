import { AnkiFolderModal } from './ui/anki-folder-modal';
import type { FolderJob } from './services/anki-folder';
import { maskNestedClozes } from './reading-review/nested-cloze';
import { Component, MarkdownRenderer, MarkdownView, Notice, Platform, Plugin, TFile, TFolder, editorInfoField, getAllTags, type Editor, type MarkdownFileInfo } from 'obsidian';
import { generateCardUid } from './core/card-identity';
import { choiceTargets, type SyncTarget } from './services/mixed-choice';
import { buildCardLink, ensureCardLinks, parseCardLinkLine } from './core/card-link';
import {
	findCardAtLine,
	getCardTitle,
	parseCardCandidates,
	type ParsedCard,
} from './core/card-parser';
import {
	buildAnkiMediaFilename,
	encodeArrayBufferAsBase64,
	findObsidianImageEmbeds,
	isExternalImageReference,
	isUnresolvedNoteEmbed,
	splitEmbedSubpath,
} from './core/anki-media';
import { extractTransclusion } from './core/transclusion';
import {
	buildClozeReplacement,
	getClozeContentCursorOffset,
	getClozeNumber,
	insertClozeRegion as insertClozeRegionInMarkdown,
	type ClozeNumberMode,
} from './core/cloze-editor';
import { getClozeScopeAtOffset } from './core/cloze-region';
import { buildAnkiQuery } from './core/query-builder';
import {
	OPEN_OBSIDIAN_PROTOCOL_ACTION,
	parseOpenObsidianProtocolParams,
	type OpenObsidianSourceParams,
} from './core/open-source-uri';
import { OPEN_ANKI_PROTOCOL_ACTION, parseProtocolParams } from './core/uri-parser';
import { createPlatformRouter } from './platform/router';
import { exportMarkdownToWord } from './platform/export-word';
import { AnkiConnectService } from './services/anki-connect';
import { collectDeleteTargets, deleteLinkedNotes, type DeleteSource, type DeleteTarget } from './services/card-delete';
import { CardPickerModal } from './ui/card-picker-modal';
import { CardLocationIndex } from './services/card-location-index';
import { createFileSyncClient, fileSyncGroups } from './services/file-sync-client';
import { CardSyncService, type CardSyncResult } from './services/card-sync';
import { createInternalLinkResolver } from './services/internal-link-resolver';
import { AppObsidianSourceHost } from './services/obsidian-source-host';
import { ObsidianSourceLocator } from './services/obsidian-source-locator';
import { migratePluginData, type PersistedPluginDataV4 } from './services/plugin-data-store';
import { FeishuApiService } from './services/feishu-api';
import { FeishuSyncIndex } from './services/feishu-sync-index';
import { AppFeishuSyncHost, FeishuSyncService } from './services/feishu-sync';
import { FeishuBatchSyncTask, type FeishuBatchProgress } from './services/feishu-batch-sync';
import { YoudaoApiService } from './services/youdao-api';
import { YoudaoSyncIndex } from './services/youdao-sync-index';
import { AppYoudaoSyncHost, YoudaoSyncService } from './services/youdao-sync';
import { DEFAULT_SETTINGS } from './settings';
import { getLocalizedErrorMessage, getStrings, getSyncReportStrings } from './strings';
import {
	AnkiCardLinkError,
	type AnkiCardLinkSettings,
	type Language,
	type SearchType,
} from './types';
import { InsertLinkModal, OpenLinkModal } from './ui/insert-link-modal';
import { AnkiCardLinkSettingTab } from './ui/settings-tab';
import { buildCardSyntax } from './core/card-syntax';
import { ensureObsidianProperty, ensureObsidianTag } from './core/note-tag';
import { ReadingReviewControllerRegistry, type ReadingReviewController } from './reading-review/controller';
import { prepareReadingReview, processReadingReviewSection } from './reading-review/markdown-processor';
import type { ReadingReviewMaskKind } from './reading-review/mask-model';
import { LOCALIZED_COMMAND_IDS } from './reading-review/command-ids';
import { withSyncProgress } from './ui/sync-progress';
import { showSyncReport, type SyncReportEntry } from './ui/sync-report-notice';
import { showFeishuLinkNotice } from './ui/feishu-link-notice';
import { FeishuFilePickerModal } from './ui/feishu-file-picker-modal';
import { FeishuBatchProgressModal } from './ui/feishu-batch-progress-modal';
import { FeishuBatchProgressToast } from './ui/feishu-batch-progress-toast';
import { YoudaoLoginModal } from './ui/youdao-login-modal';
import { normalizeYoudaoCredentialInput } from './services/youdao-auth';
import { EditorView } from '@codemirror/view';
import { clearEditorReview, createEditorReviewExtension, toggleEditorReview } from './reading-review/editor-mask';

export default class AnkiCardLinkPlugin extends Plugin {
	settings: AnkiCardLinkSettings = DEFAULT_SETTINGS;
	private cardLocations = new CardLocationIndex();
	private feishuSyncIndex = new FeishuSyncIndex();
	private feishuApi?: FeishuApiService;
	private youdaoSyncIndex = new YoudaoSyncIndex();
	private youdaoApi?: YoudaoApiService;
	private folderModal?: AnkiFolderModal;
	private feishuBatchTask?: FeishuBatchSyncTask<TFile>;
	private feishuBatchProgressModal?: FeishuBatchProgressModal;
	private feishuBatchProgressToast?: FeishuBatchProgressToast;
	private localizedCommandsRegistered = false;
	private layoutReady = false;
	private pendingOpenSource?: OpenObsidianSourceParams;
	private openingSource = false;
	private reviewIdle?: number;
	private reviewDelay?: number;
	private readonly readingReviewControllers = new ReadingReviewControllerRegistry(this.app);

	override async onload(): Promise<void> {
		try {
			await this.loadPluginData();
		} catch (error) {
			this.handleError(error);
			throw error;
		}

		this.registerObsidianProtocolHandler(OPEN_ANKI_PROTOCOL_ACTION, (params) => {
			try {
				const input = parseProtocolParams(params);
				void this.openSearch(input.type, input.value);
			} catch (error) {
				this.handleError(error);
			}
		});
		this.registerObsidianProtocolHandler(OPEN_OBSIDIAN_PROTOCOL_ACTION, (params) => {
			try {
				// 桌面端会用 vault 参数选择仓库，但不会将其转发给插件。
				// 此时当前仓库已经是 URI 所请求的仓库，可作为安全回退值。
				this.pendingOpenSource = parseOpenObsidianProtocolParams(params, this.app.vault.getName());
				void this.flushPendingOpenSource();
			} catch (error) {
				this.handleError(error);
			}
		});
		this.app.workspace.onLayoutReady(() => {
			this.layoutReady = true;
			this.scheduleReadingReview();
			void this.flushPendingOpenSource();
		});

		this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
			const newPath = file.path.replaceAll('\\', '/');
			const cardChanged = this.cardLocations.renamePath(oldPath, newPath) > 0;
			const feishuChanged = this.feishuSyncIndex.renamePathPrefix(oldPath, newPath) > 0;
			const youdaoChanged = this.youdaoSyncIndex.renamePathPrefix(oldPath, newPath) > 0;
			if (cardChanged || feishuChanged || youdaoChanged) {
				void this.savePluginData();
			}
		}));
		this.registerEvent(this.app.vault.on('delete', (file) => {
			const cardChanged = this.cardLocations.removePath(file.path) > 0;
			const feishuChanged = this.feishuSyncIndex.removePath(file.path) > 0;
			const youdaoChanged = this.youdaoSyncIndex.removePath(file.path) > 0;
			if (cardChanged || feishuChanged || youdaoChanged) {
				void this.savePluginData();
			}
		}));
		this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
			if (file instanceof TFolder && Platform.isDesktopApp) {
				menu.addItem(item => item.setIcon('files').setTitle(this.settings.language === 'zh-CN'
					? '同步多个文件到 Anki' : 'Sync multiple files to Anki')
					.onClick(() => this.openAnkiFolder(file)));
				return;
			}
			if (!(file instanceof TFile) || file.extension !== 'md') return;
			const strings = getStrings(this.settings.language);
			if (Platform.isDesktopApp) {
				menu.addItem((item) => item.setTitle(strings.commands.deleteFiles).setIcon('trash-2')
					.onClick(() => void this.chooseAnkiNotes([file])));
			}
			menu.addItem((item) => item
				.setTitle(strings.commands.syncCurrentNoteToFeishu)
				.setIcon('upload')
				.onClick(() => void this.syncCurrentFeishuFile(file)));
			menu.addItem((item) => item
				.setTitle(strings.commands.syncCurrentNoteToYoudao)
				.setIcon('upload-cloud')
				.onClick(() => void this.syncCurrentYoudaoFile(file)));
			menu.addItem((item) => item
				.setTitle(strings.commands.syncMultipleNotesToFeishu)
				.setIcon('files')
				.onClick(() => this.openFeishuBatchSync()));
		}));

		this.registerEvent(this.app.workspace.on('files-menu', (menu, files) => {
			const markdown = files.filter((file): file is TFile => file instanceof TFile && file.extension === 'md');
			if (!Platform.isDesktopApp || !markdown.length) return;
			menu.addItem((item) => item.setTitle(getStrings(this.settings.language).commands.deleteFiles).setIcon('trash-2')
				.onClick(() => void this.chooseAnkiNotes(markdown)));
		}));

		this.registerEditorExtension(createEditorReviewExtension(
			() => buildCardSyntax(this.settings),
			(mask, element, view) => {
				if (mask.renderAsCode) {
					element.textContent = mask.answer;
					return;
				}
				const path = view.state.field(editorInfoField, false)?.file?.path ?? '';
				const component = new Component();
				component.load();
				if (mask.mixedGroup) element.hidden = true;
				void MarkdownRenderer.render(this.app, mask.answer, element, path, component).then(() => {
					maskNestedClozes(element, mask, getStrings(this.settings.language).labels.revealReadingCloze);
					element.hidden = false;
				}).catch((error: unknown) => this.handleError(error));
				return () => component.unload();
			},
		));
		this.registerEvent(this.app.vault.on('modify', (file) => {
			if (file === this.app.workspace.getActiveFile()) this.scheduleReadingReview(true);
		}));
		this.registerEvent(this.app.workspace.on('file-open', () => {
			this.scheduleReadingReview();
			const view = this.app.workspace.getActiveViewOfType(MarkdownView);
			const element = view?.containerEl.querySelector<HTMLElement>('.cm-editor');
			const editorView = element === null || element === undefined ? null : EditorView.findFromDOM(element);
			if (editorView !== null) editorView.dispatch({ effects: clearEditorReview.of(null) });
		}));
		this.registerLocalizedCommands();
		this.registerMarkdownPostProcessor((el, ctx) => processReadingReviewSection(this, this.readingReviewControllers, el, ctx).catch((error) => {
			this.handleError(error);
		}));
		this.addSettingTab(new AnkiCardLinkSettingTab(this.app, this));
		this.debug('Plugin loaded.');
	}

	private registerLocalizedCommands(): void {
		const strings = getStrings(this.settings.language);
		if (this.localizedCommandsRegistered) {
			for (const id of LOCALIZED_COMMAND_IDS) {
				this.removeCommand(id);
			}
		}
		this.addCommand({ id: 'insert-link', name: strings.commands.insertLink, editorCallback: (editor: Editor) => new InsertLinkModal(this.app, this, editor).open() });
		this.addCommand({ id: 'open-link', name: strings.commands.openLink, callback: () => new OpenLinkModal(this.app, this).open() });
		this.addCommand({
			id: 'delete-current-anki-note',
			name: strings.commands.deleteCurrent,
			editorCallback: (editor, context) => void this.chooseAnkiNotes([], { editor, context, cursor: editor.getCursor().line }),
		});
		this.addCommand({
			id: 'delete-anki-notes-in-file',
			name: strings.commands.deleteFile,
			editorCallback: (editor, context) => void this.chooseAnkiNotes([], { editor, context }),
		});
		this.addCommand({ id: 'sync-current-card', name: strings.commands.syncCurrentCard, editorCallback: (editor, context) => void this.syncCurrentCard(editor, context) });
		this.addCommand({ id: 'sync-current-file', name: strings.commands.syncCurrentFile, editorCallback: (editor, context) => this.syncCurrentFile(editor, context) });
		this.addCommand({
			id: 'sync-current-note-to-feishu',
			name: strings.commands.syncCurrentNoteToFeishu,
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(MarkdownView);
				const available = view?.file !== null && view?.file !== undefined && view.file.extension === 'md';
				if (!checking && available && view !== null && view !== undefined && view.file !== null) {
					void this.syncCurrentNoteToFeishu(view);
				}
				return available;
			},
		});
		this.addCommand({
			id: 'sync-current-note-to-youdao',
			name: strings.commands.syncCurrentNoteToYoudao,
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(MarkdownView);
				const available = view?.file !== null && view?.file !== undefined && view.file.extension === 'md';
				if (!checking && available && view !== null && view !== undefined && view.file !== null) {
					void this.syncCurrentNoteToYoudao(view);
				}
				return available;
			},
		});
		this.addCommand({
			id: 'sync-multiple-notes-to-feishu',
			name: strings.commands.syncMultipleNotesToFeishu,
			callback: () => this.openFeishuBatchSync(),
		});
		this.addCommand({ id: 'cloze-next-number', name: strings.commands.clozeNextNumber, editorCallback: (editor) => this.insertCloze(editor, 'next') });
		this.addCommand({ id: 'cloze-current-number', name: strings.commands.clozeCurrentNumber, editorCallback: (editor) => this.insertCloze(editor, 'current') });
		this.addCommand({ id: 'insert-cloze-region', name: strings.commands.insertClozeRegion, editorCallback: (editor) => this.insertClozeRegion(editor) });
		this.addCommand({
			id: 'toggle-editor-review',
			name: strings.commands.toggleEditorReview,
			editorCallback: (_editor, context) => {
				if (!(context instanceof MarkdownView)) return;
				const element = context.containerEl.querySelector<HTMLElement>('.cm-editor');
				const view = element === null ? null : EditorView.findFromDOM(element);
				if (view === null) return;
				view.dispatch({ effects: toggleEditorReview.of(null) });
			},
		});
		this.addCommand({
			id: 'export-pdf',
			name: strings.commands.exportPdf,
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(MarkdownView);
				const available = view?.file !== null && view?.file !== undefined;
				if (!checking && available) {
					this.exportCurrentNoteAsPdf();
				}
				return available;
			},
		});
		this.addCommand({
			id: 'export-word',
			name: strings.commands.exportWord,
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(MarkdownView);
				const available = view?.file !== null && view?.file !== undefined;
				if (!checking && available) {
					void this.exportCurrentNoteAsWord();
				}
				return available;
			},
		});
		this.addReadingReviewCommand('reveal-next-reading-cloze', strings.commands.revealNextReadingCloze, 'cloze', false);
		this.addReadingReviewCommand('toggle-all-reading-clozes', strings.commands.toggleAllReadingClozes, 'cloze', true);
		this.addReadingReviewCommand('reveal-next-reading-back', strings.commands.revealNextReadingBack, 'back', false);
		this.addReadingReviewCommand('toggle-all-reading-backs', strings.commands.toggleAllReadingBacks, 'back', true);
		this.localizedCommandsRegistered = true;
	}

	async openSearch(type: SearchType, value: string): Promise<boolean> {
		let query: string | undefined;
		try {
			query = buildAnkiQuery(type, value);
			await createPlatformRouter(this.createAnkiConnect()).open(query);
			return true;
		} catch (error) {
			this.handleError(error);
			if (query !== undefined && this.settings.copyQueryOnFailure) {
				await this.copyQuery(query);
			}
			return false;
		}
	}

	async updateSettings(changes: Partial<AnkiCardLinkSettings>): Promise<void> {
		const updatedSettings: Partial<AnkiCardLinkSettings> = { ...changes };
		const refreshReadingReview = changes.readingReviewEnabled !== undefined
			|| changes.readingReviewEdgeTapEnabled !== undefined;
		if (changes.youdaoYnNotePc !== undefined) {
			const credentials = normalizeYoudaoCredentialInput(changes.youdaoYnNotePc);
			updatedSettings.youdaoYnNotePc = credentials.ynotePc;
			updatedSettings.youdaoSessionCookies = credentials.sessionCookies;
			updatedSettings.youdaoSessionUpdatedAt = 0;
		}
		this.settings = { ...this.settings, ...updatedSettings };
		if (changes.feishuAppId !== undefined || changes.feishuAppSecret !== undefined) {
			this.feishuApi = undefined;
		}
		if (changes.youdaoApiKey !== undefined || changes.youdaoYnNotePc !== undefined) {
			this.youdaoApi = undefined;
		}
		if (changes.feishuRootFolderUrl !== undefined) {
			this.feishuSyncIndex.invalidateFolderPrefix('');
		}
		await this.savePluginData();
		if (refreshReadingReview) {
			this.rerenderReadingViews();
		}
	}

	private cancelReadingPreparation(): void {
		window.clearTimeout(this.reviewDelay);
		this.reviewDelay = undefined;
		if (this.reviewIdle !== undefined) window.cancelIdleCallback(this.reviewIdle);
		this.reviewIdle = undefined;
	}

	private scheduleReadingReview(afterEdit = false): void {
		this.cancelReadingPreparation();
		if (!this.settings.readingReviewEnabled || typeof window.requestIdleCallback !== 'function') return;
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const file = view?.file;
		if (!view || !file || view.getMode() === 'preview') return;
		if (afterEdit) {
			this.reviewDelay = window.setTimeout(() => this.scheduleReadingReview(), 1200);
			return;
		}
		const id = window.requestIdleCallback(() => {
			const isCurrent = () => this.reviewIdle === id && this.app.workspace.getActiveFile() === file
				&& view.file === file && view.getMode() !== 'preview';
			void prepareReadingReview(this, file, isCurrent).catch((error: unknown) => {
				this.debug('Reading review preparation skipped.', error);
			});
		});
		this.reviewIdle = id;
	}

	override onunload(): void {
		this.folderModal?.dispose();
		this.cancelReadingPreparation();
		this.readingReviewControllers.clear();
		this.feishuBatchProgressToast?.dispose();
		this.feishuBatchProgressToast = undefined;
	}

	resolveReadingReviewRoot(el: HTMLElement): HTMLElement | undefined {
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (leaf.view instanceof MarkdownView
				&& leaf.view.previewMode.containerEl.contains(el)) {
				return leaf.view.previewMode.containerEl;
			}
		}
		return el.closest<HTMLElement>(
			'.markdown-preview-view, .markdown-reading-view, .workspace-leaf-content, .view-content',
		) ?? el.parentElement ?? undefined;
	}

	async updateLanguage(language: Language): Promise<void> {
		const oldStrings = getStrings(this.settings.language);
		const changes: Partial<AnkiCardLinkSettings> = { language };
		if (this.settings.defaultLinkText === oldStrings.defaultLinkText) {
			changes.defaultLinkText = getStrings(language).defaultLinkText;
		}
		await this.updateSettings(changes);
		this.registerLocalizedCommands();
	}

	async testFeishuConnection(): Promise<void> {
		await new FeishuSyncService({
			host: new AppFeishuSyncHost(this.app),
			settings: this.settings,
			index: this.feishuSyncIndex,
			api: this.getFeishuApi(),
		}).testConnection();
	}

	async testYoudaoConnection(): Promise<void> {
		await new YoudaoSyncService({
			host: new AppYoudaoSyncHost(this.app),
			settings: this.settings,
			index: this.youdaoSyncIndex,
			api: this.getYoudaoApi(),
		}).testConnection();
	}

	openYoudaoLogin(onConnected?: () => void): void {
		const strings = getStrings(this.settings.language);
		if (!Platform.isDesktopApp) {
			this.showNotice(strings.notices.youdaoLoginDesktopOnly);
			return;
		}
		new YoudaoLoginModal(this.app, this.settings.language, async (cookieHeader) => {
			await this.updateSettings({ youdaoYnNotePc: cookieHeader });
			onConnected?.();
		}).open();
	}

	async disconnectYoudao(): Promise<void> {
		await this.updateSettings({ youdaoYnNotePc: '' });
	}

	showNotice(message: string): void {
		new Notice(message);
	}

	handleError(error: unknown): void {
		if (error instanceof AnkiCardLinkError) {
			this.showNotice(getLocalizedErrorMessage(error, this.settings.language));
			this.debug(`${error.code}: ${error.message}`, error.cause);
			return;
		}
		const message = error instanceof Error ? error.message : String(error);
		this.showNotice(getStrings(this.settings.language).notices.unexpectedError(message));
		this.debug('Unexpected error.', error);
	}

	async testSyncConfiguration(): Promise<void> {
		try {
			this.requireDesktopSync();
			const result = await new CardSyncService(this.createAnkiConnect(), this.settings).testConfiguration();
			const strings = getStrings(this.settings.language);
			this.showNotice(result.choiceWarning === undefined
				? strings.notices.syncConfigurationOk
				: strings.notices.syncConfigurationChoiceWarning(getLocalizedErrorMessage(result.choiceWarning, this.settings.language)));
		} catch (error) {
			this.handleError(error);
		}
	}

	private async chooseAnkiNotes(files: TFile[], active?: { editor: Editor; context: MarkdownFileInfo; cursor?: number }): Promise<void> {
		try {
			this.requireDesktopSync();
			const targets: DeleteTarget[] = [];
			const vault = this.app.vault;
			for (const file of active ? [this.requireMarkdownFile(active.context)] : files) {
				const path = file.path;
				const read = async () => {
					if (file.path !== path || (active && active.context.file !== file)) return '';
					return active ? active.editor.getValue() : vault.read(file);
				};
				const source: DeleteSource = {
					path, text: await read(), read,
					replace: async (original, updated) => {
						if (file.path !== path) return false;
						if (active) {
							if (active.context.file !== file || active.editor.getValue() !== original) return false;
							active.editor.setValue(updated);
							return true;
						}
						let applied = false;
						await vault.process(file, (current) => {
							applied = current === original;
							return applied ? updated : current;
						});
						return applied;
					},
				};
				targets.push(...collectDeleteTargets(source, this.settings, active?.cursor));
			}
			if (!targets.length) {
				new Notice(getStrings(this.settings.language).deletion.empty);
				return;
			}
			new CardPickerModal(this.app, this.settings.language, 'delete', targets, (selected) => void this.deleteAnkiNotes(selected)).open();
		} catch (error) {
			this.handleError(error);
		}
	}

	private async deleteAnkiNotes(targets: DeleteTarget[]): Promise<void> {
		try {
			const labels = getStrings(this.settings.language).deletion;
			const { deleted, cleaned, errors } = await deleteLinkedNotes(targets, this.createAnkiConnect(), this.settings, this.app.vault.getName());
			const skipped = targets.length - deleted.length;
			const lines = [labels.report(deleted.length, skipped, deleted.length - cleaned.length)];
			if (skipped) lines.push(labels.check);
			for (const item of targets) {
				if (!cleaned.includes(item)) lines.push(item.source.path + ' · ID ' + item.noteId);
			}
			new Notice([...lines.slice(0, 7), ...errors.slice(0, 2)].join('\n'), 10000);
			for (const item of cleaned) this.cardLocations.remove(item.uid, item.source.path);
			if (cleaned.length) await this.savePluginData();
		} catch (error) {
			this.handleError(error);
		}
	}

	private async syncCurrentCard(editor: Editor, context: MarkdownFileInfo): Promise<void> {
		let card: ParsedCard | undefined;
		try {
			this.requireDesktopSync();
			const file = this.requireMarkdownFile(context);
			const source = editor.getValue();
			const syntax = buildCardSyntax(this.settings);
			const cursor = editor.getCursor();
			card = findCardAtLine(source, cursor.line, syntax);
			if (card === undefined) {
				const invalid = parseCardCandidates(source, syntax).find((candidate) => candidate.error !== undefined && cursor.line >= candidate.startLine && cursor.line <= candidate.endLine);
				throw invalid?.error ?? new AnkiCardLinkError('CURRENT_CARD_NOT_FOUND', 'The cursor is not inside a supported card.');
			}
			await this.syncEditorCards(editor, source, file.path, [card], []);
		} catch (error) {
			if (card === undefined) {
				this.handleError(error);
				return;
			}
			this.showSynchronizationReport([{ status: 'failed', card: describeCard(card), reason: this.getSynchronizationErrorMessage(error) }]);
		}
	}

	private syncCurrentFile(editor: Editor, context: MarkdownFileInfo): void {
		try {
			this.requireDesktopSync();
			const file = this.requireMarkdownFile(context);
			const original = editor.getValue();
			const candidates = parseCardCandidates(original, buildCardSyntax(this.settings));
			const cards = candidates.flatMap((candidate) => candidate.card === undefined ? [] : [candidate.card]);
			const parseFailures = candidates.filter((candidate) => candidate.error !== undefined);
			if (cards.length === 0 && parseFailures.length === 0) {
				throw new AnkiCardLinkError('NO_SYNCABLE_CARDS', 'No supported cards were found in the current file.');
			}
			const entries: SyncReportEntry[] = parseFailures.map((candidate) => ({
				status: 'failed',
				card: `Line ${candidate.startLine + 1}`,
				reason: this.getSynchronizationErrorMessage(candidate.error),
			}));
			if (!cards.length) {
				this.showSynchronizationReport(entries);
				return;
			}
			const path = file.path;
			const targets = cards.map((card) => ({ card, path }));
			new CardPickerModal(this.app, this.settings.language, 'sync', targets, (selected) => {
				if (context.file?.path !== path || editor.getValue() !== original) {
					new Notice(getStrings(this.settings.language).syncPicker.changed);
					return;
				}
				void this.syncEditorCards(editor, original, path, selected.map(({ card }) => card), entries)
					.catch((error: unknown) => this.handleError(error));
			}).open();
		} catch (error) {
			this.handleError(error);
		}
	}

	private async syncTargets(card: ParsedCard, lines: string[]): Promise<SyncTarget[]> {
		if (card.type !== 'choice' || (!card.mixedContent && !card.clozeLink)) {
			return [{ card, label: this.settings.defaultLinkText }];
		}
		if (card.noteId === undefined || (card.linkLine !== undefined && parseCardLinkLine(lines[card.linkLine] ?? '')?.label === 'Anki-选择题')) {
			return choiceTargets(card);
		}
		const [note] = await this.createAnkiConnect().notesInfo([card.noteId]);
		if (note?.modelName === this.settings.clozeModelName) return choiceTargets(card, 'cloze');
		if (note?.modelName === this.settings.choiceModelName) return choiceTargets(card, 'choice');
		throw new AnkiCardLinkError('INVALID_CARD', 'Cannot identify the existing Anki note type.');
	}

	private openAnkiFolder(folder: TFolder): void {
		if (this.folderModal?.running) {
			this.folderModal.restore();
			return;
		}
		this.folderModal?.dispose();
		const syntax = buildCardSyntax(this.settings);
		this.folderModal = new AnkiFolderModal(this.app, folder, this.settings.language,
			text => parseCardCandidates(text, syntax),
			(row, cards, entries, job) => this.syncCards(job, row.text, row.path, cards, entries),
			error => this.getSynchronizationErrorMessage(error));
		this.folderModal.open();
	}

	private async syncEditorCards(editor: Editor, original: string, path: string, cards: ParsedCard[], entries: SyncReportEntry[]): Promise<void> {
		const label = this.settings.language === 'zh-CN' ? '正在同步到 Anki…' : 'Syncing to Anki…';
		await withSyncProgress(label, advance => this.syncCards(editor, original, path, cards, entries, advance), cards.length);
		this.showSynchronizationReport(entries);
	}

	private async syncCards(destination: Editor | FolderJob, original: string, path: string, cards: ParsedCard[], entries: SyncReportEntry[], advance?: () => void): Promise<void> {
		const job = 'complete' in destination ? destination : undefined;
		const complete = job?.complete ?? advance;
		const lines = original.split(/\r?\n/u);
		const writes: Array<{ source: ParsedCard; links: Array<{ uid: string; noteId: number; label: string }> }> = [];
		const anki = this.createAnkiConnect();
		const service = new CardSyncService(createFileSyncClient(anki), this.settings);
		for (const group of fileSyncGroups(cards, job ? 8 : 1000)) {
			if (job?.stopped()) break;
			await Promise.all(group.map(async (source) => {
				let targets: SyncTarget[];
				let failed = false;
				try {
					targets = await this.syncTargets(source, lines);
				} catch (error) {
					entries.push({ status: 'failed', card: describeCard(source), reason: this.getSynchronizationErrorMessage(error) });
					complete?.(source, true);
					return;
				}
				const links: Array<{ uid: string; noteId: number; label: string }> = [];
				let changed = false;
				for (const { card, label } of targets) {
					const uid = card.uid ?? generateCardUid();
					let noteId = card.noteId;
					const name = (targets.length > 1 ? label + ' · ' : '') + describeCard(card);
					try {
						const result = await this.syncCard(card, uid, path, anki, service);
						if (result.status === 'skipped') {
							entries.push({ status: 'skipped', card: name, reason: result.reason });
						} else {
							noteId = result.noteId;
							changed = true;
							entries.push({ status: result.status, card: name, noteId });
						}
					} catch (error) {
						failed = true;
						entries.push({ status: 'failed', card: name, reason: this.getSynchronizationErrorMessage(error) });
					}
					if (noteId !== undefined) links.push({ uid, noteId, label });
				}
				if (source.type === 'choice' && source.clozeLink && !source.mixedContent) {
					const { uid, noteId } = source.clozeLink;
					if (uid) links.push({ uid, noteId, label: 'Anki-填空题' });
					entries.push({ status: 'skipped', card: describeCard(source), reason: 'NO_CLOZES' });
				}
				if (changed) writes.push({ source, links });
				complete?.(source, failed);
			}));
		}
		if (writes.length) {
			const updates = writes.sort((a, b) => a.source.startLine - b.source.startLine).flatMap(({ source, links }) => {
				const [first, ...rest] = links;
				return first ? [{ card: source, ...first,
					additionalLinks: rest.map(({ uid, noteId, label }) => buildCardLink(noteId, uid, label)),
				}] : [];
			});
			let updated = ensureCardLinks(original, updates, this.settings.defaultLinkText);
			if ('getValue' in destination && destination.getValue() !== original) {
				throw new AnkiCardLinkError('CARD_LINK_WRITE_FAILED', 'Source changed during sync: ' + writes.flatMap(({ links }) => links.map((link) => link.noteId)).join(', '));
			}
			updated = ensureObsidianTag(updated, 'anki-card-link');
			if (updated !== original) {
				if ('getValue' in destination) destination.setValue(updated);
				else await destination.write(updated);
			}
			for (const { links } of writes) for (const link of links) this.cardLocations.set(link.uid, path);
			await this.savePluginData();
		}
	}

	private showSynchronizationReport(entries: SyncReportEntry[]): void {
		showSyncReport(entries, getSyncReportStrings(this.settings.language));
	}

	private getSynchronizationErrorMessage(error: unknown): string {
		if (error instanceof AnkiCardLinkError) {
			return getLocalizedErrorMessage(error, this.settings.language);
		}
		return error instanceof Error ? error.message : String(error);
	}

	private async syncCard(
		card: ParsedCard, uid: string, filePath: string,
		anki = this.createAnkiConnect(), service = new CardSyncService(anki, this.settings),
	): Promise<CardSyncResult> {
		const { imageMedia, embedMarkdown } = await this.uploadCardImages(card, filePath, anki);
		const vaultName = this.app.vault.getName();
		return service.sync({
			card,
			uid,
			noteIdHint: card.noteId,
			title: getCardTitle(filePath),
			vaultName,
			filePath,
			imageMedia,
			embedMarkdown,
			resolveInternalLink: createInternalLinkResolver({
				vaultName,
				sourcePath: filePath,
				resolvePath: (target, sourcePath) => {
					const destination = this.app.metadataCache.getFirstLinkpathDest(target, sourcePath);
					return destination instanceof TFile ? destination.path : undefined;
				},
				cardPathOf: (cardUid) => this.cardLocations.get(cardUid)?.path,
			}),
		});
	}

	private async uploadCardImages(card: ParsedCard, filePath: string, anki: AnkiConnectService): Promise<{ imageMedia: Map<string, string>; embedMarkdown: Map<string, string> }> {
		const contents = card.type === 'cloze'
			? [card.content]
			: card.type === 'choice'
				? [card.front, card.back, ...card.options]
				: [card.front, card.back];
		const embeds = findObsidianImageEmbeds(contents.filter((content): content is string => content !== undefined).join('\n'));
		const imageMedia = new Map<string, string>();
		const embedMarkdown = new Map<string, string>();
		const seen = new Set<string>();
		for (const embed of embeds) {
			if (seen.has(embed.reference) || isExternalImageReference(embed.reference)) continue;
			seen.add(embed.reference);
			const { target, subpath } = splitEmbedSubpath(embed.reference);
			const file = this.app.metadataCache.getFirstLinkpathDest(target, filePath);
			if (!(file instanceof TFile)) {
				if (isUnresolvedNoteEmbed(embed)) continue;
				throw new AnkiCardLinkError('IMAGE_NOT_FOUND', `Image attachment was not found: ${embed.reference}.`);
			}
			if (isSupportedImageExtension(file.extension)) {
				const filename = buildAnkiMediaFilename(file.path, file.extension);
				await anki.storeMediaFile(filename, encodeArrayBufferAsBase64(await this.app.vault.readBinary(file)));
				imageMedia.set(embed.reference, filename);
				continue;
			}
			// 笔记/块/标题嵌入不是图片：按 Obsidian 语义内联原文，避免误报图片缺失。
			if (embed.style === 'wiki' && file.extension === 'md') {
				const transcluded = extractTransclusion(await this.app.vault.cachedRead(file), subpath);
				if (transcluded !== undefined) embedMarkdown.set(embed.reference, transcluded);
				continue;
			}
			throw new AnkiCardLinkError('UNSUPPORTED_IMAGE', `Unsupported image format: ${file.extension}.`);
		}
		return { imageMedia, embedMarkdown };
	}

	private async flushPendingOpenSource(): Promise<void> {
		if (!this.layoutReady || this.openingSource) {
			return;
		}
		this.openingSource = true;
		try {
			while (this.pendingOpenSource !== undefined) {
				const request = this.pendingOpenSource;
				this.pendingOpenSource = undefined;
				try {
					const locator = new ObsidianSourceLocator(
						new AppObsidianSourceHost(this.app),
						this.cardLocations,
						buildCardSyntax(this.settings),
					);
					const result = await locator.open(request);
					if (!result.positioned) {
						this.showNotice(getStrings(this.settings.language).notices.sourceOpenedWithoutPosition);
					}
				} catch (error) {
					this.handleError(error);
				}
			}
		} finally {
			this.openingSource = false;
		}
	}

	private insertCloze(editor: Editor, mode: ClozeNumberMode): void {
		const cursor = editor.getCursor();
		const source = editor.getValue();
		const scope = getClozeScopeAtOffset(source, editor.posToOffset(cursor));
		const fallback = this.getCurrentParagraph(editor, cursor.line);
		const number = getClozeNumber(scope?.text ?? fallback, mode, scope?.beforeCursor ?? fallback);
		const selection = editor.getSelection();
		editor.replaceSelection(buildClozeReplacement(selection, number));
		if (selection.length === 0) {
			editor.setCursor({ line: cursor.line, ch: cursor.ch + getClozeContentCursorOffset(number) });
		}
	}

	private insertClozeRegion(editor: Editor): void {
		const source = editor.getValue();
		const start = editor.posToOffset(editor.getCursor('from'));
		const end = editor.posToOffset(editor.getCursor('to'));
		const result = insertClozeRegionInMarkdown(source, start, end);
		if (!result.ok) {
			const notices = getStrings(this.settings.language).notices;
			this.showNotice(result.reason === 'inside-region' ? notices.clozeRegionInside : notices.clozeRegionOverlap);
			return;
		}
		editor.setValue(result.markdown);
		editor.setSelection(editor.offsetToPos(result.selectionStart), editor.offsetToPos(result.selectionEnd));
	}

	private exportCurrentNoteAsPdf(): void {
		try {
			const commands = (this.app as unknown as { commands?: unknown }).commands;
			if (!isObsidianCommandExecutor(commands)) {
				this.showNotice(getStrings(this.settings.language).notices.exportPdfUnavailable);
				return;
			}
			const executed = commands.executeCommandById('workspace:export-pdf');
			if (executed === false) {
				this.showNotice(getStrings(this.settings.language).notices.exportPdfUnavailable);
			}
		} catch (error) {
			this.handleError(error);
		}
	}

	private async exportCurrentNoteAsWord(): Promise<void> {
		try {
			const view = this.app.workspace.getActiveViewOfType(MarkdownView);
			const file = view?.file;
			if (view === null || file === null || file === undefined) {
				return;
			}
			const pluginDirectory = this.manifest.dir;
			if (pluginDirectory === undefined) {
				throw new Error('Could not resolve the Anki Card Link plugin directory.');
			}
			const result = await exportMarkdownToWord(this.app, {
				markdown: view.getViewData(),
				sourcePath: file.path,
				documentTitle: file.basename,
				pluginDirectory,
			});
			if (result.saved) {
				this.showNotice(getStrings(this.settings.language).notices.wordExportSaved(result.filePath));
			}
		} catch (error) {
			this.handleError(error);
		}
	}

	private async syncCurrentNoteToFeishu(view: MarkdownView): Promise<void> {
		if (view.file === null) {
			return;
		}
		await this.syncCurrentFeishuFile(view.file);
	}

	private async syncCurrentNoteToYoudao(view: MarkdownView): Promise<void> {
		if (view.file === null) {
			return;
		}
		await this.syncCurrentYoudaoFile(view.file);
	}

	private async syncCurrentFeishuFile(file: TFile): Promise<void> {
		try {
			const strings = getStrings(this.settings.language);
			const result = await withSyncProgress(strings.notices.feishuSyncing, () => this.syncFeishuFile(file));
			if (result.shareWarning !== undefined) {
				this.showNotice(strings.notices.feishuShareWarning(result.shareWarning));
			}
			let copied = false;
			try {
				await navigator.clipboard.writeText(result.shareUrl);
				copied = true;
			} catch (error) {
				this.debug('Feishu link clipboard failed.', error);
			}
			showFeishuLinkNotice(result.status, result.shareUrl, copied, strings.notices.feishuLinkNotice);
		} catch (error) {
			this.handleError(error);
		}
	}

	private async syncCurrentYoudaoFile(file: TFile): Promise<void> {
		try {
			const strings = getStrings(this.settings.language);
			const result = await withSyncProgress(strings.notices.youdaoSyncing, () => this.syncYoudaoFile(file));
			let copied = false;
			try {
				await navigator.clipboard.writeText(result.shareUrl);
				copied = true;
			} catch (error) {
				this.debug('Youdao link clipboard failed.', error);
			}
			this.showNotice(copied
				? strings.notices.youdaoSyncResult(result.status)
				: strings.notices.youdaoClipboardFailed);
		} catch (error) {
			this.handleError(error);
		}
	}

	private openFeishuBatchSync(): void {
		if (this.feishuBatchTask !== undefined) {
			this.openFeishuBatchProgress(this.feishuBatchTask.getProgress());
			return;
		}
		new FeishuFilePickerModal(this.app, this.settings.language, (files) => this.startFeishuBatchSync(files)).open();
	}

	private startFeishuBatchSync(files: TFile[]): void {
		if (this.feishuBatchTask !== undefined) {
			this.openFeishuBatchProgress(this.feishuBatchTask.getProgress());
			return;
		}
		const task = new FeishuBatchSyncTask({
			files,
			pathOf: (file) => file.path,
			syncFile: (file) => this.syncFeishuFile(file),
			onProgress: (progress) => this.updateFeishuBatchProgress(progress),
		});
		this.feishuBatchTask = task;
		this.openFeishuBatchProgress(task.getProgress());
		void task.run().then((progress) => this.finishFeishuBatchSync(task, progress));
	}

	private openFeishuBatchProgress(progress: FeishuBatchProgress): void {
		this.feishuBatchProgressToast?.dispose();
		this.feishuBatchProgressModal ??= new FeishuBatchProgressModal(
			this.app,
			this.settings.language,
			() => this.feishuBatchTask?.requestCancel(),
			() => this.showHiddenFeishuBatchProgress(),
		);
		this.feishuBatchProgressModal.update(progress);
		this.feishuBatchProgressModal.open();
	}

	private updateFeishuBatchProgress(progress: FeishuBatchProgress): void {
		this.feishuBatchProgressModal?.update(progress);
		if (this.feishuBatchTask !== undefined && this.feishuBatchProgressModal?.isVisible() !== true) {
			this.showFeishuBatchProgressToast(progress);
		}
	}

	private showHiddenFeishuBatchProgress(): void {
		const progress = this.feishuBatchTask?.getProgress();
		if (progress !== undefined) {
			this.showFeishuBatchProgressToast(progress);
		}
	}

	private showFeishuBatchProgressToast(progress: FeishuBatchProgress): void {
		this.feishuBatchProgressToast ??= new FeishuBatchProgressToast(() => {
			const latest = this.feishuBatchTask?.getProgress();
			if (latest !== undefined) {
				this.openFeishuBatchProgress(latest);
			}
		});
		this.feishuBatchProgressToast.update(progress, this.settings.language);
	}

	private finishFeishuBatchSync(task: FeishuBatchSyncTask<TFile>, progress: FeishuBatchProgress): void {
		if (this.feishuBatchTask !== task) return;
		this.feishuBatchTask = undefined;
		this.feishuBatchProgressToast?.dispose();
		this.feishuBatchProgressModal?.update(progress);
		if (this.feishuBatchProgressModal?.isVisible() !== true) {
			this.openFeishuBatchProgress(progress);
		}
	}

	private async syncFeishuFile(file: TFile) {
		const source = await this.app.vault.read(file);
		const result = await new FeishuSyncService({
			host: new AppFeishuSyncHost(this.app),
			settings: this.settings,
			index: this.feishuSyncIndex,
			api: this.getFeishuApi(),
		}).syncNote(file.path, source);
		await this.savePluginData();
		try {
			await this.app.vault.process(file, (current) => ensureObsidianProperty(current, 'feishu', result.shareUrl));
		} catch (error) {
			throw new AnkiCardLinkError(
				'FEISHU_PROPERTY_WRITE_FAILED',
				'Feishu sync succeeded, but the feishu note property could not be written.',
				{ cause: error },
			);
		}
		return result;
	}

	private async syncYoudaoFile(file: TFile) {
		const source = await this.app.vault.read(file);
		const result = await new YoudaoSyncService({
			host: new AppYoudaoSyncHost(this.app),
			settings: this.settings,
			index: this.youdaoSyncIndex,
			api: this.getYoudaoApi(),
		}).syncNote(file.path, source);
		await this.savePluginData();
		try {
			await this.app.vault.process(file, (current) => ensureObsidianProperty(current, 'youdao', result.shareUrl));
		} catch (error) {
			this.showNotice(getStrings(this.settings.language).notices.youdaoPropertyWriteFailed);
			this.debug('Youdao property write failed.', error);
		}
		return result;
	}

	private addReadingReviewCommand(
		id: string,
		name: string,
		kind: ReadingReviewMaskKind,
		toggleAll: boolean,
	): void {
		this.addCommand({
			id,
			name,
			checkCallback: (checking) => {
				const controller = this.getActiveReadingReviewController();
				if (controller === undefined) {
					return false;
				}
				if (!checking) {
					if (toggleAll) {
						controller.toggleAll(kind);
					} else {
						controller.revealNext(kind);
					}
				}
				return true;
			},
		});
	}

	private getActiveReadingReviewController(): ReadingReviewController | undefined {
		if (!this.settings.readingReviewEnabled) {
			return undefined;
		}
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (view === null || view.getMode() !== 'preview' || view.file === null) {
			return undefined;
		}
		const tags = getAllTags(this.app.metadataCache.getFileCache(view.file) ?? {});
		if (!tags?.some((tag) => tag.replace(/^#/u, '').toLowerCase() === 'anki-card-link')) {
			return undefined;
		}
		return this.readingReviewControllers.getForContainer(view.previewMode.containerEl);
	}

	private rerenderReadingViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (leaf.view instanceof MarkdownView && leaf.view.getMode() === 'preview') {
				leaf.view.previewMode.rerender(true);
			}
		}
	}

	private getCurrentParagraph(editor: Editor, line: number): string {
		let first = line;
		let last = line;
		while (first > 0 && editor.getLine(first - 1).trim().length > 0) first -= 1;
		while (last < editor.lastLine() && editor.getLine(last + 1).trim().length > 0) last += 1;
		const lines: string[] = [];
		for (let index = first; index <= last; index += 1) lines.push(editor.getLine(index));
		return lines.join('\n');
	}

	private createAnkiConnect(): AnkiConnectService {
		return new AnkiConnectService({ url: this.settings.ankiConnectUrl });
	}

	private requireDesktopSync(): void {
		if (!Platform.isDesktopApp) {
			throw new AnkiCardLinkError('MOBILE_SYNC_UNSUPPORTED', 'Synchronization is currently available only on desktop. Anki links are still available.');
		}
	}

	private requireMarkdownFile(context: MarkdownFileInfo): TFile {
		if (context.file === null || context.file.extension !== 'md') {
			throw new AnkiCardLinkError('CURRENT_CARD_NOT_FOUND', 'The current editor does not contain a Markdown file.');
		}
		return context.file;
	}

	private async loadPluginData(): Promise<void> {
		try {
			const data = migratePluginData(await this.loadData());
			this.settings = data.settings;
			this.cardLocations = new CardLocationIndex(data.cardLocations);
			this.feishuSyncIndex = new FeishuSyncIndex(data.feishuSync);
			this.youdaoSyncIndex = new YoudaoSyncIndex(data.youdaoSync);
		} catch (error) {
			throw new AnkiCardLinkError('PLUGIN_DATA_MIGRATION_FAILED', 'Plugin data could not be migrated to version 4.', { cause: error });
		}
	}

	private async savePluginData(): Promise<void> {
		const data: PersistedPluginDataV4 = {
			version: 4,
			settings: this.settings,
			cardLocations: this.cardLocations.toJSON(),
			feishuSync: this.feishuSyncIndex.toJSON(),
			youdaoSync: this.youdaoSyncIndex.toJSON(),
		};
		await this.saveData(data);
	}

	private getFeishuApi(): FeishuApiService {
		this.feishuApi ??= new FeishuApiService({ appId: this.settings.feishuAppId, appSecret: this.settings.feishuAppSecret });
		return this.feishuApi;
	}

	private getYoudaoApi(): YoudaoApiService {
		this.youdaoApi ??= new YoudaoApiService({
			settings: this.settings,
			onSessionChanged: () => {
				void this.savePluginData();
			},
		});
		return this.youdaoApi;
	}

	private async copyQuery(query: string): Promise<void> {
		const strings = getStrings(this.settings.language);
		try {
			await navigator.clipboard.writeText(query);
			this.showNotice(strings.notices.queryCopied);
		} catch (error) {
			this.showNotice(strings.notices.clipboardFailed);
			this.debug('Clipboard fallback failed.', error);
		}
	}

	private debug(message: string, detail?: unknown): void {
		if (this.settings.debugLogging) {
			if (detail === undefined) console.debug(`[Anki Card Link] ${message}`);
			else console.debug(`[Anki Card Link] ${message}`, detail);
		}
	}
}

interface ObsidianCommandExecutor {
	executeCommandById(commandId: string): unknown;
}

function isObsidianCommandExecutor(value: unknown): value is ObsidianCommandExecutor {
	return typeof value === 'object'
		&& value !== null
		&& 'executeCommandById' in value
		&& typeof value.executeCommandById === 'function';
}

function isSupportedImageExtension(extension: string): boolean {
	return new Set(['apng', 'avif', 'bmp', 'gif', 'jpeg', 'jpg', 'png', 'svg', 'webp']).has(extension.toLowerCase());
}

function describeCard(card: ParsedCard): string {
	const content = card.type === 'cloze' ? card.content : card.front;
	const preview = content.replaceAll(/\s+/gu, ' ').trim().slice(0, 60);
	return `Line ${card.startLine + 1}${preview.length === 0 ? '' : ` · ${preview}`}`;
}
