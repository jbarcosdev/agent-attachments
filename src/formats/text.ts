import { AttachmentError, AttachmentErrorCode } from '../errors.js'

const BINARY = /[\u0000-\u0008\u000e-\u001a\u001c-\u001f]/
const TAG = /<[a-z!\/]/i

export function decodeText (data: Uint8Array): string {
    const encoding = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : 'utf-8'
    let text: string

    try {
        text = new TextDecoder(encoding, { fatal: true }).decode(data)
    } catch {
        text = new TextDecoder('windows-1252').decode(data)
    }

    return text.replace(/\r\n?/g, '\n').trim()
}

export function assertReadable (text: string, isHtml: boolean): void {
    if (BINARY.test(text) && !(isHtml && TAG.test(text))) throw new AttachmentError(AttachmentErrorCode.UNSUPPORTED, 'This type of file is not supported')
}
