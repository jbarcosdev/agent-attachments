import { child, childrenOf, descendants, parseXml, relationshipId, textOf, type XmlNode } from '../xml.js'
import { markdownTable, type Output } from '../limits.js'
import type { Zip } from '../zip.js'
import { relationshipsOf } from './relationships.js'
import { AttachmentError, AttachmentErrorCode } from '../errors.js'

const PRESENTATION = 'ppt/presentation.xml'
const ON_VALUES = new Set(['1', 'true'])
const OFF_VALUES = new Set(['0', 'false'])

const isHiddenShape = (node: XmlNode): boolean => node.children.some(entry => entry.name.startsWith('nv') && ON_VALUES.has(child(entry, 'cNvPr')?.attributes.hidden ?? ''))

function inline (node: XmlNode): string {
    if (node.name === 'Fallback' || (node.name === 'fld' && node.attributes.type === 'slidenum')) return ''
    if (node.name === 't') return textOf(node)
    if (node.name === 'br') return '\n'

    return node.children.map(inline).join('')
}

function blocks (node: XmlNode, maxChars: number, found: string[] = []): string[] {
    for (const entry of node.children) {
        if (entry.name === 'Fallback' || isHiddenShape(entry)) continue

        if (entry.name === 'p') {
            const text = inline(entry).trim()
            if (text) found.push(text)
        } else if (entry.name === 'tbl') {
            const rows = childrenOf(entry, 'tr').map(row => childrenOf(row, 'tc').map(cell => blocks(cell, maxChars).join(' ')))
            if (!rows.length) continue

            found.push(markdownTable(rows, maxChars))
        } else {
            blocks(entry, maxChars, found)
        }
    }

    return found
}

export function readPptx (zip: Zip, output: Output, maxPages: number): { pages: number; warnings: string[] } {
    const xml = zip.read(PRESENTATION)
    if (!xml) throw new AttachmentError(AttachmentErrorCode.CORRUPT, 'The presentation has no content')

    const relationships = relationshipsOf(zip, PRESENTATION)
    const slides = descendants(parseXml(xml), 'sldId').map(slide => relationships.get(relationshipId(slide) ?? '')?.target).filter((target): target is string => Boolean(target))
    const warnings: string[] = []

    if (slides.length > maxPages) warnings.push(`Only the first ${maxPages} of ${slides.length} slides were read`)

    let found = false

    for (const [index, part] of slides.slice(0, maxPages).entries()) {
        if (output.full) break

        const slide = zip.read(part)
        if (!slide) continue

        const tree = parseXml(slide)
        const isHidden = OFF_VALUES.has(child(tree, 'sld')?.attributes.show ?? '')
        const content = blocks(tree, output.limit)
        const notesPart = [...relationshipsOf(zip, part).values()].find(entry => entry.type.endsWith('/notesSlide'))?.target
        const notesXml = notesPart ? zip.read(notesPart) : undefined
        const notes = notesXml ? blocks(parseXml(notesXml), output.limit) : []

        if (content.length || notes.length) found = true

        output.push([`## Slide ${index + 1}${isHidden ? ' (hidden)' : ''}`, ...content, ...(notes.length ? ['Notes:', ...notes] : [])].join('\n\n'))
    }

    if (!found) throw new AttachmentError(AttachmentErrorCode.NO_TEXT, 'The presentation has no text')

    return { pages: slides.length, warnings }
}
