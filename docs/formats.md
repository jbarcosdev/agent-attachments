# Formats

## Text, Markdown, CSV and JSON

Returned exactly as written: the bytes are only decoded and cut at `maxChars`. Line endings and surrounding spaces are kept. UTF-8, UTF-16 with a byte order mark, and Windows-1252 when the bytes are not valid UTF-8. CSV is not turned into a table and JSON is not validated. An empty file, or one with only spaces, throws `NO_TEXT`.

## HTML

Readable text, see `extractHtml` in the [reference](reference.md). Line breaks of the source count as spaces, also inside `pre` and in a file without tags. A tag left open at the end of the file is dropped.

## Word (docx)

Headings from the paragraph styles, bulleted and numbered lists with their level (numbered items are written as `1.`), tables with the first row as header, and web links. Deleted text of tracked changes is left out. Headers, footers, footnotes, comments, images and charts are not read. Bold and italics are not kept.

## PowerPoint (pptx)

One `## Slide N` section per slide, in the order of the presentation, with its text, tables and speaker notes. Images and charts are not read.

## Excel (xlsx)

One `## Sheet name` section per sheet, marked `(hidden)` when it is hidden, with a Markdown table. The first row with data is the header. Empty rows and columns are left out, so the positions of the original sheet are not kept. Dates are written as `2026-03-31`, percentages as `15.5%`, and formulas show their saved value (or the formula when the file has none). Currency and thousands formats are not applied. Charts and comments are not read.

## PDF

One `## Page N` section per page (no heading when there is a single page). Columns and tables come out as lines of text. Scanned pages have no text: when some pages have it and others do not, the result carries a warning, and when none has it the call throws `NO_TEXT`.

## Not supported

Images, scanned documents, `doc`, `xls`, `ppt`, `odt` and other OpenDocument files, password protected files and Zip64 documents. An RTF file is read as text, with its markup.
