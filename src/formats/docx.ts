import { attribute, child, childrenOf, descendants, parseXml, relationshipId, type XmlNode } from '../xml.js'
import { tableRow, type Output } from '../limits.js'
import type { Zip } from '../zip.js'
import { relationshipsOf, type Relationship } from './relationships.js'
import { AttachmentError, AttachmentErrorCode } from '../errors.js'

const DOCUMENT = 'word/document.xml'
const SKIPPED = new Set(['Fallback', 'del', 'moveFrom', 'instrText', 'delText', 'pPr', 'rPr'])

interface Context {
    headings: Map<string, number>
    bullets: Set<string>
    links: Map<string, Relationship>
}

const read = (zip: Zip, part: string): XmlNode | undefined => {
    const xml = zip.read(part)
    return xml ? parseXml(xml) : undefined
}

function headingLevels (styles: XmlNode | undefined): Map<string, number> {
    const levels = new Map<string, number>()

    for (const style of descendants(styles, 'style')) {
        const id = attribute(style, 'styleId')
        const name = attribute(child(style, 'name'), 'val')?.toLowerCase() ?? ''
        const outline = attribute(child(child(style, 'pPr'), 'outlineLvl'), 'val')
        const level = name === 'title' ? 1 : name.match(/^heading (\d)$/)?.[1] ?? (outline === undefined ? undefined : Number(outline) + 1)

        if (id && level !== undefined && Number(level) <= 9) levels.set(id, Math.min(Number(level), 6))
    }

    return levels
}

function bulletLevels (numbering: XmlNode | undefined): Set<string> {
    const abstract = new Map<string, XmlNode>()
    for (const entry of descendants(numbering, 'abstractNum')) abstract.set(attribute(entry, 'abstractNumId')!, entry)

    const bullets = new Set<string>()

    for (const entry of descendants(numbering, 'num')) {
        const definition = abstract.get(attribute(child(entry, 'abstractNumId'), 'val')!)

        for (const level of childrenOf(definition, 'lvl')) {
            if (attribute(child(level, 'numFmt'), 'val') === 'bullet') bullets.add(`${attribute(entry, 'numId')}:${attribute(level, 'ilvl')}`)
        }
    }

    return bullets
}

function inline (node: XmlNode, context: Context): string {
    if (SKIPPED.has(node.name)) return ''
    if (node.name === 't') return node.children.map(entry => entry.text).join('')
    if (node.name === 'tab') return '\t'
    if (node.name === 'br' || node.name === 'cr') return '\n'
    if (node.name === 'p') return `${node.children.map(entry => inline(entry, context)).join('')}\n`

    const text = node.children.map(entry => inline(entry, context)).join('')

    if (node.name === 'hyperlink') {
        const link = context.links.get(relationshipId(node) ?? '')
        if (link?.external && /^https?:/i.test(link.target) && text.trim()) return `[${text}](${link.target})`
    }

    return text
}

function paragraph (node: XmlNode, context: Context): { text: string; isList: boolean } {
    const properties = child(node, 'pPr')
    const text = node.children.map(entry => inline(entry, context)).join('').trim()
    if (!text) return { text: '', isList: false }

    const heading = context.headings.get(attribute(child(properties, 'pStyle'), 'val') ?? '')
    if (heading) return { text: `${'#'.repeat(heading)} ${text.replace(/\n/g, ' ')}`, isList: false }

    const numbering = child(properties, 'numPr')
    const number = attribute(child(numbering, 'numId'), 'val')
    if (!number || number === '0') return { text, isList: false }

    const level = Number(attribute(child(numbering, 'ilvl'), 'val') ?? 0)
    const marker = context.bullets.has(`${number}:${level}`) ? '-' : '1.'

    return { text: `${'   '.repeat(Math.min(level, 8))}${marker} ${text.replace(/\n/g, ' ')}`, isList: true }
}

function table (node: XmlNode, context: Context): string {
    const rows = descendants(node, 'tr').map(row => descendants(row, 'tc').map(cell => cell.children.map(entry => inline(entry, context)).join('').trim()))
    if (!rows.length) return ''

    const width = rows.reduce((max, row) => Math.max(max, row.length), 0)
    const lines = rows.map(row => tableRow([...row, ...Array(width - row.length).fill('')]))
    lines.splice(1, 0, tableRow(Array(width).fill('---')))

    return lines.join('\n')
}

export function extractDocx (zip: Zip, output: Output): void {
    const body = child(child(read(zip, DOCUMENT), 'document'), 'body')
    if (!body) throw new AttachmentError(AttachmentErrorCode.CORRUPT, 'The document has no content')

    const context: Context = {
        headings: headingLevels(read(zip, 'word/styles.xml')),
        bullets: bulletLevels(read(zip, 'word/numbering.xml')),
        links: relationshipsOf(zip, DOCUMENT),
    }

    let wasList = false

    const walk = (node: XmlNode): void => {
        for (const entry of node.children) {
            if (output.full) return
            if (SKIPPED.has(entry.name)) continue

            if (entry.name === 'p') {
                const { text, isList } = paragraph(entry, context)
                if (!text) continue
                output.push(text, wasList && isList ? '\n' : '\n\n')
                wasList = isList
            } else if (entry.name === 'tbl') {
                output.push(table(entry, context))
                wasList = false
            } else {
                walk(entry)
            }
        }
    }

    walk(body)
}
