import { child, childrenOf, descendants, parseXml, relationshipId, textOf, type XmlNode } from '../xml.js'
import { tableRow, type Output } from '../limits.js'
import type { Zip } from '../zip.js'
import { relationshipsOf } from './relationships.js'
import { AttachmentError, AttachmentErrorCode } from '../errors.js'

const PRESENTATION = 'ppt/presentation.xml'

function inline (node: XmlNode): string {
    if (node.name === 'Fallback' || (node.name === 'fld' && node.attributes.type === 'slidenum')) return ''
    if (node.name === 't') return textOf(node)
    if (node.name === 'br') return '\n'

    return node.children.map(inline).join('')
}

function blocks (node: XmlNode, found: string[] = []): string[] {
    for (const entry of node.children) {
        if (entry.name === 'Fallback') continue

        if (entry.name === 'p') {
            const text = inline(entry).trim()
            if (text) found.push(text)
        } else if (entry.name === 'tbl') {
            const rows = childrenOf(entry, 'tr').map(row => childrenOf(row, 'tc').map(cell => blocks(cell).join(' ')))
            if (!rows.length) continue

            const lines = rows.map(tableRow)
            lines.splice(1, 0, tableRow(rows[0].map(() => '---')))
            found.push(lines.join('\n'))
        } else {
            blocks(entry, found)
        }
    }

    return found
}

export function extractPptx (zip: Zip, output: Output, maxPages: number): { pages: number; warnings: string[] } {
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

        const content = blocks(parseXml(slide))
        const notesPart = [...relationshipsOf(zip, part).values()].find(entry => entry.type.endsWith('/notesSlide'))?.target
        const notesXml = notesPart ? zip.read(notesPart) : undefined
        const notes = notesXml ? blocks(parseXml(notesXml)) : []

        if (content.length || notes.length) found = true

        output.push([`## Slide ${index + 1}`, ...content, ...(notes.length ? ['Notes:', ...notes] : [])].join('\n\n'))
    }

    if (!found) throw new AttachmentError(AttachmentErrorCode.NO_TEXT, 'The presentation has no text')

    return { pages: slides.length, warnings }
}
