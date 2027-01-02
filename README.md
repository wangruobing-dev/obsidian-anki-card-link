# Anki Card Link

[English](README.md) | [简体中文](README.zh-CN.md)

[Complete setup guide](docs/setup-guide.md) | [中文完整教程](docs/setup-guide.zh-CN.md) | [Download the optional Anki note types](assets/anki/anki-card-link-note-types.apkg)

[Feishu one-way publishing guide](docs/feishu-sync.md) | [飞书单向发布指南](docs/feishu-sync.zh-CN.md)

Anki Card Link is an Obsidian community plugin for portable Obsidian-to-Anki search links, desktop Markdown-to-Anki synchronization, and plugin-owned Anki-to-Obsidian source navigation. It supports Basic, Cloze, and dedicated single-choice/multiple-choice Markdown cards. Version 1.2.0 no longer requires Advanced URI for newly synchronized cards and no longer writes a visible `^acl-xxxxxxxx` block ID.

Version 1.4.0 also adds an optional reading-mode review mask for tagged notes. It hides Basic backs, Cloze answers, choice answer markers, and choice explanations without changing Markdown or synchronized Anki fields.

Version 1.4.1 simplifies Cloze regions to one repeated marker and converts Markdown headings, lists, quotes, and other supported blocks to Anki HTML. Legacy paired start/end markers remain readable.

Version 1.4.2 recognizes choice answer markers anywhere in the question heading and improves reading review for multi-line and fenced-code Cloze answers.

Version 1.6.3 adds a configurable vault-name prefix to folder-mapped Anki decks, renders clickable Markdown links, avoids an extra first-sync blank line, and removes automatic filename headings from Basic and Choice fronts. Resync existing cards to apply these changes; their note/card IDs and review history are retained.

Version 1.6.5 adds optional editor review masks and fixes images in reading-mode choice explanations.

Version 1.11.0 adds Excel question-bank import (XLSX, XLS and CSV with multiple worksheets, embedded images and manual column mapping), collapsible provider cards with multi-model management, a provider-grouped default model and a simplified import dialog, and aligns reasoning effort levels with current OpenAI and DeepSeek models.

## Organize multiple-choice questions

For illustrated PDF examples marked with 【例】 or 【例1】, the importer separates the diagram and horizontal choices using whitespace, borders and option labels. Text choices stay editable. Full AI links the original crops by page and example ID. Check model-proposed crops and review scans, columns and page breaks for missing content.

Select questions in editing mode or prepare one or more PDF, DOCX, TXT, Markdown, XLSX, XLS or CSV files. Run **Organize multiple-choice questions** from the command palette. Include referenced local images when selecting an external Markdown file. Convert legacy Word documents to DOCX first. This creates Markdown without connecting to Anki.

The import dialog keeps only three controls: **Recognition mode**, **Model** and **Reasoning effort**. The model dropdown groups choices by provider; picking a model switches its provider automatically. It starts from the default model and reasoning effort configured in settings, and a session override never changes the global defaults. Non-reasoning models hide reasoning effort, and Local only hides every AI control.

Multi-select documents to create one named note with level-one headings (default) or a separate note per file. Headings use filenames without extensions in list order. Duplicate headings and existing note names get numeric suffixes. Each document is processed independently. Switch files in preview or jump to pending questions across files. Retry failed files or skip them explicitly before saving.

**Practice without answers** leaves the answer marker `【】` and explanation label `【解析】` empty. **With answers and explanations** keeps source answers and explanations, requesting only missing fields. All retained questions must have valid answers and explanations in this mode.

Use 2–7 options in A–G order. Mark keys with `Answer: B` and explanations with `Explanation: ...`. A numbered answer key such as `1.B 2.AC` can follow an **Answer key** heading. Bundled English and Simplified Chinese OCR handles scans locally. Check columns, page breaks, tables and formulas manually. Split large PDFs if memory is limited.

**Excel question banks**: import `.xlsx`, `.xls` (BIFF8) and `.csv` (UTF-8 or GB18030), alone or mixed with PDF, DOCX and Markdown files. Workbooks may contain several worksheets; pick the sheets to import. Headers for number, type, stem, options A–H, answer and explanation are detected automatically across varied header names, column orders, merged cells, blank rows, multi-line text, single-choice, multiple-choice and true/false questions, with options either in separate columns or combined in one cell. When headers are not confident, a column-mapping dialog with a data preview lets you choose columns and the start row. Embedded images are extracted and attached to the question, option or explanation they belong to. Legacy `.xls` files cannot expose embedded images; save as `.xlsx` and import again. Standard sheets are parsed locally and only call AI when needed; large banks are processed in visible batches that can be cancelled and retried. Output uses the same Markdown format, compatible with Anki sync and answer masks. Choose one merged note with file-name level-one headings or separate notes per sheet. In practice mode existing answers are withheld.

Open the destination note before importing files. In the review footer, check the destination and click **New note** or **Append to current note** to write immediately. Appending preserves existing text and adds a level-one heading for each filename without its extension. Append is disabled if no note was open. **Discard** closes the review without saving.

Review, edit, split, merge, reorder, remove and reread individual questions. Drag to crop a picture, choose its destination and click **Assign**. Saving resolves tokens such as `⟦img:0⟧` to image references. Source labels appear only in preview. Selection imports replace the selected text. New notes use a numeric suffix on conflict. Closing discards unfinished work.

### Optional cloud AI

Under **Settings → Anki Card Link → Question import · AI settings**, providers appear as collapsible cards that can be added, edited and deleted. Each card shows the provider name, base URL and number of added models; expanding it configures the API address, secret (stored in Obsidian's secret storage and shown only as a reference) and API protocol. After an address and secret are entered, available models load automatically so several can be added at once; model IDs can also be entered manually. Models of one provider share its address, secret and protocol.

Each model has a display name, actual model ID, enabled state, reasoning style and default reasoning effort. Reasoning styles cover non-reasoning models (no extra parameters), OpenAI reasoning effort (model default, off, low, medium, high, extra high, Max), DeepSeek reasoning_effort (model default, off, low, high, Max), Gemini thinking budget and Anthropic adaptive + effort. Official `api.deepseek.com` models switch to the DeepSeek style automatically, and legacy `minimal` values fold into low. Test a single model from the list, or run a connectivity test over all enabled models of a provider; the dialog reports progress, success and failure counts, response time and failure reasons.

Below the provider list, **Default chat model** is a native dropdown grouped by provider that lists only added and enabled models, so identically named models stay distinguishable by provider. Selecting one uses that provider's address, secret, protocol and reasoning settings. Legacy provider, model and reasoning settings migrate automatically without losing stored data or secret references.

The Gemini preset uses the OpenAI-compatible endpoint. The Anthropic preset uses Messages. Gateways can ignore or reject parameters. The image test only checks the sample response. The model and reasoning effort can be overridden for the current import window only; global settings stay unchanged.

Cloud AI is off by default. When enabled, choose a recognition mode before import. Calls and retries may incur charges.

For illustrated PDF examples, the importer checks the next page for consecutive text choices and keeps numbered diagrams together across rows. AI repair includes the original question block and its continuation. Debug logging reports page splits, crop coordinates, request sizes, response status and field counts in the developer console. It omits credentials, question text and image data.

Image recognition prefers editable text for instructions, ordinary characters, groups and options. Keep diagrams and significant visual layout. Check local OCR proposals and AI crops against the originals before saving.

- **Smart** (default with cloud enabled) parses locally and sends illustrated, unclear or incomplete questions and related images for repair or completion, with up to three retries. Review unsegmented pages manually or choose Full AI.
- **Full AI** sends the entire selection or document and related images. PDFs include page images and text in batches of four with one optional lookahead page and up to one retry. Even practice mode sends source answer pages. Check counts and answers and crop figures from the original pages as needed.
- **Local only** uses bundled CMaps, text parsing and OCR without cloud calls. Complete missing answers manually.

## Feedback and contact

In **Settings → Anki Card Link → Feedback and contact**, [browse GitHub Issues](https://github.com/wangruobing-dev/obsidian-anki-card-link/issues) or [open a new issue](https://github.com/wangruobing-dev/obsidian-anki-card-link/issues/new). For private feedback, email [breeze3306@163.com](mailto:breeze3306@163.com) or copy the address from settings.

## Platform scope

| Feature | Windows/macOS/Linux | Android | iOS/iPadOS |
| --- | --- | --- | --- |
| Obsidian → Anki navigation | Anki Desktop + AnkiConnect | AnkiDroid deep link | AnkiMobile deep link |
| Obsidian → Anki content sync | Supported | Not supported | Not supported |
| Anki → Obsidian source navigation | Supported when this plugin is enabled | Supported when this plugin is enabled | Supported when this plugin is enabled |
| Reading-mode review masks | Supported | Supported | Supported |
| Obsidian → Feishu note publishing | Supported | Supported | Supported |

Mobile behavior still depends on the installed Anki app and its URI support. `isDesktopOnly: false` is not evidence that every mobile combination has been physically tested.

## Block backlinks

In editing mode, click a trailing block ID such as `^5ce391`. Filter by path and select a result to jump to the referencing line. Numbers show line and column. Links and embeds in Markdown bodies, including same-note references, work without Anki.

## Command palette

Expand **Settings → Anki Card Link → Command palette** below the language selector. Each command is enabled by default and appears when applicable. Turn individual commands off to hide them from Ctrl/Cmd + P. Links, block ID clicks and context menus still work. Choices persist across restarts and language changes.

## Sync progress and embedded notes

Anki shows the processed card count and percentage for a single card, a selection in one file, or a folder. Feishu shows a spinner while publishing. Feishu batch sync also shows the file count.

When publishing to Feishu, note embeds such as `![[Note#^block]]` stay as text. The referenced note's contents are never copied into the publication. Local images still upload in order.

## Feishu one-way publishing

The command **Sync current note to Feishu** publishes the active editor content to a Feishu Docx document on Windows, macOS, iOS/iPadOS, and Android. It uses Obsidian's cross-platform `requestUrl`, `vault.readBinary`, and browser clipboard APIs; the Feishu path does not use Node.js or Electron.

- The configured Feishu root folder mirrors the vault root. Child folders are created lazily.
- A persisted vault-relative binding selects the document to update. A same-name unbound Feishu document is never overwritten.
- Renaming or moving an Obsidian file keeps the document token and share URL. Deleting a local note removes only the local binding, never the Feishu document.
- YAML, Anki Card Link buttons, Cloze region markers, and Cloze syntax outside code fences are removed from the published copy. The Obsidian file is not changed.
- After a successful sync, the source note gets/updates a `feishu` frontmatter property with the share URL.
- The share URL is copied automatically when possible, and the success notice includes a selectable URL field plus a **Copy link** button.
- Local images are read as binary data, uploaded to Feishu, and inserted in source order.
- Feishu is a publishing copy. Manual Feishu edits are overwritten by the next sync.
- App credentials are stored in plugin `data.json` and sent only to Feishu OpenAPI. The plugin sends no telemetry. Do not share `data.json`.

See the [Feishu setup and permissions guide](docs/feishu-sync.md) before testing the command.

## Desktop requirement

Desktop synchronization and Anki search opening require Anki Desktop and [AnkiConnect](https://ankiweb.net/shared/info/2055492159), add-on code `2055492159`, normally at `http://127.0.0.1:8765`. The configurable endpoint is restricted to HTTP/HTTPS loopback addresses. Advanced URI is not required for newly synchronized cards in version 1.2.0 and later.

## Card format

```markdown
What is the JVM?::The Java Virtual Machine.

[Open corresponding Anki card](obsidian://anki-card-link?type=nid&value=1754000000000&uid=acl-d5c044bd&v=2)
```

Single-line cards support both `::` and `：：` by default, without requiring spaces. Multi-line basic cards use a line containing only `?` or `？`. Both separator lists are configurable, one value per line. Cloze cards use `{{c1::text}}` or `{{c1::text::hint}}`. The card and button are separated by one blank line. The button label may be customized because recognition is based on the URL, not fixed text. The button is excluded from Anki `Front`, `Back`, and `Content` fields.

Use the standard marker as a separator between Cloze notes:

```markdown
This is one Cloze note.

The JVM is the {{c1::Java Virtual Machine}}.

---

This is another {{c1::Cloze note}}.
```

Place `---` between notes with blank lines on both sides. A first-line rule can open YAML frontmatter. Rules in fenced code are ignored. Before syncing, replace legacy `<!-- anki-card-link:cloze -->` separators with `---`. The old comment no longer splits notes.

- Each marker separates the Cloze note above it from the Cloze note below it. The file start, adjacent markers, and EOF are the outer boundaries.
- The marker must occupy its own line and is not synchronized to Anki.
- A segment becomes a Cloze card only when it contains a valid Cloze deletion. Empty, whitespace-only, and ordinary-text segments are ignored.
- Basic separators, Choice syntax, headings, lists, images, formulas, and fenced code inside a region remain ordinary Cloze `Content`.
- If a file contains no Cloze region marker at all, any valid Cloze outside fenced code makes the complete note body one compatibility Cloze card. YAML frontmatter, generated buttons, and legacy UID metadata are excluded.
- Existing unmarked notes and paired `cloze:start` / `cloze:end` regions remain supported and are not migrated automatically. Paired legacy regions remain useful when Basic or Choice cards must follow a Cloze region.

Under **Settings → Hotkeys**, search for **Anki Card Link**. The `insert-cloze-region` command is named **Cloze: Insert note region**. It inserts a separator before the current selection, or inserts a separator plus an editable blank body line when there is no selection. Suggested shortcuts are Ctrl+Alt+C on Windows/Linux and Command+Option+C on macOS; the plugin does not bind them automatically.

Plain `<br>`, `<br/>`, and `<br />` create line breaks in Anki. Code examples keep the literal tags. Sync existing cards again to apply the fix.

When synchronizing, Markdown headings level 1–6 become `<h1>`–`<h6>`. Unordered/ordered lists, blockquotes, horizontal rules, bold, italic, strikethrough, inline/fenced code, and uploaded images are also rendered as Anki HTML instead of exposing Markdown markers.

Paired `==highlight==` markers on the same line become pale yellow highlights with dark text in Anki's editor and review view. A color marker immediately after the opening `==`, such as `==🔴red highlight==`, selects the corresponding red, orange, yellow, green, blue, or purple background. Obsidian's circle and square color markers are supported and omitted from the displayed text. Highlights can be combined with bold text and Cloze. Unpaired or escaped markers, code, math, and link destinations are not highlighted. Resync an existing note to apply the formatting in place. The source Markdown stays unchanged.

#### Clozes in choice explanations

Write deletions directly in the explanation, for example `Use {{c1::concrete}} nouns.` In reading and editor review, reveal the explanation first, then reveal individual blanks. Separate questions with a standalone `---`. A section heading may precede the question. Paired Cloze regions keep their original meaning.

Both single-card and file sync update two notes. The choice back shows the solved explanation with images. The Cloze note keeps the question, options, explanation, images and original numbering. Deletions with the same number share an Anki card. An existing link is reused according to its note type. Keep the two button labels `[Anki-选择题]` and `[Anki-填空题]` intact. Removing every deletion updates only the choice and shows a warning. The Cloze note remains available for review and resumes syncing when deletions return.

Multiple-choice cards use a question on its own line followed by 2–7 consecutive one-line list items. Leave a blank line before the question (except at the start of the document body):

```markdown
## Data structures

Which statements are correct【A,C,D】?
- Option A
- Option B
- Option C
- Option D
**Explanation:**
A, C, and D are correct.

Another explanation paragraph remains part of this card.

---
```

Use `【B】` for single choice and forms such as `【A,C,D】`, `【ACD】`, `【A C D】`, or `【A、C、D】` for multiple choice. The answer marker may appear anywhere in the question. The question and options may have at most one blank line between them; options must be consecutive and cannot span multiple lines. Back includes content after the final option, including blank lines, until the next choice question, any Markdown heading, a standalone `---`, or the end of the file. Existing level-three heading questions remain supported and retain their level-three heading boundary. Boundaries inside fenced code remain content. Back may be empty; use a boundary to separate subsequent ordinary text. Explicit Cloze regions remain protected. Anki buttons identify the card without ending it and are excluded from Back. The answer marker is replaced with `【　】` in Anki Front, while the original option order is preserved.

When a question contains several bracketed markers, the last marker with a valid answer format is used as the answer. Repeated letters such as `【dd】` are not a valid answer and remain ordinary text.

The synchronized title is the vault-relative Markdown file path without `.md`, for example `test/Calculation.md` becomes `test/Calculation`. Inline Markdown formatting is converted to Anki HTML: `**bold**` remains bold, while backticks around inline code are removed and the code style is preserved.

The stable UID is stored only in the button URL, the Anki `ObsidianURI` field, and the plugin's local location index. It is not derived from the file path, title, content, line number, noteId, or cardId.

## Reading-mode review masks

Enable **Settings → Anki Card Link → Reading review → Hide answers in reading mode**. Reading mode only processes Markdown notes whose MetadataCache contains the `anki-card-link` tag, whether the tag comes from YAML or inline `#anki-card-link` syntax. Editor review is controlled separately with the command below.

Choice explanations may follow the last option without a blank line. Reading review also masks explanations with default and colored highlights.

- Basic: Front and the configured separator remain visible; the complete Back is one reveal group and keeps its rendered layout, code blocks, and images.
- Cloze: each valid token in an explicit region becomes an independent clickable blank. In an unmarked compatibility note, valid tokens in the whole note body are processed. Multi-line answers stay one block blank. Fenced-code Cloze does not create a review card by itself, but it is masked as code when the surrounding note or explicit region already contains a valid Cloze. Tokens outside explicit regions remain ignored. A `{{cN::answer::hint}}` blank may show the hint while the answer stays hidden.
- Choice: the content inside `【】` is one cloze-style blank, while the optional explanation after the options, including images, is masked as a Back.
- Editor review masks: run **Editor review: Toggle answer masks** to hide recognized answers and explanations in the current note. Click a mask to reveal or hide it, and run the command again to turn the feature off. It works in live preview and source mode, changes neither Markdown nor Anki content, and clears when the note is closed or switched.
- Cloze blanks, Basic backs, choice answers, and choice explanations use the same blue `#87b1ff` hidden state and pink `#ff96af` hover/focus state.
- YAML frontmatter never belongs to a card block, so a Basic card may start immediately after the closing `---` without an extra blank line. In an old unmarked mixed note, reading review still hides recognizable Basic/Choice backs while synchronization retains whole-note Cloze compatibility.
- Click or focus a mask and press Enter/Space to reveal it. Reopening or rerendering the reading view resets all masks to hidden.
- The four reading-review commands operate only on the active tagged reading view. Configure optional shortcuts under **Settings → Hotkeys**, search for **Anki Card Link**. Suggested keys are J, Shift+J, N, and Shift+N; the plugin does not bind them automatically.
- On mobile, direct taps work normally. Optional left/right edge gestures are disabled by default; when enabled, the left 11% reveals the next cloze and the right 11% reveals the next Back. Scrolling, text selection, links, controls, code, and existing masks are excluded from edge handling.
- One button reveals the entire choice explanation, including embedded notes, lists and tables. Sync includes the resolved block text on the Anki back, showing cloze answers without their markers or hints.
- When exporting a note to PDF from Obsidian, review masks are automatically ignored and plugin-generated Anki links are hidden, so Cloze answers, Basic backs, and choice answers/explanations are included in the PDF.

The command **Export current note to PDF (show answers)** is available from the command palette for the active Markdown note. It opens Obsidian's native PDF export, hides plugin-generated Anki links while printing, and keeps all reading-review answers visible in the exported document.

The command **Export current note to Word (.docx)** exports the current note as a Word file from the rendered Markdown, hides plugin-generated Anki links, and keeps the note content visible without touching the source file.

This is a visual review aid, not encryption. Answers remain visible in editing modes and in the Markdown source.

## Synchronization

File sync checks each note type once and batches Anki reads and writes. Each linked note still requires a matching note ID, note type and UID. Only successful creations and updates get their links written back.

Use **Sync current card to Anki** or **Select cards in current file to sync to Anki**. Select one, several, or all cards and confirm. A choice question with clozes syncs both notes together. On first sync, the plugin generates a UID in memory, creates the Anki note, then writes exactly one v2 button after Anki returns a noteId. An Anki failure leaves Markdown unchanged. A Markdown write failure reports the noteId and UID and does not delete the Anki note.

Basic and Choice fronts display the question without an automatically added filename heading. Their title fields still store the Vault-relative file path without `.md`, such as `test/Calculation`. Headings written in the source content are preserved, and Cloze content still receives the filename H1. Resyncing an existing Basic or Choice card removes the old automatic heading while retaining its note/card IDs and review history. The Markdown source note is not rewritten to make this change.

After at least one card in the current Markdown file synchronizes successfully, the plugin adds the Obsidian note tag `anki-card-link` without duplicating an existing tag. Newly created frontmatter ends with a single line break before the original body; no extra blank line is inserted. Existing whitespace is preserved.

Inline Markdown links such as `[Source](https://example.com/?app_platform=ios&app_version=1)` become clickable links in Anki. HTTP/HTTPS destinations support query parameters, Chinese characters, escaped punctuation, balanced parentheses, angle brackets, and optional titles. Code and math remain literal with respect to links. Malformed nested links and unsupported destinations remain text. Resync existing cards to replace the old link HTML; source notes and existing blank lines are not cleaned up automatically.

For an existing v2 button, synchronization first calls `notesInfo` for its noteId and checks the configured Anki URI field, UID, and note type. Changed fields are updated. With folder-based deck naming enabled, its cards also move to the matching deck, even when the content is unchanged. A card is skipped only when neither its content nor its deck needs updating. A missing note, note-type mismatch, or UID mismatch is skipped without creating a replacement note. Deck changes and source-file moves do not affect matching; a successful update refreshes the stored source path.

### Vault and folder deck names

With **Use current folder path as deck name** enabled, decks follow `Vault name::Folder::Subfolder`. Under **Settings → Anki Card Link → Synchronization**, leave **Vault deck name** blank to use the current vault folder name, or enter a custom name. Leading and trailing spaces are ignored.

For a vault named `Obsidian`, `Life/General knowledge/Codes.md` goes into `Obsidian::Life::General knowledge`, while a root-level `Home.md` goes directly into `Obsidian`. Setting the name to `My library` changes these to `My library::Life::General knowledge` and `My library`.

Existing cards move on their next sync, retaining note IDs, card IDs, and review history. This includes every card generated by a Cloze note. Renaming the vault, changing the custom name, moving the source file, or manually moving a card in Anki takes effect on the next sync. Custom deck names do not change the real vault name in the link back to Obsidian. Old empty decks are left in place; there is no automatic full-vault migration. If a move fails after content was updated, the report shows a failure; retry synchronization to finish the move.

With folder-based naming disabled, new cards use **Default deck name** and existing cards stay in their current decks.

Every synchronization ends with a detailed report listing created, updated, skipped, and failed cards. The report closes after five seconds, remains visible while hovered, and can be dismissed by clicking it.

Synchronization is manual and one-way. It never automatically deletes Anki notes or reads the Anki database directly.

#### Delete linked Anki notes on desktop

With Anki and AnkiConnect running, place the cursor in a card and run **Delete the Anki note for the current card**. For a batch, run **Select Anki notes to delete in the current file** or right-click one or more Markdown files in the file explorer and choose **Delete linked Anki notes…**. Check the previews and IDs, select the notes and confirm.

Deleting a note removes all its cards, including every cloze. The plugin checks the note ID, model, UID, vault and source path. If the file moved, sync it first. Only verified deletions remove link buttons. Markdown content stays in place, so syncing again creates new notes with no previous scheduling.

## Anki → Obsidian navigation

The `ObsidianURI` field now contains:

```text
obsidian://anki-card-link-open?v=2&vault=My%20Vault&filePath=cards%2Fjava.md&uid=acl-d5c044bd
```

The plugin validates the request, opens the URI path directly, falls back to its incremental UID-to-path index if the file moved, reads only that target Markdown file, and positions the editor at the card's first content line. It never scans the whole vault for each click. Cold-start requests wait for the workspace layout. If no editor is available, the correct file is still opened and a notice explains that precise positioning was unavailable.

The URI keeps Obsidian's `vault` parameter so the correct vault can open during a cold start, but stores the vault-relative Markdown path in the plugin-specific `filePath` parameter. Obsidian's reserved `path` parameter cannot be used because the main process treats it as an absolute filesystem path and may report `Vault not found` before the plugin handler runs.

The index is only a cache. It is updated after successful synchronization and on file/folder rename, move, and delete events. If both the URI path and index are stale, synchronize the card again.

### Internal links inside card content

During synchronization, Obsidian internal links in card content become clickable links in Anki: `[[note]]`, `[[note|alias]]`, `[[note#heading]]`, `[[note#^block]]`, same-file `[[#heading]]`, and local Markdown links such as `[text](note.md)`. Plain note links use the standard `obsidian://open?vault=…&file=…` URI. Heading and block links use the plugin protocol with a `heading` or `block` parameter and position the editor at that line; when the block ID is a synchronized card UID in the target file, the existing card-level positioning is used instead. Links whose target cannot be resolved stay plain text, and links inside code and math are not converted. Existing notes pick up the anchors on their next synchronization; no template change is required.

Note, block, and heading embeds (`![[note]]`, `![[note#^block]]`, `![[note#heading]]`) are not images: synchronization inlines the referenced original text exactly as Obsidian displays it (block paragraph, heading section, or whole note without frontmatter). The embedded text links back to the source note, heading, or block when the destination is resolved; links already inside the embedded content remain separate. Embeds whose target cannot be found keep their literal text instead of failing the synchronization with a missing-image error.

## Gradual legacy migration

Legacy standalone and inline block IDs, old `obsidian://anki-card-link` note links, legacy UID tags, and Advanced URI `block` fields remain readable. The plugin does not rewrite the vault at startup. A card is migrated only after its explicit synchronization succeeds; failed or untouched cards keep their old format.

## Anki fields and template

Default basic fields are `标题`, `Front`, `Back`, `提示`, and `ObsidianURI`. Default Cloze fields are `Content`, `Note`, and `ObsidianURI`.

Choice cards use the existing `Multiple Choice` note type with these exact fields: `CardID`, `Title`, `Front`, `Back`, `ObsidianURL`, `OptionA`, `OptionB`, `OptionC`, `OptionD`, `OptionE`, `OptionF`, `OptionG`, and `CorrectAnswer`. `CardID` stores the stable `acl-xxxxxxxx` UID, and `CorrectAnswer` stores original option IDs such as `B` or `A,C,D`. The plugin always writes all seven option fields so removed options are cleared. It never creates or modifies note types, templates, or CSS.

The optional ready-to-import package is [`assets/anki/anki-card-link-note-types.apkg`](assets/anki/anki-card-link-note-types.apkg). It contains `Anki Card Link Basic`, `Enhanced Cloze 2.1 v2`, `Multiple Choice`, `_jquery.min.js`, and four disposable demonstration notes. Back up Anki before importing. See the [complete setup guide](docs/setup-guide.md) for exact mappings, custom-template instructions, and precautions.

Recommended front/back or Cloze template fragment:

```html
{{#ObsidianURI}}
<div class="acl-source-link">
    <a href="{{ObsidianURI}}">Open the corresponding Obsidian note</a>
</div>
{{/ObsidianURI}}
```

```css
.acl-source-link {
    margin-top: 18px;
    text-align: center;
}

.acl-source-link a {
    display: inline-block;
    padding: 6px 12px;
    border: 1px solid currentColor;
    border-radius: 6px;
    text-decoration: none;
    font-size: 14px;
    opacity: 0.8;
}
```

Do not render `{{ObsidianURI}}` directly because that exposes the full URI, path, and UID.

## Existing features

- Validated `nid`, `cid`, text, and custom-query links
- Vault name and folder-path to Anki `::` deck mapping, with a custom vault name and moves on resync
- Obsidian Wiki-image upload to Anki media
- Cloze region insertion and region-aware next/current-number commands
- English and Simplified Chinese UI, debug logging, and clipboard fallback

## Installation and development

Copy `main.js`, `manifest.json`, `styles.css`, `versions.json`, and `word-export-runtime.cjs` from a release into `<vault>/.obsidian/plugins/anki-card-link/`, reload Obsidian, and enable the plugin. `word-export-runtime.cjs` is required for Word export.

```bash
npm install
npm run lint
npm test
npm run build
```

Extra regression scripts (not part of `npm test`):

```bash
node scripts/pdf-regression.mjs     # runs the real PDF pipeline in headless Edge: 15道选择题.pdf (15 questions) and 理论讲练-判断1.pdf (17 figure-reasoning questions)
node scripts/word-export-smoke.mjs  # after npm run build; requires word-export-runtime.cjs by absolute path and checks real word/media/* inside the DOCX
```

Fixtures under `test-data/` are generated by `python scripts/make-quiz-fixtures.py` and used by the automated tests.

Complete [`docs/manual-test-checklist.md`](docs/manual-test-checklist.md) before publishing. MIT licensed.

### Sync a folder to Anki

On desktop, right-click a folder and choose **Sync multiple files to Anki**. Select files or directories and start the sync. Subfolders are included by default. Searching preserves selections. Turning off subfolders clears nested selections.

Progress counts source cards. A mixed question can produce multiple Anki notes. Click the bottom-right indicator to restore hidden progress. Stopping allows the current batch to finish writing links. Expand a task for details or retry failed cards. After a file conflict or write error, verify the Anki notes and source before rescanning.
