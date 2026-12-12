import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { AttachmentError, AttachmentErrorCode } from '../errors.js'
import { Output, resolveLimits } from '../limits.js'
import { AttachmentFormat, type ExtractOptions, type Extraction } from '../types.js'

const VENDOR = join(__dirname, '..', '..', 'vendor', 'pdfjs')
const RENDERING_WARNING = /^Warning: Cannot (load "@napi-rs\/canvas"|polyfill)/

enum PdfException {
    PASSWORD = 'PasswordException',
}

export interface PdfPage {
    number: number
    text: string
}

export interface PdfText {
    pages: PdfPage[]
    totalPages: number
}

let loading: Promise<any> | undefined

async function importEngine (): Promise<any> {
    const warn = console.warn

    console.warn = (...args: unknown[]) => {
        if (!RENDERING_WARNING.test(String(args[0]))) warn(...args)
    }

    try {
        const engine = await import(pathToFileURL(join(VENDOR, 'pdf.min.mjs')).href)
        engine.GlobalWorkerOptions.workerSrc = pathToFileURL(join(VENDOR, 'pdf.worker.min.mjs')).href

        return engine
    } finally {
        console.warn = warn
    }
}

const loadEngine = (): Promise<any> => loading ??= importEngine()

function pageText (items: any[]): string {
    let text = ''
    let lastY: number | undefined
    let lastHeight = 0

    for (const item of items) {
        if (typeof item.str !== 'string') continue

        const y = item.transform[5]

        if (item.str.trim()) {
            const gap = lastY === undefined ? 0 : Math.abs(lastY - y)
            const height = item.height || lastHeight

            if (gap > height * 0.5 && !text.endsWith('\n')) text += '\n'
            if (gap > height * 1.8 && !text.endsWith('\n\n')) text += '\n'

            lastY = y
            lastHeight = height
        }

        text += item.str
        if (item.hasEOL && !text.endsWith('\n')) text += '\n'
    }

    return text.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()
}

export async function extractPdfPages (data: Uint8Array, options?: ExtractOptions): Promise<PdfText> {
    const { maxBytes, maxPages, maxChars, timeoutMs } = resolveLimits(options)
    if (data.byteLength > maxBytes) throw new AttachmentError(AttachmentErrorCode.TOO_LARGE, `The file is larger than ${maxBytes} bytes`)

    const engine = await loadEngine()
    const task = engine.getDocument({
        data: new Uint8Array(data),
        cMapUrl: join(VENDOR, 'cmaps', '/'),
        cMapPacked: true,
        verbosity: 0,
        disableFontFace: true,
        useSystemFonts: false,
        isEvalSupported: false,
    })
    const deadline = Date.now() + timeoutMs
    let timer: NodeJS.Timeout | undefined

    const timedOut = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new AttachmentError(AttachmentErrorCode.TIMEOUT, 'Reading the PDF took too long')), timeoutMs)
    })

    const readPages = async (): Promise<PdfText> => {
        const document = await task.promise
        const pages: PdfPage[] = []
        let size = 0

        for (let number = 1; number <= Math.min(document.numPages, maxPages) && size <= maxChars; number++) {
            if (Date.now() > deadline) throw new AttachmentError(AttachmentErrorCode.TIMEOUT, 'Reading the PDF took too long')

            const page = await document.getPage(number)
            const text = pageText((await page.getTextContent()).items)

            page.cleanup()
            size += text.length
            pages.push({ number, text })
        }

        return { pages, totalPages: document.numPages }
    }

    try {
        return await Promise.race([readPages(), timedOut])
    } catch (error: any) {
        if (error instanceof AttachmentError) throw error
        if (error?.name === PdfException.PASSWORD) throw new AttachmentError(AttachmentErrorCode.ENCRYPTED, 'The PDF is password protected')
        throw new AttachmentError(AttachmentErrorCode.CORRUPT, 'The PDF is damaged and could not be read')
    } finally {
        clearTimeout(timer)
        await task.destroy().catch(() => undefined)
    }
}

export async function extractPdf (data: Uint8Array, options?: ExtractOptions): Promise<Extraction> {
    const { maxPages, maxChars } = resolveLimits(options)
    const { pages, totalPages } = await extractPdfPages(data, options)

    if (!pages.some(page => page.text)) throw new AttachmentError(AttachmentErrorCode.NO_TEXT, 'The PDF has no text. Scanned documents are not supported yet')

    const output = new Output(maxChars)
    const warnings: string[] = []
    const empty = pages.filter(page => !page.text).map(page => page.number)

    for (const page of pages) {
        if (page.text) output.push(totalPages > 1 ? `## Page ${page.number}\n\n${page.text}` : page.text)
    }

    if (totalPages > maxPages) warnings.push(`Only the first ${maxPages} of ${totalPages} pages were read`)
    if (empty.length) warnings.push(`Pages without text, maybe scanned: ${empty.join(', ')}`)

    return { format: AttachmentFormat.PDF, content: output.toString(), truncated: output.truncated || pages.length < totalPages, pages: totalPages, warnings }
}
