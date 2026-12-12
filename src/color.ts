export interface Color {
    red: number
    green: number
    blue: number
    alpha: number
}

export type Backdrop = Color | null

const MIN_CONTRAST = 1.1
const MAX_VALUE_CHARS = 64

const NAMED: Record<string, string> = {
    white: 'ffffff', black: '000000', red: 'ff0000', green: '008000', blue: '0000ff', yellow: 'ffff00', orange: 'ffa500', purple: '800080', pink: 'ffc0cb', brown: 'a52a2a',
    gray: '808080', grey: '808080', silver: 'c0c0c0', maroon: '800000', olive: '808000', lime: '00ff00', aqua: '00ffff', cyan: '00ffff', teal: '008080', navy: '000080',
    fuchsia: 'ff00ff', magenta: 'ff00ff', gold: 'ffd700', snow: 'fffafa', ivory: 'fffff0', ghostwhite: 'f8f8ff', whitesmoke: 'f5f5f5', floralwhite: 'fffaf0',
    mintcream: 'f5fffa', azure: 'f0ffff', aliceblue: 'f0f8ff', seashell: 'fff5ee', linen: 'faf0e6', oldlace: 'fdf5e6', beige: 'f5f5dc', honeydew: 'f0fff0',
    lavenderblush: 'fff0f5', lightgray: 'd3d3d3', lightgrey: 'd3d3d3', gainsboro: 'dcdcdc', darkgray: 'a9a9a9', darkgrey: 'a9a9a9', dimgray: '696969', dimgrey: '696969',
    darkblue: '00008b', darkred: '8b0000', darkgreen: '006400', darkorange: 'ff8c00',
}

export const WHITE: Color = { red: 255, green: 255, blue: 255, alpha: 1 }

export function hexColor (hex: string | undefined, alpha = 1): Color | undefined {
    if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return undefined

    const value = parseInt(hex, 16)

    return { red: value >> 16, green: (value >> 8) & 255, blue: value & 255, alpha }
}

function channel (part: string, scale: number): number {
    const value = part.endsWith('%') ? Number(part.slice(0, -1)) * scale / 100 : Number(part)
    return Math.min(Math.max(value, 0), scale)
}

export function cssColor (value: string): Color | undefined {
    const text = value.trim().toLowerCase()
    if (text.length > MAX_VALUE_CHARS) return undefined
    if (text === 'transparent') return { ...WHITE, alpha: 0 }
    if (Object.hasOwn(NAMED, text)) return hexColor(NAMED[text])

    const hex = text.match(/^#([0-9a-f]+)$/)?.[1]

    if (hex) {
        const full = hex.length === 3 || hex.length === 4 ? [...hex].map(digit => digit + digit).join('') : hex
        if (full.length !== 6 && full.length !== 8) return undefined

        return hexColor(full.slice(0, 6), full.length === 8 ? parseInt(full.slice(6), 16) / 255 : 1)
    }

    const parts = text.match(/^rgba?\(([^()]*)\)$/)?.[1].split(/[\s,\/]+/).filter(Boolean)
    if (!parts || parts.length < 3 || parts.length > 4) return undefined

    const [red, green, blue] = parts.slice(0, 3).map(part => channel(part, 255))
    const alpha = parts.length === 4 ? channel(parts[3], 1) : 1

    return [red, green, blue, alpha].some(Number.isNaN) ? undefined : { red, green, blue, alpha }
}

export function over (color: Color, backdrop: Color): Color {
    const mix = (top: number, bottom: number) => top * color.alpha + bottom * (1 - color.alpha)

    return { red: mix(color.red, backdrop.red), green: mix(color.green, backdrop.green), blue: mix(color.blue, backdrop.blue), alpha: 1 }
}

function luminance ({ red, green, blue }: Color): number {
    const linear = (value: number) => value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4

    return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
}

export function isInvisibleOn (color: Color, backdrop: Backdrop): boolean {
    if (!backdrop) return false
    if (color.alpha === 0) return true

    const [light, dark] = [luminance(over(color, backdrop)), luminance(backdrop)].sort((a, b) => b - a)

    return (light + 0.05) / (dark + 0.05) < MIN_CONTRAST
}
