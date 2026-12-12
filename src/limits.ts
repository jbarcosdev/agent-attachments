import type { ExtractOptions } from './types.js'

export type Limits = Required<Omit<ExtractOptions, 'baseUrl'>>

export const DEFAULT_LIMITS: Limits = {
    maxBytes: 20_000_000,
    maxUncompressedBytes: 50_000_000,
    maxPages: 500,
    maxChars: 2_000_000,
    timeoutMs: 60_000,
}

export function resolveLimits (options: ExtractOptions = {}): Limits {
    const limits = { ...DEFAULT_LIMITS }

    for (const key of Object.keys(limits) as (keyof Limits)[]) {
        const value = options[key]
        if (value === undefined) continue
        if (!Number.isFinite(value) || value <= 0) throw new Error(`${key} must be a positive number`)
        limits[key] = value
    }

    return limits
}

export class Output {
    private readonly blocks: string[] = []
    private length = 0
    truncated = false

    constructor (private readonly maxChars: number) {}

    get full (): boolean {
        return this.truncated
    }

    push (block: string, separator = '\n\n'): void {
        if (this.truncated || !block) return

        const text = this.blocks.length ? separator + block : block
        const room = this.maxChars - this.length

        this.blocks.push(text.slice(0, room))
        this.length += Math.min(text.length, room)
        if (text.length > room) this.truncated = true
    }

    toString (): string {
        return this.blocks.join('')
    }
}

export const tableRow = (cells: string[]): string => `| ${cells.map(cell => cell.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')).join(' | ')} |`
