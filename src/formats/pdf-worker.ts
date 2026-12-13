import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parentPort, workerData } from 'node:worker_threads'
import { AttachmentErrorCode } from '../errors.js'
import type { PdfPage, PdfRequest, PdfResponse } from './pdf-messages.js'

const VENDOR = join(__dirname, '..', '..', 'vendor', 'pdfjs')
const RENDERING_WARNING = /^Warning: Cannot (load "@napi-rs\/canvas"|polyfill)/
const MAX_BUFFER_BYTES = 134_217_728

enum PdfException {
    PASSWORD = 'PasswordException',
}

let exceeded = false

function limitBuffers (): void {
    const NativeArray = Uint8Array

    globalThis.Uint8Array = new Proxy(NativeArray, {
        construct (target, args, newTarget) {
            if (typeof args[0] === 'number' && args[0] > MAX_BUFFER_BYTES) {
                exceeded = true
                throw new RangeError('The PDF needs a buffer that is too large')
            }
            return Reflect.construct(target, args, newTarget)
        },
    })

    Reflect.set(globalThis, 'DecompressionStream', undefined)
}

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

    return text.split('\n').map(line => line.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

async function readPages ({ data, maxPages, maxChars }: PdfRequest): Promise<PdfResponse> {
    const engine = await importEngine()
    const task = engine.getDocument({
        data,
        cMapUrl: join(VENDOR, 'cmaps', '/'),
        cMapPacked: true,
        verbosity: 0,
        disableFontFace: true,
        useSystemFonts: false,
        isEvalSupported: false,
    })
    const document = await task.promise
    const pages: PdfPage[] = []
    let size = 0

    for (let number = 1; number <= Math.min(document.numPages, maxPages) && size <= maxChars; number++) {
        const page = await document.getPage(number)
        const text = pageText((await page.getTextContent()).items)

        page.cleanup()
        size += text.length
        pages.push({ number, text })
    }

    return { pages, totalPages: document.numPages }
}

function failureOf (error: any): PdfResponse {
    if (error?.name === PdfException.PASSWORD) return { code: AttachmentErrorCode.ENCRYPTED, message: 'The PDF is password protected' }

    return { code: AttachmentErrorCode.CORRUPT, message: 'The PDF is damaged and could not be read' }
}

async function main (): Promise<void> {
    limitBuffers()

    const response = await readPages(workerData as PdfRequest).catch(failureOf)

    parentPort!.postMessage(exceeded ? { code: AttachmentErrorCode.TOO_LARGE, message: 'The PDF is too large once decompressed' } : response)
}

main()
