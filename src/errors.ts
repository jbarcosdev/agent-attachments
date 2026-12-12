export enum AttachmentErrorCode {
    TOO_LARGE = 'TOO_LARGE',
    UNSUPPORTED = 'UNSUPPORTED',
    CORRUPT = 'CORRUPT',
    ENCRYPTED = 'ENCRYPTED',
    NO_TEXT = 'NO_TEXT',
    TIMEOUT = 'TIMEOUT',
}

export class AttachmentError extends Error {
    constructor (public readonly code: AttachmentErrorCode, message: string) {
        super(message)
        this.name = 'AttachmentError'
    }
}
