export enum AttachmentFormat {
    TEXT = 'text',
    MARKDOWN = 'markdown',
    CSV = 'csv',
    JSON = 'json',
    HTML = 'html',
    DOCX = 'docx',
    PPTX = 'pptx',
    XLSX = 'xlsx',
    PDF = 'pdf',
}

export interface AttachmentInput {
    data: Uint8Array
    name?: string
    mimeType?: string
}

export interface ExtractOptions {
    maxBytes?: number
    maxUncompressedBytes?: number
    maxPages?: number
    maxChars?: number
    timeoutMs?: number
    baseUrl?: string
}

export interface Extraction {
    format: AttachmentFormat
    content: string
    truncated: boolean
    pages?: number
    warnings: string[]
}
