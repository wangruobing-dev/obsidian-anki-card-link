// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { App, TFile } from 'obsidian';
import { DEFAULT_SETTINGS } from '../src/settings';
import { ReadingReviewControllerRegistry } from '../src/reading-review/controller';
import { prepareReadingReview, processReadingReviewSection } from '../src/reading-review/markdown-processor';
import * as model from '../src/reading-review/mask-model';

const renderMarkdown = vi.hoisted(() => vi.fn());

vi.mock('obsidian', () => ({
	App: class {},
	TFile: class {},
	Component: class { load() {} },
	getAllTags: () => ['#anki-card-link'],
	MarkdownRenderer: { render: renderMarkdown },
}));

const makeElement = (tag: string) => document.createElementNS('http://www.w3.org/1999/xhtml', tag);
vi.stubGlobal('createEl', makeElement);
vi.stubGlobal('createSpan', () => makeElement('span'));
vi.stubGlobal('createDiv', () => makeElement('div'));

function setup() {
	renderMarkdown.mockClear();
	const app = new App();
	const file = new TFile();
	const root = createDiv();
	const registry = new ReadingReviewControllerRegistry(app);
	const settings = { ...DEFAULT_SETTINGS };
	const host = { app, settings, resolveReadingReviewRoot: () => root };
	function setSource(source: string) {
		Object.assign(app, {
			vault: { getAbstractFileByPath: () => file, cachedRead: async () => source },
			metadataCache: { getFileCache: () => ({}) },
		});
	}
	async function render(source: string, text: string, line: number | null) {
		setSource(source);
		const el = createEl('p');
		el.textContent = text;
		root.append(el);
		await processReadingReviewSection(host, registry, el, {
			docId: 'doc', sourcePath: 'note.md', frontmatter: null, addChild: vi.fn(),
			getSectionInfo: () => line === null ? null : { text: source, lineStart: line, lineEnd: line },
		});
		return el;
	}
	return { render, settings, root, registry, host, file, setSource };
}

describe('reading review section processing', () => {
	it('uses one reveal action for the whole explanation including late sections', async () => {
		const { render, root, registry } = setup();
		const source = '题目【A】\n- 甲\n- 乙\n【解析】重点\n\n4. 对比选项\n\n> 结论\n---';
		await render(source, '【解析】重点', 3);
		await render(source, '对比选项', 5);
		const controller = registry.get(root);
		expect(controller?.revealNext('back')).toBe(true);
		await render(source, '结论', 7);
		expect(root.querySelectorAll('[role=button]')).toHaveLength(1);
		expect(root.querySelectorAll('.acl-review-mask--revealed')).toHaveLength(3);
		expect(controller?.revealNext('back')).toBe(false);
		controller?.toggleMask(root.querySelector<HTMLElement>('.acl-review-mask')?.dataset.aclReviewMaskId ?? '');
		expect(root.querySelectorAll('.acl-review-mask--revealed')).toHaveLength(0);
		expect(controller?.toggleAll('back')).toBe(true);
		expect(root.querySelectorAll('.acl-review-mask--revealed')).toHaveLength(3);
	});

	it('prepares a large note once, consumes masks once and never reuses a revealed node', async () => {
		const { file, host, setSource, render, root, registry } = setup();
		const source = '{{c1::甲}} {{c1::乙}}';
		setSource(source);
		file.stat = { size: 500000, ctime: 0, mtime: 0 };
		const build = vi.spyOn(model, 'buildReadingReviewModel');
		await prepareReadingReview(host, file, () => true);
		expect(build).toHaveBeenCalledTimes(1);
		const first = await render(source, source, 0);
		expect(first.textContent).toBe('甲 乙');
		const controller = registry.get(root);
		controller?.revealNext('cloze');
		expect(first.querySelector('.acl-review-mask--revealed')?.textContent).toBe('甲');
		controller?.toggleMask('card-0-cloze-0');
		expect(first.querySelector('.acl-review-mask--revealed')).toBeNull();
		controller?.revealNext('cloze');
		first.remove();
		const second = await render(source, source, 0);
		expect(second.querySelector('.acl-review-mask--revealed')).toBeNull();
		expect(first.textContent).toBe('甲 乙');
		expect(build).toHaveBeenCalledTimes(1);
		build.mockRestore();
	});

	it('discards preparation after switching files and rechecks edits before rendering', async () => {
		const { host, file, setSource, render } = setup();
		file.stat = { size: 500000, ctime: 0, mtime: 0 };
		setSource('{{c1::旧}}');
		const build = vi.spyOn(model, 'buildReadingReviewModel');
		await prepareReadingReview(host, file, vi.fn().mockReturnValueOnce(true).mockReturnValue(false));
		expect(build).not.toHaveBeenCalled();
		await prepareReadingReview(host, file, () => true);
		const updated = await render('{{c1::新}}', '{{c1::新}}', 0);
		expect(updated.textContent).toBe('新');
		expect(build).toHaveBeenCalledTimes(2);
		build.mockRestore();
	});

	it('shares a parse across sections and refreshes it on content and syntax changes', async () => {
		const build = vi.spyOn(model, 'buildReadingReviewModel');
		const { render, settings } = setup();
		const source = '{{c1::甲}}\n\n{{c1::乙}}';
		await render(source, '{{c1::甲}}', 0);
		const second = await render(source, '{{c1::乙}}', 2);
		expect(second.textContent).toBe('乙');
		expect(build).toHaveBeenCalledTimes(1);
		const changed = await render('{{c1::丙}}', '{{c1::丙}}', 0);
		expect(changed.textContent).toBe('丙');
		settings.singleLineSeparators = '=>';
		await render('{{c1::丙}}', '{{c1::丙}}', 0);
		expect(build).toHaveBeenCalledTimes(3);
		build.mockRestore();
	});

	it('masks repeated plain answers without Markdown renders and supports detached replacements', async () => {
		const { render, root, registry } = setup();
		const source = '前{{c1::甲::提示}}中{{c1::甲}}后';
		const el = await render(source, source, null);
		expect(el.textContent).toBe('前甲提示中甲后');
		expect(renderMarkdown).not.toHaveBeenCalled();
		expect(registry.get(root)?.revealNext('cloze')).toBe(true);
		expect(el.querySelectorAll('.acl-review-mask--revealed')).toHaveLength(1);
		el.remove();
		const replacement = await render(source, source, 0);
		expect(replacement.querySelectorAll('.acl-review-mask')).toHaveLength(2);
	});

	it('finds matching clozes without line numbers and skips unrelated fragments', async () => {
		const { render } = setup();
		const source = '{{c1::甲}}\n\n{{c1::乙}}';
		const el = await render(source, '{{c1::乙}}', null);
		expect(el.textContent).toBe('乙');
		expect(renderMarkdown).not.toHaveBeenCalled();
		const unrelated = await render(source, '其他段落', null);
		expect(unrelated.dataset.aclReviewProcessed).toBeUndefined();
	});

	it('keeps Markdown rendering for rich answers after a plain cloze', async () => {
		const { render } = setup();
		const source = '{{c1::甲}} {{c2::**乙**}}';
		const el = await render(source, source, 0);
		expect(el.querySelectorAll('.acl-review-mask')).toHaveLength(2);
		expect(renderMarkdown.mock.calls.at(-1)?.[1]).toBe('**乙**');
	});
});
