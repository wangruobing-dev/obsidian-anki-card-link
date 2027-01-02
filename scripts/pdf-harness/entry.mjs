import { QuizDocument } from '../../src/services/quiz-document';

async function run(url, answers, preview = false) {
	const response = await fetch(url);
	if (!response.ok) throw Error('HTTP ' + response.status);
	const bytes = new Uint8Array(await response.arrayBuffer());
	const doc = new QuizDocument();
	const progress = [];
	const items = await doc.pdf(bytes, answers, message => progress.push(message));
	const summary = {
		progress,
		count: items.length,
		figures: items.filter(item => item.figure).length,
		images: doc.images.length,
		items: items.map(item => ({
			stem: item.stem,
			options: item.options,
			answer: item.answer,
			explanation: item.explanation.slice(0, 120),
			page: item.page,
			figure: !!item.figure,
			review: item.review,
			manualOnly: !!item.manualOnly,
			hasRegion: !!item.region,
			tokens: (item.stem + ' ' + item.options.join(' ') + ' ' + item.explanation).match(/⟦img:\d+⟧/gu) ?? [],
		})),
	};
	if (preview) {
		const sheet = document.createElement('canvas');
		sheet.width = 1280;
		sheet.height = Math.ceil(items.length / 2) * 155;
		const ctx = sheet.getContext('2d');
		ctx.fillStyle = 'white';
		ctx.fillRect(0, 0, sheet.width, sheet.height);
		ctx.fillStyle = 'black';
		ctx.font = '15px sans-serif';
		for (const [i, item] of summary.items.entries()) {
			const x = i % 2 * 640, y = Math.floor(i / 2) * 155;
			ctx.fillText(String(i + 1), x, y + 20);
			for (const [j, token] of item.tokens.entries()) {
				const img = new Image();
				img.src = doc.images[Number(token.match(/\d+/u)[0])].url;
				await img.decode();
				const scale = Math.min(140 / img.height, (j ? 61 : item.tokens.length > 1 ? 340 : 580) / img.width);
				ctx.drawImage(img, x + (j ? 370 + (j - 1) * 65 : 25), y, img.width * scale, img.height * scale);
			}
		}
		summary.preview = sheet.toDataURL();
	}
	doc.close();
	return summary;
}

globalThis.aclRunPdf = run;
