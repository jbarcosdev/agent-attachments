import { decodeEntities } from '../entities.js'
import { escapeQuotedBrackets, stripBlocks, stripElement } from './strip-blocks.js'
import { removeHidden } from './hidden-html.js'

const LINK_PROTOCOLS = new Set(['http:', 'https:'])
const REMOVED_ELEMENTS = ['script', 'style', 'noscript', 'svg', 'head', 'template', 'iframe', 'object', 'canvas']

const STYLESHEET = /<style\b|\brel\s*=\s*["']?stylesheet/i

const LINE = '\u0001'
const PARAGRAPH = '\u0002'
const BREAK = '\u0003'

const PARAGRAPH_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'ul', 'ol', 'table', 'hr'])
const LINE_TAGS = new Set(['div', 'section', 'article', 'aside', 'header', 'footer', 'nav', 'main', 'figure', 'figcaption', 'form', 'fieldset', 'dl', 'dt', 'dd', 'details', 'summary', 'address', 'tr', 'tbody', 'thead', 'tfoot', 'caption'])

function absolute (href: string, baseUrl?: string): string | undefined {
    const value = decodeEntities(href.trim())
    if (!value || value.startsWith('#')) return undefined

    try {
        const url = new URL(value, baseUrl)

        return LINK_PROTOCOLS.has(url.protocol) ? url.href : undefined
    } catch {
        return undefined
    }
}

export function htmlToText (html: string, baseUrl?: string, maxChars = Infinity): { text: string; hidden: boolean } {
    let text = stripBlocks(html, '<!--', '-->')
    for (const tag of REMOVED_ELEMENTS) text = stripElement(text, tag)
    text = escapeQuotedBrackets(text)
    const end = text.lastIndexOf('>') + 1
    const tail = text.slice(end).replace(/<[a-zA-Z\/!?][\s\S]*$/, '')
    text = `${text.slice(0, end).replace(/<[!?][^>]*>/g, '')}${tail}`.replace(/[\u0001-\u0003]/g, '').replace(/\s+/g, ' ')

    const links: Array<string | undefined> = []
    let cells = 0
    let linkChars = maxChars
    const visible = removeHidden(text, STYLESHEET.test(html))

    text = visible.html.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g, (match, slash: string, rawName: string, attributes: string) => {
        const name = rawName.toLowerCase()

        if (name === 'a') {
            if (slash) {
                const href = links.pop()
                if (!href || href.length > linkChars) return ''
                linkChars -= href.length
                return ` (${href})`
            }
            const href = attributes.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i)
            links.push(href ? absolute(href[1] ?? href[2] ?? href[3], baseUrl) : undefined)
            return ''
        }

        if (name === 'br') return BREAK
        if (name === 'tr') cells = 0
        if (name === 'td' || name === 'th') return !slash && cells++ ? ' | ' : ''
        if (name === 'li') return slash ? LINE : `${LINE}- `
        if (/^h[1-6]$/.test(name)) return slash ? PARAGRAPH : `${PARAGRAPH}${'#'.repeat(Number(name[1]))} `
        if (PARAGRAPH_TAGS.has(name)) return PARAGRAPH
        if (LINE_TAGS.has(name)) return LINE
        return ''
    })

    const converted = decodeEntities(text.replace(/[\u0001-\u0003 ]+/g, run => {
        if (run.includes(PARAGRAPH)) return '\n\n'
        const lines = Math.max(run.split(BREAK).length - 1, run.includes(LINE) ? 1 : 0)
        return lines ? '\n'.repeat(Math.min(lines, 2)) : ' '
    }))
        .replace(/ {2,}/g, ' ')
        .trim()

    return { text: converted, hidden: visible.hidden }
}
