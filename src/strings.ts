import type { AnkiCardLinkError, Language, SearchType } from './types';

const ENGLISH_STRINGS = {
	syncPicker: {
		confirm: (count: number) => `Sync (${count})`,
		changed: 'The file changed. Open the card picker again.',
	},
	deletion: {
		title: 'Delete linked Anki notes?',
		warning: 'This deletes the selected notes and all their cards from Anki. Only their links are removed from Markdown. Syncing again creates new notes.',
		all: 'Select all',
		empty: 'No supported cards with Anki IDs and UIDs found in this selection.',
		confirm: (count: number) => `Delete (${count})`,
		report: (done: number, skipped: number, remaining: number) => `Anki notes deleted: ${done}. Skipped or unconfirmed: ${skipped}. Links still to remove: ${remaining}.`,
		check: 'Check the source file, Anki note type, UID and source path before retrying.',
	},
	commands: {
		deleteCurrent: 'Delete the Anki note for the current card',
		deleteFile: 'Select Anki notes to delete in the current file',
		deleteFiles: 'Delete linked Anki notes…',
		insertLink: 'Insert link',
		openLink: 'Open link',
		syncCurrentCard: 'Sync current card to Anki',
		syncCurrentFile: 'Select cards in current file to sync to Anki',
		clozeNextNumber: 'Cloze selection with next number',
		clozeCurrentNumber: 'Cloze selection with current number',
		insertClozeRegion: 'Cloze: Insert note region',
		exportPdf: 'Export current note to PDF (show answers)',
		exportWord: 'Export current note to Word (.docx)',
		syncCurrentNoteToFeishu: 'Sync current note to Feishu',
		syncCurrentNoteToYoudao: 'Sync current note to Youdao Cloud Note',
		syncMultipleNotesToFeishu: 'Sync multiple notes to Feishu',
		revealNextReadingCloze: 'Reading review: Reveal next cloze',
		toggleEditorReview: 'Editor review: Toggle answer masks',
		toggleAllReadingClozes: 'Reading review: Toggle all clozes',
		revealNextReadingBack: 'Reading review: Reveal next back',
		toggleAllReadingBacks: 'Reading review: Toggle all backs',
	},
	titles: {
		insertLink: 'Insert Anki link',
		openLink: 'Open Anki search',
		feishuFilePicker: 'Select notes to sync',
		feishuBatchProgress: 'Syncing to Feishu',
		feishuBatchCompleted: 'Feishu sync completed',
		feishuBatchCancelled: 'Feishu sync cancelled',
		feishuBatchFailures: 'Failed notes',
	},
	labels: {
		searchType: 'Search type',
		value: 'Search value',
		linkText: 'Link text',
		insert: 'Insert',
		open: 'Open',
		openAnkiCard: 'Open corresponding Anki card',
		cancel: 'Cancel',
		close: 'Close',
		allNotes: 'All notes',
		selectedNotes: (count: number) => `${count} notes selected`,
		startSync: 'Start sync',
		hide: 'Hide',
		cancelSync: 'Cancel sync',
		viewFailures: 'View failed items',
		hideFailures: 'Hide failed items',
		feishuBatchProcessed: (completed: number, total: number) => `${completed} / ${total} processed`,
		feishuBatchBackgroundProgress: (completed: number, total: number) => `Syncing to Feishu ${completed} / ${total} · Click to view`,
		valuePlaceholder: 'Enter an ID or Anki query',
		revealReadingCloze: 'Reveal this cloze answer',
		revealReadingBack: 'Reveal this card back',
	},
	searchTypes: {
		nid: 'Note ID',
		cid: 'Card ID',
		text: 'Note content',
		query: 'Custom query',
	} satisfies Record<SearchType, string>,
	settings: {
		language: 'Language',
		languageDesc: 'Choose the language used by the plugin interface.',
		connection: 'Connection',
		ankiConnectAddress: 'AnkiConnect address',
		ankiConnectAddressDesc: (url: string) => `Used only by the desktop app. The default is ${url}.`,
		testDesktopConnection: 'Test desktop connection',
		testDesktopConnectionDesc: 'Checks whether Anki and AnkiConnect can be reached.',
		testConnection: 'Test connection',
		synchronization: 'Synchronization',
		defaultDeckName: 'Default deck name',
		defaultDeckNameDesc: 'Used for new cards when folder-based deck naming is off. Anki creates the deck when needed.',
		vaultDeckName: 'Vault deck name',
		vaultDeckNameDesc: 'Leave blank to use the current vault folder name, or enter a custom name (surrounding spaces are ignored). Applies when folder-based deck naming is on. Example: Obsidian::Life::General knowledge. Root-level notes go directly into this deck. Existing cards move on their next sync.',
		singleLineSeparators: 'Single-line front/back separators',
		singleLineSeparatorsDesc: 'Enter one separator per line. The defaults are :: and ：：. Spaces around them are optional.',
		multiLineSeparators: 'Multi-line front/back separators',
		multiLineSeparatorsDesc: 'Enter one separator per line. A separator must occupy its own line. The defaults are ? and ？.',
		useCurrentFolderAsDeck: 'Use current folder path as deck name',
		useCurrentFolderAsDeckDesc: 'Uses the vault deck name followed by the note\'s folder path with :: hierarchy. Existing cards move to the matching deck on their next sync, even if their content is unchanged.',
		basicModelName: 'Basic note type',
		basicModelNameDesc: 'The existing Anki note type used for front and back cards.',
		basicConfiguration: 'Basic cards',
		basicTitleField: 'Title field',
		basicFrontField: 'Front field',
		basicBackField: 'Back field',
		basicHintField: 'Hint field',
		basicObsidianUriField: 'Obsidian URI field',
		clozeModelName: 'Cloze note type',
		clozeModelNameDesc: 'Enhanced Cloze must be installed and prepared by you.',
		clozeConfiguration: 'Cloze cards',
		clozeContentField: 'Cloze Content field',
		clozeTitleField: 'Cloze title field',
		clozeTitleFieldDesc: 'Stores the nearest Markdown heading, or the filename when there is no heading.',
		clozeObsidianUriField: 'Cloze Obsidian URI field',
		clozeObsidianUriFieldDesc: 'Stores an Anki Card Link URI that opens the original Obsidian card.',
		choiceConfiguration: 'Multiple-choice cards',
		choiceModelName: 'Multiple-choice note type',
		choiceModelNameDesc: 'The existing note type used for choice cards. The plugin never creates or changes it.',
		choiceCardIdField: 'Card ID field',
		choiceTitleField: 'Choice title field',
		choiceFrontField: 'Choice front field',
		choiceBackField: 'Choice back field',
		choiceObsidianUrlField: 'Choice Obsidian URL field',
		choiceOptionField: (id: string) => `Option ${id} field`,
		choiceCorrectAnswerField: 'Correct answer field',
		testSyncConfiguration: 'Test synchronization configuration',
		testSyncConfigurationDesc: 'Checks AnkiConnect, note types, and configured fields without changing Anki data.',
		defaultLinkText: 'Default link text',
		defaultLinkTextDesc: 'Used for inserted search links and synchronized card buttons.',
		defaultSearchType: 'Default search type',
		debugLogging: 'Debug logging',
		debugLoggingDesc: 'Writes diagnostic messages to the developer console. No telemetry is collected.',
		copyQueryOnFailure: 'Copy query when opening fails',
		copyQueryOnFailureDesc: 'Copies the generated Anki search query to the clipboard as a fallback.',
		readingReview: 'Reading review',
		readingReviewEnabled: 'Hide answers in reading mode',
		readingReviewEnabledDesc: 'Only tagged anki-card-link notes are processed. Hides Basic backs, Cloze answers, choice answers, and explanations.',
		readingReviewEdgeTapEnabled: 'Enable left/right edge gestures',
		readingReviewEdgeTapEnabledDesc: 'On mobile, tap the left reading edge for the next cloze or the right edge for the next back.',
		feishuSync: 'Feishu Sync',
		feishuAppId: 'Feishu App ID',
		feishuAppIdDesc: 'The custom app ID from the Feishu developer console.',
		feishuAppSecret: 'Feishu App Secret',
		feishuAppSecretDesc: 'Stored in this plugin data. Do not share data.json.',
		feishuRootFolderUrl: 'Feishu root folder URL',
		feishuRootFolderUrlDesc: 'Paste an HTTPS URL such as https://tenant.feishu.cn/drive/folder/{token}.',
		feishuShareMode: 'Link sharing',
		feishuShareTenant: 'Anyone in the organization with the link can view',
		feishuShareAnyone: 'Anyone with the link can view',
		feishuShareAnyoneWarning: 'Anyone who obtains this link may view the document.',
		testFeishuConnection: 'Test Feishu connection',
		youdaoSync: 'Youdao Cloud Note',
		youdaoApiKey: 'API Key',
		youdaoApiKeyDesc: 'Used for Youdao note synchronization requests. Stored in this plugin data.',
		youdaoAccount: 'Youdao account',
		youdaoAccountConnected: 'A Youdao account is connected on this device.',
		youdaoAccountDisconnected: 'Connect your account in the official Youdao login window.',
		youdaoConnect: 'Connect',
		youdaoReconnect: 'Reconnect',
		youdaoDisconnect: 'Disconnect Youdao account',
		youdaoLoginTitle: 'Connect Youdao account',
		youdaoLoginDesc: 'Sign in through the official Youdao page, then select Complete connection.',
		youdaoLoginComplete: 'Complete connection',
		cancel: 'Cancel',
		youdaoLoginDesktopOnly: 'In-plugin Youdao login is available on desktop only.',
		youdaoManualCredentials: 'Manual connection fallback',
		youdaoYnNotePc: 'Youdao browser Cookie or YNOTE-PC',
		youdaoYnNotePcDesc: 'Paste the complete Cookie header copied from Youdao web, or a YNOTE-PC value. Stored in this plugin data.',
		testYoudaoConnection: 'Test Youdao connection',
	},
	defaultLinkText: 'Open corresponding Anki card',
	notices: {
		linkInserted: 'Anki link inserted.',
		queryCopied: 'The Anki search query was copied to the clipboard.',
		clipboardFailed: 'The search failed, and the query could not be copied to the clipboard.',
		connectionOk: 'Connected to AnkiConnect.',
		syncConfigurationOk: 'Synchronization configuration is valid.',
		syncConfigurationChoiceWarning: (message: string) => `Basic and Cloze configuration is valid. Multiple-choice cards are optional and are not ready: ${message}`,
		cardCreated: 'Created an Anki note for the current card.',
		cardUpdated: 'Updated the Anki note for the current card.',
		clozeRegionInside: 'The current position is already inside a Cloze note region.',
		clozeRegionOverlap: 'The selection overlaps an existing Cloze note region.',
		exportPdfUnavailable: 'Obsidian PDF export is unavailable in this version.',
		wordExportSaved: (filePath?: string) => filePath === undefined
			? 'Word export completed.'
			: `Word document saved to: ${filePath}`,
		sourceOpenedWithoutPosition: 'The file was opened, but the current view could not position the card precisely.',
		syncSummary: (summary: { created: number; updated: number; skipped: number; failed: number }) =>
			`Created ${summary.created}, updated ${summary.updated}, skipped ${summary.skipped}, failed ${summary.failed}.`,
		syncReport: {
			title: 'Anki synchronization report',
			created: 'Created',
			updated: 'Updated',
			skipped: 'Skipped',
			failed: 'Failed',
			noteId: (noteId: number) => `Anki note ${noteId}`,
			skipReason: (reason: 'NOTE_NOT_FOUND' | 'MODEL_MISMATCH' | 'URI_UID_MISMATCH' | 'NO_CHANGES' | 'NO_CLOZES') => reason === 'NO_CLOZES' ? 'No clozes left. The existing cloze note was kept unchanged.' : reason === 'NOTE_NOT_FOUND'
				? 'The linked Anki note does not exist.'
				: reason === 'MODEL_MISMATCH'
					? 'The linked Anki note has a different note type.'
					: reason === 'URI_UID_MISMATCH'
						? 'The linked Anki note does not have the same UID.'
						: 'The synchronized fields have not changed.',
		},
		unexpectedError: (message: string) => `An unexpected error occurred: ${message}`,
		feishuConnectionOk: 'Connected to Feishu and accessed the configured folder.',
		feishuSyncing: 'Syncing the current note to Feishu...',
		feishuUnchanged: 'Content has not changed; no update is needed.',
		feishuBatchCompleted: (summary: { total: number; created: number; updated: number; unchanged: number; failed: number }) =>
			`Feishu sync completed: ${summary.total} total, ${summary.created} created, ${summary.updated} updated, ${summary.unchanged} unchanged, ${summary.failed} failed.`,
		feishuBatchCancelled: (summary: { total: number; completed: number; created: number; updated: number; unchanged: number; failed: number }) =>
			`Feishu sync cancelled: ${summary.completed}/${summary.total} processed, ${summary.created} created, ${summary.updated} updated, ${summary.unchanged} unchanged, ${summary.failed} failed.`,
		feishuPropertyWriteFailed: 'Feishu was synchronized, but the feishu note property could not be written.',
		feishuLinkNotice: {
			title: (status: 'created' | 'updated' | 'unchanged', copied: boolean) =>
				status === 'unchanged'
					? `${'Content has not changed; no update is needed.'}${copied ? ' Share link copied.' : ' Share link is ready.'}`
					: `Feishu document ${status}.${copied ? ' Share link copied.' : ' Share link is ready.'}`,
			copy: 'Copy link',
			copied: 'Copied',
			copyFailed: 'Copy failed. Select the link manually or try the button again.',
		},
		feishuShareWarning: (message: string) => `Feishu document synchronized, but sharing may be restricted: ${message}`,
		youdaoConnectionOk: 'Connected to Youdao Cloud Note.',
		youdaoSyncing: 'Syncing the current note to Youdao Cloud Note...',
		youdaoSyncResult: (status: 'created' | 'updated' | 'unchanged') =>
			status === 'unchanged'
				? 'Content has not changed; share link copied.'
				: 'Synced to Youdao Cloud Note; share link copied.',
		youdaoClipboardFailed: 'Youdao sync succeeded, but the share link could not be copied.',
		youdaoPropertyWriteFailed: 'Youdao sync succeeded, but the youdao note property could not be written.',
		youdaoLoginConnected: 'Connected to your Youdao account.',
		youdaoLoginCookieMissing: 'Youdao login completed, but the required browser credential was unavailable. Use the manual connection fallback.',
		youdaoLoginFailed: 'Could not save the Youdao login. Try again.',
		youdaoLoginDesktopOnly: 'In-plugin Youdao login is available on desktop only.',
	},
} as const;

const CHINESE_STRINGS = {
	syncPicker: {
		confirm: (count: number) => `同步 (${count})`,
		changed: '文件已变化，请重新选择要同步的卡片。',
	},
	deletion: {
		title: '确认删除关联的 Anki 笔记？',
		warning: '选中的 Anki 笔记及其生成的全部卡片都会被删除。Obsidian 保留原文，只移除对应按钮。再次同步会创建新笔记。',
		all: '全选',
		empty: '所选范围内没有同时含 Anki 笔记 ID 和 UID 的有效卡片。',
		confirm: (count: number) => `删除（${count}）`,
		report: (done: number, skipped: number, remaining: number) => `已删除 ${done} 条 Anki 笔记，跳过或未确认 ${skipped} 条，待手动清理按钮 ${remaining} 个。`,
		check: '请核对原文、Anki 笔记类型、UID 和来源路径后再试。',
	},
	commands: {
		deleteCurrent: '删除当前卡片对应的 Anki 笔记',
		deleteFile: '多选删除当前文件中的 Anki 笔记',
		deleteFiles: '删除关联的 Anki 笔记…',
		insertLink: '插入链接',
		openLink: '打开链接',
		syncCurrentCard: '同步当前卡片到 Anki',
		syncCurrentFile: '多选同步当前文件中的卡片到 Anki',
		clozeNextNumber: '挖空：使用新编号',
		clozeCurrentNumber: '挖空：沿用当前编号',
		insertClozeRegion: 'Cloze：插入笔记区域',
		exportPdf: '导出当前文档为 PDF（显示挖空答案）',
		exportWord: '导出当前文档为 Word（.docx）',
		syncCurrentNoteToFeishu: '同步当前笔记到飞书',
		syncCurrentNoteToYoudao: '同步当前笔记到有道云',
		syncMultipleNotesToFeishu: '同步多个笔记到飞书',
		revealNextReadingCloze: '阅读复习：揭示下一个填空',
		toggleEditorReview: '编辑复习：开启或关闭答案遮罩',
		toggleAllReadingClozes: '阅读复习：显示或隐藏全部填空',
		revealNextReadingBack: '阅读复习：揭示下一个背面',
		toggleAllReadingBacks: '阅读复习：显示或隐藏全部背面',
	},
	titles: {
		insertLink: '插入 Anki 链接',
		openLink: '打开 Anki 搜索',
		feishuFilePicker: '选择要同步的笔记',
		feishuBatchProgress: '正在同步到飞书',
		feishuBatchCompleted: '飞书同步完成',
		feishuBatchCancelled: '飞书同步已取消',
		feishuBatchFailures: '失败项',
	},
	labels: {
		searchType: '搜索类型',
		value: '搜索内容',
		linkText: '链接文字',
		insert: '插入',
		open: '打开',
		openAnkiCard: '打开对应 Anki 卡片',
		cancel: '取消',
		close: '关闭',
		allNotes: '全部笔记',
		selectedNotes: (count: number) => `已选择 ${count} 个笔记`,
		startSync: '开始同步',
		hide: '隐藏',
		cancelSync: '取消同步',
		viewFailures: '查看失败项',
		hideFailures: '隐藏失败项',
		feishuBatchProcessed: (completed: number, total: number) => `已处理 ${completed} / ${total}`,
		feishuBatchBackgroundProgress: (completed: number, total: number) => `正在同步到飞书 ${completed} / ${total} · 点击查看`,
		valuePlaceholder: '输入 ID 或 Anki 查询语句',
		revealReadingCloze: '揭示当前填空答案',
		revealReadingBack: '揭示当前卡片背面',
	},
	searchTypes: {
		nid: '笔记 ID',
		cid: '卡片 ID',
		text: '笔记内容',
		query: '自定义查询',
	} satisfies Record<SearchType, string>,
	settings: {
		language: '界面语言',
		languageDesc: '选择插件界面使用的语言。',
		connection: '连接设置',
		ankiConnectAddress: 'AnkiConnect 地址',
		ankiConnectAddressDesc: (url: string) => `仅桌面端使用，默认地址为 ${url}。`,
		testDesktopConnection: '测试桌面端连接',
		testDesktopConnectionDesc: '检查是否能够连接 Anki 和 AnkiConnect。',
		testConnection: '测试连接',
		synchronization: '同步设置',
		defaultDeckName: '默认牌组名称',
		defaultDeckNameDesc: '关闭按文件夹路径命名时，新建卡片使用此牌组；牌组不存在时会自动创建。',
		vaultDeckName: '知识库牌组名称',
		vaultDeckNameDesc: '留空时使用当前知识库文件夹名，也可填写自定义名称（忽略首尾空格）。仅在按文件夹路径命名时生效，例如 Obsidian::生活::百科知识；根目录笔记直接进入此牌组。已有卡片将在下次同步时移动。',
		singleLineSeparators: '单行正反面分隔符',
		singleLineSeparatorsDesc: '每行填写一个分隔符，默认支持 :: 和 ：：；分隔符两边可以不留空格。',
		multiLineSeparators: '多行正反面分隔符',
		multiLineSeparatorsDesc: '每行填写一个分隔符，分隔符需要单独占一行；默认支持 ? 和 ？。',
		useCurrentFolderAsDeck: '使用当前文件夹路径作为牌组名称',
		useCurrentFolderAsDeckDesc: '使用知识库牌组名称加上笔记的文件夹路径，以 :: 表示层级。已有卡片将在下次同步时移入对应牌组，内容未变化时也会调整牌组。',
		basicModelName: '正反面笔记类型',
		basicModelNameDesc: '用于正反面卡片的已有 Anki 笔记类型。',
		basicConfiguration: '正反面卡片',
		basicTitleField: '标题字段',
		basicFrontField: 'Front 字段',
		basicBackField: 'Back 字段',
		basicHintField: '提示字段',
		basicObsidianUriField: 'Obsidian URI 字段',
		clozeModelName: 'Cloze 笔记类型',
		clozeModelNameDesc: 'Enhanced Cloze 需要由你自行安装并准备。',
		clozeConfiguration: 'Cloze 卡片',
		clozeContentField: 'Cloze Content 字段',
		clozeTitleField: 'Cloze 标题字段',
		clozeTitleFieldDesc: '写入卡片上方最近的 Markdown 标题；没有标题时写入文件名。',
		clozeObsidianUriField: 'Cloze Obsidian URI 字段',
		clozeObsidianUriFieldDesc: '写入由 Anki Card Link 打开并定位原卡片的 URI。',
		choiceConfiguration: '选择题卡片',
		choiceModelName: '选择题笔记类型',
		choiceModelNameDesc: '用于选择题的已有 Anki 笔记类型；插件不会创建或修改该笔记类型。',
		choiceCardIdField: '卡片 UID 字段',
		choiceTitleField: '选择题标题字段',
		choiceFrontField: '选择题 Front 字段',
		choiceBackField: '选择题 Back 字段',
		choiceObsidianUrlField: '选择题 Obsidian URL 字段',
		choiceOptionField: (id: string) => `选项 ${id} 字段`,
		choiceCorrectAnswerField: '正确答案字段',
		testSyncConfiguration: '测试同步配置',
		testSyncConfigurationDesc: '检查 AnkiConnect、笔记类型和配置字段，不会修改 Anki 数据。',
		defaultLinkText: '默认链接文字',
		defaultLinkTextDesc: '用于手动插入的搜索链接和同步卡片按钮。',
		defaultSearchType: '默认搜索类型',
		debugLogging: '调试日志',
		debugLoggingDesc: '将诊断信息写入开发者控制台，不会收集遥测数据。',
		copyQueryOnFailure: '打开失败时复制查询语句',
		copyQueryOnFailureDesc: '打开失败时，将生成的 Anki 查询语句复制到剪贴板作为备用。',
		readingReview: '阅读模式复习',
		readingReviewEnabled: '隐藏阅读模式中的答案',
		readingReviewEnabledDesc: '仅处理带 anki-card-link 标签的笔记。隐藏正反面卡片的 Back、Cloze 答案、选择题答案和解析。',
		readingReviewEdgeTapEnabled: '启用左右边缘触控',
		readingReviewEdgeTapEnabledDesc: '移动端点击阅读区域左侧边缘揭示下一个填空，点击右侧边缘揭示下一个背面。',
		feishuSync: '飞书同步',
		feishuAppId: '飞书 App ID',
		feishuAppIdDesc: '填写飞书开发者后台中的企业自建应用 ID。',
		feishuAppSecret: '飞书 App Secret',
		feishuAppSecretDesc: '会保存在插件本地数据中，请勿分享 data.json。',
		feishuRootFolderUrl: '飞书根目录 URL',
		feishuRootFolderUrlDesc: '粘贴类似 https://tenant.feishu.cn/drive/folder/{token} 的 HTTPS 地址。',
		feishuShareMode: '链接分享权限',
		feishuShareTenant: '组织内持链接可查看',
		feishuShareAnyone: '任何持链接的人可查看',
		feishuShareAnyoneWarning: '任何获得该链接的人都可能查看此文档。',
		testFeishuConnection: '测试飞书连接',
		youdaoSync: '有道云笔记',
		youdaoApiKey: 'API Key',
		youdaoApiKeyDesc: '用于有道云笔记同步请求，会保存在插件本地数据中。',
		youdaoAccount: '有道账号',
		youdaoAccountConnected: '此设备已连接有道账号。',
		youdaoAccountDisconnected: '在有道官方登录窗口中连接账号。',
		youdaoConnect: '连接账号',
		youdaoReconnect: '重新连接',
		youdaoDisconnect: '断开有道账号',
		youdaoLoginTitle: '连接有道账号',
		youdaoLoginDesc: '请在有道官方页面完成登录，然后点击“完成连接”。',
		youdaoLoginComplete: '完成连接',
		cancel: '取消',
		youdaoLoginDesktopOnly: '插件内有道登录仅支持桌面端。',
		youdaoManualCredentials: '手动连接（备用）',
		youdaoYnNotePc: '有道网页 Cookie 或 YNOTE-PC',
		youdaoYnNotePcDesc: '粘贴从有道网页复制的完整 Cookie Header，或单独的 YNOTE-PC 值，会保存在插件本地数据中。',
		testYoudaoConnection: '测试有道连接',
	},
	defaultLinkText: '打开对应的 Anki 卡片',
	notices: {
		linkInserted: '已插入 Anki 链接。',
		queryCopied: '已将 Anki 搜索语句复制到剪贴板。',
		clipboardFailed: '搜索打开失败，并且无法将查询语句复制到剪贴板。',
		connectionOk: '已连接到 AnkiConnect。',
		syncConfigurationOk: '同步配置有效。',
		syncConfigurationChoiceWarning: (message: string) => `正反面和 Cloze 配置有效。选择题为可选功能，目前尚未就绪：${message}`,
		cardCreated: '已为当前卡片创建 Anki 笔记。',
		cardUpdated: '已更新当前卡片对应的 Anki 笔记。',
		clozeRegionInside: '当前位置已经位于 Cloze 笔记区域中。',
		clozeRegionOverlap: '所选内容与现有 Cloze 笔记区域重叠。',
		exportPdfUnavailable: '当前 Obsidian 版本无法使用 PDF 导出。',
		wordExportSaved: (filePath?: string) => filePath === undefined
			? 'Word 文档导出完成。'
			: `Word 文档已保存到：${filePath}`,
		sourceOpenedWithoutPosition: '已打开文件，但当前视图无法精确定位到卡片。',
		syncSummary: (summary: { created: number; updated: number; skipped: number; failed: number }) =>
			`创建 ${summary.created} 张，更新 ${summary.updated} 张，跳过 ${summary.skipped} 张，失败 ${summary.failed} 张。`,
		unexpectedError: (message: string) => `发生未预期的错误：${message}`,
		feishuConnectionOk: '已连接飞书并访问配置的根目录。',
		feishuSyncing: '正在同步当前笔记到飞书...',
		feishuUnchanged: '内容无变化，无需更新。',
		feishuBatchCompleted: (summary: { total: number; created: number; updated: number; unchanged: number; failed: number }) =>
			`飞书同步完成：总计 ${summary.total}，已创建 ${summary.created}，已更新 ${summary.updated}，无变化 ${summary.unchanged}，失败 ${summary.failed}。`,
		feishuBatchCancelled: (summary: { total: number; completed: number; created: number; updated: number; unchanged: number; failed: number }) =>
			`批量同步已取消：已处理 ${summary.completed}/${summary.total}，已创建 ${summary.created}，已更新 ${summary.updated}，无变化 ${summary.unchanged}，失败 ${summary.failed}。`,
		feishuPropertyWriteFailed: '飞书同步成功，但 feishu 笔记属性写入失败。',
		feishuLinkNotice: {
			title: (status: 'created' | 'updated' | 'unchanged', copied: boolean) =>
				`${status === 'unchanged' ? '内容无变化，无需更新' : status === 'created' ? '飞书文档创建成功' : '飞书文档更新成功'}。${copied ? '分享链接已复制。' : '分享链接已生成。'}`,
			copy: '复制链接',
			copied: '已复制',
			copyFailed: '复制失败。请手动选中链接，或再次点击复制按钮。',
		},
		feishuShareWarning: (message: string) => `飞书文档已同步，但分享权限可能受限：${message}`,
		youdaoConnectionOk: '已连接有道云笔记。',
		youdaoSyncing: '正在同步当前笔记到有道云...',
		youdaoSyncResult: (status: 'created' | 'updated' | 'unchanged') =>
			status === 'unchanged'
				? '内容无变化，分享链接已复制'
				: '已同步到有道云笔记，分享链接已复制',
		youdaoClipboardFailed: '有道云同步成功，但分享链接复制失败',
		youdaoPropertyWriteFailed: '有道云同步成功，但 youdao 属性写入失败',
		youdaoLoginConnected: '已连接有道账号。',
		youdaoLoginCookieMissing: '已完成有道登录，但未能取得所需的浏览器凭据。请使用手动连接（备用）。',
		youdaoLoginFailed: '无法保存有道登录状态，请重试。',
		youdaoLoginDesktopOnly: '插件内有道登录仅支持桌面端。',
	},
} as const;

export function getStrings(language: Language) {
	return language === 'zh-CN' ? CHINESE_STRINGS : ENGLISH_STRINGS;
}

export function getSyncReportStrings(language: Language) {
	if (language !== 'zh-CN') {
		return ENGLISH_STRINGS.notices.syncReport;
	}
	return {
		title: 'Anki 同步报告',
		created: '已创建',
		updated: '已更新',
		skipped: '已跳过',
		failed: '失败',
		noteId: (noteId: number) => `Anki 笔记 ${noteId}`,
		skipReason: (reason: 'NOTE_NOT_FOUND' | 'MODEL_MISMATCH' | 'URI_UID_MISMATCH' | 'NO_CHANGES' | 'NO_CLOZES') => reason === 'NO_CLOZES' ? '已无有效挖空，已保留原填空笔记和复习记录，本次未更新填空笔记。' : reason === 'NOTE_NOT_FOUND'
			? '链接的 Anki 笔记不存在。'
			: reason === 'MODEL_MISMATCH'
				? '链接的 Anki 笔记类型不一致。'
				: reason === 'URI_UID_MISMATCH'
					? '链接的 Anki 笔记 UID 不一致。'
					: '同步字段没有变化。',
	};
}

export function getLocalizedErrorMessage(error: AnkiCardLinkError, language: Language): string {
	if (language === 'en') {
		return error.message;
	}

	const exactMessages: Record<string, string> = {
		'Feishu App ID and App Secret are required.': '飞书 App ID 和 App Secret 不能为空。',
		'Feishu root folder URL is invalid.': '飞书根目录 URL 无效。',
		'Feishu root folder URL must use HTTPS on a feishu.cn domain.': '飞书根目录 URL 必须使用 feishu.cn 域名的 HTTPS 地址。',
		'Feishu root folder URL must point to /drive/folder/{token}.': '飞书根目录 URL 必须指向 /drive/folder/{token}。',
		'The configured Feishu root folder does not exist.': '配置的飞书根目录不存在。',
		'Feishu sync succeeded, but the feishu note property could not be written.': '飞书同步成功，但 feishu 笔记属性写入失败。',
		'A Youdao browser Cookie or YNOTE-PC is required.': '请先连接有道账号，或在手动连接中填写有道网页 Cookie / YNOTE-PC。',
		'Youdao authentication failed.': '有道认证失败。请重新连接有道账号，或重新复制完整有道网页 Cookie。',
		'Could not reach the Feishu OpenAPI.': '无法连接飞书 OpenAPI。',
		'Could not reach Feishu authentication.': '无法连接飞书认证接口。',
		'Feishu App ID or App Secret was rejected.': '飞书 App ID 或 App Secret 校验失败。',
		'Feishu folder could not be created.': '飞书目录创建失败。',
		'Feishu document could not be created.': '飞书文档创建失败。',
		'Feishu document could not be moved.': '飞书文档移动失败。',
		'Feishu document title could not be updated.': '飞书文档标题更新失败。',
		'Feishu document content could not be updated.': '飞书文档内容更新失败。',
		'Feishu share permission could not be updated.': '飞书分享权限更新失败。',
		'Search content cannot be empty.': '搜索内容不能为空。',
		'Note ID must contain digits only.': '笔记 ID 只能包含数字。',
		'Card ID must contain digits only.': '卡片 ID 只能包含数字。',
		'Search type must be one of nid, cid, text, or query.': '搜索类型必须是 nid、cid、text 或 query。',
		'Link text cannot be empty.': '链接文字不能为空。',
		'AnkiConnect address must be a valid localhost URL.': 'AnkiConnect 地址必须是有效的本机 URL。',
		'AnkiConnect address must use HTTP or HTTPS on localhost.': 'AnkiConnect 地址必须使用本机的 HTTP 或 HTTPS 地址。',
		'AnkiConnect did not respond before the request timed out.': '连接 AnkiConnect 超时。',
		'Anki is not running, or AnkiConnect is not installed or reachable.': 'Anki 未运行，或 AnkiConnect 未安装、无法连接。',
		'AnkiConnect returned an invalid response.': 'AnkiConnect 返回了无效响应。',
		'AnkiConnect returned an invalid error value.': 'AnkiConnect 返回了无效的错误信息。',
		'AnkiConnect returned an invalid card list.': 'AnkiConnect 返回了无效的卡片列表，未移动牌组，请重新同步。',
		'AnkiConnect returned incomplete card deck information.': 'AnkiConnect 返回的卡片牌组信息不完整，未移动牌组，请重新同步。',
		'Anki note could not be verified after updating its fields.': '内容已更新，但无法重新核验 Anki 笔记，未移动牌组，请检查关联后重新同步。',
		'Could not open AnkiDroid. Make sure AnkiDroid is installed.': '无法打开 AnkiDroid，请确认已安装 AnkiDroid。',
		'Could not open AnkiMobile. Make sure AnkiMobile is installed.': '无法打开 AnkiMobile，请确认已安装 AnkiMobile。',
		'This platform is not currently supported.': '当前平台暂不支持。',
		'The cursor is not inside a supported card.': '当前光标不在支持的卡片中。',
		'The current editor does not contain a Markdown file.': '当前编辑器中没有 Markdown 文件。',
		'No supported cards were found in the current file.': '当前文件中没有找到可同步卡片。',
		'Card front cannot be empty.': '卡片正面不能为空。',
		'Card back cannot be empty.': '卡片背面不能为空。',
		'Cloze card does not contain a valid cloze deletion.': 'Cloze 卡片中没有合法的挖空。',
		'Cloze card does not contain content.': 'Cloze 卡片中没有内容。',
		'Cloze start marker is missing its matching end marker.': 'Cloze 开始标签缺少对应的结束标签。',
		'Cloze end marker is missing its matching start marker.': 'Cloze 结束标签缺少对应的开始标签。',
		'Cloze note regions cannot be nested.': 'Cloze 笔记区域不允许嵌套。',
		'Cloze note region cannot be empty.': 'Cloze 笔记区域不能为空。',
		'Cloze note region does not contain a valid cloze deletion.': 'Cloze 笔记区域中没有有效的填空。',
		'Multiple-choice card must contain at least 2 options.': '选择题至少需要 2 个选项。',
		'Multiple-choice card cannot contain more than 7 options.': '选择题最多只能有 7 个选项。',
		'Multiple-choice correct answer cannot be empty.': '选择题正确答案不能为空。',
		'Multiple-choice correct answer can contain only A-G and supported separators.': '选择题正确答案只能包含 A-G 和允许的分隔符。',
		'Multiple-choice correct answer contains a duplicate option.': '选择题正确答案中存在重复选项。',
		'Multiple-choice correct answer is outside the available option range.': '选择题正确答案超出了现有选项范围。',
		'Multiple-choice option content cannot be empty.': '选择题选项内容不能为空。',
		'Default deck name cannot be empty.': '默认牌组名称不能为空。',
		'The Obsidian source URI is invalid.': 'Obsidian 来源链接无效。',
		'The Obsidian source URI uses an invalid protocol action.': 'Obsidian 来源链接使用了无效的协议动作。',
		'Source URI vault name cannot be empty.': '来源链接中的 Vault 名称不能为空。',
		'Source URI file path cannot be empty.': '来源链接中的文件路径不能为空。',
		'Source URI file path cannot contain parent traversal.': '来源链接中的文件路径不能包含 .. 路径跳转。',
		'The source file was not found at the URI path or in the local card index.': '无法通过链接路径或本地卡片索引找到来源文件；文件可能已移动、删除或尚未重新同步。',
		'The file was opened, but the card position could not be shown.': '已打开文件，但无法显示卡片位置。',
		'Plugin data could not be migrated to version 2.': '插件数据无法迁移到版本 2。',
		'Plugin data could not be migrated to version 3.': '插件数据无法迁移到版本 3。',
		'Synchronization is currently available only on desktop. Anki links are still available.': '同步功能目前仅支持桌面端，Anki 跳转功能仍然可用。',
	};

	const exact = exactMessages[error.message];
	if (exact !== undefined) {
		return exact;
	}

	const httpMatch = /^AnkiConnect returned HTTP (\d+)\.$/u.exec(error.message);
	if (httpMatch !== null) {
		return `AnkiConnect 返回了 HTTP ${httpMatch[1]}。`;
	}

	const errorPrefix = 'AnkiConnect returned an error: ';
	if (error.message.startsWith(errorPrefix)) {
		return `AnkiConnect 返回错误：${error.message.slice(errorPrefix.length)}`;
	}

	if (error.message.startsWith('Feishu denied access')) {
		return `飞书拒绝访问。请检查应用 API scope 和目标根目录的“文档应用”权限。${error.message.slice('Feishu denied access'.length)}`;
	}
	if (error.message.startsWith('Feishu API request failed')) {
		return `飞书 API 请求失败${error.message.slice('Feishu API request failed'.length)}`;
	}
	if (error.message.startsWith('Feishu image upload failed for ')) {
		return `飞书图片上传失败：${error.message.slice('Feishu image upload failed for '.length)}`;
	}

	const modelPrefix = 'Anki note type was not found: ';
	if (error.message.startsWith(modelPrefix)) {
		return `未找到 Anki 笔记类型：${error.message.slice(modelPrefix.length)}`;
	}

	const fieldPrefix = 'Anki field was not found: ';
	if (error.message.startsWith(fieldPrefix)) {
		return `未找到 Anki 字段：${error.message.slice(fieldPrefix.length)}`;
	}

	const choiceModelPrefix = 'Multiple Choice note type was not found: ';
	if (error.message.startsWith(choiceModelPrefix)) {
		return `未找到选择题 Anki 笔记类型：${error.message.slice(choiceModelPrefix.length)}`;
	}

	const choiceFieldPrefix = 'Multiple Choice field was not found: ';
	if (error.message.startsWith(choiceFieldPrefix)) {
		return `未找到选择题 Anki 字段：${error.message.slice(choiceFieldPrefix.length)}`;
	}

	const duplicatePrefix = 'More than one Anki note uses ';
	if (error.message.startsWith(duplicatePrefix)) {
		return `存在重复 UID：${error.message.slice(duplicatePrefix.length)}`;
	}

	const duplicateCardPrefix = 'More than one card in ';
	if (error.message.startsWith(duplicateCardPrefix)) {
		return `文件中存在重复 UID：${error.message.slice(duplicateCardPrefix.length)}`;
	}

	const vaultMismatch = /^Source URI requests vault "(.+)", but the current vault is "(.+)"\.$/u.exec(error.message);
	if (vaultMismatch !== null) {
		return `链接请求打开 Vault“${vaultMismatch[1]}”，但当前 Vault 是“${vaultMismatch[2]}”。请确认目标 Vault 已打开并安装、启用 Anki Card Link。`;
	}

	const unsupportedVersion = /^Unsupported source URI version: (.+)\.$/u.exec(error.message);
	if (unsupportedVersion !== null) {
		return `不支持的来源链接版本：${unsupportedVersion[1]}。`;
	}

	const invalidUid = /^Invalid card UID: (.+)\.$/u.exec(error.message);
	if (invalidUid !== null) {
		return `卡片 UID 无效：${invalidUid[1]}。`;
	}

	const uidNotFound = /^Card UID (.+) was not found in (.+)\.$/u.exec(error.message);
	if (uidNotFound !== null) {
		return `在文件 ${uidNotFound[2]} 中找不到卡片 UID ${uidNotFound[1]}。`;
	}

	const writeFailure = /^Anki note (\d+) was synchronized with UID (.+), but the Markdown link could not be written\.$/u.exec(error.message);
	if (writeFailure !== null) {
		return `Anki 笔记 ${writeFailure[1]} 已使用 UID ${writeFailure[2]} 同步成功，但 Markdown 按钮写回失败。请保留该 noteId 和 UID 后重新同步。`;
	}

	const batchWriteFailure = /^Anki notes were synchronized, but Markdown links could not be written: (.+)\.$/u.exec(error.message);
	if (batchWriteFailure !== null) {
		return `Anki 笔记已同步成功，但 Markdown 按钮写回失败：${batchWriteFailure[1]}。请保留这些 noteId/UID 后重新同步。`;
	}

	const imageNotFoundPrefix = 'Image attachment was not found: ';
	if (error.message.startsWith(imageNotFoundPrefix)) {
		return `未找到图片附件：${error.message.slice(imageNotFoundPrefix.length)}`;
	}

	const unsupportedImagePrefix = 'Unsupported image format: ';
	if (error.message.startsWith(unsupportedImagePrefix)) {
		return `不支持的图片格式：${error.message.slice(unsupportedImagePrefix.length)}`;
	}

	return error.message;
}
