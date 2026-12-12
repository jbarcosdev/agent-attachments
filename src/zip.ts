import { inflateRawSync } from 'node:zlib'
import { AttachmentError, AttachmentErrorCode } from './errors.js'

const END_SIGNATURE = 0x06054b50
const ENTRY_SIGNATURE = 0x02014b50
const LOCAL_SIGNATURE = 0x04034b50
const END_SIZE = 22
const MAX_COMMENT = 0xffff
const MAX_ENTRIES = 10_000

enum Compression {
    STORED = 0,
    DEFLATE = 8,
}

interface ZipEntry {
    method: number
    encrypted: boolean
    compressedSize: number
    offset: number
}

const corrupt = () => new AttachmentError(AttachmentErrorCode.CORRUPT, 'The file is damaged or is not a valid zip based document')

export class Zip {
    private readonly entries = new Map<string, ZipEntry>()
    private readonly buffer: Buffer
    private remaining: number

    constructor (data: Uint8Array, maxUncompressedBytes: number) {
        this.buffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
        this.remaining = maxUncompressedBytes

        try {
            this.readDirectory()
        } catch (error) {
            throw error instanceof AttachmentError ? error : corrupt()
        }
    }

    private readDirectory (): void {
        let end = -1

        for (let position = this.buffer.length - END_SIZE; position >= Math.max(this.buffer.length - END_SIZE - MAX_COMMENT, 0); position--) {
            if (this.buffer.readUInt32LE(position) === END_SIGNATURE) {
                end = position
                break
            }
        }

        if (end === -1) throw corrupt()

        const count = this.buffer.readUInt16LE(end + 10)
        let position = this.buffer.readUInt32LE(end + 16)

        if (count === 0xffff || position === 0xffffffff) throw new AttachmentError(AttachmentErrorCode.UNSUPPORTED, 'Zip64 documents are not supported')
        if (count > MAX_ENTRIES) throw new AttachmentError(AttachmentErrorCode.TOO_LARGE, 'The document has too many parts')

        for (let index = 0; index < count; index++) {
            if (this.buffer.readUInt32LE(position) !== ENTRY_SIGNATURE) throw corrupt()

            const nameLength = this.buffer.readUInt16LE(position + 28)
            const name = this.buffer.toString('utf8', position + 46, position + 46 + nameLength)

            this.entries.set(name, {
                encrypted: (this.buffer.readUInt16LE(position + 8) & 1) === 1,
                method: this.buffer.readUInt16LE(position + 10),
                compressedSize: this.buffer.readUInt32LE(position + 20),
                offset: this.buffer.readUInt32LE(position + 42),
            })

            position += 46 + nameLength + this.buffer.readUInt16LE(position + 30) + this.buffer.readUInt16LE(position + 32)
        }
    }

    names (): string[] {
        return [...this.entries.keys()]
    }

    has (name: string): boolean {
        return this.entries.has(name)
    }

    read (name: string): string | undefined {
        const entry = this.entries.get(name)
        if (!entry) return undefined
        if (entry.encrypted) throw new AttachmentError(AttachmentErrorCode.ENCRYPTED, 'The document is password protected')

        try {
            if (this.buffer.readUInt32LE(entry.offset) !== LOCAL_SIGNATURE) throw corrupt()

            const start = entry.offset + 30 + this.buffer.readUInt16LE(entry.offset + 26) + this.buffer.readUInt16LE(entry.offset + 28)
            const compressed = this.buffer.subarray(start, start + entry.compressedSize)

            if (compressed.length !== entry.compressedSize) throw corrupt()
            if (entry.method !== Compression.STORED && entry.method !== Compression.DEFLATE) throw new AttachmentError(AttachmentErrorCode.UNSUPPORTED, 'The document uses an unsupported compression')

            const content = entry.method === Compression.STORED ? compressed : inflateRawSync(compressed, { maxOutputLength: Math.max(this.remaining, 1) })

            if (content.length > this.remaining) throw this.tooLarge()
            this.remaining -= content.length

            return content.toString('utf8')
        } catch (error: any) {
            if (error instanceof AttachmentError) throw error
            throw error?.code === 'ERR_BUFFER_TOO_LARGE' ? this.tooLarge() : corrupt()
        }
    }

    private tooLarge (): AttachmentError {
        return new AttachmentError(AttachmentErrorCode.TOO_LARGE, 'The document is too large once decompressed')
    }
}
