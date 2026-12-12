import { child, childrenOf, descendants, parseXml, relationshipId, textOf, type XmlNode } from '../xml.js'
import { markdownTable, type Output } from '../limits.js'
import type { Zip } from '../zip.js'
import { relationshipsOf } from './relationships.js'
import { AttachmentError, AttachmentErrorCode } from '../errors.js'
import { fillOf, slideColorsOf, type SlideColors } from './pptx-colors.js'
import { isInvisibleOn, type Backdrop } from '../color.js'

const PRESENTATION = 'ppt/presentation.xml'
const ON_VALUES = new Set(['1', 'true'])
const OFF_VALUES = new Set(['0', 'false'])
const TINY_SIZE = 200

interface Surroundings {
    output: Output
    level: number
    listStyle?: XmlNode
    fill?: Backdrop
    colors?: SlideColors
}

const isHiddenShape = (node: XmlNode): boolean => node.children.some(entry => entry.name.startsWith('nv') && ON_VALUES.has(child(entry, 'cNvPr')?.attributes.hidden ?? ''))

function isUnseen (run: XmlNode, around: Surroundings): boolean {
    const own = child(run, 'rPr')
    const layers = [own, child(child(around.listStyle, `lvl${around.level + 1}pPr`), 'defRPr')]
    const size = layers.map(layer => layer?.attributes.sz).find(value => value !== undefined)

    if (size !== undefined && Number(size) <= TINY_SIZE) return true
    if (!around.colors) return false

    const color = around.colors.colorOf(layers.map(layer => child(layer, 'solidFill')).find(value => value !== undefined))
    if (!color) return false

    const highlight = child(own, 'highlight')
    const behind = highlight ? around.colors.colorOf(highlight) ?? null : around.fill

    return isInvisibleOn(color, behind === undefined ? around.colors.backdrop() : behind)
}

function shapeFill (shape: XmlNode, colors: SlideColors): Backdrop | undefined {
    const fill = fillOf(child(shape, 'spPr'), colors.colorOf)
    if (fill !== undefined) return fill

    const reference = child(child(shape, 'style'), 'fillRef')

    return reference && reference.attributes.idx !== '0' ? null : undefined
}

function inline (node: XmlNode, around: Surroundings): string {
    if (node.name === 'Fallback' || (node.name === 'fld' && node.attributes.type === 'slidenum')) return ''
    if (node.name === 't') return textOf(node)
    if (node.name === 'br') return '\n'

    const text = node.children.map(entry => inline(entry, around)).join('')

    if ((node.name === 'r' || node.name === 'fld') && text.trim() && isUnseen(node, around)) {
        around.output.hidden = true
        return ''
    }

    return text
}

function blocks (node: XmlNode, around: Surroundings, found: string[] = []): string[] {
    for (const entry of node.children) {
        if (entry.name === 'Fallback') continue

        if (isHiddenShape(entry)) {
            if (descendants(entry, 't').some(part => textOf(part).trim())) around.output.hidden = true
        } else if (entry.name === 'p') {
            const level = Number(child(entry, 'pPr')?.attributes.lvl ?? 0)
            const text = inline(entry, { ...around, level }).trim()
            if (text) found.push(text)
        } else if (entry.name === 'tbl') {
            const rows = childrenOf(entry, 'tr').map(row => childrenOf(row, 'tc').map(cell => {
                const fill = around.colors && fillOf(child(cell, 'tcPr'), around.colors.colorOf)
                return blocks(cell, { ...around, fill: fill === undefined ? null : fill }).join(' ')
            }))
            if (rows.length) found.push(markdownTable(rows, around.output.limit))
        } else if (entry.name === 'sp') {
            blocks(entry, { ...around, listStyle: child(child(entry, 'txBody'), 'lstStyle'), fill: around.colors && shapeFill(entry, around.colors) }, found)
        } else {
            blocks(entry, around, found)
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
    const colorsOf = slideColorsOf(zip)

    for (const [index, part] of slides.slice(0, maxPages).entries()) {
        if (output.full) break

        const slide = zip.read(part)
        if (!slide) continue

        const tree = parseXml(slide)
        const isHidden = OFF_VALUES.has(child(tree, 'sld')?.attributes.show ?? '')
        const around: Surroundings = { output, level: 0, colors: colorsOf(part, tree) }
        const content = blocks(tree, around)
        const notesPart = [...relationshipsOf(zip, part).values()].find(entry => entry.type.endsWith('/notesSlide'))?.target
        const notesXml = notesPart ? zip.read(notesPart) : undefined
        const notes = notesXml ? blocks(parseXml(notesXml), { output, level: 0 }) : []

        if (content.length || notes.length) found = true

        output.push([`## Slide ${index + 1}${isHidden ? ' (hidden)' : ''}`, ...content, ...(notes.length ? ['Notes:', ...notes] : [])].join('\n\n'))
    }

    if (!found) throw new AttachmentError(AttachmentErrorCode.NO_TEXT, 'The presentation has no text')

    return { pages: slides.length, warnings }
}
