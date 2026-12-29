export function bindCardSelection<T>(
	targets: readonly T[], toggle: HTMLInputElement, boxes: HTMLInputElement[], onCount: (count: number) => void,
) {
	const items = () => targets.filter((_, index) => boxes[index]?.checked);
	const update = () => {
		const count = items().length;
		toggle.checked = count > 0 && count === targets.length;
		toggle.indeterminate = count > 0 && !toggle.checked;
		onCount(count);
	};
	for (const box of boxes) {
		box.checked = targets.length === 1;
		box.onchange = update;
	}
	toggle.onchange = () => {
		for (const box of boxes) box.checked = toggle.checked;
		update();
	};
	return { items, update };
}
