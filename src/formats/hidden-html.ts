import { decodeEntities } from '../entities.js'
import { stripBlocks } from './strip-blocks.js'
import { WHITE, cssColor, isInvisibleOn, over, type Backdrop, type Color } from '../color.js'

const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g
const ATTRIBUTE = /([^\s=\/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'param'])
const SELF_ENDING = new Set(['p', 'li', 'tr', 'td', 'th', 'dt', 'dd', 'option'])
const LENGTH = /^(\d+(?:\.\d*)?|\.\d+)(px|pt|em|rem|%)?$/
const MAX_VALUE_CHARS = 32
const TINY_LIMITS: Record<string, number> = { '': 0, px: 2, pt: 2, em: 0.1, rem: 0.1, '%': 10 }
const PARAGRAPH_CLOSERS = new Set(['address', 'article', 'aside', 'blockquote', 'details', 'div', 'dl', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'main', 'menu', 'nav', 'ol', 'pre', 'section', 'summary', 'table', 'ul'])
const UNSET = new Set(['', 'none', 'inherit', 'initial', 'unset'])
const DETACHED = new Set(['absolute', 'fixed'])

interface Look {
    removed: boolean
    tiny: boolean
    color?: Color
    backdrop: Backdrop
}

interface Frame extends Look {
    name: string
    silent: boolean
}

interface Declared {
    hidden: boolean
    tiny?: boolean
    color?: Color | null
    background?: Backdrop
    hasImage: boolean
    isDetached: boolean
}

const compact = (value: string): string => value.replace(/\s+/g, '').toLowerCase()

function isTiny (value: string): boolean | undefined {
    if (value.length > MAX_VALUE_CHARS) return undefined

    const [, amount, unit = ''] = value.match(LENGTH) ?? []
    return amount === undefined ? undefined : Number(amount) <= TINY_LIMITS[unit]
}

function readBackground (value: string, declared: Declared): void {
    if (UNSET.has(value)) return

    const color = cssColor(value)
    if (!color) declared.background = null
    else if (color.alpha > 0) declared.background = color
}

function readStyle (style: string, declared: Declared): void {
    const declarations = stripBlocks(decodeEntities(style), '/*', '*/').split(';')

    for (const declaration of declarations) {
        const colon = declaration.indexOf(':')
        if (colon === -1) continue

        const property = declaration.slice(0, colon).trim().toLowerCase()
        const written = declaration.slice(colon + 1).split('!')[0].trim().toLowerCase()
        const value = compact(written)

        if (property === 'display' && value === 'none') declared.hidden = true
        else if (property === 'visibility' && value === 'hidden') declared.hidden = true
        else if (property === 'opacity' && value !== '' && Number(value.replace('%', '')) === 0) declared.hidden = true
        else if (property === 'font-size') declared.tiny = isTiny(value) ?? declared.tiny
        else if (property === 'color' && !UNSET.has(value)) declared.color = cssColor(written) ?? null
        else if (property === 'background' || property === 'background-color') readBackground(written, declared)
        else if (property === 'background-image' && !UNSET.has(value)) declared.hasImage = true
        else if (property.endsWith('background-clip') && value === 'text') declared.hasImage = true
        else if (property === 'position' && DETACHED.has(value)) declared.isDetached = true
    }
}

function declaredBy (name: string, attributes: string): Declared {
    const declared: Declared = { hidden: false, hasImage: false, isDetached: false }
    let style = ''

    for (const [, rawKey, double, single, bare] of attributes.matchAll(ATTRIBUTE)) {
        const key = rawKey.toLowerCase()
        const value = double ?? single ?? bare ?? ''

        if (key === 'hidden') declared.hidden = true
        else if (key === 'style') style = value
        else if (key === 'bgcolor') readBackground(value.trim().toLowerCase(), declared)
        else if (key === 'background') declared.hasImage = true
        else if (key === 'color' && name === 'font') declared.color = cssColor(value) ?? null
    }

    readStyle(style, declared)

    return declared
}

function backdropOf (declared: Declared, parent: Backdrop, hasStylesheet: boolean): Backdrop {
    if (hasStylesheet || declared.hasImage) return null

    const own = declared.background
    if (own === undefined) return declared.isDetached ? null : parent
    if (own === null || own.alpha === 1) return own

    return parent && over(own, parent)
}

export function removeHidden (html: string, hasStylesheet: boolean): { html: string; hidden: boolean } {
    const root: Frame = { name: '', silent: false, removed: false, tiny: false, backdrop: hasStylesheet ? null : WHITE }
    const open: Frame[] = [root]
    const counts = new Map<string, number>()
    const parts: string[] = []
    let hidden = false
    let cursor = 0

    const current = (): Frame => open[open.length - 1]
    const isUnseen = (look: Look): boolean => look.removed || look.tiny || (look.color !== undefined && isInvisibleOn(look.color, look.backdrop))

    const text = (end: number): void => {
        const segment = html.slice(cursor, end)

        if (!isUnseen(current())) parts.push(segment)
        else if (!hidden && decodeEntities(segment).trim()) hidden = true
    }

    const pop = (): Frame => {
        const frame = open.pop()!
        counts.set(frame.name, counts.get(frame.name)! - 1)
        if (frame.removed && !current().removed) parts.push(' ')

        return frame
    }

    for (const match of html.matchAll(TAG)) {
        const [tag, slash, rawName, attributes] = match
        const name = rawName.toLowerCase()

        text(match.index)
        cursor = match.index + tag.length

        if (slash) {
            if (!counts.get(name)) {
                if (!current().removed) parts.push(tag)
                continue
            }

            let frame = pop()
            while (frame.name !== name) frame = pop()

            if (!frame.silent) parts.push(tag)
            continue
        }

        if (SELF_ENDING.has(name) && current().name === name) pop()
        if (PARAGRAPH_CLOSERS.has(name) && counts.get('p')) while (pop().name !== 'p');

        const parent = current()
        const declared = declaredBy(name, attributes)

        if (VOID_TAGS.has(name) || attributes.endsWith('/')) {
            if (!parent.removed && !declared.hidden) parts.push(tag)
            continue
        }

        const look: Look = {
            removed: parent.removed || declared.hidden,
            tiny: declared.tiny ?? parent.tiny,
            color: declared.color === undefined ? parent.color : declared.color ?? undefined,
            backdrop: backdropOf(declared, parent.backdrop, hasStylesheet),
        }
        const silent = look.removed || (name === 'a' && isUnseen(look))

        open.push({ name, silent, ...look })
        counts.set(name, (counts.get(name) ?? 0) + 1)

        if (!silent) parts.push(tag)
        else if (!parent.removed) parts.push(' ')
    }

    text(html.length)

    return { html: parts.join(''), hidden }
}
