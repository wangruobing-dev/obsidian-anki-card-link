import { describe, expect, it } from 'vitest';
import { migratePluginData } from '../src/services/plugin-data-store';

describe('plugin data migration', () => {
	it.each([['high', 'high'], ['unknown', 'default'], [undefined, 'default']])('loads reasoning effort %s', (quizEffort, expected) => {
		expect(migratePluginData({ version: 4, settings: { quizEffort } }).settings.quizEffort).toBe(expected);
	});
	it.each([['vision', 'vision'], ['', 'text']])('merges legacy model settings with vision ID "%s"', (quizVision, expected) => {
		const { settings } = migratePluginData({ version: 4, settings: { quizVision, quizModel: 'text' } });
		expect(settings.quizModel).toBe(expected);
		expect(settings).not.toHaveProperty('quizVision');
	});

	it.each([2, 3, 4])('adds the automatic vault name default to V%s settings and preserves a custom name', (version) => {
		const old = migratePluginData({ version, settings: { defaultDeckName: '软考', useCurrentFolderAsDeck: false } });
		expect(old.settings).toMatchObject({ vaultDeckName: '', defaultDeckName: '软考', useCurrentFolderAsDeck: false });
		const custom = migratePluginData({ version, settings: { vaultDeckName: '我的知识库' } });
		expect(custom.version).toBe(4);
		expect(custom.settings.vaultDeckName).toBe('我的知识库');
	});

	it('keeps automatic naming for an invalid persisted vault name', () => {
		expect(migratePluginData({ version: 4, settings: { vaultDeckName: 42 } }).settings.vaultDeckName).toBe('');
	});

	it('migrates flat settings without losing configured values', () => {
		const data = migratePluginData({ language: 'zh-CN', ankiConnectUrl: 'http://localhost:8765', defaultDeckName: '软考', debugLogging: true });
		expect(data.version).toBe(4);
		expect(data.settings).toMatchObject({ language: 'zh-CN', ankiConnectUrl: 'http://localhost:8765', defaultDeckName: '软考', debugLogging: true });
		expect(data.cardLocations).toEqual({});
		expect(data.feishuSync).toEqual({ notes: {}, folders: {} });
		expect(data.youdaoSync).toBeUndefined();
		expect(data.settings.singleLineSeparators).toBe('::\n：：');
		expect(data.settings.vaultDeckName).toBe('');
		expect(data.settings.multiLineSeparators).toBe('?\n？');
		expect(data.settings.choiceModelName).toBe('Multiple Choice');
		expect(data.settings.choiceOptionGField).toBe('OptionG');
		expect(data.settings.readingReviewEnabled).toBe(true);
		expect(data.settings.readingReviewEdgeTapEnabled).toBe(false);
	});

	it('loads V2 settings and index together', () => {
		const data = migratePluginData({ version: 2, settings: { language: 'zh-CN' }, cardLocations: { 'acl-1234abcd': { path: 'a.md', updatedAt: 1 } } });
		expect(data.settings.language).toBe('zh-CN');
		expect(data.cardLocations['acl-1234abcd']?.path).toBe('a.md');
		expect(data.version).toBe(4);
		expect(data.feishuSync).toEqual({ notes: {}, folders: {} });
		expect(data.youdaoSync).toBeUndefined();
	});

	it('loads V3 Feishu bindings without losing V2 data', () => {
		const data = migratePluginData({
			version: 3,
			settings: { language: 'zh-CN', feishuAppId: 'app-id' },
			cardLocations: { 'acl-1234abcd': { path: 'a.md', updatedAt: 1 } },
			feishuSync: {
				notes: { 'a.md': { sourcePath: 'a.md', documentToken: 'doc-a', parentFolderToken: 'root', shareUrl: 'https://tenant.feishu.cn/docx/doc-a', title: 'a', contentHash: 'hash', shareMode: 'anyone_readable', updatedAt: 2 } },
				folders: {},
			},
		});
		expect(data.settings.feishuAppId).toBe('app-id');
		expect(data.version).toBe(4);
		expect(data.cardLocations['acl-1234abcd']?.path).toBe('a.md');
		expect(data.feishuSync.notes['a.md']?.documentToken).toBe('doc-a');
		expect(data.feishuSync.notes['a.md']).toMatchObject({ contentHash: 'hash', shareMode: 'anyone_readable' });
		expect(data.youdaoSync).toBeUndefined();
	});

	it('loads V4 Youdao bindings without losing existing data', () => {
		const data = migratePluginData({
			version: 4,
			settings: { language: 'zh-CN', youdaoApiKey: 'key' },
			cardLocations: { 'acl-1234abcd': { path: 'a.md', updatedAt: 1 } },
			feishuSync: {
				notes: { 'a.md': { sourcePath: 'a.md', documentToken: 'doc-a', parentFolderToken: 'root', shareUrl: 'https://tenant.feishu.cn/docx/doc-a', title: 'a', contentHash: 'hash', shareMode: 'anyone_readable', updatedAt: 2 } },
				folders: {},
			},
			youdaoSync: {
				notes: { 'a.md': { sourcePath: 'a.md', fileId: 'youdao-a', parentFolderId: 'folder-a', shareUrl: 'https://share.note.youdao.com/share-a', title: 'a.md', contentHash: 'hash', shareKey: 'share-a', updatedAt: 3 } },
				folders: { Obsidian: { sourceFolderPath: 'Obsidian', folderId: 'folder-obsidian', updatedAt: 3 } },
			},
		});
		expect(data.settings).toMatchObject({ youdaoApiKey: 'key' });
		expect(data.cardLocations['acl-1234abcd']?.path).toBe('a.md');
		expect(data.feishuSync.notes['a.md']?.documentToken).toBe('doc-a');
		expect(data.youdaoSync).toMatchObject({ notes: { 'a.md': { fileId: 'youdao-a' } } });
	});

	it('shows commands by default and preserves distinct hidden IDs across reloads', () => {
		expect(migratePluginData(null).settings.hiddenCommands).toEqual([]);
		expect(migratePluginData({ hiddenCommands: {} }).settings.hiddenCommands).toEqual([]);
		const data = migratePluginData({ version: 4, settings: {
			hiddenCommands: ['open-link', null, 'open-link', 'block-backlinks', 42],
		} });
		expect(migratePluginData(data).settings.hiddenCommands).toEqual(['open-link', 'block-backlinks']);
	});

	it('omits retired account settings for new users', () => {
		const data = migratePluginData(null);
		expect(Object.keys(data.settings).some(key => key.startsWith('youdao'))).toBe(false);
	});

	it('falls back to tenant-only sharing for an invalid persisted mode', () => {
		const data = migratePluginData({ version: 3, settings: { feishuShareMode: 'invalid' }, cardLocations: {}, feishuSync: {} });
		expect(data.settings.feishuShareMode).toBe('tenant_readable');
	});
});
