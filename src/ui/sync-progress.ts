import { Notice } from 'obsidian';

export async function withSyncProgress<T>(
	label: string,
	run: (advance: () => void) => Promise<T>,
	total?: number,
): Promise<T> {
	const fragment = new DocumentFragment();
	const title = createDiv();
	title.className = 'anki-card-link-sync-active';
	title.textContent = label;
	fragment.append(title);
	const meter = createEl('progress');
	let completed = 0;
	function render() {
		if (total === undefined) return;
		meter.value = completed;
		title.textContent = label + ' ' + completed + '/' + total + ' · ' + Math.floor(completed * 100 / total) + '%';
	}
	if (total !== undefined) {
		meter.max = total;
		meter.setAttribute('aria-label', label);
		meter.className = 'anki-card-link-sync-meter';
		fragment.append(meter);
		render();
	}
	const notice = new Notice(fragment, 0);
	try {
		return await run(() => {
			completed++;
			render();
		});
	} finally {
		notice.hide();
	}
}
