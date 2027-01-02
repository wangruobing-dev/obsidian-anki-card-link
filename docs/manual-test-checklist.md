# Manual platform test checklist

Complete this checklist before publishing the next version. Record the Obsidian, Anki, AnkiConnect, AnkiDroid, and AnkiMobile versions used.

## Question image recognition

- [ ] Import a text screenshot followed by a boxed character sequence offline. Verify the groups and options, compare them with the originals and confirm that saved text has no redundant image links.
- [ ] In Smart and Full AI, check a mixed screenshot, a complete illustrated question and a PDF with graphic options. Verify that necessary diagrams survive and review proposed crops.

## Cloze note regions and editor commands

- [ ] One `---` marker separates valid Cloze content above and below it into two cards spanning blank lines, headings, lists, quotes, tables, formulas, Wiki images, and fenced code.
- [ ] Repeating the separator creates independent segments; their UIDs, noteIds, buttons, Content, and numbering scopes remain independent.
- [ ] Legacy paired start/end regions remain readable and synchronizable without automatic migration.
- [ ] Basic and Choice cards outside explicit regions still synchronize; Basic/Choice syntax inside a region stays ordinary Cloze Content.
- [ ] Content above the first separator and below the last separator is included in its own valid Cloze segment.
- [ ] Marker examples inside backtick and tilde fences are ignored. Fenced-code Cloze does not validate a region or trigger implicit mode by itself; when its note or explicit region already contains a valid Cloze, reading review masks it while preserving code rendering.
- [ ] Legacy missing start/end and nested/extra paired markers show localized errors; empty, whitespace-only, and ordinary-text separator segments are ignored without errors.
- [ ] A marker error does not fall back to implicit whole-note mode or synchronize an incomplete region.
- [ ] An unmarked legacy note with Cloze across headings and paragraphs becomes one whole-note card; frontmatter, buttons, and legacy UID metadata stay outside Content.
- [ ] Synchronizing the first segment writes its button before the first separator. Later buttons stay at their segment ends; repeated sync updates one button and preserves all separators and body text.
- [ ] Deleting the explicit button and syncing again recreates it. Syncing one region does not modify another; whole-file sync remains correct after reverse-order line updates.
- [ ] **Cloze: Insert note region** appears under Anki Card Link hotkeys after switching either UI language, without duplicates.
- [ ] With a selection, the region command preserves Markdown and LF/CRLF. A partial-line selection keeps surrounding text. Without a selection, the cursor lands on the editable blank body line.
- [ ] Running the region command inserts another separator; it still rejects insertion inside or across a legacy paired region and selections containing an existing marker.
- [ ] Heading levels 1–6, unordered/ordered lists, blockquotes, horizontal rules, inline formatting, code, and uploaded images render as Anki HTML without visible Markdown markers.
- [ ] New-number searches the whole current explicit region; current-number uses the last number before the cursor. Other regions and fenced-code examples do not affect either result.
- [ ] In an unmarked file, new/current numbering uses the complete note body across headings and paragraphs.

## Reading-mode review masks

- [ ] With **Hide answers in reading mode** enabled, a YAML scalar `tags: anki-card-link`, YAML tag array, and inline `#anki-card-link` each activate masks in reading mode.
- [ ] An untagged note and a note with the setting disabled render normally.
- [ ] Source mode, live preview, and normal editing always show the original Markdown and accept ordinary J/N typing.
- [ ] Single-line `::`, `：：`, no-space separators, customized separators, and multi-line `?`/`？` keep Front and separators visible while hiding the complete Back.
- [ ] A first Basic card immediately after YAML frontmatter is masked without requiring a blank line after the closing `---`.
- [ ] An old unmarked note mixing Basic, Cloze, and Choice hides every recognizable answer in reading mode while synchronization remains one compatibility Cloze note.
- [ ] A Basic Back keeps its width, height, line breaks, multiple lines, fenced code, images, Markdown formatting, and Anki button/link placement.
- [ ] Each Cloze token is hidden independently; repeated numbers reveal in DOM order; hints show without exposing answers; a multi-line answer stays one block mask; eligible fenced-code Cloze is masked as code.
- [ ] Choice `【A】`, `【A,C,D】`, and `【A、C、D】` keep both brackets visible, hide only the answer, and participate in next-cloze order.
- [ ] Choice options stay visible; a non-empty explanation is hidden as one Back group; an empty explanation creates no Back mask.
- [ ] Clicking, Enter, and Space reveal one mask. Revealed masks stay visible during pointer movement.
- [ ] Reveal-next stops after the last hidden mask. Toggle-all reveals all when any are hidden and hides all when all are shown.
- [ ] The four commands are available only for the active tagged reading view and do not affect another tab. Switching UI language does not duplicate commands.
- [ ] Reopening the file, rerendering reading mode, or switching away and back resets every mask to hidden.
- [ ] Turning the setting off immediately restores normal reading rendering without changing the file or requiring a plugin restart.
- [ ] Light and dark themes both show a subtle mask; focus outlines and revealed text remain readable.
- [ ] Cloze, Basic Back, choice answer, and choice explanation masks all use blue `#87b1ff`, changing to pink `#ff96af` on hover/focus.
- [ ] On Android and iOS, direct mask taps work. With edge gestures enabled, left reveals Cloze and right reveals Back.
- [ ] Mobile scrolling, clear finger movement, text selection, links, buttons, inputs, code/pre blocks, masks, sidebars, and normal navigation do not trigger edge actions.

## Windows/macOS/Linux + Anki Desktop

- [ ] Connection and synchronization configuration tests succeed without changing Anki data.
- [ ] With folder mapping enabled and a vault named `Obsidian`, `Life/General knowledge/Codes.md` creates cards in `Obsidian::Life::General knowledge`; `Home.md` creates cards directly in `Obsidian`.
- [ ] **Vault deck name** shows the current vault name as its placeholder. A custom name replaces the prefix; clearing it or entering only spaces restores automatic naming. Check both English and Chinese settings.
- [ ] Resync an existing card in its old deck without editing content: it moves and reports an update. A second identical sync is skipped. Check both current-card and whole-file commands.
- [ ] A Cloze note with multiple generated cards moves every misplaced card, including new cards generated by a content update. Compare note IDs, card IDs, and review history before and after; unrelated cards remain unchanged.
- [ ] Renaming the vault, changing the custom deck name, moving a source note, or manually moving a card in Anki is reflected on its next sync. The source link still opens the real Obsidian vault and note.
- [ ] With folder mapping disabled, new cards use the default deck and existing cards keep their current decks, including after content updates.
- [ ] A failed deck move reports a failure; retrying completes the move without creating another note. Missing notes or mismatched UIDs/note types do not move any cards. Old empty decks remain.
- [ ] `nid`, `cid`, text, and custom queries open the Anki browser.
- [ ] **Export current note to Word (.docx)** creates a Word file from the rendered Markdown, keeps headings/lists/tables/images readable, hides plugin-generated Anki links, and leaves the source note unchanged.
- [ ] First sync creates an Anki note before writing one v2 button; no standalone `^acl-xxxxxxxx` remains.
- [ ] A second sync updates the same note and does not scan all tagged notes when the button noteId is valid.
- [ ] Single-line basic, multi-line basic, Cloze, fenced code, and Wiki images retain their expected Anki content.
- [ ] A single-choice card and a multiple-choice card create notes using `Multiple Choice` and all 13 configured fields.
- [ ] Choice Front hides the answer as `【　】`; OptionA–OptionG preserve Markdown order; `CorrectAnswer` uses values such as `B` or `A,C,D`.
- [ ] A valid answer marker at the beginning or middle of a level-three heading is recognized, replaced with `【　】`, and keeps all normal question text before and after it.
- [ ] Title uses the vault-relative file path without `.md`, for example `test/Calculation`.
- [ ] Bold and inline-code Markdown render with their original styles in Anki without visible `**` or backtick markers.
- [ ] Choice cards with 2 and 7 options synchronize; fewer than 2, more than 7, duplicate/invalid/out-of-range answers, and empty options show understandable errors.
- [ ] Choice Back spans blank lines and other heading levels, stopping before the next level-three heading, standalone `---`, or end of file; fenced boundary examples remain content and Back may be empty. The cursor can sync from the question, any option, any explanation paragraph, or the existing button.
- [ ] Append explanations after an existing choice button, sync, and confirm the button moves after the complete explanation while retaining UID/note ID. Repeated sync leaves one button; reading masks skip that button, trailing blanks, the divider, and the next card.
- [ ] Changing a synchronized choice card from 7 options to 4 clears OptionE, OptionF, and OptionG in Anki.
- [ ] A Wiki image in a choice option is uploaded as binary Anki media and rendered through an `<img>` field value.
- [ ] A choice-like heading inside a fenced code block and an ordinary `###` heading/list are not synchronized.
- [ ] During whole-file sync, one malformed choice increments the failure count while later valid Basic, Cloze, and choice cards continue.
- [ ] Without a `Multiple Choice` model, plugin load, Basic/Cloze sync, navigation, and the original configuration checks remain usable; syncing a choice shows a model warning/error.
- [ ] The button line is absent from `Front`, `Back`, and `Content`.
- [ ] Stopping Anki before first sync leaves the Markdown card byte-for-byte unchanged.
- [ ] Simulated Markdown write failure reports the Anki noteId and UID and does not delete the Anki note.
- [ ] A legacy standalone block ID, inline block ID, old note link, UID tag, and Advanced URI migrate only after successful sync.
- [ ] Duplicate UID in the Markdown file or Anki stops the affected update.
- [ ] LF and CRLF files keep their line endings and repeated sync remains idempotent.

## Anki → Obsidian

- [ ] The recommended Anki template shows only a friendly button, not the raw URI.
- [ ] Clicking a v2 `ObsidianURI` opens the correct Vault and file.
- [ ] The generated URI contains `vault=` and `filePath=`, does not contain the reserved `path=` parameter, and does not show `Vault not found`.
- [ ] Vault names and file paths with spaces use `%20`; Chinese, literal `+`, `&`, `#`, and `%` survive protocol routing, including cold start.
- [ ] An existing v2 URI with `+` for filename spaces still opens and positions the correct UID without a local index or resynchronization.
- [ ] When literal-plus and space filenames coexist, the URI path takes priority only if it contains the requested UID; otherwise the index and then the space fallback are tried. No unrelated file opens, and duplicate UIDs still report an error.
- [ ] Resynchronizing a legacy space URI updates the existing note to `%20`, preserving its note/card IDs and review history.
- [ ] The cursor and viewport move to the card content start, not the button.
- [ ] A renamed file and renamed folder are found through the local index.
- [ ] Deleting a file removes its indexed entries; a stale path plus stale index shows a useful error.
- [ ] Vault mismatch names both requested and current Vaults and does not scan the current Vault.
- [ ] Cold-start clicking waits for layout readiness and does not throw an unhandled error.
- [ ] A non-editor Markdown view still opens the file and shows the positioning fallback notice.

## Android + AnkiDroid

- [ ] Obsidian → Anki links open the expected AnkiDroid search with Chinese and special characters intact.
- [ ] Anki → Obsidian v2 links open the target file and position the card when the plugin is enabled.
- [ ] Content synchronization commands show the desktop-only notice and do not call AnkiConnect.

## iOS/iPadOS + AnkiMobile

- [ ] Obsidian → Anki links open the expected AnkiMobile search with Chinese and special characters intact.
- [ ] Anki → Obsidian v2 links open the target file and position the card when the plugin is enabled.
- [ ] Content synchronization commands show the desktop-only notice and do not call AnkiConnect.

## Data and performance

- [ ] An existing flat settings file loads with language, endpoint, deck, model, field mapping, label, and debug values preserved.
- [ ] An old settings file without choice keys receives all Multiple Choice defaults without losing existing values.
- [ ] V2/V3 data migrates to V4 with settings, card locations and existing Feishu bindings preserved.
- [ ] Saving V4 data preserves previous bindings without adding retired settings to new installations.
- [ ] Plugin startup does not scan Markdown files.
- [ ] Normal source navigation reads only the target Markdown file.
- [ ] Disabling the plugin removes commands, settings, protocol handlers, and Vault listeners.

## Feishu Sync - Windows

- [ ] The plugin loads and the Feishu settings fit the settings pane.
- [ ] App ID, masked App Secret, root folder URL, and sharing mode can be entered.
- [ ] The connection test succeeds for an authorized root folder and distinguishes invalid URL, auth, scope, and folder permission failures.
- [ ] First sync creates the document and returns a share URL.
- [ ] Second sync updates the original document without creating a duplicate.
- [ ] Successful sync writes or updates the source note's `feishu` frontmatter property with the share URL.
- [ ] Local images and repeated images render in source order.
- [ ] YAML, generated Anki links, region markers, and body Cloze syntax are removed while fenced-code Cloze remains.
- [ ] Nested folders are created under the exact parent folder.
- [ ] File rename retains the token and updates the title.
- [ ] File move retains the token and URL and moves the remote document.
- [ ] The URL is copied when possible; the notice also exposes a selectable URL field and a copy button.

## Feishu Sync - macOS

- [ ] The plugin loads and the Feishu settings fit the settings pane.
- [ ] App ID, masked App Secret, root folder URL, and sharing mode can be entered.
- [ ] The connection test succeeds for an authorized root folder and distinguishes invalid URL, auth, scope, and folder permission failures.
- [ ] First sync creates the document and returns a share URL.
- [ ] Second sync updates the original document without creating a duplicate.
- [ ] Successful sync writes or updates the source note's `feishu` frontmatter property with the share URL.
- [ ] Local images and repeated images render in source order.
- [ ] YAML, generated Anki links, region markers, and body Cloze syntax are removed while fenced-code Cloze remains.
- [ ] Nested folders are created under the exact parent folder.
- [ ] File rename retains the token and updates the title.
- [ ] File move retains the token and URL and moves the remote document.
- [ ] The URL is copied when possible; the notice also exposes a selectable URL field and a copy button.

## Feishu Sync - iOS

- [ ] The plugin loads with no `require`, `Buffer`, `process`, or Node runtime error.
- [ ] App ID, masked App Secret, root folder URL, and sharing mode can be entered without hover-only controls.
- [ ] The connection test succeeds for an authorized root folder.
- [ ] First sync creates the document and returns a share URL.
- [ ] Second sync updates the original document without creating a duplicate.
- [ ] Successful sync writes or updates the source note's `feishu` frontmatter property with the share URL.
- [ ] Local images and repeated images render in source order.
- [ ] YAML, generated Anki links, region markers, and body Cloze syntax are removed while fenced-code Cloze remains.
- [ ] Nested folders are created under the exact parent folder.
- [ ] File rename retains the token and updates the title.
- [ ] File move retains the token and URL and moves the remote document.
- [ ] The URL is copied when possible; clipboard denial still leaves a selectable URL field and a copy button.

## Feishu Sync - Android

- [ ] The plugin loads with no `require`, `Buffer`, `process`, or Node runtime error.
- [ ] App ID, masked App Secret, root folder URL, and sharing mode can be entered without hover-only controls.
- [ ] The connection test succeeds for an authorized root folder.
- [ ] First sync creates the document and returns a share URL.
- [ ] Second sync updates the original document without creating a duplicate.
- [ ] Successful sync writes or updates the source note's `feishu` frontmatter property with the share URL.
- [ ] Local images and repeated images render in source order.
- [ ] YAML, generated Anki links, region markers, and body Cloze syntax are removed while fenced-code Cloze remains.
- [ ] Nested folders are created under the exact parent folder.
- [ ] File rename retains the token and updates the title.
- [ ] File move retains the token and URL and moves the remote document.
- [ ] The URL is copied when possible; clipboard denial still leaves a selectable URL field and a copy button.

## Markdown links and first-sync spacing

- [ ] In both single-card and whole-file sync, a Basic, Choice, or Cloze card containing `[Source](https://example.com/?app_platform=ios&app_version=1)` displays clickable text. Clicking it in Anki opens the full original URL.
- [ ] Links with Chinese characters, balanced or escaped parentheses, angle-bracket destinations, and optional titles open correctly. Links inside code and math remain literal; malformed nested links are not guessed.
- [ ] First sync of a note without frontmatter inserts the tag but no extra blank line before the original body. Original leading blank lines, existing frontmatter spacing, and LF/CRLF line endings are preserved.
- [ ] Resync an existing card with the old unconverted link HTML: it reports an update and retains its note/card IDs and review history. A subsequent identical sync reports no changes.

## Basic and Choice filename headings

Status: automated coverage is available; the following checks in the real Anki interface have not yet been performed for this change.

- [ ] With both single-card and whole-file sync, new Basic, single-choice, and multiple-choice fronts show the question without an extra filename heading. The title field still contains the Vault-relative path without `.md`.
- [ ] Resync existing Basic and Choice cards: the old automatic heading disappears, source-authored headings remain, and note/card IDs and review history are retained. A subsequent identical sync reports no changes.
- [ ] Cloze content still starts with its automatically added filename heading.

## Multiple-choice import, AI providers and Excel banks

Status: automated coverage is available; the following checks in the real Obsidian window have not yet been performed for this change.

- [ ] Provider cards under **Settings → Anki Card Link → Question import · AI settings** collapse and expand, show the provider name, base URL and model counts, and support add, edit and confirmed delete.
- [ ] A provider stores one API URL, Obsidian secret reference and protocol for several models. Filling the URL and key fetches models automatically, the picker adds several at once, and manual model IDs can be added too. `data.json` keeps only secret references, never raw keys.
- [ ] Each model edits its display name, calling ID, enabled state, reasoning style and default effort. Non-reasoning models show only model default; switching protocol resets incompatible styles and efforts.
- [ ] OpenAI style offers model default, off, low, medium, high, extra high and Max. Models on `api.deepseek.com` use the DeepSeek style with model default, off, low, high and Max; legacy `minimal` values load as low, and existing providers and models migrate without losing endpoints or secret references.
- [ ] The default chat model dropdown groups enabled models by provider, keeps same-name models distinguishable, and selecting one applies its provider, URL, secret, protocol and reasoning settings.
- [ ] Per-model and whole-provider connectivity tests show progress, pass and fail counts, latency and failure reasons; a wrong key reports HTTP 401 without exposing the key.
- [ ] The import dialog shows only Recognition mode, model and reasoning effort. Choosing a model switches provider automatically; non-reasoning models hide effort, Local only hides every AI control, and temporary changes do not alter global defaults.
- [ ] XLSX and XLS banks import multiple worksheets with a worksheet picker, standard headers are detected across column names and orders, and non-standard sheets open manual column mapping with a data preview before import.
- [ ] Excel import handles merged cells, blank rows, multi-line text, single-choice, multiple-choice and true/false questions, separate or combined option cells, and A–H option columns. Embedded images are extracted onto the matching stem, option or explanation.
- [ ] `.csv` banks load in UTF-8 and GB18030; legacy `.xls` imports cell data and warns that embedded images require `.xlsx`.
- [ ] Excel, PDF, DOCX and Markdown files can be mixed in one import; large banks show progress and can be cancelled or retried; output works with merged notes (file-name level-one headings) and separate notes, practice mode withholds answers, and saved notes sync to Anki and support reading-mode masks.
- [ ] `node scripts/pdf-regression.mjs` reports 15 answered questions for `15道选择题.pdf` and 17 figure-reasoning questions for `理论讲练-判断1.pdf`; `node scripts/word-export-smoke.mjs` after a build finds real `word/media/*` inside the generated DOCX.

- [ ] Review a PDF with split-page text options and multi-row diagrams. Verify the images, option order and absence of printer marks.
- [ ] Check Discard, New note and Append to current note in the review footer. Verify pending reviews disable both writes, no open note disables append, and append preserves earlier content with a filename heading. Check selection replacement separately.
