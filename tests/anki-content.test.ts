import { describe, expect, it } from 'vitest';
import { toAnkiHtml } from '../src/core/anki-content';
import { createInternalLinkResolver } from '../src/services/internal-link-resolver';

describe('Anki HTML content conversion', () => {
	const mark = (text: string, background = '#ffe69a'): string => `<mark style="background-color: ${background}; color: #1f1f1f;">${text}</mark>`;
	it.each([
		['🔴', '🟥', '红色', '#fb7b8c'],
		['🟠', '🟧', '橙色', '#ff9c47'],
		['🟡', '🟨', '黄色', '#f6de55'],
		['🟢', '🟩', '绿色', '#5ed8a2'],
		['🔵', '🟦', '蓝色', '#65b8fa'],
		['🟣', '🟪', '紫色', '#c199f6'],
	])('renders Obsidian color markers %s and %s as the same background', (circle, square, label, background) => {
		expect(toAnkiHtml(`==${circle}${label}== ==${square}${label}==`))
			.toBe(`${mark(label, background)} ${mark(label, background)}`);
	});

	it.each([
		['==🟣**重点** {{c1::答案}}==', mark('<strong>重点</strong> {{c1::答案}}', '#c199f6')],
		['{{c1::==🔴答案==}}', `{{c1::${mark('答案', '#fb7b8c')}}}`],
		['[==🔵来源==](https://example.com/==🟢path==)', `<a href="https://example.com/==🟢path==">${mark('来源', '#65b8fa')}</a>`],
		['`==🔴原文==` $x==🔵y==$ ==🟢重点==', `<code>==🔴原文==</code> \\(x==🔵y==\\) ${mark('重点', '#5ed8a2')}`],
		['==🔴内容🔵== ==内容🔵== ==🟤棕色== 🔴', `${mark('内容🔵', '#fb7b8c')} ${mark('内容🔵')} ${mark('🟤棕色')} 🔴`],
		['==🔴==', mark('', '#fb7b8c')],
		[String.raw`\==🔴原文\==`, '==🔴原文=='],
		['==🔴未闭合\n内容==', '==🔴未闭合<br>内容=='],
	])('preserves inline formatting and literal text around color markers: %s', (source, expected) => {
		expect(toAnkiHtml(source)).toBe(expected);
	});

	it.each([
		['111==33==', `111${mark('33')}`],
		['== 内容 == 和 ==中文==', `${mark(' 内容 ')} 和 ${mark('中文')}`],
		['=="firstDeptCode": "122", "queryType": "1",==', mark('&quot;firstDeptCode&quot;: &quot;122&quot;, &quot;queryType&quot;: &quot;1&quot;,')],
		['发森森==\n==下一行==', `发森森==<br>${mark('下一行')}`],
		['==未闭合\n内容==', '==未闭合<br>内容=='],
		['====', '===='],
		[String.raw`\==文字\==`, '==文字=='],
		[String.raw`\\==文字==`, `\\${mark('文字')}`],
		['==**重点** {{c1::答案}}==', mark('<strong>重点</strong> {{c1::答案}}')],
		['{{c1::==答案==}}', `{{c1::${mark('答案')}}}`],
		['==<script>&==', mark('&lt;script&gt;&amp;')],
		['[==来源==](https://example.com/?q===value==)', `<a href="https://example.com/?q===value==">${mark('来源')}</a>`],
		['==[来源](https://example.com)==', mark('<a href="https://example.com">来源</a>')],
		['`==code==` ==重点==', `<code>==code==</code> ${mark('重点')}`],
		['$x==y$ ==重点==', `\\(x==y\\) ${mark('重点')}`],
		['$$x==y$$', '\\[x==y\\]'],
		[String.raw`$$a\\b==c$$`, String.raw`\[a\\b==c\]`],
		[String.raw`$x\=y$`, String.raw`\(x\=y\)`],
		['==a $$x=1\ny=2$$ b==', '==a \\[x=1\ny=2\\] b=='],
		['==a $$\nx=1\n$$ b==', '==a \\[x=1\\] b=='],
		['![logo](https://example.com/==logo==.png)', '![logo](https://example.com/==logo==.png)'],
		['![[==missing==.png]]', '![[==missing==.png]]'],
	])('preserves highlight semantics: %s', (source, expected) => {
		expect(toAnkiHtml(source)).toBe(expected);
	});

	it('protects highlight markers in fenced code and image references', () => {
		expect(toAnkiHtml('```text\n==code==\n```')).toContain('<code class="language-text">==code==</code>');
		expect(toAnkiHtml('![[==image==.png]]', new Map([['==image==.png', '==media==.png']])))
			.toBe('<img src="==media==.png">');
	});

	it('keeps an empty optional field empty', () => {
		expect(toAnkiHtml('')).toBe('');
	});

	it('renders a shared article as a clickable link without interpreting query underscores as emphasis', () => {
		const url = 'https://www.xiaohongshu.com/explore/example?app_platform=ios&app_version=9.42&share_from_user_hidden=true&xsec_token=sample-token';
		expect(toAnkiHtml(`🔗 **链接**：[小红书](${url})`)).toBe(
			`🔗 <strong>链接</strong>：<a href="${url.replaceAll('&', '&amp;')}">小红书</a>`,
		);
	});

	it.each([
		['[中文](https://example.com/中文?q=%E4%B8%AD%E6%96%87#章节)', '<a href="https://example.com/中文?q=%E4%B8%AD%E6%96%87#章节">中文</a>'],
		['[括号](https://example.com/a_(b_(c))?q=(d))', '<a href="https://example.com/a_(b_(c))?q=(d)">括号</a>'],
		[String.raw`[转义\[标签\]](https://example.com/a\(b\)?q=1\&v=2)`, '<a href="https://example.com/a(b)?q=1&amp;v=2">转义[标签]</a>'],
		[String.raw`[\*文字\*](https://example.com)`, '<a href="https://example.com">*文字*</a>'],
		['[方括号 [文字]](http://example.com)', '<a href="http://example.com">方括号 [文字]</a>'],
		['[尖括号](<https://example.com/a b?q=x_y>)', '<a href="https://example.com/a%20b?q=x_y">尖括号</a>'],
		['[标题](https://example.com "说明 & 标题")', '<a href="https://example.com" title="说明 &amp; 标题">标题</a>'],
		["[标题](https://example.com '说明')", '<a href="https://example.com" title="说明">标题</a>'],
		['[标题](https://example.com (说明（中文）))', '<a href="https://example.com" title="说明（中文）">标题</a>'],
		[String.raw`[标题](https://example.com "说明 \"引号\"")`, '<a href="https://example.com" title="说明 &quot;引号&quot;">标题</a>'],
		['[加粗 **文字** 与 `code`](https://example.com)', '<a href="https://example.com">加粗 <strong>文字</strong> 与 <code>code</code></a>'],
		['[网址公式](https://example.com/?q=$x^2$)', '<a href="https://example.com/?q=$x^2$">网址公式</a>'],
		['[表格](https://example.com/?q=a|b)', '<a href="https://example.com/?q=a|b">表格</a>'],
	])('renders inline link %s', (source, html) => {
		expect(toAnkiHtml(source)).toBe(html);
	});

	it('renders several links in blocks and preserves formatting around them', () => {
		expect(toAnkiHtml('**[甲](https://a.example)** 与 [乙](http://b.example)\n\n> [引用](https://c.example)')).toBe(
			'<strong><a href="https://a.example">甲</a></strong> 与 <a href="http://b.example">乙</a><br><blockquote><a href="https://c.example">引用</a></blockquote>',
		);
		expect(toAnkiHtml('| 来源 | 说明 |\n| --- | --- |\n| [来源](https://example.com/?a=x|y) | 正文 |'))
			.toContain('<a href="https://example.com/?a=x|y">来源</a>');
	});

	it.each([
		'[查看来源]([https://example.com](https://v.douyin.com/example/))',
		'[外层 [内层](https://inner.example)](https://outer.example)',
		'[脚本](javascript:alert(1))',
		'[本地](../note.md)',
		'[错误](https://)',
	])('leaves unsupported or malformed links as text: %s', (source) => {
		expect(toAnkiHtml(source)).toBe(source);
	});

	it('escapes link attributes and label HTML without creating executable attributes', () => {
		expect(toAnkiHtml('[<img src=x onerror=alert(1)>](<https://example.com/?q="onclick="test>)')).toBe(
			'<a href="https://example.com/?q=&quot;onclick=&quot;test">&lt;img src=x onerror=alert(1)&gt;</a>',
		);
	});

	it('keeps links inside code and math literal while rendering adjacent links and Cloze content', () => {
		const link = '[来源](https://example.com/?a_b=c_d)';
		const anchor = '<a href="https://example.com/?a_b=c_d">来源</a>';
		expect(toAnkiHtml(`\`${link}\` ${link}`)).toBe(`<code>${link}</code> ${anchor}`);
		expect(toAnkiHtml(`~~~text\n${link}\n~~~\n${link}`)).toContain(`<code class="language-text">${link}</code></pre></div>${anchor}`);
		expect(toAnkiHtml(`$$x + ${link}$$`)).toBe(`\\[x + ${link}\\]`);
		expect(toAnkiHtml(`{{c1::${link}}} 与 $x^2$`)).toBe(`{{c1::${anchor}}} 与 \\(x^2\\)`);
		expect(toAnkiHtml(`![示意图](附件/a.png) ${link}`, new Map([['附件/a.png', 'media.png']]))).toBe(`<img src="media.png"> ${anchor}`);
		expect(toAnkiHtml('[![示意图](附件/a.png)](https://example.com)', new Map([['附件/a.png', 'media.png']])))
			.toBe('<a href="https://example.com"><img src="media.png"></a>');
		expect(toAnkiHtml('[价格](https://example.com/?price=$value) 与 $x^2$'))
			.toBe('<a href="https://example.com/?price=$value">价格</a> 与 \\(x^2\\)');
	});

	it('renders fenced code without synchronizing Markdown fence markers', () => {
		expect(toAnkiHtml('查找进程：\n```shell\nps -ef | grep [h]ealthcloud\n```')).toBe(
			'查找进程：<div style="text-align: center;"><pre style="display: inline-block; text-align: left;"><code class="language-shell">ps -ef | grep [h]ealthcloud</code></pre></div>',
		);
	});

	it('preserves code line breaks and escapes code as text', () => {
		expect(toAnkiHtml('```sql\nselect <column>\nfrom table_name;\n```')).toBe(
			'<div style="text-align: center;"><pre style="display: inline-block; text-align: left;"><code class="language-sql">select &lt;column&gt;\nfrom table_name;</code></pre></div>',
		);
	});

	it('renders plain line breaks but keeps code and tags with attributes escaped', () => {
		expect(toAnkiHtml('①甲<br>②乙<br/>③丙<BR />排序')).toBe('①甲<br>②乙<br>③丙<br>排序');
		expect(toAnkiHtml('`<br>`<br onclick=x>')).toBe('<code>&lt;br&gt;</code>&lt;br onclick=x&gt;');
	});

	it('keeps ordinary Markdown behavior and safely handles an unfinished code block', () => {
		expect(toAnkiHtml('Front\nBack')).toBe('Front<br>Back');
		expect(toAnkiHtml('```shell\nps -ef')).toBe('<div style="text-align: center;"><pre style="display: inline-block; text-align: left;"><code class="language-shell">ps -ef</code></pre></div>');
	});

	it('renders uploaded Obsidian images as Anki media images', () => {
		expect(
			toAnkiHtml(
				'答案 ![[Pasted image.png|320]]',
				new Map([['Pasted image.png', 'anki-card-link-12345678.png']]),
			),
		).toBe('答案 <img src="anki-card-link-12345678.png">');
	});

	it('renders uploaded standard Markdown images with angle-bracket destinations', () => {
		expect(
			toAnkiHtml(
				'解析\n![](<20260808224611081-46aab726.png>)',
				new Map([['20260808224611081-46aab726.png', 'anki-card-link-abcdef12.png']]),
			),
		).toBe('解析<br><img src="anki-card-link-abcdef12.png">');
	});

	it('uses the same decoded reference for Markdown image upload and rendering', () => {
		expect(
			toAnkiHtml(
				'![示意图](附件/Pasted%20image.png "标题")',
				new Map([['附件/Pasted image.png', 'anki-card-link-12345678.png']]),
			),
		).toBe('<img src="anki-card-link-12345678.png">');
	});

	it('keeps image-like text inside inline code as code', () => {
		expect(
			toAnkiHtml(
				'`![](<image.png>)`',
				new Map([['image.png', 'anki-card-link-12345678.png']]),
			),
		).toBe('<code>![](&lt;image.png&gt;)</code>');
	});

	it('renders inline Markdown styles without exposing their markers', () => {
		expect(toAnkiHtml('**解析：**\n时间复杂度是 `O(1)`，不是 ``O(n)``。')).toBe(
			'<strong>解析：</strong><br>时间复杂度是 <code>O(1)</code>，不是 <code>O(n)</code>。',
		);
		expect(toAnkiHtml('*斜体* __粗体__ ~~删除~~')).toBe('<em>斜体</em> <strong>粗体</strong> <s>删除</s>');
	});

	it('renders Markdown headings as real Anki HTML headings', () => {
		expect(toAnkiHtml('# 一级标题\n## 二级标题\n正文 {{c1::答案}}')).toBe(
			'<h1>一级标题</h1><h2>二级标题</h2>正文 {{c1::答案}}',
		);
	});

	it('converts display math to Anki MathJax delimiters', () => {
		expect(toAnkiHtml('$$P\\times(1+r)^n$$')).toBe('\\[P\\times(1+r)^n\\]');
	});

	it('keeps display math inside a Cloze so enhanced templates can typeset it', () => {
		expect(toAnkiHtml('$${{c1::P\\times(1+r)^n}}$$')).toBe('{{c1::\\[P\\times(1+r)^n\\]}}');
	});

	it('converts inline math without treating ordinary dollar text as math', () => {
		expect(toAnkiHtml('收益为 $r=10\\%$，价格为 $5')).toBe('收益为 \\(r=10\\%\\)，价格为 $5');
	});

	it('does not convert math-looking text inside code', () => {
		expect(toAnkiHtml('```text\n$$x^2$$\n```')).toContain('<code class="language-text">$$x^2$$</code>');
	});

	it('renders lists and blockquotes instead of exposing Markdown markers', () => {
		expect(toAnkiHtml('- 第一项\n- **第二项**\n\n> 引用')).toBe(
			'<ul><li>第一项</li><li><strong>第二项</strong></li></ul><br><blockquote>引用</blockquote>',
		);
	});

	it('renders a Markdown table as bordered Anki HTML and preserves Cloze markup', () => {
		expect(toAnkiHtml('| 灯神 | 发森森扥撒扥 |\n| --- | --- |\n| 发森森{{c1::扥撒扥}} | 是扥是扥收到 |')).toBe(
			'<table style="border-collapse: collapse; margin: 0.5em auto;"><thead><tr><th style="border: 1px solid currentColor; padding: 0.35em 0.6em;">灯神</th><th style="border: 1px solid currentColor; padding: 0.35em 0.6em;">发森森扥撒扥</th></tr></thead><tbody><tr><td style="border: 1px solid currentColor; padding: 0.35em 0.6em;">发森森{{c1::扥撒扥}}</td><td style="border: 1px solid currentColor; padding: 0.35em 0.6em;">是扥是扥收到</td></tr></tbody></table>',
		);
	});

	it('supports table alignment, inline styles, and escaped pipes', () => {
		expect(toAnkiHtml('名称 | 说明\n:--- | ---:\n**左侧** | `a|b` 与 A\\|B')).toContain(
			'<th style="border: 1px solid currentColor; padding: 0.35em 0.6em; text-align: left;">名称</th><th style="border: 1px solid currentColor; padding: 0.35em 0.6em; text-align: right;">说明</th>',
		);
		expect(toAnkiHtml('名称 | 说明\n:--- | ---:\n**左侧** | `a|b` 与 A\\|B')).toContain(
			'<td style="border: 1px solid currentColor; padding: 0.35em 0.6em; text-align: right;"><code>a|b</code> 与 A|B</td>',
		);
	});

	it('renders a table that follows ordinary text without requiring a blank line', () => {
		expect(toAnkiHtml('说明\n| 第一列 | 第二列 |\n| --- | --- |\n| A | B |')).toContain(
			'说明<table style="border-collapse: collapse; margin: 0.5em auto;">',
		);
	});
});

describe('Anki HTML internal link conversion', () => {
	const resolve = (target: string, subpath: string | undefined): string | undefined => {
		if (target === 'missing' || target === 'missing.md') return undefined;
		const file = target.length === 0 ? 'self.md' : target.endsWith('.md') ? target : `${target}.md`;
		return `obsidian://open?vault=V&file=${file}${subpath === undefined ? '' : `#${subpath}`}`;
	};
	const anchor = (file: string, label: string, subpath = ''): string =>
		`<a href="obsidian://open?vault=V&amp;file=${file}${subpath}">${label}</a>`;

	it.each([
		['[[test1]]', anchor('test1.md', 'test1')],
		['[[test1|别名]]', anchor('test1.md', '别名')],
		['[[test1#^628862]]', anchor('test1.md', 'test1#^628862', '#^628862')],
		['[[test1#标题]]', anchor('test1.md', 'test1#标题', '#标题')],
		['[[#本地标题]]', anchor('self.md', '#本地标题', '#本地标题')],
		['[[test1|**重点**]]', anchor('test1.md', '<strong>重点</strong>')],
		['[文字](test1.md)', anchor('test1.md', '文字')],
		['[文字](test1.md#^abc)', anchor('test1.md', '文字', '#^abc')],
		['[文字](<test 1.md>)', anchor('test 1.md', '文字')],
		['[文字](test%201.md)', anchor('test 1.md', '文字')],
	])('renders resolvable internal links as anchors: %s', (source, html) => {
		expect(toAnkiHtml(source, undefined, resolve)).toBe(html);
	});

	it.each([
		'[[missing]]',
		'[[missing#^628862]]',
		'[文字](missing.md)',
		'[邮件](mailto:a@b.c)',
		'[脚本](javascript:alert(1))',
	])('keeps unresolved or non-local targets as text: %s', (source) => {
		expect(toAnkiHtml(source, undefined, resolve)).toBe(source);
	});

	it('keeps wiki links literal when no resolver is provided', () => {
		expect(toAnkiHtml('[[test1]] 与 [文字](test1.md)')).toBe('[[test1]] 与 [文字](test1.md)');
	});

	it('does not convert embeds, code, fenced code or math-adjacent wiki links incorrectly', () => {
		expect(toAnkiHtml('![[test1]]', undefined, resolve)).toBe('![[test1]]');
		expect(toAnkiHtml('`[[test1]]`', undefined, resolve)).toBe('<code>[[test1]]</code>');
		expect(toAnkiHtml('```text\n[[test1]]\n```', undefined, resolve)).toContain('<code class="language-text">[[test1]]</code>');
		expect(toAnkiHtml('$x^2$ [[test1]]', undefined, resolve)).toBe(`\\(x^2\\) ${anchor('test1.md', 'test1')}`);
		expect(toAnkiHtml('{{c1::[[test1]]}}', undefined, resolve)).toBe(`{{c1::${anchor('test1.md', 'test1')}}}`);
	});

	it('renders wiki links inside highlights and tables with escaped alias pipes', () => {
		expect(toAnkiHtml('==[[test1]]==', undefined, resolve)).toBe(
			`<mark style="background-color: #ffe69a; color: #1f1f1f;">${anchor('test1.md', 'test1')}</mark>`,
		);
		expect(toAnkiHtml('| 链接 |\n| --- |\n| [[test1\\|别名]] |', undefined, resolve)).toContain(anchor('test1.md', '别名'));
	});

	it('keeps http links unchanged when a resolver is provided', () => {
		expect(toAnkiHtml('[来源](https://example.com/?a=1&b=2)', undefined, resolve))
			.toBe('<a href="https://example.com/?a=1&amp;b=2">来源</a>');
	});
});

describe('Anki HTML embed transclusion', () => {
	const embeds = new Map([
		['test1#^8f3453', '今天的天气不错'],
		['test1#真的吗', '## 真的吗\n正文'],
		['multi', '**重点**\n第二行'],
		['linked', '见 [[test1]]'],
	]);
	const resolve = (target: string): string | undefined =>
		target === 'test1' ? 'obsidian://open?vault=V&file=test1.md' : undefined;

	it('inlines block embed original text instead of failing as a missing image', () => {
		expect(toAnkiHtml('前 ![[test1#^8f3453]] 后', undefined, undefined, embeds)).toBe('前 今天的天气不错 后');
	});

	it('inlines heading embeds as rendered sections and multiline blocks with formatting', () => {
		expect(toAnkiHtml('![[test1#真的吗]]', undefined, undefined, embeds)).toBe('<h2>真的吗</h2>正文');
		expect(toAnkiHtml('![[multi]]', undefined, undefined, embeds)).toBe('<strong>重点</strong><br>第二行');
	});

	it('links an embedded block to its precise Obsidian source', () => {
		const resolver = createInternalLinkResolver({
			vaultName: 'Test Vault', sourcePath: 'test/test2.md',
			resolvePath: (target) => target === 'test1' ? 'test/test1.md' : undefined,
			cardPathOf: () => undefined,
		});
		const html = toAnkiHtml('![[test1#^8f3453]]', undefined, resolver, embeds);
		expect(html).toContain('block=8f3453');
		expect(html).toMatch(/^<a href="obsidian:\/\/anki-card-link-open\?.*">今天的天气不错<\/a>$/u);
	});

	it('preserves existing links and formatting without nesting anchors', () => {
		const sources = new Map([['source#^block', '说明 **重点**，见 [网站](https://example.com) 和 [[test1]]']]);
		const resolver = (target: string, subpath: string | undefined): string | undefined =>
			target === 'source' ? `obsidian://open?block=${subpath ?? ''}&x=1` :
				target === 'test1' ? 'obsidian://open?file=test1' : undefined;
		const html = toAnkiHtml('![[source#^block]]', undefined, resolver, sources);
		expect(html).toContain('<strong><a href="obsidian://open?block=^block&amp;x=1">重点</a></strong>');
		expect(html).toContain('<a href="https://example.com">网站</a>');
		expect(html).toContain('<a href="obsidian://open?file=test1">test1</a>');
		expect(html).not.toMatch(/<a\b[^>]*>[^<]*<a\b/u);
	});

	it('converts internal links inside transcluded content', () => {
		expect(toAnkiHtml('![[linked]]', undefined, resolve, embeds))
			.toBe('见 <a href="obsidian://open?vault=V&amp;file=test1.md">test1</a>');
	});

	it('keeps unresolved embeds literal and prefers uploaded images over transclusion', () => {
		expect(toAnkiHtml('![[missing#^x]]', undefined, undefined, embeds)).toBe('![[missing#^x]]');
		expect(toAnkiHtml('![[test1#^8f3453]]', new Map([['test1#^8f3453', 'media.png']]), undefined, embeds))
			.toBe('<img src="media.png">');
	});

	it('keeps embeds inside code literal', () => {
		expect(toAnkiHtml('`![[test1#^8f3453]]`', undefined, undefined, embeds)).toBe('<code>![[test1#^8f3453]]</code>');
	});
});
