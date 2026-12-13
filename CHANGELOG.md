# Changelog

All notable changes to `agent-attachments` are written here, newest first. The format follows [Keep a Changelog](https://keepachangelog.com) and the versions follow [semantic versioning](https://semver.org).

## 0.1.8

### Security

- PDF files are read in a worker thread with limits of memory, so a PDF made to expand hugely throws `TOO_LARGE` instead of stopping the process, and `timeoutMs` now stops it.
- A pptx with a large theme or list style no longer takes quadratic time.
- HTML keeps only `http` and `https` links, which closes a way to write `javascript:` links.
- A link of a Word file can no longer break out of its Markdown syntax.
- Internal parser failures are reported as `AttachmentError`.

### Fixed

- HTML: a self closed `svg`, `object`, `canvas` or `head` no longer removes everything after it, nested `svg` is removed whole, and `<` or `>` inside a quoted attribute no longer leaks into the text.
- HTML: a block element closes an open paragraph, so a hidden paragraph without its end tag no longer hides what follows.
- Names such as `&constructor;` are left as written instead of inserting JavaScript source, and a `mimeType` such as `constructor` is ignored.
- More named entities are decoded, and numeric ones from 128 to 159 follow Windows-1252.
- A UTF-8 file with a few damaged bytes is no longer read as Windows-1252.
- Excel durations are written as elapsed time instead of a date.
- The non breaking hyphen of Word is kept as `-`.
- `maxChars` no longer cuts a character in half.
- A `timeoutMs` over 2147483647 no longer sets a 1 ms timer.

## 0.1.7

### Changed

- The examples of the README and the documentation are written in English. The code is the same as in 0.1.6.

## 0.1.6

### Changed

- Text is left out when its color is the same as, or almost the same as, what is behind it (contrast ratio under 1.1), instead of only when it is white: orange on orange is left out and white on orange is kept. Applies to docx, pptx and HTML with inline styles, with highlights, theme colors, color names, hex and `rgb`/`rgba` values.

## 0.1.5

### Added

- A warning, `Hidden text was left out`, once per file, when hidden text or characters that can carry hidden content are removed.
- White text and text of 2 points or less are left out of docx, pptx and HTML with inline styles, and transparent HTML text too. White text is kept whenever the background may not be white.

## 0.1.4

### Added

- Invisible characters that carry no text (Unicode tags, bidirectional controls, zero width spaces and similar) are removed from the content of every format. Emoji and scripts that use zero width joiners are kept.
- Hidden text is left out: hidden runs of docx, hidden shapes of pptx and HTML elements with `hidden`, `display:none` or `visibility:hidden`. Hidden slides are marked `(hidden)`.

### Changed

- Large or malformed files are handled in bounded time and memory: tables, repeated links and shared strings are cut at `maxChars`, number formats over 255 characters are left as the stored number, and documents with more than 5000000 XML elements throw `TOO_LARGE`.

## 0.1.3

### Changed

- Excel cells with a built-in currency format whose code the file does not declare are written as the stored number, instead of assuming `$`.

## 0.1.2

### Changed

- Excel cells with a currency format keep their symbol, sign or parentheses and decimals.
- Excel percentages follow the decimals of their format: `0.00%` gives `15.50%` instead of `15.5%`, and `0%` gives `16%`.

## 0.1.1

### Changed

- Published from GitHub Actions with npm provenance. The code is the same as in 0.1.0.

## 0.1.0

### Added

- `extract` turns text, Markdown, CSV, JSON, HTML, docx, pptx, xlsx and PDF files into Markdown or plain text, with limits and typed errors.
- One function per format that needs conversion: `extractHtml`, `extractDocx`, `extractPptx`, `extractXlsx` and `extractPdf`.
- Documentation in `docs`, with an integration guide for people and coding agents.
