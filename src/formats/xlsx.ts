import { attribute, child, childrenOf, descendants, parseXml, relationshipId, textOf, type XmlNode } from '../xml.js'
import { tableRow, type Output } from '../limits.js'
import type { Zip } from '../zip.js'
import { relationshipsOf } from './relationships.js'
import { BUILT_IN_FORMATS, MAX_CODE_CHARS, compileFormat, type NumberFormatter } from './number-format.js'
import { AttachmentError, AttachmentErrorCode } from '../errors.js'

const WORKBOOK = 'xl/workbook.xml'
const DAY_MS = 86_400_000
const EPOCH_1900 = Date.UTC(1899, 11, 30)
const EPOCH_1904 = Date.UTC(1904, 0, 1)
const BUILT_IN_DURATIONS: Record<number, string> = { 46: '[h]:mm:ss' }

enum DurationUnit {
    HOURS = 'h',
    MINUTES = 'm',
    SECONDS = 's',
}

interface Duration {
    unit: DurationUnit
    hasSeconds: boolean
}

interface NumberStyle {
    isDate: boolean
    duration?: Duration
    format?: NumberFormatter
}

enum CellType {
    SHARED = 's',
    INLINE = 'inlineStr',
    FORMULA_TEXT = 'str',
    BOOLEAN = 'b',
    ERROR = 'e',
    DATE = 'd',
}

const read = (zip: Zip, part: string): XmlNode | undefined => {
    const xml = zip.read(part)
    return xml ? parseXml(xml) : undefined
}

function isDateFormat (id: number, code?: string): boolean {
    if (code === undefined) return (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58)

    const bare = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')

    return !bare.includes('%') && /[ymdhs]/i.test(bare.replace(/general/ig, ''))
}

function durationOf (code = ''): Duration | undefined {
    const bare = code.replace(/"[^"]*"|\\./g, '').toLowerCase()
    const unit = bare.match(/\[([hms])\1*\]/)?.[1] as DurationUnit | undefined

    return unit && { unit, hasSeconds: bare.includes('s') }
}

function formatDuration (days: number, { unit, hasSeconds }: Duration): string {
    const total = Math.round(Math.abs(days) * DAY_MS / 1000)
    const sign = days < 0 && total ? '-' : ''
    const pad = (value: number) => String(value).padStart(2, '0')

    if (unit === DurationUnit.SECONDS) return `${sign}${total}`

    const seconds = hasSeconds ? `:${pad(total % 60)}` : ''
    if (unit === DurationUnit.MINUTES) return `${sign}${Math.floor(total / 60)}${seconds}`

    return `${sign}${Math.floor(total / 3600)}:${pad(Math.floor(total / 60) % 60)}${seconds}`
}

function numberStyles (styles: XmlNode | undefined): NumberStyle[] {
    const root = child(styles, 'styleSheet')
    const codes = new Map(childrenOf(child(root, 'numFmts'), 'numFmt').map(entry => [entry.attributes.numFmtId, entry.attributes.formatCode]))

    const compiled = new Map<number, NumberStyle>()

    return childrenOf(child(root, 'cellXfs'), 'xf').map(format => {
        const id = Number(format.attributes.numFmtId ?? 0)
        let style = compiled.get(id)

        if (!style) {
            const declared = codes.get(format.attributes.numFmtId)
            const code = declared ?? BUILT_IN_FORMATS[id]

            style = (declared?.length ?? 0) > MAX_CODE_CHARS
                ? { isDate: false }
                : { isDate: isDateFormat(id, declared), duration: durationOf(declared ?? BUILT_IN_DURATIONS[id]), format: code ? compileFormat(code) : undefined }
            compiled.set(id, style)
        }

        return style
    })
}

function formatDate (serial: number, is1904: boolean): string {
    const adjusted = !is1904 && serial >= 1 && serial < 60 ? serial + 1 : serial
    const date = new Date((is1904 ? EPOCH_1904 : EPOCH_1900) + Math.round(adjusted * DAY_MS / 1000) * 1000)
    if (Number.isNaN(date.getTime())) return String(serial)

    const [day, time] = date.toISOString().slice(0, 19).split('T')
    if (serial >= 0 && serial < 1) return time

    return time === '00:00:00' ? day : `${day} ${time}`
}

const richText = (node: XmlNode | undefined): string => (node?.children ?? [])
    .filter(entry => entry.name === 't' || entry.name === 'r')
    .map(entry => textOf(entry.name === 't' ? entry : child(entry, 't')))
    .join('')

function columnIndex (reference: string): number {
    let index = 0
    for (const letter of reference.match(/^[A-Z]+/)?.[0] ?? '') index = index * 26 + letter.charCodeAt(0) - 64

    return index - 1
}

function cellValue (cell: XmlNode, shared: string[], styles: NumberStyle[], is1904: boolean): string {
    const type = cell.attributes.t
    const stored = child(cell, 'v')
    const raw = textOf(stored)

    if (type === CellType.INLINE) return richText(child(cell, 'is'))
    if (!stored || !raw) {
        const formula = textOf(child(cell, 'f'))
        return formula ? `=${formula}` : ''
    }
    if (type === CellType.SHARED) return shared[Number(raw)] ?? ''
    if (type === CellType.BOOLEAN) return raw === '1' ? 'TRUE' : 'FALSE'
    if (type === CellType.FORMULA_TEXT || type === CellType.ERROR || type === CellType.DATE) return raw

    const value = Number(raw)
    if (!Number.isFinite(value)) return raw

    const style = styles[Number(cell.attributes.s ?? 0)]
    if (style?.duration) return formatDuration(value, style.duration)
    if (style?.isDate) return formatDate(value, is1904)

    const exact = Number(value.toPrecision(15))

    return style?.format?.(exact) ?? String(exact)
}

export function readXlsx (zip: Zip, output: Output, maxPages: number): { pages: number; warnings: string[] } {
    const workbook = child(read(zip, WORKBOOK), 'workbook')
    if (!workbook) throw new AttachmentError(AttachmentErrorCode.CORRUPT, 'The workbook has no content')

    const relationships = relationshipsOf(zip, WORKBOOK)
    const sheets = childrenOf(child(workbook, 'sheets'), 'sheet')
    const shared = childrenOf(child(read(zip, 'xl/sharedStrings.xml'), 'sst'), 'si').map(richText)
    const styles = numberStyles(read(zip, 'xl/styles.xml'))
    const is1904 = ['1', 'true'].includes(attribute(child(workbook, 'workbookPr'), 'date1904') ?? '')
    const warnings: string[] = []

    if (sheets.length > maxPages) warnings.push(`Only the first ${maxPages} of ${sheets.length} sheets were read`)

    let found = false

    for (const sheet of sheets.slice(0, maxPages)) {
        if (output.full) break

        const part = relationships.get(relationshipId(sheet) ?? '')?.target
        const xml = part ? read(zip, part) : undefined
        const rows: Map<number, string>[] = []
        const columns = new Set<number>()

        for (const row of descendants(child(child(xml, 'worksheet'), 'sheetData'), 'row')) {
            const values = new Map<number, string>()
            let next = 0

            for (const cell of childrenOf(row, 'c')) {
                const column = cell.attributes.r ? columnIndex(cell.attributes.r) : next
                const value = cellValue(cell, shared, styles, is1904)
                next = column + 1

                if (value === '') continue
                values.set(column, value)
                columns.add(column)
            }

            if (values.size) rows.push(values)
        }

        output.push(`## ${sheet.attributes.name}${sheet.attributes.state && sheet.attributes.state !== 'visible' ? ' (hidden)' : ''}`)
        if (!rows.length) continue

        found = true
        const used = [...columns].sort((a, b) => a - b)

        for (const [index, values] of rows.entries()) {
            if (output.full) break

            output.push(tableRow(used.map(column => values.get(column) ?? ''), output.limit), index ? '\n' : '\n\n')
            if (!index) output.push(tableRow(used.map(() => '---'), output.limit), '\n')
        }
    }

    if (!found) throw new AttachmentError(AttachmentErrorCode.NO_TEXT, 'The workbook has no data')

    return { pages: sheets.length, warnings }
}
