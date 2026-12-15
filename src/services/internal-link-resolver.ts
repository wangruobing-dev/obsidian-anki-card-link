import type { InternalLinkResolver } from '../core/anki-content';
import { buildOpenNoteUri, buildOpenObsidianUri } from '../core/open-source-uri';

export interface InternalLinkResolverHost {
	vaultName: string;
	sourcePath: string;
	/** 用 metadataCache.getFirstLinkpathDest 把链接目标解析为 vault 相对路径。 */
	resolvePath(target: string, sourcePath: string): string | undefined;
	/** 已同步卡片 UID 的源文件路径；用于块链接的卡片级定位。 */
	cardPathOf(uid: string): string | undefined;
}

/**
 * 同步时把 Obsidian 内部链接解析为可点击 URI：
 * 普通笔记用标准 obsidian://open；块/标题用插件协议定位；已同步卡片 UID 直接定位到卡片。
 */
export function createInternalLinkResolver(host: InternalLinkResolverHost): InternalLinkResolver {
	return (target, subpath) => {
		const trimmedTarget = target.trim();
		const path = trimmedTarget.length === 0 ? host.sourcePath : host.resolvePath(trimmedTarget, host.sourcePath);
		if (path === undefined || path.length === 0) return undefined;
		if (subpath === undefined || subpath.length === 0) {
			return buildOpenNoteUri(host.vaultName, path);
		}
		if (subpath.startsWith('^')) {
			const blockId = subpath.slice(1);
			if (blockId.length === 0) return buildOpenNoteUri(host.vaultName, path);
			if (host.cardPathOf(blockId) === path) {
				return buildOpenObsidianUri({ vaultName: host.vaultName, filePath: path, uid: blockId });
			}
			return buildAnkiUriOrNote(host.vaultName, path, { block: blockId });
		}
		return buildAnkiUriOrNote(host.vaultName, path, { heading: subpath });
	};
}

/** 块/标题不合法时退回只打开笔记，绝不让同步因链接而失败。 */
function buildAnkiUriOrNote(vaultName: string, filePath: string, anchor: { block?: string; heading?: string }): string {
	try {
		return buildOpenObsidianUri({ vaultName, filePath, ...anchor });
	} catch {
		return buildOpenNoteUri(vaultName, filePath);
	}
}