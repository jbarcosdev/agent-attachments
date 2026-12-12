import { attribute, child, childrenOf, descendants, parseXml, relationshipId, type XmlNode } from '../xml.js'
import { markdownTable, type Output } from '../limits.js'
import type { Zip } from '../zip.js'
import { relationshipsOf, type Relationship } from './relationships.js'
import { AttachmentError, AttachmentErrorCode } from '../errors.js'

const DOCUMENT = 'word/document.xml'
const SKIPPED = new Set(['Fallback', 'del', 'moveFrom', 'instrText', 'delText', 'pPr', 'rPr'])
const MAX_LINK_CHARS = 2048
const OFF_VALUES = new Set(['0', 'false', 'off', 'none'])

interface Context {
    headings: Map<string, number>
    bullets: Map<string, Set<string>>
    links: Map<string, Relationship>
    hiddenStyles: Set<string>
    linkChars: number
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

function bulletLevels (numbering: XmlNode | undefined): Map<string, Set<string>> {
    const abstract = new Map<string, Set<string>>()

    for (const entry of descendants(numbering, 'abstractNum')) {
        const levels = childrenOf(entry, 'lvl').filter(level => attribute(child(level, 'numFmt'), 'val') === 'bullet').map(level => attribute(level, 'ilvl')!)
        abstract.set(attribute(entry, 'abstractNumId')!, new Set(levels))
    }

    const bullets = new Map<string, Set<string>>()

    for (const entry of descendants(numbering, 'num')) {
        const levels = abstract.get(attribute(child(entry, 'abstractNumId'), 'val')!)
        if (levels) bullets.set(attribute(entry, 'numId')!, levels)
    }

    return bullets
}

function vanishOf (properties: XmlNode | undefined): boolean | undefined {
    const vanish = child(properties, 'vanish')
    return vanish ? !OFF_VALUES.has(attribute(vanish, 'val') ?? '') : undefined
}

function hiddenStyleIds (styles: XmlNode | undefined): Set<string> {
    const byId = new Map<string, XmlNode>()
    for (const style of descendants(styles, 'style')) byId.set(attribute(style, 'styleId') ?? '', style)

    const known = new Map<string, boolean>()

    for (const id of byId.keys()) {
        const chain: string[] = []
        let current: string | undefined = id
        let hidden = false

        while (current !== undefined && byId.has(current)) {
            const resolved = known.get(current)
            if (resolved !== undefined) {
                hidden = resolved
                break
            }

            const style: XmlNode = byId.get(current)!
            const own = vanishOf(child(style, 'rPr'))
            known.set(current, false)
            chain.push(current)

            if (own !== undefined) {
                hidden = own
                break
            }

            current = attribute(child(style, 'basedOn'), 'val')
        }

        for (const entry of chain) known.set(entry, hidden)
    }

    return new Set([...known].filter(([, hidden]) => hidden).map(([id]) => id))
}

const styleOf = (properties: XmlNode | undefined, name: string): string => attribute(child(properties, name), 'val') ?? ''

function inline (node: XmlNode, context: Context, hidden: boolean): string {
    if (SKIPPED.has(node.name)) return ''
    if (node.name === 'r') {
        const properties = child(node, 'rPr')
        if (vanishOf(properties) ?? (hidden || context.hiddenStyles.has(styleOf(properties, 'rStyle')))) return ''
    }
    if (node.name === 't') return node.children.map(entry => entry.text).join('')
    if (node.name === 'tab') return '\t'
    if (node.name === 'br' || node.name === 'cr') return '\n'

    const inHidden = node.name === 'p' ? context.hiddenStyles.has(styleOf(child(node, 'pPr'), 'pStyle')) : hidden
    const text = node.children.map(entry => inline(entry, context, inHidden)).join('')

    if (node.name === 'p') return `${text}\n`

    if (node.name === 'hyperlink') {
        const link = context.links.get(relationshipId(node) ?? '')
        if (link?.external && link.target.length <= Math.min(MAX_LINK_CHARS, context.linkChars) && /^https?:/i.test(link.target) && text.trim()) {
            context.linkChars -= link.target.length
            return `[${text}](${link.target})`
        }
    }

    return text
}

function paragraph (node: XmlNode, context: Context): { text: string; isList: boolean } {
    const properties = child(node, 'pPr')
    const hidden = context.hiddenStyles.has(styleOf(properties, 'pStyle'))
    const text = node.children.map(entry => inline(entry, context, hidden)).join('').trim()
    if (!text) return { text: '', isList: false }

    const heading = context.headings.get(attribute(child(properties, 'pStyle'), 'val') ?? '')
    if (heading) return { text: `${'#'.repeat(heading)} ${text.replace(/\n/g, ' ')}`, isList: false }

    const numbering = child(properties, 'numPr')
    const number = attribute(child(numbering, 'numId'), 'val')
    if (!number || number === '0') return { text, isList: false }

    const level = Number(attribute(child(numbering, 'ilvl'), 'val') ?? 0)
    const marker = context.bullets.get(number)?.has(String(level)) ? '-' : '1.'

    return { text: `${'   '.repeat(Math.min(level, 8))}${marker} ${text.replace(/\n/g, ' ')}`, isList: true }
}

function table (node: XmlNode, context: Context, maxChars: number): string {
    const rows: string[][] = []
    let length = 0

    for (const row of descendants(node, 'tr')) {
        const cells = descendants(row, 'tc').map(cell => cell.children.map(entry => inline(entry, context, false)).join('').trim())

        rows.push(cells)
        length += cells.reduce((total, cell) => total + cell.length + 3, 0)
        if (length > maxChars) break
    }

    return rows.length ? markdownTable(rows, maxChars) : ''
}

export function readDocx (zip: Zip, output: Output): void {
    const body = child(child(read(zip, DOCUMENT), 'document'), 'body')
    if (!body) throw new AttachmentError(AttachmentErrorCode.CORRUPT, 'The document has no content')

    const styles = read(zip, 'word/styles.xml')
    const context: Context = {
        headings: headingLevels(styles),
        hiddenStyles: hiddenStyleIds(styles),
        bullets: bulletLevels(read(zip, 'word/numbering.xml')),
        links: relationshipsOf(zip, DOCUMENT),
        linkChars: output.limit,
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
                output.push(table(entry, context, output.limit))
                wasList = false
            } else {
                walk(entry)
            }
        }
    }

    walk(body)
}
