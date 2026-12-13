import { attribute, child, childrenOf, descendants, parseXml, relationshipId, type XmlNode } from '../xml.js'
import { markdownTable, type Output } from '../limits.js'
import type { Zip } from '../zip.js'
import { relationshipsOf, type Relationship } from './relationships.js'
import { AttachmentError, AttachmentErrorCode } from '../errors.js'
import { lookOf, pageFillOf, readStyles, shadingOf, type Look, type Styles } from './docx-looks.js'
import { isInvisibleOn, type Backdrop } from '../color.js'

const DOCUMENT = 'word/document.xml'
const SKIPPED = new Set(['Fallback', 'del', 'moveFrom', 'instrText', 'delText', 'pPr', 'rPr'])
const MAX_LINK_CHARS = 2048
const LINK_BREAKERS = /[\s()<>\\]/g
const GRAPHIC_CONTENT = new Set(['drawing', 'pict', 'object', 'AlternateContent'])
const HEADER_PART = /^word\/header\d*\.xml$/

interface Context {
    headings: Map<string, number>
    bullets: Map<string, Set<string>>
    links: Map<string, Relationship>
    styles: Styles
    linkChars: number
    output: Output
    pageFill: () => Backdrop
}

interface Surroundings {
    paragraph: Look
    fill?: Backdrop
}

const escapeTarget = (target: string): string => target.replace(LINK_BREAKERS, char => char === '(' ? '%28' : char === ')' ? '%29' : encodeURIComponent(char))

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

const styleOf = (properties: XmlNode | undefined, name: string): string => attribute(child(properties, name), 'val') ?? ''

const paragraphLook = (properties: XmlNode | undefined, context: Context): Look => context.styles.looks.get(styleOf(properties, 'pStyle')) ?? context.styles.defaults

function isUnseen (run: XmlNode, around: Surroundings, context: Context): boolean {
    const properties = child(run, 'rPr')
    const character = context.styles.looks.get(styleOf(properties, 'rStyle'))
    const look = { ...context.styles.defaults, ...around.paragraph, ...character, ...lookOf(properties) }

    if (look.vanish) return true
    if (run.children.some(entry => GRAPHIC_CONTENT.has(entry.name))) return false
    if (look.tiny) return true
    if (!look.color) return false

    const backdrop = [look.highlight, look.runFill, around.fill].find(fill => fill !== undefined)

    return isInvisibleOn(look.color, backdrop === undefined ? context.pageFill() : backdrop)
}

function surroundingsOf (node: XmlNode, context: Context, around: Surroundings): Surroundings {
    if (node.name === 'p') {
        const properties = child(node, 'pPr')
        const paragraph = paragraphLook(properties, context)
        const fill = [shadingOf(child(properties, 'shd')), paragraph.blockFill, around.fill].find(entry => entry !== undefined)

        return { paragraph, fill }
    }
    if (node.name === 'tbl') {
        const properties = child(node, 'tblPr')
        if (context.styles.paintedTables.has(styleOf(properties, 'tblStyle'))) return { ...around, fill: null }

        const fill = shadingOf(child(properties, 'shd'))

        return fill === undefined ? around : { ...around, fill }
    }
    if (node.name === 'tc') {
        const fill = shadingOf(child(child(node, 'tcPr'), 'shd'))
        return fill === undefined ? around : { ...around, fill }
    }
    if (node.name === 'txbxContent') return { ...around, fill: null }

    return around
}

function inline (node: XmlNode, context: Context, around: Surroundings): string {
    if (SKIPPED.has(node.name)) return ''
    if (node.name === 't') return node.children.map(entry => entry.text).join('')
    if (node.name === 'tab') return '\t'
    if (node.name === 'noBreakHyphen') return '-'
    if (node.name === 'br' || node.name === 'cr') return '\n'

    const inside = surroundingsOf(node, context, around)
    const text = node.children.map(entry => inline(entry, context, inside)).join('')

    if (node.name === 'p') return `${text}\n`

    if (node.name === 'r' && text.trim() && isUnseen(node, around, context)) {
        context.output.hidden = true
        return ''
    }

    if (node.name === 'hyperlink') {
        const link = context.links.get(relationshipId(node) ?? '')
        if (link?.external && link.target.length <= Math.min(MAX_LINK_CHARS, context.linkChars) && /^https?:/i.test(link.target) && text.trim()) {
            context.linkChars -= link.target.length
            return `[${text}](${escapeTarget(link.target)})`
        }
    }

    return text
}

function paragraph (node: XmlNode, context: Context, around: Surroundings): { text: string; isList: boolean } {
    const properties = child(node, 'pPr')
    const text = inline(node, context, around).trim()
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

function table (node: XmlNode, context: Context, around: Surroundings): string {
    const maxChars = context.output.limit
    const inside = surroundingsOf(node, context, around)
    const rows: string[][] = []
    let length = 0

    for (const row of descendants(node, 'tr')) {
        const cells = descendants(row, 'tc').map(cell => inline(cell, context, inside).trim())

        rows.push(cells)
        length += cells.reduce((total, cell) => total + cell.length + 3, 0)
        if (length > maxChars) break
    }

    return rows.length ? markdownTable(rows, maxChars) : ''
}

export function readDocx (zip: Zip, output: Output): void {
    const document = read(zip, DOCUMENT)
    const body = child(child(document, 'document'), 'body')
    if (!body) throw new AttachmentError(AttachmentErrorCode.CORRUPT, 'The document has no content')

    const styles = read(zip, 'word/styles.xml')
    let pageFill: Backdrop | undefined
    const context: Context = {
        headings: headingLevels(styles),
        styles: readStyles(styles),
        output,
        pageFill: () => pageFill === undefined ? pageFill = pageFillOf(document!, zip.names().filter(name => HEADER_PART.test(name)).map(name => read(zip, name)!)) : pageFill,
        bullets: bulletLevels(read(zip, 'word/numbering.xml')),
        links: relationshipsOf(zip, DOCUMENT),
        linkChars: output.limit,
    }

    let wasList = false

    const walk = (node: XmlNode, around: Surroundings): void => {
        for (const entry of node.children) {
            if (output.full) return
            if (SKIPPED.has(entry.name)) continue

            if (entry.name === 'p') {
                const { text, isList } = paragraph(entry, context, around)
                if (!text) continue
                output.push(text, wasList && isList ? '\n' : '\n\n')
                wasList = isList
            } else if (entry.name === 'tbl') {
                output.push(table(entry, context, around))
                wasList = false
            } else {
                walk(entry, surroundingsOf(entry, context, around))
            }
        }
    }

    walk(body, { paragraph: context.styles.defaults })
}
