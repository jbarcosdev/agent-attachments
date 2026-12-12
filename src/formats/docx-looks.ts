import { attribute, child, descendants, type XmlNode } from '../xml.js'

const OFF_VALUES = new Set(['0', 'false', 'off', 'none'])
const PLAIN_FILLS = new Set(['auto', 'ffffff'])
const PLAIN_THEME_FILLS = new Set(['background1', 'light1'])
const PLAIN_PATTERNS = new Set(['clear', 'nil'])
const PLAIN_HIGHLIGHTS = new Set(['none', 'white'])
const TINY_HALF_POINTS = 4

export interface Look {
    vanish?: boolean
    white?: boolean
    tiny?: boolean
    painted?: boolean
}

export interface Styles {
    looks: Map<string, Look>
    defaults: Look
    paintedTables: Set<string>
}

export function isPaintedShading (shading: XmlNode | undefined): boolean {
    if (!shading) return false

    const fill = attribute(shading, 'fill')?.toLowerCase()
    const theme = attribute(shading, 'themeFill')
    const pattern = attribute(shading, 'val')

    return (fill !== undefined && !PLAIN_FILLS.has(fill)) || (theme !== undefined && !PLAIN_THEME_FILLS.has(theme)) || (pattern !== undefined && !PLAIN_PATTERNS.has(pattern))
}

export function lookOf (properties: XmlNode | undefined): Look {
    const look: Look = {}
    if (!properties) return look

    const vanish = child(properties, 'vanish')
    const color = attribute(child(properties, 'color'), 'val')
    const size = attribute(child(properties, 'sz'), 'val')
    const highlight = attribute(child(properties, 'highlight'), 'val')

    if (vanish) look.vanish = !OFF_VALUES.has(attribute(vanish, 'val') ?? '')
    if (color !== undefined) look.white = color.toLowerCase() === 'ffffff'
    if (size !== undefined) look.tiny = Number(size) <= TINY_HALF_POINTS
    if (isPaintedShading(child(properties, 'shd')) || (highlight !== undefined && !PLAIN_HIGHLIGHTS.has(highlight))) look.painted = true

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
        if (attribute(style, 'type') === 'table' && descendants(style, 'shd').some(isPaintedShading)) paintedTables.add(id)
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

export function hasBackdrop (node: XmlNode): boolean {
    if (node.name === 'anchor' && ['1', 'true'].includes(node.attributes.behindDoc ?? '')) return true
    if (node.name === 'background') {
        const color = attribute(node, 'color')?.toLowerCase()
        if ((color !== undefined && !PLAIN_FILLS.has(color)) || node.children.length) return true
    }
    if (node.attributes.style?.replace(/\s+/g, '').includes('z-index:-')) return true

    return node.children.some(hasBackdrop)
}
