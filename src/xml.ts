import { decodeEntities } from './entities.js'
import { AttachmentError, AttachmentErrorCode } from './errors.js'

export interface XmlNode {
    name: string
    attributes: Record<string, string>
    children: XmlNode[]
    text: string
}

const MAX_DEPTH = 256
const MAX_NODES = 5_000_000
const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!](?!--|\[CDATA\[)[^>]*>|<(\/?)([^\s/>!?][^\s/>]*)(?![^\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|</g
const ATTRIBUTE = /([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g

const localName = (name: string): string => name.slice(name.indexOf(':') + 1)

const corrupt = () => new AttachmentError(AttachmentErrorCode.CORRUPT, 'The document has damaged content')

export function parseXml (xml: string): XmlNode {
    const root: XmlNode = { name: '', attributes: {}, children: [], text: '' }
    const stack: XmlNode[] = [root]
    let nodes = 0

    for (const match of xml.matchAll(TOKEN)) {
        const [token, cdata, closing, tag, rest, text] = match
        const parent = stack[stack.length - 1]

        if (token === '<') throw corrupt()
        if (++nodes > MAX_NODES) throw new AttachmentError(AttachmentErrorCode.TOO_LARGE, 'The document has too many elements')

        if (cdata !== undefined || text !== undefined) {
            const value = cdata ?? decodeEntities(text)
            parent.children.push({ name: '#text', attributes: {}, children: [], text: value })
        } else if (tag !== undefined) {
            if (closing) {
                if (stack.length === 1) throw corrupt()
                stack.pop()
                continue
            }

            const attributes: Record<string, string> = {}
            for (const [, key, double, single] of rest.matchAll(ATTRIBUTE)) {
                const value = double ?? single
                if (value !== undefined) attributes[key] = decodeEntities(value)
            }

            const node: XmlNode = { name: localName(tag), attributes, children: [], text: '' }
            parent.children.push(node)

            if (!rest.endsWith('/')) {
                if (stack.length > MAX_DEPTH) throw corrupt()
                stack.push(node)
            }
        }
    }

    if (stack.length !== 1) throw corrupt()

    return root
}

const INDEXED_FROM = 32
const indexes = new WeakMap<XmlNode, Map<string, XmlNode>>()

function indexOf (node: XmlNode): Map<string, XmlNode> {
    let index = indexes.get(node)
    if (index) return index

    index = new Map()
    for (const entry of node.children) {
        if (!index.has(entry.name)) index.set(entry.name, entry)
    }
    indexes.set(node, index)

    return index
}

export function child (node: XmlNode | undefined, name: string): XmlNode | undefined {
    if (!node) return undefined

    return node.children.length < INDEXED_FROM ? node.children.find(entry => entry.name === name) : indexOf(node).get(name)
}

export function childrenOf (node: XmlNode | undefined, name: string): XmlNode[] {
    return node?.children.filter(entry => entry.name === name) ?? []
}

export function descendants (node: XmlNode | undefined, name: string, found: XmlNode[] = []): XmlNode[] {
    for (const entry of node?.children ?? []) {
        if (entry.name === name) found.push(entry)
        else descendants(entry, name, found)
    }

    return found
}

export function textOf (node: XmlNode | undefined): string {
    if (!node) return ''
    return node.name === '#text' ? node.text : node.children.map(textOf).join('')
}

export function attribute (node: XmlNode | undefined, name: string): string | undefined {
    if (!node) return undefined
    return node.attributes[name] ?? Object.entries(node.attributes).find(([key]) => localName(key) === name)?.[1]
}

export function relationshipId (node: XmlNode): string | undefined {
    return Object.entries(node.attributes).find(([key]) => key.endsWith(':id'))?.[1]
}
