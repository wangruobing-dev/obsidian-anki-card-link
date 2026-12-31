import { QuizDocument } from '../../src/services/quiz-document';

async function run(url, answers) {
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
	doc.close();
	return summary;
}

globalThis.aclRunPdf = run;
