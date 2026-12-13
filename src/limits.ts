import { hidesText, stripInvisible } from './sanitize.js'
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

const HIGH_SURROGATE = /[\uD800-\uDBFF]/

export const HIDDEN_TEXT_WARNING = 'Hidden text was left out'

export class Output {
    private readonly blocks: string[] = []
    private length = 0
    truncated = false
    hidden = false

    constructor (private readonly maxChars: number) {}

    get limit (): number {
        return this.maxChars
    }

    get full (): boolean {
        return this.truncated
    }

    warnings (found: string[] = []): string[] {
        return this.hidden ? [...found, HIDDEN_TEXT_WARNING] : found
    }

    push (block: string, separator = '\n\n'): void {
        if (this.truncated) return

        if (hidesText(block)) this.hidden = true

        const visible = stripInvisible(block)
        if (!visible) return

        const text = this.blocks.length ? separator + visible : visible
        let room = this.maxChars - this.length

        if (text.length > room && HIGH_SURROGATE.test(text.charAt(room - 1))) room--

        this.blocks.push(text.slice(0, room))
        this.length += Math.min(text.length, room)
        if (text.length > room) this.truncated = true
    }

    toString (): string {
        return this.blocks.join('')
    }
}

const escapeCell = (cell: string): string => cell.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s+/g, run => run.includes('\n') ? ' ' : run)

export function tableRow (cells: string[], maxChars = Infinity): string {
    let row = '|'

    for (const cell of cells) {
        row += ` ${escapeCell(cell.length > maxChars ? cell.slice(0, maxChars + 1) : cell)} |`
        if (row.length > maxChars) break
    }

    return row
}

export function markdownTable (rows: string[][], maxChars: number): string {
    const width = rows.reduce((max, row) => Math.max(max, row.length), 0)
    const lines: string[] = []
    let length = 0

    for (const [index, row] of rows.entries()) {
        const padded = row.length < width ? row.concat(Array(width - row.length).fill('')) : row

        lines.push(tableRow(padded, maxChars))
        if (!index) lines.push(tableRow(Array(width).fill('---'), maxChars))
        length += lines[lines.length - 1].length
        if (length > maxChars) break
    }

    return lines.join('\n')
}
