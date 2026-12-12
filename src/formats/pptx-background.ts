import { child, descendants, parseXml, type XmlNode } from '../xml.js'
import type { Zip } from '../zip.js'
import { relationshipsOf } from './relationships.js'

const FILLS = ['solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill']
const PICTURES = new Set(['pic', 'graphicFrame', 'oleObj'])
const SHAPE_PROPERTIES = new Set(['spPr', 'grpSpPr'])
const SOLID_BACKGROUND_REFERENCE = '1001'

interface Inherited {
    background?: XmlNode
    colorMap: Record<string, string>
    scheme?: XmlNode
    painted: boolean
}

export function isWhiteFill (fill: XmlNode | undefined): boolean {
    const color = fill?.children.find(entry => entry.name !== '#text')
    if (!color || color.children.length) return false

    return (color.name === 'srgbClr' && color.attributes.val?.toLowerCase() === 'ffffff') || (color.name === 'prstClr' && color.attributes.val === 'white')
}

function isPainted (node: XmlNode): boolean {
    if (PICTURES.has(node.name) || node.attributes.useBgFill !== undefined) return true
    if (SHAPE_PROPERTIES.has(node.name) && node.children.some(entry => FILLS.includes(entry.name))) return true
    if (node.name === 'fillRef' && node.attributes.idx !== '0') return true

    return node.children.some(isPainted)
}

const commonSlide = (tree: XmlNode | undefined, root: string): XmlNode | undefined => child(child(tree, root), 'cSld')

function isWhiteBackground (background: XmlNode, { colorMap, scheme }: Inherited): boolean {
    const reference = child(background, 'bgRef')
    const holder = reference?.attributes.idx === SOLID_BACKGROUND_REFERENCE ? reference : child(child(background, 'bgPr'), 'solidFill')
    let color = holder?.children.find(entry => entry.name !== '#text')
    if (!color || color.children.length) return false

    if (color.name === 'schemeClr') {
        const name = color.attributes.val ?? ''
        color = child(scheme, colorMap[name] ?? name)?.children.find(entry => entry.name !== '#text')
    }

    const value = color?.name === 'sysClr' ? color.attributes.lastClr : color?.name === 'srgbClr' ? color.attributes.val : undefined

    return value?.toLowerCase() === 'ffffff'
}

export function whiteBackgroundOf (zip: Zip): (part: string, slide: XmlNode) => boolean {
    const layouts = new Map<string, Inherited>()

    const read = (part: string | undefined): XmlNode | undefined => {
        const xml = part ? zip.read(part) : undefined
        return xml ? parseXml(xml) : undefined
    }

    const related = (part: string, kind: string): string | undefined => [...relationshipsOf(zip, part).values()].find(entry => entry.type.endsWith(`/${kind}`))?.target

    const inheritedFrom = (layoutPart: string): Inherited => {
        const known = layouts.get(layoutPart)
        if (known) return known

        const layout = read(layoutPart)
        const masterPart = related(layoutPart, 'slideMaster')
        const master = read(masterPart)
        const theme = read(masterPart ? related(masterPart, 'theme') : undefined)
        const inherited: Inherited = {
            background: child(commonSlide(layout, 'sldLayout'), 'bg') ?? child(commonSlide(master, 'sldMaster'), 'bg'),
            colorMap: child(child(master, 'sldMaster'), 'clrMap')?.attributes ?? {},
            scheme: theme ? descendants(theme, 'clrScheme')[0] : undefined,
            painted: !layout || !master || isPainted(layout) || isPainted(master) || descendants(layout, 'overrideClrMapping').length > 0,
        }

        layouts.set(layoutPart, inherited)

        return inherited
    }

    return (part, slide) => {
        const layoutPart = related(part, 'slideLayout')
        if (!layoutPart || isPainted(slide) || descendants(slide, 'overrideClrMapping').length) return false

        const inherited = inheritedFrom(layoutPart)
        const background = child(commonSlide(slide, 'sld'), 'bg') ?? inherited.background

        return !inherited.painted && background !== undefined && isWhiteBackground(background, inherited)
    }
}
