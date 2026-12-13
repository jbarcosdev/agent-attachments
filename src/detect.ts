import { extname } from 'node:path'
import { AttachmentError, AttachmentErrorCode } from './errors.js'
import { AttachmentFormat, type AttachmentInput } from './types.js'

const PDF_HEADER = '%PDF-'
const PDF_HEADER_WINDOW = 1024

const BINARY_SIGNATURES: { bytes: number[]; message: string }[] = [
    { bytes: [0xd0, 0xcf, 0x11, 0xe0], message: 'Old Office formats (doc, xls, ppt) and password protected Office files are not supported' },
    { bytes: [0x89, 0x50, 0x4e, 0x47], message: 'Images are not supported yet' },
    { bytes: [0xff, 0xd8, 0xff], message: 'Images are not supported yet' },
    { bytes: [0x47, 0x49, 0x46, 0x38], message: 'Images are not supported yet' },
]

const BY_EXTENSION: Record<string, AttachmentFormat> = {
    '.md': AttachmentFormat.MARKDOWN,
    '.markdown': AttachmentFormat.MARKDOWN,
    '.csv': AttachmentFormat.CSV,
    '.tsv': AttachmentFormat.CSV,
    '.json': AttachmentFormat.JSON,
    '.html': AttachmentFormat.HTML,
    '.htm': AttachmentFormat.HTML,
    '.xhtml': AttachmentFormat.HTML,
}

const BY_MIME_TYPE: Record<string, AttachmentFormat> = {
    'text/markdown': AttachmentFormat.MARKDOWN,
    'text/csv': AttachmentFormat.CSV,
    'text/tab-separated-values': AttachmentFormat.CSV,
    'application/json': AttachmentFormat.JSON,
    'text/html': AttachmentFormat.HTML,
    'application/xhtml+xml': AttachmentFormat.HTML,
}

export const isZip = (data: Uint8Array): boolean => data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04

export const startsAsPdf = (data: Uint8Array): boolean => Buffer.from(data.subarray(0, PDF_HEADER.length)).toString('latin1') === PDF_HEADER

export const holdsPdfHeader = (data: Uint8Array): boolean => Buffer.from(data.subarray(0, PDF_HEADER_WINDOW)).includes(PDF_HEADER)

export function isPdf ({ data, name, mimeType }: AttachmentInput): boolean {
    if (startsAsPdf(data)) return true

    return holdsPdfHeader(data) && (extname(name ?? '').toLowerCase() === '.pdf' || mimeType === 'application/pdf')
}

export function assertNotBinary (data: Uint8Array): void {
    const found = BINARY_SIGNATURES.find(({ bytes }) => bytes.every((byte, index) => data[index] === byte))
    if (found) throw new AttachmentError(AttachmentErrorCode.UNSUPPORTED, found.message)
}

export function textFormat ({ name, mimeType }: AttachmentInput, text: string): AttachmentFormat {
    const type = mimeType?.split(';')[0].trim().toLowerCase() ?? ''

    return BY_EXTENSION[extname(name ?? '').toLowerCase()]
        ?? (Object.hasOwn(BY_MIME_TYPE, type) ? BY_MIME_TYPE[type] : undefined)
        ?? (/^\s*<(!doctype html|html)[\s>]/i.test(text) ? AttachmentFormat.HTML : AttachmentFormat.TEXT)
}
