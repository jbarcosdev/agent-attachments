import { AttachmentError, AttachmentErrorCode } from '../errors.js'
import { decodeWindows1252 } from '../windows-1252.js'

const BINARY = /[\u0000-\u0008\u000e-\u001a\u001c-\u001f]/
const TAG = /<[a-z!\/]/i
const REPLACEMENT = /\uFFFD/g
const MULTIBYTE = /[^\u0000-\u007f\uFFFD]/g

function decodeDamaged (data: Uint8Array): string {
    const text = new TextDecoder('utf-8').decode(data)
    const valid = text.match(MULTIBYTE)?.length ?? 0
    const damaged = text.match(REPLACEMENT)?.length ?? 0

    return valid > damaged ? text : decodeWindows1252(data)
}

export function decodeText (data: Uint8Array): string {
    const encoding = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : 'utf-8'
    let text: string

    try {
        text = new TextDecoder(encoding, { fatal: true }).decode(data)
    } catch {
        text = encoding === 'utf-8' ? decodeDamaged(data) : decodeWindows1252(data)
    }

    return text
}

export function assertReadable (text: string, isHtml: boolean): void {
    if (BINARY.test(text) && !(isHtml && TAG.test(text))) throw new AttachmentError(AttachmentErrorCode.UNSUPPORTED, 'This type of file is not supported')
}
