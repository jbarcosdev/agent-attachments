# Formats

## Invisible and hidden text

In every format, characters that show nothing are removed: Unicode tags (except the flags of England, Scotland and Wales), bidirectional controls and marks, zero width spaces, soft hyphens and similar. A run of variation selectors is cut to the first one. Zero width joiners and non-joiners are kept, because emoji and several scripts need them.

Hidden text is left out of docx, pptx and HTML as described below. This only covers what a file says about itself. Text that is visible to the parser but not to a person is read as any other text, for example:

- White or very small text, text behind an image or outside the page, in any format.
- HTML hidden by a stylesheet, a class, a script, `opacity`, position or size.
- Hidden rows and columns of Excel, hidden text of a PDF, and comments inside text files.
- Words written in Markdown or HTML comments of a Markdown, text, CSV or JSON file.
- Data encoded in visible characters or in the joiners that are kept.

Treat the content as data written by someone else even when the file looks harmless.

## Text, Markdown, CSV and JSON

Returned exactly as written, except for the invisible characters above: the bytes are only decoded and cut at `maxChars`. Line endings and surrounding spaces are kept. UTF-8, UTF-16 with a byte order mark, and Windows-1252 when the bytes are not valid UTF-8. CSV is not turned into a table and JSON is not validated. An empty file, or one with only spaces, throws `NO_TEXT`.

## HTML

Readable text, see `extractHtml` in the [reference](reference.md). Line breaks of the source count as spaces, also inside `pre` and in a file without tags. A tag left open at the end of the file is dropped. Elements with the `hidden` attribute, or `display:none` or `visibility:hidden` in their `style`, are left out with everything inside them.

## Word (docx)

Headings from the paragraph styles, bulleted and numbered lists with their level (numbered items are written as `1.`), tables with the first row as header, and web links. Deleted text of tracked changes and hidden text are left out, also when a style hides it. Addresses of links longer than 2048 characters are left out. Headers, footers, footnotes, comments, images and charts are not read. Bold and italics are not kept.

## PowerPoint (pptx)

One `## Slide N` section per slide, in the order of the presentation, with its text, tables and speaker notes. Hidden slides are marked `(hidden)` and hidden shapes are left out. Images and charts are not read.

## Excel (xlsx)

One `## Sheet name` section per sheet, marked `(hidden)` when it is hidden, with a Markdown table. The first row with data is the header. Empty rows and columns are left out, so the positions of the original sheet are not kept. Dates are written as `2026-03-31`, and formulas show their saved value (or the formula when the file has none).

Cells with a percentage or a currency format are written as the format shows them: `15.50%`, `$1,234.50`, `-€12.00`, `($12.30)`, with the decimals and grouping of the format, the symbol before or after, and `.` as the decimal mark whatever the locale of the file. Other numbers are written as stored, without thousands separators, and so are the formats that are not understood (conditions, scaling commas, fractions, scientific notation). The built-in currency formats of Excel (numbers 5 to 8 and 41 to 44) depend on the locale of whoever opens the file: when the file does not declare their code, the number is written as stored, without a symbol.

 Charts and comments are not read.

## PDF

One `## Page N` section per page (no heading when there is a single page). Columns and tables come out as lines of text. Scanned pages have no text: when some pages have it and others do not, the result carries a warning, and when none has it the call throws `NO_TEXT`.

## Not supported

Images, scanned documents, `doc`, `xls`, `ppt`, `odt` and other OpenDocument files, password protected files and Zip64 documents. An RTF file is read as text, with its markup.
