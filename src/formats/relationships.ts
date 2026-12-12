import { posix } from 'node:path'
import { childrenOf, child, parseXml } from '../xml.js'
import type { Zip } from '../zip.js'

export interface Relationship {
    target: string
    type: string
    external: boolean
}

export function relationshipsOf (zip: Zip, part: string): Map<string, Relationship> {
    const xml = zip.read(posix.join(posix.dirname(part), '_rels', `${posix.basename(part)}.rels`))
    const found = new Map<string, Relationship>()
    if (!xml) return found

    for (const { attributes } of childrenOf(child(parseXml(xml), 'Relationships'), 'Relationship')) {
        const external = attributes.TargetMode === 'External'
        const target = external ? attributes.Target
            : attributes.Target?.startsWith('/') ? attributes.Target.slice(1)
                : posix.join(posix.dirname(part), attributes.Target ?? '')

        found.set(attributes.Id, { target, type: attributes.Type ?? '', external })
    }

    return found
}
