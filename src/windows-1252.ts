const EXTENDED = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ'
const FIRST = 0x80

export const fromWindows1252 = (code: number): string => EXTENDED[code - FIRST] ?? String.fromCodePoint(code)

export function decodeWindows1252 (data: Uint8Array): string {
    return new TextDecoder('windows-1252').decode(data).replace(/[\u0080-\u009f]/g, char => fromWindows1252(char.charCodeAt(0)))
}
