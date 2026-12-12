import { decodeEntities } from '../entities.js'
import { stripBlocks } from './strip-blocks.js'

const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g
const ATTRIBUTE = /([^\s=\/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'param'])
const SELF_ENDING = new Set(['p', 'li', 'tr', 'td', 'th', 'dt', 'dd', 'option'])

function hidesContent (style: string): boolean {
    const declarations = stripBlocks(decodeEntities(style), '/*', '*/', '*/', false).split(';')

    return declarations.some(declaration => {
        const colon = declaration.indexOf(':')
        if (colon === -1) return false

        const property = declaration.slice(0, colon).trim().toLowerCase()
        const value = declaration.slice(colon + 1).split('!')[0].trim().toLowerCase()

        return (property === 'display' && value === 'none') || (property === 'visibility' && value === 'hidden')
    })
}

function isHidden (attributes: string): boolean {
    for (const [, name, double, single, bare] of attributes.matchAll(ATTRIBUTE)) {
        const key = name.toLowerCase()
        if (key === 'hidden') return true
        if (key === 'style' && hidesContent(double ?? single ?? bare ?? '')) return true
    }

    return false
}

export function removeHidden (html: string): string {
    const open: string[] = []
    const counts = new Map<string, number>()
    let hiddenAt: number | undefined
    let visibleFrom = 0
    let result = ''

    const pop = (): void => {
        const name = open.pop()!
        counts.set(name, counts.get(name)! - 1)
    }

    const reveal = (from: number): void => {
        if (hiddenAt === undefined || open.length >= hiddenAt) return
        hiddenAt = undefined
        visibleFrom = from
    }

    for (const match of html.matchAll(TAG)) {
        const [tag, slash, rawName, attributes] = match
        const name = rawName.toLowerCase()

        if (slash) {
            if (!counts.get(name)) continue

            let closed = ''
            while (closed !== name) {
                closed = open[open.length - 1]
                pop()
            }

            reveal(match.index + tag.length)
            continue
        }

        if (SELF_ENDING.has(name) && open[open.length - 1] === name) {
            pop()
            reveal(match.index)
        }

        if (VOID_TAGS.has(name) || attributes.endsWith('/')) continue

        open.push(name)
        counts.set(name, (counts.get(name) ?? 0) + 1)

        if (hiddenAt === undefined && isHidden(attributes)) {
            result += `${html.slice(visibleFrom, match.index)} `
            hiddenAt = open.length
        }
    }

    return hiddenAt === undefined ? result + html.slice(visibleFrom) : result
}
