const enum TokenType {
    LITERAL,
    DIGITS,
    PERCENT,
}

interface Token {
    type: TokenType
    text: string
}

interface Section {
    tokens: Token[]
    isCurrency: boolean
    percents: number
}

export const BUILT_IN_FORMATS: Record<number, string> = {
    9: '0%',
    10: '0.00%',
}

export const MAX_CODE_CHARS = 255
const MAX_SECTIONS = 4
const MAX_DIGITS = 20
const PIECE = /"([^"]*)"|\\(.)|[_*].|\[([^\]]*)\]|([0#?.,]+)|(;)|(%)|([\s\S])/gu
const CURRENCY = /\p{Sc}|\b(USD|EUR|GBP|JPY|CNY|CHF|CAD|AUD|BRL|MXN|PEN|COP|CLP|ARS)\b|S\/|R\$/u
const COLOR = /^(black|blue|cyan|green|magenta|red|white|yellow|color ?\d+)$/i
const PLAIN_LITERAL = /^[\p{Sc} ()+\-:]$/u
const NUMBER = /^(?=.*[0#?])[0#?,]*(\.[0#?]*)?$/

function sectionsOf (code: string): Section[] | undefined {
    const create = (): Section => ({ tokens: [], isCurrency: false, percents: 0 })
    const sections = [create()]

    for (const [, quoted, escaped, bracket, digits, separator, percent, other] of code.matchAll(PIECE)) {
        const section = sections[sections.length - 1]
        const literal = (text: string) => {
            section.tokens.push({ type: TokenType.LITERAL, text })
            if (CURRENCY.test(text)) section.isCurrency = true
        }

        if (separator) sections.push(create())
        else if (digits) section.tokens.push({ type: TokenType.DIGITS, text: digits })
        else if (percent) {
            section.tokens.push({ type: TokenType.PERCENT, text: percent })
            section.percents++
        } else if (quoted !== undefined || escaped !== undefined) literal(quoted ?? escaped)
        else if (bracket !== undefined) {
            if (bracket.startsWith('$')) {
                const symbol = bracket.slice(1).split('-')[0]
                if (symbol) {
                    literal(symbol)
                    section.isCurrency = true
                }
            } else if (!COLOR.test(bracket)) return undefined
        } else if (other !== undefined) {
            if (PLAIN_LITERAL.test(other)) literal(other)
            else if (other !== '@' || sections.length < MAX_SECTIONS) return undefined
        }
    }

    return sections
}

const formatters = new Map<string, Intl.NumberFormat>()

function formatDigits (value: number, pattern: string): string | undefined {
    if (!NUMBER.test(pattern) || pattern.endsWith(',') || pattern.includes(',.')) return undefined

    const [integer, decimals = ''] = pattern.split('.')
    const maximum = Math.min(decimals.length, MAX_DIGITS)
    const options = {
        useGrouping: integer.includes(','),
        minimumIntegerDigits: Math.min(Math.max(integer.split('0').length - 1, 1), MAX_DIGITS),
        minimumFractionDigits: Math.min(decimals.split('0').length - 1, maximum),
        maximumFractionDigits: maximum,
    }
    const key = Object.values(options).join()
    let formatter = formatters.get(key)

    if (!formatter) {
        formatter = new Intl.NumberFormat('en-US', options)
        formatters.set(key, formatter)
    }

    return formatter.format(value)
}

const hasDigits = (section: Section): boolean => section.tokens.some(token => token.type === TokenType.DIGITS && /[0#]/.test(token.text))

export type NumberFormatter = (value: number) => string | undefined

export function compileFormat (code: string): NumberFormatter | undefined {
    if (code.length > MAX_CODE_CHARS) return undefined

    const sections = sectionsOf(code)
    return sections && (value => applyFormat(value, sections))
}

function applyFormat (value: number, sections: Section[]): string | undefined {
    let section = value < 0 && sections.length > 1 ? sections[1] : value === 0 && sections.length > 2 ? sections[2] : sections[0]
    if (value === 0 && !hasDigits(section)) section = sections[0]

    const isMarked = section.isCurrency || section.percents > 0 || section.tokens.some(token => token.type === TokenType.LITERAL && token.text.includes('%'))
    if (!isMarked || section.tokens.filter(token => token.type === TokenType.DIGITS).length !== 1) return undefined

    let text = ''

    for (const token of section.tokens) {
        if (token.type !== TokenType.DIGITS) {
            text += token.text
            continue
        }

        const number = formatDigits(Number((Math.abs(value) * 100 ** section.percents).toPrecision(15)), token.text)
        if (number === undefined) return undefined
        text += number
    }

    const isSigned = section !== sections[0] && section.tokens.some(token => token.type === TokenType.LITERAL && /[-(]/.test(token.text))

    return `${value < 0 && !isSigned ? '-' : ''}${text.trim()}`
}
