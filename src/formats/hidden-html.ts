import { decodeEntities } from '../entities.js'
import { stripBlocks } from './strip-blocks.js'

const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g
const ATTRIBUTE = /([^\s=\/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'param'])
const SELF_ENDING = new Set(['p', 'li', 'tr', 'td', 'th', 'dt', 'dd', 'option'])
const LENGTH = /^(\d+(?:\.\d*)?|\.\d+)(px|pt|em|rem|%)?$/
const MAX_VALUE_CHARS = 32
const TINY_LIMITS: Record<string, number> = { '': 0, px: 2, pt: 2, em: 0.1, rem: 0.1, '%': 10 }
const WHITE = new Set(['white', '#fff', '#ffffff', 'rgb(255,255,255)', 'rgba(255,255,255,1)'])
const NO_BACKGROUND = new Set([...WHITE, '', 'none', 'transparent', 'inherit', 'initial', 'unset'])

interface Look {
    removed: boolean
    tiny: boolean
    white: boolean
    painted: boolean
}

interface Frame extends Look {
    name: string
    silent: boolean
}

interface Declared {
    hidden: boolean
    tiny?: boolean
    white?: boolean
    painted: boolean
}

const compact = (value: string): string => value.replace(/\s+/g, '').toLowerCase()

function isTiny (value: string): boolean | undefined {
    if (value.length > MAX_VALUE_CHARS) return undefined

    const [, amount, unit = ''] = value.match(LENGTH) ?? []
    return amount === undefined ? undefined : Number(amount) <= TINY_LIMITS[unit]
}

function readStyle (style: string, declared: Declared): void {
    const declarations = stripBlocks(decodeEntities(style), '/*', '*/', '*/', false).split(';')

    for (const declaration of declarations) {
        const colon = declaration.indexOf(':')
        if (colon === -1) continue

        const property = declaration.slice(0, colon).trim().toLowerCase()
        const value = compact(declaration.slice(colon + 1).split('!')[0])

        if (property === 'display' && value === 'none') declared.hidden = true
        else if (property === 'visibility' && value === 'hidden') declared.hidden = true
        else if (property === 'opacity' && value !== '' && Number(value.replace('%', '')) === 0) declared.hidden = true
        else if (property === 'font-size') declared.tiny = isTiny(value) ?? declared.tiny
        else if (property === 'color' && value !== 'inherit') declared.white = WHITE.has(value)
        else if (property.startsWith('background') && !NO_BACKGROUND.has(value)) declared.painted = true
    }
}

function declaredBy (attributes: string): Declared {
    const declared: Declared = { hidden: false, painted: false }

    for (const [, name, double, single, bare] of attributes.matchAll(ATTRIBUTE)) {
        const key = name.toLowerCase()
        const value = double ?? single ?? bare ?? ''

        if (key === 'hidden') declared.hidden = true
        else if (key === 'style') readStyle(value, declared)
        else if (key === 'bgcolor' && !NO_BACKGROUND.has(compact(value))) declared.painted = true
        else if (key === 'background') declared.painted = true
    }

    return declared
}

export function removeHidden (html: string, hasStylesheet: boolean): { html: string; hidden: boolean } {
    const root: Frame = { name: '', silent: false, removed: false, tiny: false, white: false, painted: hasStylesheet }
    const open: Frame[] = [root]
    const counts = new Map<string, number>()
    const parts: string[] = []
    let hidden = false
    let cursor = 0

    const current = (): Frame => open[open.length - 1]
    const isUnseen = (look: Look): boolean => look.removed || look.tiny || (look.white && !look.painted)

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

        const parent = current()
        const declared = declaredBy(attributes)

        if (VOID_TAGS.has(name) || attributes.endsWith('/')) {
            if (!parent.removed && !declared.hidden) parts.push(tag)
            continue
        }

        const look: Look = {
            removed: parent.removed || declared.hidden,
            tiny: declared.tiny ?? parent.tiny,
            white: declared.white ?? parent.white,
            painted: parent.painted || declared.painted,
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
