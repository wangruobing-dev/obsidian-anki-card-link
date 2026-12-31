export const SEARCH_TYPES = ['nid', 'cid', 'text', 'query'] as const;

export type SearchType = (typeof SEARCH_TYPES)[number];

export const LANGUAGES = ['en', 'zh-CN'] as const;

export type Language = (typeof LANGUAGES)[number];

export const QUIZ_EFFORTS = ['default', 'none', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type QuizEffort = (typeof QUIZ_EFFORTS)[number];

// DeepSeek's reasoning_effort enum: none disables thinking, low/high/max enable it.
// It also accepts minimal (->low) and medium/xhigh (->high) for compatibility,
// but only these levels are offered in the UI.
export const DEEPSEEK_EFFORTS: readonly QuizEffort[] = ['default', 'none', 'low', 'high', 'max'];

export function isQuizEffort(value: unknown): value is QuizEffort {
	return QUIZ_EFFORTS.some(level => level === value);
}

// Reads persisted values, folding the retired `minimal` level into `low`.
export function quizEffortFromStored(value: unknown): QuizEffort | undefined {
	if (value === 'minimal') return 'low';
	return isQuizEffort(value) ? value : undefined;
}

export const QUIZ_STYLES = ['plain', 'openai', 'deepseek', 'gemini', 'anthropic'] as const;
export type QuizStyle = (typeof QUIZ_STYLES)[number];
export interface QuizProvider {
	id: string;
	name: string;
	quizEndpoint: string;
	quizSecret: string;
	quizModel: string;
	quizEffort: QuizEffort;
	style: QuizStyle;
	api: 'chat' | 'messages';
}

export interface QuizModel {
	id: string;
	label: string;
	modelId: string;
	enabled: boolean;
	style: QuizStyle;
	effort: QuizEffort;
}

export interface QuizVendor {
	id: string;
	name: string;
	endpoint: string;
	secretRef: string;
	api: 'chat' | 'messages';
	models: QuizModel[];
}

export interface QuizModelRef {
	vendorId: string;
	modelId: string;
}

export interface AnkiCardLinkSettings {
	quizVendors: QuizVendor[];
	quizDefaultModel: QuizModelRef | null;
	quizProviders: QuizProvider[];
	quizProviderId: string;
	quizEffort: QuizEffort;
	quizAI: boolean;
	quizEndpoint: string;
	quizSecret: string;
	quizModel: string;
	hiddenCommands: string[];
	language: Language;
	ankiConnectUrl: string;
	defaultLinkText: string;
	defaultSearchType: SearchType;
	debugLogging: boolean;
	copyQueryOnFailure: boolean;
	readingReviewEnabled: boolean;
	readingReviewEdgeTapEnabled: boolean;
	defaultDeckName: string;
	vaultDeckName: string;
	useCurrentFolderAsDeck: boolean;
	singleLineSeparators: string;
	multiLineSeparators: string;
	basicModelName: string;
	basicTitleField: string;
	basicFrontField: string;
	basicBackField: string;
	basicHintField: string;
	basicObsidianUriField: string;
	clozeModelName: string;
	clozeContentField: string;
	clozeTitleField: string;
	clozeObsidianUriField: string;
	choiceModelName: string;
	choiceCardIdField: string;
	choiceTitleField: string;
	choiceFrontField: string;
	choiceBackField: string;
	choiceObsidianUrlField: string;
	choiceOptionAField: string;
	choiceOptionBField: string;
	choiceOptionCField: string;
	choiceOptionDField: string;
	choiceOptionEField: string;
	choiceOptionFField: string;
	choiceOptionGField: string;
	choiceCorrectAnswerField: string;
	feishuAppId: string;
	feishuAppSecret: string;
	feishuRootFolderUrl: string;
	feishuShareMode: FeishuShareMode;
}

export const FEISHU_SHARE_MODES = ['tenant_readable', 'anyone_readable'] as const;
export type FeishuShareMode = (typeof FEISHU_SHARE_MODES)[number];

export interface SearchInput {
	type: SearchType;
	value: string;
}

export interface PlatformRouter {
	open(query: string): Promise<void>;
}

export type ErrorCode =
	| 'INVALID_NID'
	| 'INVALID_CID'
	| 'EMPTY_VALUE'
	| 'ANKI_NOT_RUNNING'
	| 'ANKICONNECT_UNAVAILABLE'
	| 'ANKICONNECT_ERROR'
	| 'ANKIDROID_NOT_INSTALLED'
	| 'ANKIMOBILE_NOT_INSTALLED'
	| 'UNSUPPORTED_PLATFORM'
	| 'CURRENT_CARD_NOT_FOUND'
	| 'NO_SYNCABLE_CARDS'
	| 'INVALID_CARD'
	| 'EMPTY_FRONT'
	| 'EMPTY_BACK'
	| 'INVALID_CLOZE'
	| 'CLOZE_REGION_UNMATCHED_START'
	| 'CLOZE_REGION_UNMATCHED_END'
	| 'CLOZE_REGION_NESTED'
	| 'CLOZE_REGION_EMPTY'
	| 'CLOZE_REGION_NO_CLOZE'
	| 'CHOICE_TOO_FEW_OPTIONS'
	| 'CHOICE_TOO_MANY_OPTIONS'
	| 'CHOICE_EMPTY_ANSWER'
	| 'CHOICE_INVALID_ANSWER'
	| 'CHOICE_DUPLICATE_ANSWER'
	| 'CHOICE_ANSWER_OUT_OF_RANGE'
	| 'CHOICE_EMPTY_OPTION'
	| 'CHOICE_MODEL_NOT_FOUND'
	| 'CHOICE_FIELD_NOT_FOUND'
	| 'MODEL_NOT_FOUND'
	| 'FIELD_NOT_FOUND'
	| 'EMPTY_DECK'
	| 'DUPLICATE_UID'
	| 'IMAGE_NOT_FOUND'
	| 'UNSUPPORTED_IMAGE'
	| 'MOBILE_SYNC_UNSUPPORTED'
	| 'INVALID_SOURCE_URI'
	| 'UNSUPPORTED_SOURCE_URI_VERSION'
	| 'VAULT_MISMATCH'
	| 'SOURCE_FILE_NOT_FOUND'
	| 'CARD_UID_NOT_FOUND'
	| 'DUPLICATE_CARD_UID'
	| 'MARKDOWN_VIEW_UNAVAILABLE'
	| 'SOURCE_POSITION_FAILED'
	| 'CARD_LINK_WRITE_FAILED'
	| 'PLUGIN_DATA_MIGRATION_FAILED'
	| 'FEISHU_NOT_CONFIGURED'
	| 'FEISHU_AUTH_FAILED'
	| 'FEISHU_ROOT_FOLDER_INVALID'
	| 'FEISHU_PERMISSION_DENIED'
	| 'FEISHU_API_ERROR'
	| 'FEISHU_FOLDER_CREATE_FAILED'
	| 'FEISHU_DOCUMENT_NOT_FOUND'
	| 'FEISHU_DOCUMENT_CREATE_FAILED'
	| 'FEISHU_DOCUMENT_UPDATE_FAILED'
	| 'FEISHU_DOCUMENT_MOVE_FAILED'
	| 'FEISHU_MEDIA_UPLOAD_FAILED'
	| 'FEISHU_SHARE_PERMISSION_FAILED'
	| 'FEISHU_PROPERTY_WRITE_FAILED'
	| 'FEISHU_CLIPBOARD_FAILED';

export class AnkiCardLinkError extends Error {
	readonly cause?: unknown;

	constructor(
		public readonly code: ErrorCode,
		message: string,
		options?: { cause?: unknown },
	) {
		super(message);
		this.name = 'AnkiCardLinkError';
		this.cause = options?.cause;
	}
}
