# API reference

## Exports

Everything is imported from `agent-attachments`.

| Values | Types |
| --- | --- |
| `extract`, `extractHtml`, `extractDocx`, `extractPptx`, `extractXlsx`, `extractPdf`, `AttachmentError`, `AttachmentErrorCode`, `AttachmentFormat`, `DEFAULT_LIMITS` | `AttachmentInput`, `ExtractOptions`, `Extraction` |

## extract

```
extract(input: AttachmentInput, options?: ExtractOptions): Promise<Extraction>
```

### AttachmentInput

| Field | Type | |
| --- | --- | --- |
| `data` | `Uint8Array` | Required. The bytes of the file. A `Buffer` works |
| `name` | `string` | Optional. Its extension tells text formats apart |
| `mimeType` | `string` | Optional. Used for text formats when the extension says nothing |

The format is decided like this:

1. A zip file is read as `docx`, `pptx` or `xlsx` according to what it contains.
2. A file that starts with `%PDF-` is read as PDF. When that header comes a bit later (first 1024 bytes), the name must end in `.pdf` or the type must be `application/pdf`.
3. Old Office files and PNG, JPEG and GIF images are rejected.
4. Anything else is read as text. The extension decides first (`.md`, `.markdown`, `.csv`, `.tsv`, `.json`, `.html`, `.htm`, `.xhtml`), then `mimeType`, then an HTML opening tag. The default is `text`.

### Extraction

| Field | Type | |
| --- | --- | --- |
| `format` | `AttachmentFormat` | `text`, `markdown`, `csv`, `json`, `html`, `docx`, `pptx`, `xlsx` or `pdf` |
| `content` | `string` | Markdown or plain text. Never empty |
| `truncated` | `boolean` | Part of the file is missing from `content` because of `maxChars` or `maxPages` |
| `pages` | `number`, optional | Total pages (PDF), slides (`pptx`) or sheets (`xlsx`) of the file, also the ones not read |
| `warnings` | `string[]` | Messages in English: pages left out, PDF pages without text, `Hidden text was left out` |

```ts
import { AttachmentFormat, extract } from 'agent-attachments'

const result = await extract({ data: Buffer.from('<h1>Annual plan</h1><p>Income and expenses</p>'), name: 'plan.html' })

console.log(result.format === AttachmentFormat.HTML, result.content)
```

## Limits

`options` accepts any of these. Each one must be a finite positive number, or the call throws an `Error`.

| Option | Default | Applies to | When reached |
| --- | --- | --- | --- |
| `maxBytes` | 20000000 | every file | throws `TOO_LARGE` |
| `maxUncompressedBytes` | 50000000 | `docx`, `pptx`, `xlsx` | throws `TOO_LARGE` |
| `maxPages` | 500 | PDF, `pptx`, `xlsx` | reads the first ones, sets `truncated` and adds a warning |
| `maxChars` | 2000000 | `content` | cuts it and sets `truncated` |
| `timeoutMs` | 60000 | PDF | stops the worker and throws `TIMEOUT` |

`options` also takes `baseUrl`, a `string` used by HTML to resolve relative links.

A zip with more than 10000 entries, or a part with more than 5000000 XML elements, is rejected with `TOO_LARGE`.

A PDF is read in a worker thread limited to 512 MB of JavaScript heap and 128 MB per buffer, and over them the call throws `TOO_LARGE`. These two limits are fixed. None of the options bounds the memory of the process, see [Memory and time](integration-guide.md#memory-and-time).

`DEFAULT_LIMITS` holds the values above.

```ts
import { DEFAULT_LIMITS, extract } from 'agent-attachments'

await extract({ data: Buffer.from('hello') }, { maxBytes: DEFAULT_LIMITS.maxBytes / 4 })
console.log(DEFAULT_LIMITS)
```

## Errors

A file that cannot be read throws `AttachmentError`, with `code` and an English `message`.

| `AttachmentErrorCode` | When |
| --- | --- |
| `TOO_LARGE` | `maxBytes` or `maxUncompressedBytes` exceeded, or too many zip entries |
| `UNSUPPORTED` | Image, old or password protected Office file, unknown binary or zip file, Zip64 |
| `CORRUPT` | Damaged zip, XML or PDF |
| `ENCRYPTED` | Password protected PDF |
| `NO_TEXT` | Nothing to read: empty file, scanned PDF, workbook or presentation without data |
| `TIMEOUT` | Reading a PDF took longer than `timeoutMs` |

Invalid arguments (`data` that is not a `Uint8Array`, a wrong limit) throw a plain `Error`.

## One function per converted format

```
(data: Uint8Array, options?: ExtractOptions) => Promise<Extraction>
```

| Function | `format` of the result | Throws `UNSUPPORTED` for |
| --- | --- | --- |
| `extractHtml` | `html` | zip, PDF, images, old Office files and binaries without any tag |
| `extractDocx` | `docx` | anything that is not a docx |
| `extractPptx` | `pptx` | anything that is not a pptx |
| `extractXlsx` | `xlsx` | anything that is not an xlsx |
| `extractPdf` | `pdf` | anything without a PDF header |

Text, Markdown, CSV and JSON need no conversion: read them with `extract`, which reports their `format`. Their `content` is the decoded text, cut at `maxChars`, with no trimming, no change of line endings and no syntax check. Only [invisible characters](formats.md#invisible-and-hidden-text) are removed.

```ts
import { readFile } from 'node:fs/promises'
import { extractPdf } from 'agent-attachments'

const { content, pages, warnings } = await extractPdf(await readFile('quote-harbor-peak.pdf'), { maxPages: 20 })

console.log(pages, warnings, content.slice(0, 80))
```

`extractHtml` returns readable text: headings as `#`, list items as `-`, table cells separated by `|`, links as `text (url)`. Scripts, styles and the `head` are removed. With the `baseUrl` option, relative links become absolute; without it they are left out. A page with no visible text throws `NO_TEXT`.

```ts
import { extractHtml } from 'agent-attachments'

const html = Buffer.from('<h2>Pricing</h2><ul><li><a href="/plans">Plans</a></li></ul>')

console.log((await extractHtml(html, { baseUrl: 'https://openloopsai.co' })).content)
```
