const TAG_CHARACTERS = /(\u{1F3F4}(?:\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073}))\u{E007F})|[\u{E0000}-\u{E007F}]/gu
const INVISIBLE = /[\u00AD\u061C\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\u3164\uFEFF\uFFA0\uFFF9-\uFFFB]/g
const VARIATION_RUN = /([\uFE00-\uFE0F\u{E0100}-\u{E01EF}])[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]+/gu

const BIDI = /[\u202A-\u202E\u2066-\u2069]/
const TAG_CHARACTER = /[\u{E0000}-\u{E007F}]/u
const LONG_VARIATION_RUN = /[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]{4}/u

export function hidesText (text: string): boolean {
    return BIDI.test(text) || LONG_VARIATION_RUN.test(text) || TAG_CHARACTER.test(text.replace(TAG_CHARACTERS, (_match, flag: string | undefined) => flag ? '' : _match))
}

export function stripInvisible (text: string): string {
    return text
        .replace(TAG_CHARACTERS, (_match, flag: string | undefined) => flag ?? '')
        .replace(INVISIBLE, '')
        .replace(VARIATION_RUN, '$1')
}
