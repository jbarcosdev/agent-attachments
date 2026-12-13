import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { AttachmentError, AttachmentErrorCode } from '../errors.js'
import { Output, type Limits } from '../limits.js'
import { AttachmentFormat, type Extraction } from '../types.js'
import type { PdfRequest, PdfResponse, PdfText } from './pdf-messages.js'

const WORKER = join(__dirname, 'pdf-worker.js')
const MAX_HEAP_MB = 512
const MAX_TIMER_MS = 2_147_483_647
const OUT_OF_MEMORY = 'ERR_WORKER_OUT_OF_MEMORY'

enum WorkerEvent {
    MESSAGE = 'message',
    ERROR = 'error',
    EXIT = 'exit',
}

const damaged = () => new AttachmentError(AttachmentErrorCode.CORRUPT, 'The PDF is damaged and could not be read')

async function readPdf (data: Uint8Array, { maxPages, maxChars, timeoutMs }: Limits): Promise<PdfText> {
    const request: PdfRequest = { data: new Uint8Array(data), maxPages, maxChars }
    const worker = new Worker(WORKER, {
        workerData: request,
        transferList: [request.data.buffer as ArrayBuffer],
        resourceLimits: { maxOldGenerationSizeMb: MAX_HEAP_MB },
    })
    let timer: NodeJS.Timeout | undefined

    try {
        return await new Promise<PdfText>((resolve, reject) => {
            timer = setTimeout(() => reject(new AttachmentError(AttachmentErrorCode.TIMEOUT, 'Reading the PDF took too long')), Math.min(timeoutMs, MAX_TIMER_MS))

            worker.once(WorkerEvent.MESSAGE, (response: PdfResponse) => 'code' in response ? reject(new AttachmentError(response.code, response.message)) : resolve(response))
            worker.once(WorkerEvent.ERROR, (error: NodeJS.ErrnoException) => reject(error.code === OUT_OF_MEMORY ? new AttachmentError(AttachmentErrorCode.TOO_LARGE, 'The PDF needs too much memory') : damaged()))
            worker.once(WorkerEvent.EXIT, () => reject(damaged()))
        })
    } finally {
        clearTimeout(timer)
        await worker.terminate()
    }
}

export async function pdfExtraction (data: Uint8Array, limits: Limits): Promise<Extraction> {
    const { maxPages, maxChars } = limits
    const { pages, totalPages } = await readPdf(data, limits)

    if (!pages.some(page => page.text)) throw new AttachmentError(AttachmentErrorCode.NO_TEXT, 'The PDF has no text. Scanned documents are not supported yet')

    const output = new Output(maxChars)
    const warnings: string[] = []
    const empty = pages.filter(page => !page.text).map(page => page.number)

    for (const page of pages) {
        if (page.text) output.push(totalPages > 1 ? `## Page ${page.number}\n\n${page.text}` : page.text)
    }

    if (totalPages > maxPages) warnings.push(`Only the first ${maxPages} of ${totalPages} pages were read`)
    if (empty.length) warnings.push(`Pages without text, maybe scanned: ${empty.join(', ')}`)

    return { format: AttachmentFormat.PDF, content: output.toString(), truncated: output.truncated || pages.length < totalPages, pages: totalPages, warnings: output.warnings(warnings) }
}
