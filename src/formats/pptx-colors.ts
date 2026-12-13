import { child, descendants, parseXml, type XmlNode } from '../xml.js'
import type { Zip } from '../zip.js'
import { relationshipsOf } from './relationships.js'
import { WHITE, cssColor, hexColor, type Backdrop, type Color } from '../color.js'

const FILLS = new Set(['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill'])
const PICTURES = new Set(['pic', 'graphicFrame', 'oleObj'])
const SHAPE_PROPERTIES = new Set(['spPr', 'grpSpPr'])
const SOLID_BACKGROUND_REFERENCE = '1001'
const PERCENT_UNIT = 100_000

interface Scheme {
    colorMap: Record<string, string>
    theme?: XmlNode
}

interface Inherited extends Scheme {
    background?: XmlNode
    painted: boolean
}

export interface SlideColors {
    colorOf: (holder: XmlNode | undefined) => Color | undefined
    backdrop: () => Backdrop
}

const element = (node: XmlNode | undefined): XmlNode | undefined => node?.children.find(entry => entry.name !== '#text')

function resolve (holder: XmlNode | undefined, scheme: Scheme | undefined): Color | undefined {
    const color = element(holder)
    if (!color || color.children.some(entry => entry.name !== '#text' && entry.name !== 'alpha')) return undefined

    const alpha = child(color, 'alpha')
    const opacity = alpha ? Number(alpha.attributes.val) / PERCENT_UNIT : 1
    const value = color.attributes.val ?? ''
    let found: Color | undefined

    if (color.name === 'srgbClr') found = hexColor(value)
    else if (color.name === 'sysClr') found = hexColor(color.attributes.lastClr)
    else if (color.name === 'prstClr') found = cssColor(value)
    else if (color.name === 'schemeClr' && scheme) {
        const entry = element(child(scheme.theme, scheme.colorMap[value] ?? value))
        found = hexColor(entry?.name === 'sysClr' ? entry.attributes.lastClr : entry?.attributes.val)
    }

    return found && { ...found, alpha: opacity }
}

export function fillOf (properties: XmlNode | undefined, colorOf: SlideColors['colorOf']): Backdrop | undefined {
    const fill = properties?.children.find(entry => FILLS.has(entry.name))
    if (!fill || fill.name === 'noFill') return undefined
    if (fill.name !== 'solidFill') return null

    const color = colorOf(fill)

    return color?.alpha === 1 ? color : null
}

function isPainted (node: XmlNode): boolean {
    if (PICTURES.has(node.name) || node.attributes.useBgFill !== undefined) return true
    if (SHAPE_PROPERTIES.has(node.name) && node.children.some(entry => entry.name !== 'noFill' && FILLS.has(entry.name))) return true
    if (node.name === 'fillRef' && node.attributes.idx !== '0') return true

    return node.children.some(isPainted)
}

const commonSlide = (tree: XmlNode | undefined, root: string): XmlNode | undefined => child(child(tree, root), 'cSld')

function backgroundColor (background: XmlNode | undefined, scheme: Scheme): Backdrop {
    if (!background) return WHITE

    const reference = child(background, 'bgRef')
    const holder = reference?.attributes.idx === SOLID_BACKGROUND_REFERENCE ? reference : child(child(background, 'bgPr'), 'solidFill')
    const color = resolve(holder, scheme)

    return color?.alpha === 1 ? color : null
}

export function slideColorsOf (zip: Zip): (part: string, slide: XmlNode) => SlideColors {
    const layouts = new Map<string, Inherited | null>()

    const read = (part: string | undefined): XmlNode | undefined => {
        const xml = part ? zip.read(part) : undefined
        return xml ? parseXml(xml) : undefined
    }

    const related = (part: string, kind: string): string | undefined => [...relationshipsOf(zip, part).values()].find(entry => entry.type.endsWith(`/${kind}`))?.target

    const inheritedFrom = (layoutPart: string): Inherited | null => {
        const known = layouts.get(layoutPart)
        if (known !== undefined) return known

        const layout = read(layoutPart)
        const masterPart = related(layoutPart, 'slideMaster')
        const master = read(masterPart)
        const theme = read(masterPart ? related(masterPart, 'theme') : undefined)
        const inherited: Inherited | null = layout && master
            ? {
                background: child(commonSlide(layout, 'sldLayout'), 'bg') ?? child(commonSlide(master, 'sldMaster'), 'bg'),
                colorMap: child(child(master, 'sldMaster'), 'clrMap')?.attributes ?? {},
                theme: theme ? descendants(theme, 'clrScheme')[0] : undefined,
                painted: isPainted(layout) || isPainted(master) || descendants(layout, 'overrideClrMapping').length > 0,
            }
            : null

        layouts.set(layoutPart, inherited)

        return inherited
    }

    return (part, slide) => {
        let inherited: Inherited | null | undefined
        let overrides: boolean | undefined
        let backdrop: Backdrop | undefined

        const load = (): Inherited | null => {
            if (inherited !== undefined) return inherited

            const layoutPart = related(part, 'slideLayout')
            return inherited = layoutPart ? inheritedFrom(layoutPart) : null
        }

        const scheme = (): Scheme | undefined => {
            overrides ??= descendants(slide, 'overrideClrMapping').length > 0
            return overrides ? undefined : load() ?? undefined
        }

        const background = (): Backdrop => {
            const found = load()
            const colors = scheme()
            if (!found || !colors || found.painted || isPainted(slide)) return null

            return backgroundColor(child(commonSlide(slide, 'sld'), 'bg') ?? found.background, colors)
        }

        const resolved = new WeakMap<XmlNode, Color | undefined>()
        const colorOf = (holder: XmlNode | undefined): Color | undefined => {
            if (!holder) return undefined
            if (!resolved.has(holder)) resolved.set(holder, resolve(holder, element(holder)?.name === 'schemeClr' ? scheme() : undefined))

            return resolved.get(holder)
        }

        return {
            colorOf,
            backdrop: () => backdrop === undefined ? backdrop = background() : backdrop,
        }
    }
}
