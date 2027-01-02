# Changelog

## 1.12.1 - 2027-01-02

- Turn readable question images into editable text while retaining diagrams and meaningful layouts. Original images remain available during review.
- Smart mode now sends illustrated questions for recognition even when all choices are present. Local mode can read boxed Chinese character sequences offline and flags the result for review.

## 1.12.0 - 2027-01-02

- Create a new note or append imported questions directly from the review footer. Each appended file starts with a level-one filename heading.
- Join illustrated PDF examples with text choices on the next page, keep multi-row figures intact and remove printing artifacts.
- Include segmented PDF source text in AI repair, explain missing options and log diagnostic metadata without question text or credentials.

## 1.11.0 - 2026-12-31

- Organize multiple-choice questions from a selection or from PDF, DOCX, TXT and Markdown files, with Smart, Full AI and Local only recognition, bundled English and Simplified Chinese OCR, figure-reasoning cropping, multi-file preview editing, per-item retry, and combined or separate notes.
- Replace the AI profile list with collapsible provider cards. Configure a base URL, Obsidian secret reference and API protocol once per provider, add several models by automatic fetch or manually, and choose a default chat model from a provider-grouped dropdown.
- Add per-model reasoning styles and default effort: OpenAI (model default, off, low, medium, high, extra high, Max), DeepSeek (model default, off, low, high, Max, detected automatically for `api.deepseek.com`), Gemini thinking budget and Anthropic adaptive + effort. The retired `minimal` level folds into low.
- Add per-model and whole-provider connectivity tests that report progress, pass and fail counts, response time and failure reasons.
- Simplify the import dialog to Recognition mode, model and reasoning effort. Temporary overrides do not change global defaults, and non-reasoning models or Local only hide inapplicable controls.
- Import Excel question banks (`.xlsx`, `.xls`, `.csv`) alone or mixed with PDF, Word and Markdown files: multiple worksheets, automatic header detection across varied column names and orders, merged cells, single-choice, multiple-choice and true/false questions, separate or combined option cells, embedded image extraction and mapping, a worksheet picker, manual column mapping with data preview, batched progress with cancel and retry, and merged or per-sheet notes.
- Customize the command palette by hiding individual commands, and open block backlinks by clicking a block ID in editing mode.
- Show card progress for single-card, selection and folder syncs, and keep note embeds as plain text in Feishu publications.

## 1.10.0 - 2026-12-29

- Select files from a folder tree on desktop and sync their cards to Anki. Search paths, include subfolders and see card counts before starting.
- Track file and card progress, hide or stop a running sync, inspect errors and retry failed cards. Skip writeback if the source changes.
- Choose one, several or all cards when syncing the current note.

## 1.9.1 - 2026-12-27

- Extract multiple-choice questions without splitting the surrounding Cloze note at blank lines or headings. Use a standalone `---` to separate notes.
- Preserve question text and links when syncing the surrounding note, and target the question when the cursor is inside it.

## 1.9.0 - 2026-12-27

- Review clozes inside choice explanations and sync them as separate Anki notes. Removing all clozes keeps the existing cloze note and its review history.
- Reveal each explanation as a group, including embedded blocks, lists and tables.
- Batch whole-note sync requests and write successful links back in one pass.
- Render HTML line breaks in regular text, preserve code examples and use pale yellow for default highlights.

## 1.8.0 - 2026-12-21

- Delete linked Anki notes on desktop from the current card, a selection within one file, or multiple Markdown files in the file explorer.
- Review the source paths, previews and note IDs before confirming. Deleting a note removes all its cards, including every cloze.
- Check the model, UID, vault and source path before deletion. Remove only confirmed link buttons from unchanged Markdown and report skipped notes or write conflicts.

## 1.7.0 - 2026-12-19

- **Migration required before syncing**. Replace standalone `<!-- anki-card-link:cloze -->` comments with `---` between Cloze notes. The old single comment no longer separates notes.
- Leave blank lines around each rule. YAML frontmatter, fenced examples and paired Cloze regions remain protected.
- The region insertion command adds a Markdown rule with spacing to avoid Setext headings.

## 1.6.9 - 2026-12-15

- Make Obsidian internal note, heading and block links clickable in synchronized Anki cards, with precise source navigation.
- Inline note, heading and block embeds, link their text back to the source, and preserve existing links and formatting.
- Exclude note frontmatter from embedded blocks and preserve unsupported or unresolved references safely.
- Add synchronization, rendering and source-location regression coverage.

## 1.6.8 - 2026-12-14

- Improve reading-review performance for large notes by reusing parsed models and preparing plain Cloze masks while idle.
- Reduce card parsing and mask lookup work while preserving review behavior across rendered sections.

## 1.6.7 - 2026-12-12

- Recognize plain paragraph choice questions with consecutive options, while retaining support for heading-based questions.
- Fix reading-review masks for explanations containing default or colored highlights, including explanations immediately following the last option.

## 1.6.6 - 2026-12-10

- Sync Obsidian's red, orange, yellow, green, blue, and purple highlight markers to Anki, with support for both circle and square markers.
- Use cool gray for unmarked highlights and more distinct colors for marked highlights in Anki. Resync existing cards to apply the new colors in place.

## 1.6.5 - 2026-12-09

- Add an editor review command that masks recognized Basic, Cloze, and Choice answers and explanations, with click-to-reveal behavior.
- Include images in reading-mode choice explanation masks, including images in list items.
- Preserve source Markdown and Anki content while using review masks.

## 1.6.4 - 2026-10-13

- Preserve Obsidian `==highlight==` formatting in synchronized Anki HTML without changing the source Markdown.
- Fix navigation from Anki to Obsidian source files whose names or paths contain spaces.
- Delimit choice cards with level-three headings or standalone horizontal rules, preserving multi-paragraph explanations and attached Anki links.

## 1.6.3 - 2026-09-02

- Prefix folder-mapped Anki decks with the vault name, with an optional custom vault deck name. Resync verified notes into the current target deck, including all Cloze sibling cards, while retaining note/card IDs and review history.
- Render HTTP/HTTPS Markdown links as clickable Anki HTML, preserving query parameters, Chinese text, escaped characters, balanced parentheses, and optional titles without changing code, formulas, or images.
- Avoid adding an extra blank line between newly created tag frontmatter and the original note body on first sync.
- Remove the automatic filename heading from Basic and Choice fronts while keeping their relative-path title fields and the existing Cloze heading behavior.
- Apply the changes to existing cards on their next explicit sync; no automatic vault-wide migration or empty-deck cleanup is performed. Update bilingual documentation and synchronization regression coverage.

## 1.6.2 - 2026-08-27

- Add Youdao Cloud Note one-way publishing with official-login and manual Cookie connection flows, account-root discovery, vault-relative folder mirroring, image upload, public share links, and source-note `youdao` properties.
- Accept complete copied browser Cookie headers, use valid browser sessions without an unavailable HttpOnly `YNOTE-PC`, normalize response headers, and use the YNote client identity for web API requests.
- Fix initial public sharing for newly created notes by matching the Youdao web client's no-version publish request, preventing `VERSION_CONFLICT` failures.
- Add English and Simplified Chinese Youdao setup, expiry, folder-location, and troubleshooting guides plus API regression coverage.

## 1.6.1 - 2026-08-26

- Add batch Feishu note publishing with a folder-aware Markdown picker, per-folder selection, and serial progress tracking.
- Preserve manually collapsed picker folders across selection redraws, separate folder expansion from checkbox selection, and keep parent folders indeterminate when only some child notes are selected.
- Keep a hidden batch sync reachable through one live bottom-right progress prompt, reopen the original progress window on click, and show final completed or cancelled statistics in the progress window.
- Avoid unnecessary Feishu document writes by storing content hashes and share modes, reporting unchanged notes, and updating only changed title, folder, content, or share permission state.

## 1.6.0 - 2026-08-26

- Add Feishu one-way note publishing for Windows, macOS, iOS/iPadOS, and Android using Obsidian-compatible networking and attachment APIs.
- Preserve Vault-relative Feishu bindings, lazily mirror folders, upload local images, and avoid overwriting unbound same-name documents.
- Strip YAML, generated Anki links, Cloze region markers, and multi-line Cloze syntax from published copies while keeping fenced-code examples intact.
- Add a copy-friendly Feishu success notice with a selectable share URL field and copy button, and write/update a `feishu` source-note property with the share URL.
- Expand Feishu setup documentation, manual test coverage, localized strings, and regression tests.

## 1.5.0 - 2026-08-24

- Add Word export for the current note using rendered Markdown, while hiding plugin-generated Anki links and leaving the source note untouched.

## 1.4.9 - 2026-08-24

- Prepend the note filename as an H1 to synced Basic front, Choice front, and Cloze content without rewriting the Markdown source.

## 1.4.8 - 2026-08-24

- Hide plugin-generated Anki URI links in PDF export without changing Markdown source notes.
- Keep review masks and normal link behavior unchanged outside print output.

## 1.4.7 - 2026-08-23

- Convert Markdown display and inline math to Anki MathJax delimiters.
- Keep math delimiters inside Cloze answers so enhanced Cloze templates render formulas correctly.
- Add regression coverage for Cloze formulas, inline math, ordinary dollar text, and code blocks.

## 1.4.6 - 2026-08-13

- Decode HTML-escaped query separators in Anki source URI fields before UID verification, allowing existing notes to synchronize again after Anki stores `&` as `&amp;`.
- Preserve mismatch protection for different UIDs, invalid URIs, and legacy `block` identifiers while writing normalized source URIs after successful updates.

## 1.4.5 - 2026-08-13

- Treat `<!-- anki-card-link:cloze -->` as a separator so valid Cloze content above the first marker, between markers, and below the final marker forms independent notes.
- Scope new/current Cloze numbering to the cursor's separated note, including the content above the first marker, and keep adjacent note numbers independent.
- Ignore empty and ordinary-text separator segments without errors, and keep synchronized buttons inside their own note boundaries.
- Update English and Simplified Chinese documentation and add regression coverage for parsing, numbering, and button writeback.

## 1.4.4 - 2026-08-12

- Synchronize standard Markdown image embeds such as `![](<image.png>)` by uploading local attachments to Anki and rendering them as media-backed HTML images.
- Decode URL-encoded attachment paths, preserve inline code containing image-like text, and ignore remote image URLs during local media upload.
- Render Markdown tables as bordered HTML tables in Anki instead of exposing raw pipe syntax.

## 1.4.3 - 2026-08-10

- Fix desktop source-navigation URI handling so the active vault is used reliably when opening a card's Markdown source.
- Skip Anki updates for unchanged cards and show a clear synchronization summary, reducing unnecessary writes while keeping changed cards synchronized.

## 1.4.2 - 2026-08-05

- Recognize valid A–G single-choice and multiple-choice answer markers anywhere in a level-three heading, replace only the marker with `【　】`, and preserve all surrounding question text.
- Keep multi-line Cloze answers together as one block reveal in reading mode.
- Mask fenced-code Cloze answers with code rendering when their note or explicit region already contains a valid Cloze, without letting fenced examples create review cards by themselves.

## 1.4.1 - 2026-08-05

- Add the repeated `<!-- anki-card-link:cloze -->` marker: each marker starts one multi-paragraph Cloze card that continues to the next marker or EOF.
- Keep unmarked whole-note Cloze files and legacy paired start/end regions readable for backward compatibility.
- Validate legacy paired regions, ignore markers and Cloze examples in fenced code, and keep Basic/Choice parsing outside explicit regions.
- Change unmarked Cloze compatibility to one whole-note card while excluding frontmatter, generated buttons, legacy UID metadata, and fenced-code-only examples.
- Add precise Cloze marker/body/button ranges, body-first Anki-to-Obsidian positioning, region-safe button writeback, and independent UID/noteId handling for multiple regions.
- Add the localized `insert-cloze-region` editor command with selection insertion, editable empty-body insertion, LF/CRLF preservation, and legacy-region overlap prevention.
- Make Cloze numbering use the current explicit region or complete implicit note body, and make reading-mode masks follow the same parser ranges.
- Render Markdown headings, unordered and ordered lists, blockquotes, and horizontal rules as Anki HTML while preserving inline formatting, code, and image conversion.
- Use the same blue `#87b1ff` mask and pink `#ff96af` hover style for Cloze, Basic Back, choice answers, and choice explanations.
- Restore Basic/Choice Back masks in legacy mixed whole-note Cloze files and exclude YAML frontmatter from card blocks even when the first card immediately follows it.
- Expand bilingual setup guides, the manual checklist, and the complete 220-test regression suite.

## 1.4.0 - 2026-08-04

- Add reading-mode review masks for tagged Basic, Cloze, and choice cards without changing Markdown or Anki synchronization fields.
- Add independent Cloze and choice-answer reveals, grouped Basic/choice backs, keyboard-accessible masks, and four localized commands.
- Add optional mobile left/right edge gestures with scroll, selection, control, link, code, and mask exclusions.
- Add two backward-compatible settings, theme-aware styles, 28 focused review tests, bilingual guides, and an expanded manual checklist.

## 1.3.1 - 2026-08-03

- Use the configured default link text for synchronized card buttons, including renaming existing buttons during resynchronization.
- Remove the redundant product name from the plugin manifest description to satisfy community-plugin validation.

## 1.3.0 - 2026-08-03

- Add dedicated single-choice and multiple-choice parsing with level-three headings, 2–7 ordered options, normalized A–G answers, hidden Front answers, optional Back content, fenced-code exclusion, and precise cursor/button ranges.
- Add configurable `Multiple Choice` note-type mapping for `CardID`, `Title`, `Front`, `Back`, `ObsidianURL`, `OptionA`–`OptionG`, and `CorrectAnswer`, including explicit clearing of removed options.
- Keep Multiple Choice optional during configuration tests so existing Basic and Cloze users remain compatible, while validating the model and all required fields when a choice card is synchronized.
- Use the vault-relative Markdown file path without `.md` as the synchronized title, for example `test/Calculation`.
- Convert inline Markdown bold, italic, strikethrough, and code markers to Anki HTML so formatting is preserved without exposing Markdown symbols.
- Add English and Simplified Chinese settings, errors, documentation, automated tests, and manual checks for choice cards.
- Add complete English and Simplified Chinese setup guides covering AnkiConnect add-on code `2055492159`, note-type import, Basic/Cloze mappings, custom templates, precautions, and troubleshooting.
- Add an optional ready-to-import APKG containing the default Basic, Enhanced Cloze, and Multiple Choice note types plus demonstration cards.
- Document configurable English/Chinese card separators and automatic Obsidian source-note tagging.

## 1.2.0 - 2026-08-01

- Keep Obsidian's `vault` parameter for cold-start routing and use plugin-specific `filePath` instead of the reserved `path` parameter, preventing premature `Vault not found` errors.
- Store each stable card UID only in the Obsidian-to-Anki button URL instead of a visible block ID.
- Add the plugin-owned `obsidian://anki-card-link-open` protocol for Anki-to-Obsidian navigation without Advanced URI.
- Open the target Markdown file and position the editor at the beginning of the matching card.
- Add a versioned plugin data format with a lightweight UID-to-file index and incremental rename/delete updates.
- Prefer direct `notesInfo` lookup from the button's note ID before performing UID fallback searches.
- Keep legacy block IDs, legacy UID tags, old Anki links, and Advanced URI fields readable and migrate them only after a successful synchronization.
- Add explicit source-navigation and migration errors in English and Simplified Chinese.
- Expand automated coverage for URI encoding, link recognition, parsing, writeback, synchronization, indexing, migration, and source positioning.

## 1.1.0 - 2026-07-31

- Add an English and Simplified Chinese interface language selector.
- Add Simplified Chinese translations for settings, commands, dialogs, notices, and common errors.
- Add a complete Simplified Chinese project introduction in `README.zh-CN.md`.
- Synchronize Cloze titles to `Note` and block-level Advanced URI links to `ObsidianURI` by default.
- Keep only the shared `anki-card-link` tag and use the block ID inside `ObsidianURI` for future note matching.
- Add desktop-only Obsidian to Anki synchronization for basic and Cloze cards.
- Add stable `acl-xxxxxxxx` block IDs and Anki tag-based create-or-update behavior.
- Add configurable deck, note types, field mappings, synchronization validation, and Cloze editor commands.
- Preserve existing desktop and mobile Anki search links without changing their behavior.

## 1.0.1 - 2026-07-31

- Adjust the manifest description and author URL for the community directory review.
- Add build provenance attestations for release assets.
- Limit release attachments to files supported by the plugin installer.

## 1.0.0 - 2026-07-30

- Add validated note ID, card ID, content, and custom-query links.
- Add the `obsidian://anki-card-link` protocol handler.
- Add desktop AnkiConnect `guiBrowse` routing with a timeout and connection test.
- Add Android AnkiDroid and iOS/iPadOS AnkiMobile deep-link routing.
- Add insert/open modals, settings, notices, debug logging, and clipboard fallback.
- Add unit tests, build checks, release workflow, documentation, and MIT license.
