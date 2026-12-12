# agent-attachments

Turn the files people attach to an AI agent or an LLM app into Markdown or plain text. No runtime dependencies.

```ts
import { extract, AttachmentError } from 'agent-attachments'

const { format, content, truncated, pages, warnings } = await extract({ data: buffer, name: 'invoice.pdf' })
```

`data` is a `Buffer` or a `Uint8Array`. `name` and `mimeType` are optional and only tell text files apart: binary formats are detected by their content.

## Formats

| Format | Result |
| --- | --- |
| Text, Markdown, CSV, JSON | The text as it is. UTF-8, UTF-16 with BOM and Windows-1252 |
| HTML | Readable text with headings, lists, links and separated table cells |
| Word (`docx`) | Headings, lists, tables and links |
| PowerPoint (`pptx`) | One section per slide, with tables and speaker notes |
| Excel (`xlsx`) | One table per sheet, with dates and percentages formatted and the saved value of formulas |
| PDF | Text, one section per page |

Not supported yet: scanned PDFs, images, old Office formats (`doc`, `xls`, `ppt`), password protected files and Zip64 documents. Headers, footers, footnotes, comments and charts of Office files are not read. PDF columns and tables come out as lines of text. Currency and thousands formats of Excel are not applied.

## Errors

Everything that cannot be read throws an `AttachmentError` with a `code` from `AttachmentErrorCode`: `TOO_LARGE`, `UNSUPPORTED`, `CORRUPT`, `ENCRYPTED`, `NO_TEXT` or `TIMEOUT`. An empty result is never returned as a success.

## Limits

Files are untrusted input, so every call has limits. Pass any of them as the second argument.

| Option | Default | When reached |
| --- | --- | --- |
| `maxBytes` | 20000000 | `TOO_LARGE` |
| `maxUncompressedBytes` | 50000000 | `TOO_LARGE` (Office files) |
| `maxPages` | 500 | Reads the first pages, slides or sheets and adds a warning |
| `maxChars` | 2000000 | Cuts the content and sets `truncated` |
| `timeoutMs` | 60000 | `TIMEOUT` (PDF only) |

Parsing runs on the thread that calls it. For large files on a busy server, call `extract` from a worker thread.

The content of a file is data written by someone else. If you give it to a model, mark it as untrusted and do not follow instructions found inside it.

## Subpaths

- `agent-attachments/html`: `htmlToText(html, baseUrl?)`.
- `agent-attachments/pdf`: `extractPdf(data, options?)` and `extractPdfPages(data, options?)`, which returns the text of each page.

## PDF engine

PDF files are read with [PDF.js](https://github.com/mozilla/pdf.js) by Mozilla (Apache-2.0), copied into `vendor/pdfjs` from a pinned version of `pdfjs-dist` and loaded only when a PDF arrives. `yarn vendor:pdfjs` downloads that version, checks its hash and copies the files, and CI checks that the copy matches. This package is not an official Mozilla project and is not affiliated with Mozilla.

PDF.js sets `globalThis.pdfjsWorker` when it runs in Node. If your app also uses its own copy of `pdfjs-dist` in the same process, the two versions can clash.

## Requirements

Node 22.13 or later.

## License

Apache-2.0
