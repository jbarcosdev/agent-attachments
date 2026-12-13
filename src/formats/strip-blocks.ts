const NESTABLE = new Set(['svg', 'object', 'template'])
const SELF_CLOSABLE = new Set(['svg', 'object', 'canvas', 'head'])
const QUOTES = new Set(['"', "'"])
const SPACE = /\s/

interface Tag {
    end: number
    stop: number
    values: [number, number][]
}

function asciiLower (text: string): string {
    return text.replace(/[A-Z]/g, char => String.fromCharCode(char.charCodeAt(0) + 32))
}

function tagReader (html: string): (start: number) => Tag {
    const unclosed = new Set<string>()

    return start => {
        const values: [number, number][] = []
        let position = start + 1

        while (position < html.length) {
            const char = html[position]

            if (char === '>') return { end: position, stop: position, values }
            if (char === '<') break
            position++
            if (char !== '=') continue

            while (SPACE.test(html.charAt(position))) position++

            const quote = html.charAt(position)
            if (!QUOTES.has(quote) || unclosed.has(quote)) continue

            const closing = html.indexOf(quote, position + 1)

            if (closing === -1) unclosed.add(quote)
            else {
                values.push([position + 1, closing])
                position = closing + 1
            }
        }

        return { end: -1, stop: position, values }
    }
}

export function escapeQuotedBrackets (html: string): string {
    const readTag = tagReader(html)
    const opening = /<[a-zA-Z\/]/g
    let result = ''
    let cursor = 0

    for (let match = opening.exec(html); match; match = opening.exec(html)) {
        const { end, stop, values } = readTag(match.index)
        opening.lastIndex = stop

        if (end === -1) continue

        for (const [from, to] of values) {
            result += html.slice(cursor, from) + html.slice(from, to).replace(/</g, '&lt;').replace(/>/g, '&gt;')
            cursor = to
        }
    }

    return result + html.slice(cursor)
}

export function stripBlocks (text: string, open: string, close: string): string {
    let result = ''
    let cursor = 0

    while (cursor < text.length) {
        const start = text.indexOf(open, cursor)
        if (start === -1) break

        result += text.slice(cursor, start)

        const closing = text.indexOf(close, start + open.length)
        cursor = closing === -1 ? text.length : closing + close.length
    }

    return result + text.slice(cursor)
}

export function stripElement (html: string, name: string): string {
    const lower = asciiLower(html)
    const readTag = tagReader(html)
    const open = `<${name}`
    const close = `</${name}`

    const nextOpening = (from: number): number => {
        let found = lower.indexOf(open, from)
        while (found !== -1 && /[a-z0-9]/.test(lower.charAt(found + open.length))) found = lower.indexOf(open, found + 1)

        return found
    }

    const isSelfClosed = (end: number): boolean => SELF_CLOSABLE.has(name) && end !== -1 && html[end - 1] === '/'

    const endOfElement = (from: number): number => {
        let position = from
        let depth = 1
        let closing = lower.indexOf(close, position)
        let opening = NESTABLE.has(name) ? nextOpening(position) : -1

        while (closing !== -1) {
            if (opening !== -1 && opening < closing) {
                if (!isSelfClosed(readTag(opening).end)) depth++
                position = opening + open.length
                opening = nextOpening(position)
                continue
            }

            position = closing + close.length
            if (!--depth) {
                const stop = lower.indexOf('>', position)
                return stop === -1 ? html.length : stop + 1
            }
            closing = lower.indexOf(close, position)
        }

        return html.length
    }

    let result = ''
    let cursor = 0

    for (let start = nextOpening(0); start !== -1; start = nextOpening(cursor)) {
        const { end } = readTag(start)

        result += html.slice(cursor, start)
        cursor = isSelfClosed(end) ? end + 1 : endOfElement(start + open.length)
    }

    return result + html.slice(cursor)
}
