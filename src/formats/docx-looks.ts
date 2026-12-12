import { attribute, child, descendants, type XmlNode } from '../xml.js'
import { WHITE, hexColor, type Backdrop, type Color } from '../color.js'

const OFF_VALUES = new Set(['0', 'false', 'off', 'none'])
const TINY_HALF_POINTS = 4

const HIGHLIGHTS: Record<string, string> = {
    black: '000000', blue: '0000ff', cyan: '00ffff', green: '00ff00', magenta: 'ff00ff', red: 'ff0000', yellow: 'ffff00', white: 'ffffff',
    darkBlue: '000080', darkCyan: '008080', darkGreen: '008000', darkMagenta: '800080', darkRed: '800000', darkYellow: '808000', darkGray: '808080', lightGray: 'c0c0c0',
}

export interface Look {
    vanish?: boolean
    tiny?: boolean
    color?: Color | null
    highlight?: Backdrop
    runFill?: Backdrop
    blockFill?: Backdrop
}

export interface Styles {
    looks: Map<string, Look>
    defaults: Look
    paintedTables: Set<string>
}

export function shadingOf (shading: XmlNode | undefined): Backdrop | undefined {
    if (!shading) return undefined

    const fill = attribute(shading, 'fill')
    const pattern = attribute(shading, 'val')

    if (pattern !== undefined && pattern !== 'clear' && pattern !== 'nil') return null
    if (fill !== undefined && fill !== 'auto') return hexColor(fill) ?? null

    return attribute(shading, 'themeFill') === undefined ? undefined : null
}

export function lookOf (properties: XmlNode | undefined): Look {
    const look: Look = {}
    if (!properties) return look

    const vanish = child(properties, 'vanish')
    const color = child(properties, 'color')
    const size = attribute(child(properties, 'sz'), 'val')
    const highlight = attribute(child(properties, 'highlight'), 'val')
    const fill = shadingOf(child(properties, 'shd'))

    if (vanish) look.vanish = !OFF_VALUES.has(attribute(vanish, 'val') ?? '')
    if (color) look.color = hexColor(attribute(color, 'val')) ?? null
    if (size !== undefined) look.tiny = Number(size) <= TINY_HALF_POINTS
    if (highlight !== undefined) look.highlight = highlight === 'none' ? undefined : hexColor(HIGHLIGHTS[highlight]) ?? null
    if (fill !== undefined) look[properties.name === 'pPr' ? 'blockFill' : 'runFill'] = fill

    return look
}

export function readStyles (styles: XmlNode | undefined): Styles {
    const byId = new Map<string, XmlNode>()
    const paintedTables = new Set<string>()
    const all = descendants(styles, 'style')
    let defaultParagraph: string | undefined

    for (const style of all) {
        const id = attribute(style, 'styleId') ?? ''
        byId.set(id, style)

        if (attribute(style, 'type') === 'paragraph' && ['1', 'true'].includes(attribute(style, 'default') ?? '')) defaultParagraph = id
        if (attribute(style, 'type') === 'table' && descendants(style, 'shd').some(shading => shadingOf(shading) !== undefined)) paintedTables.add(id)
    }

    const looks = new Map<string, Look>()

    for (const id of byId.keys()) {
        const chain: string[] = []
        const seen = new Set<string>()
        let current: string | undefined = id

        while (current !== undefined && byId.has(current) && !looks.has(current) && !seen.has(current)) {
            chain.push(current)
            seen.add(current)
            current = attribute(child(byId.get(current), 'basedOn'), 'val')
        }

        let inherited: Look = (current !== undefined && looks.get(current)) || {}

        for (const entry of chain.reverse()) {
            const style = byId.get(entry)!
            inherited = { ...inherited, ...lookOf(child(style, 'pPr')), ...lookOf(child(style, 'rPr')) }
            looks.set(entry, inherited)
        }

        if (paintedTables.has(attribute(child(byId.get(id), 'basedOn'), 'val') ?? '')) paintedTables.add(id)
    }

    const root = child(styles, 'styles')
    const defaults = {
        ...lookOf(child(child(child(root, 'docDefaults'), 'rPrDefault'), 'rPr')),
        ...looks.get(defaultParagraph ?? ''),
    }

    return { looks, defaults, paintedTables }
}

function hasPicture (node: XmlNode): boolean {
    if (node.name === 'anchor' && ['1', 'true'].includes(node.attributes.behindDoc ?? '')) return true
    if (node.name === 'background' && node.children.some(entry => entry.name !== '#text')) return true
    if (node.attributes.style?.replace(/\s+/g, '').includes('z-index:-')) return true

    return node.children.some(hasPicture)
}

export function pageFillOf (document: XmlNode, headers: XmlNode[]): Backdrop {
    if (hasPicture(document) || headers.some(hasPicture)) return null

    const color = attribute(descendants(document, 'background')[0], 'color')

    return color === undefined || color === 'auto' ? WHITE : hexColor(color) ?? null
}
