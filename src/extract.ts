import { assertNotBinary, isPdf, isZip, textFormat } from './detect.js'
import { AttachmentError, AttachmentErrorCode } from './errors.js'
import { extractDocx } from './formats/docx.js'
import { htmlToText } from './formats/html.js'
import { extractPdf } from './formats/pdf.js'
import { extractPptx } from './formats/pptx.js'
import { decodeText } from './formats/text.js'
import { extractXlsx } from './formats/xlsx.js'
import { Output, resolveLimits } from './limits.js'
import { AttachmentFormat, type AttachmentInput, type ExtractOptions, type Extraction } from './types.js'
import { Zip } from './zip.js'

function extractOffice (data: Uint8Array, limits: Required<ExtractOptions>): Extraction {
    const zip = new Zip(data, limits.maxUncompressedBytes)
    const output = new Output(limits.maxChars)
    const done = (format: AttachmentFormat, details: { pages?: number; warnings: string[] }): Extraction => ({ format, content: output.toString(), truncated: output.truncated || (details.pages ?? 0) > limits.maxPages, ...details })

    if (zip.has('word/document.xml')) {
        extractDocx(zip, output)
        if (!output.toString()) throw new AttachmentError(AttachmentErrorCode.NO_TEXT, 'The document has no text')

        return done(AttachmentFormat.DOCX, { warnings: [] })
    }

    if (zip.has('ppt/presentation.xml')) return done(AttachmentFormat.PPTX, extractPptx(zip, output, limits.maxPages))
    if (zip.has('xl/workbook.xml')) return done(AttachmentFormat.XLSX, extractXlsx(zip, output, limits.maxPages))

    throw new AttachmentError(AttachmentErrorCode.UNSUPPORTED, 'Only docx, xlsx and pptx are supported among zip based files')
}

export async function extract (input: AttachmentInput, options?: ExtractOptions): Promise<Extraction> {
    const { data } = input
    const limits = resolveLimits(options)

    if (!(data instanceof Uint8Array)) throw new Error('data must be a Uint8Array or a Buffer')
    if (data.byteLength > limits.maxBytes) throw new AttachmentError(AttachmentErrorCode.TOO_LARGE, `The file is larger than ${limits.maxBytes} bytes`)

    if (isZip(data)) return extractOffice(data, limits)
    if (isPdf(input)) return extractPdf(data, options)

    assertNotBinary(data)

    const text = decodeText(data)
    const format = textFormat(input, text)
    const output = new Output(limits.maxChars)

    output.push(format === AttachmentFormat.HTML ? htmlToText(text) : text)
    if (!output.toString()) throw new AttachmentError(AttachmentErrorCode.NO_TEXT, 'The file has no text')

    return { format, content: output.toString(), truncated: output.truncated, warnings: [] }
}
