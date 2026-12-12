# agent-attachments

Turn the files people attach to an AI agent or an LLM app into Markdown or plain text. PDF, Word, Excel, PowerPoint, HTML, CSV, JSON and text, with no runtime dependencies.

It reads bytes and returns text. It does not store files, call a model or use the network.

## Install

```bash
npm install agent-attachments
```

or `yarn add agent-attachments`. Requires Node 24 or later. TypeScript types are included.

## Read a file

```ts
import { readFile } from 'node:fs/promises'
import { extract } from 'agent-attachments'

const data = await readFile('cotizacion-lumbre-norte.pdf')
const { format, content, pages, truncated, warnings } = await extract({ data, name: 'cotizacion-lumbre-norte.pdf' })

console.log(format, pages, truncated, warnings)
console.log(content)
```

Invisible characters and text that cannot be seen (hidden, tiny or of the same color as its background) are [left out](docs/formats.md#invisible-and-hidden-text), and `warnings` says so. The same call reads every supported format. `data` is a `Buffer` or a `Uint8Array`. `name` and `mimeType` are optional and help to tell text formats apart.

## When you already know the format

The formats that need a conversion have their own function, with the same signature: `extractHtml`, `extractDocx`, `extractPptx`, `extractXlsx` and `extractPdf`. They take the bytes and the same options as `extract`, and throw when the file is not of that format.

```ts
import { extractHtml } from 'agent-attachments'

const page = Buffer.from('<h2>Precios</h2><p><a href="/planes">Planes</a></p>')
const { content } = await extractHtml(page, { baseUrl: 'https://openloopsai.co' })

console.log(content)
```

## Handle what cannot be read

```ts
import { AttachmentError, AttachmentErrorCode, extract } from 'agent-attachments'

const data = Buffer.from([0x89, 0x50, 0x4e, 0x47])

try {
    await extract({ data, name: 'recibo.png' })
} catch (error) {
    if (!(error instanceof AttachmentError)) throw error

    console.log(error.code === AttachmentErrorCode.UNSUPPORTED, error.message)
}
```

## Set limits

```ts
import { extract } from 'agent-attachments'

const data = Buffer.from('mes,ventas\nenero,1200\nfebrero,1350')
const { content, truncated } = await extract({ data, name: 'ventas.csv' }, { maxBytes: 5_000_000, maxChars: 10 })

console.log(truncated, content)
```

## Formats

| Format | Result |
| --- | --- |
| Text, Markdown, CSV, JSON | The text exactly as written, only decoded |
| HTML | Readable text with headings, lists, links and separated table cells |
| Word (`docx`) | Headings, lists, tables and links |
| PowerPoint (`pptx`) | One section per slide, with tables and speaker notes |
| Excel (`xlsx`) | One table per sheet |
| PDF | Text, one section per page |

Scanned PDFs, images and the old `doc`, `xls` and `ppt` formats are not supported yet. See [all the details and limitations](docs/formats.md).

## Documentation

- [Integration guide](docs/integration-guide.md): how to add it to an agent or a backend, for people and coding agents
- [API reference](docs/reference.md): every export, option, default and error
- [Formats](docs/formats.md): what each format produces and what it leaves out

## PDF engine

PDF files are read with [PDF.js](https://github.com/mozilla/pdf.js) by Mozilla (Apache-2.0), copied into `vendor/pdfjs` from a pinned version of `pdfjs-dist` and loaded only when a PDF arrives. `yarn vendor:pdfjs` downloads that version, checks its hash and copies the files, and CI checks that the copy matches. This package is not an official Mozilla project and is not affiliated with Mozilla.

## License

Apache-2.0
