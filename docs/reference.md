# API reference

## Exports

| Import from | Values | Types |
| --- | --- | --- |
| `agent-attachments` | `extract`, `htmlToText`, `AttachmentError`, `AttachmentErrorCode`, `AttachmentFormat`, `DEFAULT_LIMITS` | `AttachmentInput`, `ExtractOptions`, `Extraction` |
| `agent-attachments/pdf` | `extractPdf`, `extractPdfPages` | `PdfPage`, `PdfText` |
| `agent-attachments/html` | `htmlToText` | |

The subpaths need a TypeScript `moduleResolution` of `nodenext`, `node16` or `bundler`.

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
| `warnings` | `string[]` | Messages in English: pages left out, PDF pages without text |

```ts
import { AttachmentFormat, extract } from 'agent-attachments'

const result = await extract({ data: Buffer.from('<h1>Plan anual</h1><p>Ingresos y gastos</p>'), name: 'plan.html' })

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
| `timeoutMs` | 60000 | PDF | throws `TIMEOUT` |

A zip with more than 10000 entries is rejected with `TOO_LARGE`.

`DEFAULT_LIMITS` holds the values above.

```ts
import { DEFAULT_LIMITS, extract } from 'agent-attachments'

await extract({ data: Buffer.from('hola') }, { maxBytes: DEFAULT_LIMITS.maxBytes / 4 })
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

Invalid arguments (`data` that is not a `Uint8Array` in `extract`, a wrong limit) throw a plain `Error`.

## extractPdf and extractPdfPages

```
extractPdf(data: Uint8Array, options?: ExtractOptions): Promise<Extraction>
extractPdfPages(data: Uint8Array, options?: ExtractOptions): Promise<PdfText>
```

`extractPdf` is what `extract` calls for a PDF.

`extractPdfPages` returns `{ pages: { number, text }[], totalPages }`, for when you want to work page by page. A page without text has an empty `text`, and a scanned PDF does not throw `NO_TEXT` here. It stops after `maxPages`, or once the text read passes `maxChars`, without cutting the text of a page.

```ts
import { readFile } from 'node:fs/promises'
import { extractPdfPages } from 'agent-attachments/pdf'

const { pages, totalPages } = await extractPdfPages(await readFile('cotizacion-lumbre-norte.pdf'), { maxPages: 20 })

for (const page of pages) console.log(`${page.number}/${totalPages}`, page.text.slice(0, 80))
```

## htmlToText

```
htmlToText(html: string, baseUrl?: string): string
```

Returns readable text: headings as `#`, list items as `-`, table cells separated by `|`, links as `text (url)`. Scripts, styles and the `head` are removed. With `baseUrl`, relative links become absolute; without it they are left out. It has no limits of its own and can return an empty string, so check the size of the HTML before calling it with content you do not control.

```ts
import { htmlToText } from 'agent-attachments/html'

console.log(htmlToText('<h2>Precios</h2><ul><li><a href="/planes">Planes</a></li></ul>', 'https://openloopsai.co'))
```
