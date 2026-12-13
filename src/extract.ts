import { assertNotBinary, holdsPdfHeader, isPdf, isZip, startsAsPdf, textFormat } from './detect.js'
import { AttachmentError, AttachmentErrorCode } from './errors.js'
import { readDocx } from './formats/docx.js'
import { htmlToText } from './formats/html.js'
import { pdfExtraction } from './formats/pdf.js'
import { readPptx } from './formats/pptx.js'
import { assertReadable, decodeText } from './formats/text.js'
import { readXlsx } from './formats/xlsx.js'
import { Output, resolveLimits, type Limits } from './limits.js'
import { AttachmentFormat, type AttachmentInput, type ExtractOptions, type Extraction } from './types.js'
import { Zip } from './zip.js'
import { hidesText, stripInvisible } from './sanitize.js'

type OfficeFormat = AttachmentFormat.DOCX | AttachmentFormat.PPTX | AttachmentFormat.XLSX

const OFFICE_PARTS: Record<OfficeFormat, string> = {
    [AttachmentFormat.DOCX]: 'word/document.xml',
    [AttachmentFormat.PPTX]: 'ppt/presentation.xml',
    [AttachmentFormat.XLSX]: 'xl/workbook.xml',
}

const unsupported = (format: AttachmentFormat) => new AttachmentError(AttachmentErrorCode.UNSUPPORTED, `The file is not a ${format} file`)

function guard (read: () => Extraction): Extraction {
    try {
        return read()
    } catch (error) {
        if (error instanceof AttachmentError) throw error
        if (error instanceof RangeError) throw new AttachmentError(AttachmentErrorCode.TOO_LARGE, 'The file is too large to read')
        throw new AttachmentError(AttachmentErrorCode.CORRUPT, 'The file could not be read')
    }
}

function open (data: Uint8Array, options?: ExtractOptions): Limits {
    const limits = resolveLimits(options)

    if (!(data instanceof Uint8Array)) throw new Error('data must be a Uint8Array or a Buffer')
    if (data.byteLength > limits.maxBytes) throw new AttachmentError(AttachmentErrorCode.TOO_LARGE, `The file is larger than ${limits.maxBytes} bytes`)

    return limits
}

function officeExtraction (zip: Zip, format: OfficeFormat, limits: Limits): Extraction {
    const output = new Output(limits.maxChars)
    let details: { pages?: number; warnings: string[] } = { warnings: [] }

    if (format === AttachmentFormat.DOCX) {
        readDocx(zip, output)
        if (!output.toString()) throw new AttachmentError(AttachmentErrorCode.NO_TEXT, 'The document has no text')
    } else {
        details = (format === AttachmentFormat.PPTX ? readPptx : readXlsx)(zip, output, limits.maxPages)
    }

    return { format, content: output.toString(), truncated: output.truncated || (details.pages ?? 0) > limits.maxPages, ...details, warnings: output.warnings(details.warnings) }
}

function textExtraction (text: string, format: AttachmentFormat, limits: Limits, baseUrl?: string): Extraction {
    assertReadable(text, format === AttachmentFormat.HTML)

    const output = new Output(limits.maxChars)
    if (format === AttachmentFormat.HTML) {
        const converted = htmlToText(stripInvisible(text), baseUrl, limits.maxChars)

        output.hidden = converted.hidden || hidesText(text)
        output.push(converted.text)
    } else {
        output.push(text)
    }

    if (!output.toString().trim()) throw new AttachmentError(AttachmentErrorCode.NO_TEXT, 'The file has no text')

    return { format, content: output.toString(), truncated: output.truncated, warnings: output.warnings() }
}

function extractOffice (data: Uint8Array, format: OfficeFormat, options?: ExtractOptions): Extraction {
    const limits = open(data, options)

    if (!isZip(data)) {
        assertNotBinary(data)
        throw unsupported(format)
    }

    const zip = new Zip(data, limits.maxUncompressedBytes)
    if (!zip.has(OFFICE_PARTS[format])) throw unsupported(format)

    return guard(() => officeExtraction(zip, format, limits))
}

export async function extractHtml (data: Uint8Array, options?: ExtractOptions): Promise<Extraction> {
    const limits = open(data, options)

    if (isZip(data) || startsAsPdf(data)) throw unsupported(AttachmentFormat.HTML)
    assertNotBinary(data)

    return guard(() => textExtraction(decodeText(data), AttachmentFormat.HTML, limits, options?.baseUrl))
}

export async function extractDocx (data: Uint8Array, options?: ExtractOptions): Promise<Extraction> {
    return extractOffice(data, AttachmentFormat.DOCX, options)
}

export async function extractPptx (data: Uint8Array, options?: ExtractOptions): Promise<Extraction> {
    return extractOffice(data, AttachmentFormat.PPTX, options)
}

export async function extractXlsx (data: Uint8Array, options?: ExtractOptions): Promise<Extraction> {
    return extractOffice(data, AttachmentFormat.XLSX, options)
}

export async function extractPdf (data: Uint8Array, options?: ExtractOptions): Promise<Extraction> {
    const limits = open(data, options)
    if (!holdsPdfHeader(data)) throw unsupported(AttachmentFormat.PDF)

    return pdfExtraction(data, limits)
}

export async function extract (input: AttachmentInput, options?: ExtractOptions): Promise<Extraction> {
    const { data } = input
    const limits = open(data, options)

    if (isZip(data)) {
        const zip = new Zip(data, limits.maxUncompressedBytes)
        const format = (Object.keys(OFFICE_PARTS) as OfficeFormat[]).find(candidate => zip.has(OFFICE_PARTS[candidate]))
        if (!format) throw new AttachmentError(AttachmentErrorCode.UNSUPPORTED, 'Only docx, xlsx and pptx are supported among zip based files')

        return guard(() => officeExtraction(zip, format, limits))
    }

    if (isPdf(input)) return pdfExtraction(data, limits)

    assertNotBinary(data)

    return guard(() => {
        const text = decodeText(data)
        return textExtraction(text, textFormat(input, text), limits, options?.baseUrl)
    })
}
