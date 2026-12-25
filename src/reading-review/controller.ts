import { Component, Platform, type App } from 'obsidian';
import {
	replacePlainClozes,
	replaceCodeTextWithMask,
	replaceTextWithMask,
	setMaskRevealed,
	wrapRenderedTextWithMask,
	type ReadingReviewMaskLabels,
} from './mask-dom';
import type { ReadingReviewMask, ReadingReviewMaskKind, ReadingReviewModel } from './mask-model';

export interface ReadingReviewControllerOptions {
	sourcePath: string;
	model: ReadingReviewModel;
	labels: ReadingReviewMaskLabels;
	edgeTapEnabled: boolean;
}

export class ReadingReviewController extends Component {
	private readonly rendered = new Map<string, WeakRef<HTMLElement>>();
	private readonly revealedBacks = new Set<string>();
	private readonly openGroups = new Set<string>();
	private options: ReadingReviewControllerOptions;
	private pointerStart?: { id: number; x: number; y: number; target: Element | null };

	constructor(
		private readonly app: App,
		readonly rootEl: HTMLElement,
		options: ReadingReviewControllerOptions,
	) {
		super();
		this.options = options;
		this.rootEl.classList.add('acl-review-root');
	}

	override onload(): void {
		this.registerDomEvent(this.rootEl, 'click', (event) => this.handleMaskActivation(event));
		this.registerDomEvent(this.rootEl, 'keydown', (event) => this.handleMaskActivation(event));
		this.registerDomEvent(this.rootEl, 'pointerdown', (event) => this.handlePointerDown(event));
		this.registerDomEvent(this.rootEl, 'pointerup', (event) => this.handlePointerUp(event));
		this.registerDomEvent(this.rootEl, 'pointercancel', () => {
			this.pointerStart = undefined;
		});
	}

	override onunload(): void {
		this.rootEl.classList.remove('acl-review-root');
	}

	updateOptions(options: ReadingReviewControllerOptions): void {
		const changed = this.options.sourcePath !== options.sourcePath || this.options.model !== options.model;
		this.options = options;
		if (!changed) return;
		this.rendered.clear();
		this.revealedBacks.clear();
		this.openGroups.clear();
		this.rootEl.querySelectorAll('[data-acl-review-processed]').forEach((element) => {
			delete (element as HTMLElement).dataset.aclReviewProcessed;
		});
	}

	async processElement(el: HTMLElement, masks: readonly ReadingReviewMask[]): Promise<void> {
		if (el.dataset.aclReviewProcessed === 'true') return;
		const pending = masks.filter((mask) => {
			if (mask.cardType === 'choice' && mask.kind === 'back') return true;
			const existing = this.rendered.get(mask.id)?.deref();
			return !existing || !this.rootEl.contains(existing);
		});
		const handled = replacePlainClozes(el, pending, this.options.labels, this.rendered);
		for (const mask of pending.slice(handled)) {
			if (mask.kind === 'back') {
				wrapRenderedTextWithMask(el, mask, this.options.labels);
				continue;
			}
			if (mask.renderAsCode) {
				await replaceCodeTextWithMask(
					this.app,
					el,
					mask,
					this.options.sourcePath,
					this,
					this.options.labels,
				);
				continue;
			}
			await replaceTextWithMask(
				this.app,
				el,
				mask.matchText,
				mask,
				this.options.sourcePath,
				this,
				this.options.labels,
			);
		}
		if (handled < pending.length) {
			for (const element of Array.from(el.querySelectorAll<HTMLElement>('[data-acl-review-mask-id]'))) {
				const id = element.dataset.aclReviewMaskId;
				if (!id) continue;
				if (element.dataset.aclReviewKind === 'back') {
					if (this.revealedBacks.has(id)) setMaskRevealed(element, true);
				} else this.rendered.set(id, new WeakRef(element));
				const group = element.dataset.aclGroup;
				if (group && this.openGroups.has(group)) setMaskRevealed(element, true);
			}
		}
		el.dataset.aclReviewProcessed = 'true';
	}

	revealNext(kind: ReadingReviewMaskKind): boolean {
		const next = this.getMasks(kind).find((el) => !el.classList.contains('acl-review-mask--continuation') && !el.classList.contains('acl-review-mask--revealed'));
		if (!next) {
			return false;
		}
		this.revealMask(next.dataset.aclReviewMaskId ?? '');
		return true;
	}

	toggleAll(kind: ReadingReviewMaskKind): boolean {
		const masks = this.getMasks(kind);
		if (masks.length === 0) {
			return false;
		}
		const reveal = masks.some((element) => !element.classList.contains('acl-review-mask--revealed'));
		for (const element of masks) {
			this.setOpen(element, reveal);
		}
		return true;
	}

	private setOpen(element: HTMLElement, reveal: boolean): void {
		const id = element.dataset.aclReviewMaskId;
		if (id && element.dataset.aclReviewKind === 'back') {
			if (reveal) this.revealedBacks.add(id);
			else this.revealedBacks.delete(id);
		}
		const group = element.dataset.aclGroup;
		if (group) {
			if (reveal) this.openGroups.add(group);
			else this.openGroups.delete(group);
		}
		setMaskRevealed(element, reveal);
		if (!reveal && group) {
			element.querySelectorAll<HTMLElement>('[data-acl-review-kind="cloze"]').forEach((child) => setMaskRevealed(child, false));
		}
	}

	private masksById(id: string): HTMLElement[] {
		if (!/^[\w-]+$/u.test(id)) return [];
		const scope = this.getScopeEl();
		const element = this.rendered.get(id)?.deref();
		const group = element?.dataset.aclGroup;
		if (group && /^mixed-\d+$/u.test(group)) return Array.from(scope.querySelectorAll<HTMLElement>('[data-acl-group="' + group + '"]'));
		if (scope === this.rootEl && element && element.dataset.aclReviewKind !== 'back' && scope.contains(element)) return [element];
		return Array.from(scope.querySelectorAll<HTMLElement>(`.acl-review-mask[data-acl-review-mask-id="${id}"]`));
	}

	revealMask(maskId: string): void {
		for (const element of this.masksById(maskId)) this.setOpen(element, true);
	}

	toggleMask(maskId: string): void {
		const masks = this.masksById(maskId);
		const reveal = masks.some((element) => !element.classList.contains('acl-review-mask--revealed'));
		for (const element of masks) this.setOpen(element, reveal);
	}

	private getMasks(kind: ReadingReviewMaskKind): HTMLElement[] {
		const elements = Array.from(this.getScopeEl().querySelectorAll<HTMLElement>(`.acl-review-mask[data-acl-review-kind="${kind}"]`));
		return elements.filter((el) => !el.parentElement?.closest('[data-acl-group]:not(.acl-review-mask--revealed)'));
	}

	private getScopeEl(): HTMLElement {
		return this.rootEl.closest<HTMLElement>(
			'.markdown-preview-view, .markdown-reading-view, .workspace-leaf-content, .view-content',
		) ?? this.rootEl;
	}

	private handlePointerDown(event: PointerEvent): void {
		if (!Platform.isMobile || !this.options.edgeTapEnabled || event.pointerType === 'mouse') {
			return;
		}
		this.pointerStart = { id: event.pointerId, x: event.clientX, y: event.clientY, target: event.target as Element | null };
	}

	private handleMaskActivation(event: MouseEvent | KeyboardEvent): void {
		if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') {
			return;
		}
		const target = event.target as Element | null;
		const mask = target?.closest<HTMLElement>('.acl-review-mask');
		if (mask === undefined || mask === null || !this.rootEl.contains(mask)) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		this.toggleMask(mask.dataset.aclReviewMaskId ?? '');
	}

	private handlePointerUp(event: PointerEvent): void {
		const start = this.pointerStart;
		this.pointerStart = undefined;
		if (start === undefined || start.id !== event.pointerId || !this.options.edgeTapEnabled) {
			return;
		}
		if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 12 || isExcludedEdgeTarget(start.target)) {
			return;
		}
		const selection = window.getSelection();
		if (selection !== null && !selection.isCollapsed) {
			return;
		}
		const bounds = this.rootEl.getBoundingClientRect();
		const ratio = (event.clientX - bounds.left) / bounds.width;
		if (ratio >= 0 && ratio <= 0.11 && this.revealNext('cloze')) {
			event.preventDefault();
		} else if (ratio >= 0.89 && ratio <= 1 && this.revealNext('back')) {
			event.preventDefault();
		}
	}
}

export class ReadingReviewControllerRegistry {
	private readonly controllers = new Map<HTMLElement, ReadingReviewController>();

	constructor(private readonly app: App) {}

	getOrCreate(rootEl: HTMLElement, options: ReadingReviewControllerOptions): ReadingReviewController {
		let controller = this.controllers.get(rootEl);
		if (controller === undefined) {
			controller = new ReadingReviewController(this.app, rootEl, options);
			this.controllers.set(rootEl, controller);
			controller.load();
		} else {
			controller.updateOptions(options);
		}
		return controller;
	}

	get(rootEl: HTMLElement): ReadingReviewController | undefined {
		return this.controllers.get(rootEl);
	}

	getForContainer(containerEl: HTMLElement): ReadingReviewController | undefined {
		for (const controller of this.controllers.values()) {
			if (controller.rootEl === containerEl
				|| controller.rootEl.contains(containerEl)
				|| containerEl.contains(controller.rootEl)) {
				return controller;
			}
		}
		return undefined;
	}

	clear(): void {
		for (const controller of this.controllers.values()) {
			controller.unload();
		}
		this.controllers.clear();
	}
}

function isExcludedEdgeTarget(target: Element | null): boolean {
	return target?.closest('a, button, input, textarea, select, code, pre, .acl-review-mask') !== null;
}
