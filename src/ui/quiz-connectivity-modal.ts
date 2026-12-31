import { Modal, type App } from 'obsidian';
import { probeModel, type QuizProbeResult } from '../services/quiz-ai';
import type { QuizModel, QuizVendor } from '../types';

interface RowState {
	status: 'idle' | 'running' | 'ok' | 'fail';
	ms?: number;
	reason?: string;
}

const TIMEOUT_MS = 30000;

function failureReason(result: QuizProbeResult, zh: boolean): string {
	if (result.status === 'http') return 'HTTP ' + result.httpStatus;
	if (result.status === 'timeout') return zh ? '超时（30 秒）' : 'Timeout (30s)';
	if (result.status === 'mismatch') return zh ? '已响应，但未按要求识别图片颜色' : 'Replied, but the image colour check failed';
	if (result.status === 'invalid') return zh ? '返回格式不兼容' : 'Unexpected response format';
	return result.reason ?? 'Request failed';
}

function seconds(ms: number | undefined): string {
	return ms === undefined ? '' : (ms / 1000).toFixed(2) + 's';
}

// Runs the image probe for every model of one vendor, showing progress,
// latency and the failure reason of each row.
export class QuizConnectivityModal extends Modal {
	private readonly states = new Map<string, RowState>();
	private readonly views = new Map<string, { pill: HTMLElement; latency: HTMLElement; reason: HTMLElement; button: HTMLButtonElement }>();
	private summary?: HTMLElement;
	private passed?: HTMLElement;
	private counts?: HTMLElement;
	private bar?: HTMLElement;
	private notice?: HTMLElement;
	private generation = 0;
	private closed = false;

	constructor(app: App, private readonly vendor: QuizVendor, private readonly key: string | null, private readonly zh: boolean) {
		super(app);
		this.modalEl.addClass('acl-connectivity');
	}

	override onOpen(): void {
		const zh = this.zh;
		this.setTitle(zh ? '连通性测试' : 'Connectivity test');
		const head = this.contentEl.createDiv({ cls: 'acl-connectivity-head' });
		head.createDiv({ cls: 'acl-connectivity-vendor', text: this.vendor.name || this.vendor.endpoint });
		head.createDiv({ cls: 'setting-item-description', text: this.vendor.endpoint || (zh ? '未填写 API 地址' : 'No API URL') });
		if (!this.vendor.endpoint || this.key === null) {
			this.notice = this.contentEl.createDiv({ cls: 'mod-warning', text: !this.vendor.endpoint
				? (zh ? '请先填写 API 地址和密钥。' : 'Fill in the API URL and key first.')
				: (zh ? '无法读取密钥，请在设置中重新关联。' : 'Cannot read the key. Relink it in settings.') });
			return;
		}
		const card = this.contentEl.createDiv({ cls: 'acl-connectivity-summary' });
		const left = card.createDiv({ cls: 'acl-connectivity-fraction' });
		this.passed = left.createDiv({ cls: 'acl-connectivity-passed' });
		left.createDiv({ cls: 'acl-connectivity-caption', text: zh ? '通过' : 'passed' });
		const middle = card.createDiv({ cls: 'acl-connectivity-progress' });
		this.summary = middle.createDiv({ cls: 'acl-connectivity-counts' });
		const track = middle.createDiv({ cls: 'acl-connectivity-track' });
		this.bar = track.createDiv({ cls: 'acl-connectivity-bar' });
		this.counts = middle.createDiv({ cls: 'acl-connectivity-counts' });
		const rerun = card.createEl('button', { text: zh ? '重新测试' : 'Retest', type: 'button', cls: 'mod-cta' });
		rerun.onclick = () => void this.runAll();

		const list = this.contentEl.createDiv({ cls: 'acl-connectivity-list' });
		for (const model of this.vendor.models) {
			this.states.set(model.id, { status: 'idle' });
			this.renderRow(list, model);
		}
		if (!this.vendor.models.length) {
			list.createDiv({ cls: 'setting-item-description', text: zh ? '还没有模型，请先拉取或手动添加。' : 'No models yet. Fetch or add one first.' });
		}
		this.refresh();
		void this.runAll();
	}

	private renderRow(list: HTMLElement, model: QuizModel): void {
		const zh = this.zh;
		const row = list.createDiv({ cls: 'acl-connectivity-row' });
		const info = row.createDiv({ cls: 'acl-connectivity-model' });
		info.createDiv({ cls: 'acl-connectivity-model-name', text: model.label || model.modelId });
		info.createDiv({ cls: 'acl-connectivity-model-id', text: model.modelId || '—' });
		const side = row.createDiv({ cls: 'acl-connectivity-side' });
		const latency = side.createSpan({ cls: 'acl-connectivity-latency' });
		const pill = side.createSpan({ cls: 'acl-status-pill' });
		const button = side.createEl('button', { text: zh ? '测试' : 'Test', type: 'button' });
		const reason = row.createDiv({ cls: 'acl-connectivity-reason' });
		button.onclick = () => void this.testOne(model, ++this.generation);
		this.views.set(model.id, { pill, latency, reason, button });
	}

	private async runAll(): Promise<void> {
		if (!this.vendor.endpoint || this.key === null) return;
		const run = ++this.generation;
		for (const model of this.vendor.models) this.states.set(model.id, { status: 'idle' });
		this.refresh();
		for (const model of this.vendor.models) {
			if (this.closed || run !== this.generation) return;
			await this.probe(model, run);
		}
	}

	private async testOne(model: QuizModel, run: number): Promise<void> {
		if (this.closed || run !== this.generation) return;
		await this.probe(model, run);
	}

	private async probe(model: QuizModel, run: number): Promise<void> {
		const state = { status: 'running' } as RowState;
		this.states.set(model.id, state);
		this.refreshRow(model.id);
		this.refresh();
		const result = await probeModel(this.vendor.endpoint, this.key ?? '', model.modelId, model.effort,
			{ style: model.style, api: this.vendor.api }, undefined, TIMEOUT_MS);
		if (this.closed || run !== this.generation) return;
		this.states.set(model.id, result.status === 'ok'
			? { status: 'ok', ms: result.ms }
			: { status: 'fail', ms: result.ms, reason: failureReason(result, this.zh) });
		this.refreshRow(model.id);
		this.refresh();
	}

	private refreshRow(id: string): void {
		const view = this.views.get(id);
		if (!view) return;
		const state = this.states.get(id) ?? { status: 'idle' };
		const zh = this.zh;
		view.pill.removeClass('mod-ok', 'mod-error', 'mod-running');
		if (state.status === 'running') {
			view.pill.setText(zh ? '测试中…' : 'Testing…');
			view.pill.addClass('mod-running');
		} else if (state.status === 'ok') {
			view.pill.setText(zh ? '正常' : 'OK');
			view.pill.addClass('mod-ok');
		} else if (state.status === 'fail') {
			view.pill.setText(zh ? '异常' : 'Failed');
			view.pill.addClass('mod-error');
		} else {
			view.pill.setText(zh ? '待测试' : 'Pending');
		}
		view.latency.setText(seconds(state.ms));
		view.reason.setText(state.status === 'fail' ? state.reason ?? '' : '');
		view.button.disabled = state.status === 'running';
	}

	private refresh(): void {
		const states = [...this.states.values()];
		const total = states.length;
		const done = states.filter(state => state.status === 'ok' || state.status === 'fail').length;
		const ok = states.filter(state => state.status === 'ok').length;
		const failed = states.filter(state => state.status === 'fail').length;
		const zh = this.zh;
		if (this.passed) this.passed.setText(ok + '/' + total);
		if (this.summary) this.summary.setText(zh ? ok + ' 个正常，' + failed + ' 个异常' : ok + ' OK, ' + failed + ' failed');
		if (this.counts) this.counts.setText(zh ? '已测试 ' + done + ' / ' + total : 'Tested ' + done + ' / ' + total);
		if (this.bar) this.bar.style.width = total ? (done / total * 100).toFixed(1) + '%' : '0%';
	}

	override onClose(): void {
		this.closed = true;
		this.generation++;
		this.contentEl.empty();
	}
}
