import { describe, expect, it } from 'vitest';
import { createInternalLinkResolver, type InternalLinkResolverHost } from '../src/services/internal-link-resolver';
import { buildOpenNoteUri, buildOpenObsidianUri } from '../src/core/open-source-uri';

function host(extra: Partial<InternalLinkResolverHost> = {}): InternalLinkResolverHost {
	return {
		vaultName: '若冰的知识库',
		sourcePath: 'test/test2.md',
		resolvePath: (target) => (target === 'test1' ? 'test/test1.md' : undefined),
		cardPathOf: () => undefined,
		...extra,
	};
}

describe('Internal link resolver', () => {
	it('resolves a plain note link to the standard open URI', () => {
		const resolve = createInternalLinkResolver(host());
		expect(resolve('test1', undefined)).toBe(buildOpenNoteUri('若冰的知识库', 'test/test1.md'));
	});

	it('resolves same-file links against the source path', () => {
		const resolve = createInternalLinkResolver(host());
		expect(resolve('', '标题')).toBe(buildOpenObsidianUri({ vaultName: '若冰的知识库', filePath: 'test/test2.md', heading: '标题' }));
		expect(resolve('', undefined)).toBe(buildOpenNoteUri('若冰的知识库', 'test/test2.md'));
	});

	it('keeps unresolved targets as plain text', () => {
		const resolve = createInternalLinkResolver(host());
		expect(resolve('missing', undefined)).toBeUndefined();
		expect(resolve('missing', '^628862')).toBeUndefined();
	});

	it('uses the card UID URI when the block is a synchronized card in the target file', () => {
		const resolve = createInternalLinkResolver(host({ cardPathOf: (uid) => (uid === 'acl-1234abcd' ? 'test/test1.md' : undefined) }));
		expect(resolve('test1', '^acl-1234abcd')).toBe(buildOpenObsidianUri({ vaultName: '若冰的知识库', filePath: 'test/test1.md', uid: 'acl-1234abcd' }));
	});

	it('uses the block URI for ordinary block IDs, even when the UID exists elsewhere', () => {
		const resolve = createInternalLinkResolver(host({ cardPathOf: () => 'other.md' }));
		expect(resolve('test1', '^628862')).toBe(buildOpenObsidianUri({ vaultName: '若冰的知识库', filePath: 'test/test1.md', block: '628862' }));
	});

	it('uses the heading URI for heading subpaths', () => {
		const resolve = createInternalLinkResolver(host());
		expect(resolve('test1', '标题 一')).toBe(buildOpenObsidianUri({ vaultName: '若冰的知识库', filePath: 'test/test1.md', heading: '标题 一' }));
	});

	it('falls back to opening the note when the anchor cannot form a valid URI', () => {
		const resolve = createInternalLinkResolver(host());
		expect(resolve('test1', '^bad block')).toBe(buildOpenNoteUri('若冰的知识库', 'test/test1.md'));
		expect(resolve('test1', '^')).toBe(buildOpenNoteUri('若冰的知识库', 'test/test1.md'));
	});
});