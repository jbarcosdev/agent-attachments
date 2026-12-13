import type { AttachmentErrorCode } from '../errors.js'

export interface PdfPage {
    number: number
    text: string
}

export interface PdfText {
    pages: PdfPage[]
    totalPages: number
}

export interface PdfRequest {
    data: Uint8Array
    maxPages: number
    maxChars: number
}

export interface PdfFailure {
    code: AttachmentErrorCode
    message: string
}

export type PdfResponse = PdfText | PdfFailure
