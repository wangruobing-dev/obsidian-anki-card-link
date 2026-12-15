import { isCardUid } from './card-identity';
import { AnkiCardLinkError } from '../types';

export const OPEN_OBSIDIAN_PROTOCOL_ACTION = 'anki-card-link-open';
export const OPEN_SOURCE_URI_VERSION = 2 as const;
export const SOURCE_VAULT_PARAM = 'vault';
export const SOURCE_FILE_PARAM = 'filePath';
export const SOURCE_BLOCK_PARAM = 'block';
export const SOURCE_HEADING_PARAM = 'heading';

export interface OpenObsidianSourceParams {
	version: 2;
	vaultName: string;
	filePath: string;
	uid?: string;
	block?: string;
	heading?: string;
}

export interface BuildOpenObsidianUriInput {
	vaultName: string;
	filePath: string;
	uid?: string;
	block?: string;
	heading?: string;
}

export function buildOpenObsidianUri(input: BuildOpenObsidianUriInput): string {
	validateOpenSourceValues(input.vaultName, input.filePath, input.uid, input.block, input.heading);
	const params = new URLSearchParams({
		v: String(OPEN_SOURCE_URI_VERSION),
		[SOURCE_VAULT_PARAM]: input.vaultName,
		[SOURCE_FILE_PARAM]: normalizeFilePath(input.filePath),
	});
	if (input.uid !== undefined) params.set('uid', input.uid);
	if (input.block !== undefined) params.set(SOURCE_BLOCK_PARAM, input.block);
	if (input.heading !== undefined) params.set(SOURCE_HEADING_PARAM, input.heading);
	// Obsidian uses decodeURIComponent, which leaves form-encoded spaces (+) intact.
	return `obsidian://${OPEN_OBSIDIAN_PROTOCOL_ACTION}?${params.toString().replaceAll('+', '%20')}`;
}

/** 标准 Obsidian 打开笔记 URI；无需插件参与，跨设备只要 vault 同名即可。 */
export function buildOpenNoteUri(vaultName: string, filePath: string): string {
	validateSourceLocation(vaultName, filePath);
	const params = new URLSearchParams({
		[SOURCE_VAULT_PARAM]: vaultName,
		file: normalizeFilePath(filePath),
	});
	return `obsidian://open?${params.toString().replaceAll('+', '%20')}`;
}

export function parseOpenObsidianProtocolParams(
	params: Record<string, string>,
	fallbackVaultName?: string,
): OpenObsidianSourceParams {
	const version = params.v;
	if (version !== String(OPEN_SOURCE_URI_VERSION)) {
		throw new AnkiCardLinkError(
			'UNSUPPORTED_SOURCE_URI_VERSION',
			`Unsupported source URI version: ${version ?? 'missing'}.`,
		);
	}
	// 保留 vault 让 Obsidian 在冷启动时先打开目标库；相对文件路径必须使用 filePath。
	// Obsidian 会把保留参数 path 当成磁盘绝对路径，并在插件收到请求前提前处理。
	const vaultName = params[SOURCE_VAULT_PARAM]?.trim()
		?? params.vaultName?.trim()
		?? fallbackVaultName?.trim()
		?? '';
	const filePath = normalizeFilePath(params[SOURCE_FILE_PARAM]?.trim() ?? params.path?.trim() ?? '');
	const uid = params.uid?.trim() ?? '';
	const block = params[SOURCE_BLOCK_PARAM]?.trim() ?? '';
	const heading = params[SOURCE_HEADING_PARAM]?.trim() ?? '';
	validateOpenSourceValues(vaultName, filePath, uid || undefined, block || undefined, heading || undefined);
	return {
		version: OPEN_SOURCE_URI_VERSION,
		vaultName,
		filePath,
		uid: uid || undefined,
		block: block || undefined,
		heading: heading || undefined,
	};
}

export function parseOpenObsidianUri(uri: string): OpenObsidianSourceParams {
	let parsed: URL;
	try {
		parsed = new URL(uri);
	} catch (error) {
		throw new AnkiCardLinkError('INVALID_SOURCE_URI', 'The Obsidian source URI is invalid.', { cause: error });
	}
	if (parsed.protocol !== 'obsidian:' || parsed.hostname !== OPEN_OBSIDIAN_PROTOCOL_ACTION) {
		throw new AnkiCardLinkError('INVALID_SOURCE_URI', 'The Obsidian source URI uses an invalid protocol action.');
	}
	return parseOpenObsidianProtocolParams(Object.fromEntries(parsed.searchParams.entries()));
}

function validateOpenSourceValues(vaultName: string, filePath: string, uid?: string, block?: string, heading?: string): void {
	validateSourceLocation(vaultName, filePath);
	if (uid === undefined && block === undefined && heading === undefined) {
		throw new AnkiCardLinkError('INVALID_SOURCE_URI', 'Source URI requires a card UID, block ID, or heading.');
	}
	if (uid !== undefined && !isCardUid(uid)) {
		throw new AnkiCardLinkError('INVALID_SOURCE_URI', `Invalid card UID: ${uid || 'missing'}.`);
	}
	if (block !== undefined && (block.length === 0 || /[\s^]/u.test(block))) {
		throw new AnkiCardLinkError('INVALID_SOURCE_URI', `Invalid block ID: ${block || 'missing'}.`);
	}
	if (heading !== undefined && (heading.length === 0 || /[\r\n]/u.test(heading))) {
		throw new AnkiCardLinkError('INVALID_SOURCE_URI', 'Source URI heading cannot be empty or multiline.');
	}
}

function validateSourceLocation(vaultName: string, filePath: string): void {
	if (vaultName.length === 0) {
		throw new AnkiCardLinkError('INVALID_SOURCE_URI', 'Source URI vault name cannot be empty.');
	}
	if (filePath.length === 0) {
		throw new AnkiCardLinkError('INVALID_SOURCE_URI', 'Source URI file path cannot be empty.');
	}
	if (filePath.split('/').some((segment) => segment === '..')) {
		throw new AnkiCardLinkError('INVALID_SOURCE_URI', 'Source URI file path cannot contain parent traversal.');
	}
}

function normalizeFilePath(filePath: string): string {
	return filePath.replaceAll('\\', '/').replace(/^\/+|\/+$/gu, '');
}
