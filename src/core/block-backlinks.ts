export function blockIdAt(line: string, column?: number): string | undefined {
	const match = /(?:^|\s)(\^[a-zA-Z0-9-]+)\s*$/u.exec(line);
	const token = match?.[1];
	if (!token) return;
	const start = line.lastIndexOf(token);
	if (column !== undefined && (column < start || column > start + token.length)) return;
	return token.slice(1);
}

interface Reference {
	link: string;
	position: { start: { line: number; col: number } };
}

export interface BlockBacklink {
	path: string;
	line: number;
	col: number;
}

export function findBlockBacklinks(
	target: string, id: string, sources: Iterable<string>,
	cache: (path: string) => { links?: Reference[]; embeds?: Reference[] } | null,
	resolve: (path: string, source: string) => string | undefined,
): BlockBacklink[] {
	const results: BlockBacklink[] = [];
	for (const path of sources) {
		const data = cache(path);
		if (!data) continue;
		for (const ref of [...data.links ?? [], ...data.embeds ?? []]) {
			const hash = ref.link.indexOf('#');
			if (hash < 0 || ref.link.slice(hash) !== '#^' + id) continue;
			const destination = hash === 0 ? path : resolve(ref.link.slice(0, hash), path);
			if (destination === target) results.push({ path, ...ref.position.start });
		}
	}
	return results.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.col - b.col);
}
