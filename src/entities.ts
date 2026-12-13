import { fromWindows1252 } from './windows-1252.js'

const LATIN_1_FIRST = 160
const LATIN_1 = 'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest '
    + 'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig '
    + 'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'

const ENTITIES: Record<string, string> = {
    ...Object.fromEntries(LATIN_1.split(' ').map((name, index) => [name, String.fromCodePoint(LATIN_1_FIRST + index)])),
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', hellip: '...',
    lsquo: "'", rsquo: "'", ldquo: '"', rdquo: '"', bull: '•', trade: '™', euro: '€',
    OElig: 'Œ', oelig: 'œ', Scaron: 'Š', scaron: 'š', Yuml: 'Ÿ', lsaquo: '‹', rsaquo: '›', sbquo: '‚', bdquo: '„',
    dagger: '†', Dagger: '‡', permil: '‰', minus: '−', larr: '←', uarr: '↑', rarr: '→', darr: '↓', harr: '↔',
}

export function decodeEntities (text: string): string {
    return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+[0-9]*);/gi, (match, entity: string) => {
        if (entity[0] === '#') {
            const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10)
            return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? fromWindows1252(code) : ''
        }
        return Object.hasOwn(ENTITIES, entity) ? ENTITIES[entity] : match
    })
}
