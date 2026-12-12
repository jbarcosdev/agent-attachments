import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AttachmentError, extract, type AttachmentInput, type ExtractOptions } from '../dist/index.js'
import { pdf, zip } from './support/files.ts'

const BUDGET_MS = 3000
const COUNT = 100_000

const relationships = (entries: [string, string, string?][]) => `<Relationships>${entries.map(([id, target, mode]) => `<Relationship Id="${id}" Target="${target}"${mode ? ` TargetMode="${mode}"` : ''}/>`).join('')}</Relationships>`
const docx = (body: string, parts: Record<string, string> = {}) => ({ data: zip({ 'word/document.xml': `<w:document><w:body>${body}</w:body></w:document>`, ...parts }) })
const run = (text: string) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`
const cell = (text: string) => `<w:tc><w:p>${run(text)}</w:p></w:tc>`
const xlsx = (rows: string, parts: Record<string, string> = {}) => ({ data: zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="S" r:id="r1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': relationships([['r1', 'worksheets/s.xml']]),
    'xl/worksheets/s.xml': `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
    ...parts,
}) })
const html = (body: string) => ({ name: 'a.html', data: Buffer.from(body) })

function column (index: number): string {
    let letters = ''
    for (let value = index + 1; value; value = Math.floor((value - 1) / 26)) letters = String.fromCharCode(65 + (value - 1) % 26) + letters

    return letters
}

async function finishes (label: string, input: AttachmentInput, options?: ExtractOptions): Promise<string | undefined> {
    const started = Date.now()
    let content: string | undefined

    try {
        content = (await extract(input, options)).content
    } catch (error) {
        assert.ok(error instanceof AttachmentError, `${label}: ${error}`)
    }

    assert.ok(Date.now() - started < BUDGET_MS, `${label} took ${Date.now() - started} ms`)

    return content
}

test('bounds the work of wide and tall tables', async () => {
    const wide = `<w:tbl><w:tr>${cell('x').repeat(20_000)}</w:tr>${`<w:tr>${cell('y')}</w:tr>`.repeat(20_000)}</w:tbl>`
    const content = await finishes('docx table', docx(wide), { maxChars: 50_000 })
    assert.equal(content?.length, 50_000)

    const sparse = Array.from({ length: 16_000 }, (_, index) => `<row><c r="${column(index)}1" t="str"><v>x</v></c></row>`).join('')
    await finishes('xlsx sparse', xlsx(sparse))

    const shared = `<row>${'<c t="s"><v>0</v></c>'.repeat(20_000)}</row>`.repeat(3)
    await finishes('xlsx shared string', xlsx(shared, { 'xl/sharedStrings.xml': `<sst><si><t>${'a '.repeat(500_000)}</t></si></sst>` }))

    const pptxTable = `<a:tbl><a:tr>${'<a:tc><a:p><a:r><a:t>x</a:t></a:r></a:p></a:tc>'.repeat(20_000)}</a:tr>${'<a:tr/>'.repeat(20_000)}</a:tbl>`
    await finishes('pptx table', { data: zip({
        'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId r:id="r1"/></p:sldIdLst></p:presentation>',
        'ppt/_rels/presentation.xml.rels': relationships([['r1', 'slides/s.xml']]),
        'ppt/slides/s.xml': `<p:sld>${pptxTable}</p:sld>`,
    }) })
})

test('bounds repeated links', async () => {
    const link = `<w:hyperlink r:id="r1">${run('a')}</w:hyperlink>`
    await finishes('docx links', docx(`<w:p>${link.repeat(COUNT)}</w:p>`, { 'word/_rels/document.xml.rels': relationships([['r1', `https://openloopsai.co/${'x'.repeat(2000)}`, 'External']]) }))
    await finishes('html links', html('<a href=a>x</a>'.repeat(COUNT)), { baseUrl: `https://openloopsai.co/${'x'.repeat(20_000)}/` })
})

test('stays linear on long runs of the same characters', async () => {
    const pieces = [' ', 'a', '<', '<a', '<a ', '<!', '<!-', '<!--', '<!--a>', '<!x></!x>', '<?', '<![CDATA[', '"', '\'', '&', '&a', '&#', '/', '=', '>', '{', '[', '%PDF-', '​', '️', 'a ', ' \n', '| ']

    for (const piece of pieces) {
        const long = piece.repeat(COUNT)

        await finishes(`text ${piece}`, { name: 'a.txt', data: Buffer.from(`x${long}`) })
        await finishes(`xml ${piece}`, docx(long))
        await finishes(`xml open tag ${piece}`, docx(`<${long}`))
        await finishes(`xml attributes ${piece}`, docx(`<w:p ${long.replace(/[<>"']/g, 'x')}></w:p>`))
        await finishes(`xml cell ${piece}`, xlsx(`<row><c t="str"><v><![CDATA[${long}]]></v></c></row>`))
        await finishes(`xml balanced ${piece}`, docx('<!a></!a>'.repeat(10_000) + long))
    }
})

test('stays linear on malformed html', async () => {
    const pieces = ['<a ', '<div', '<!', '<!--', '<script>', '<x hidden>', '</x>', '<p hidden>', '<div hidden></p>', '<div style="', '<a href="', 'href=', '/*', '&a', '<td', ' \n', '<a href=x>']

    for (const piece of pieces) {
        const long = piece.repeat(COUNT)

        await finishes(`html ${piece}`, html(`<p>ok</p>${long}`))
        await finishes(`html closed ${piece}`, html(`<p>ok</p>${long}>`))
        await finishes(`html attribute ${piece}`, html(`<div ${long.replace(/>/g, '')}>ok</div>`))
        await finishes(`html style ${piece}`, html(`<div style="${long.replace(/[>"]/g, '')}">ok</div>`))
    }
})

test('leaves long number formats as the stored number', async () => {
    const styles = (code: string) => ({ 'xl/styles.xml': `<styleSheet><numFmts><numFmt numFmtId="200" formatCode="${code}"/></numFmts><cellXfs><xf numFmtId="200"/></cellXfs></styleSheet>` })

    for (const code of [`0.${'0'.repeat(COUNT)}%`, '['.repeat(COUNT), '"'.repeat(COUNT).replace(/"/g, '&quot;')]) {
        const content = await finishes('number format', xlsx('<row><c s="0"><v>1.5</v></c></row>', styles(code)))
        assert.ok(content?.includes('| 1.5 |'))
    }

    await finishes('many formatted cells', xlsx(`<row>${'<c s="0"><v>0.5</v></c>'.repeat(COUNT)}</row>`, styles('0.00%')))
})

test('cleans the text of pdf pages with many spaces quickly', async () => {
    const content = await finishes('pdf spaces', { data: pdf([[`a${' '.repeat(COUNT)}b`, 'fin']]) })
    assert.ok(content?.includes('fin'))
})

test('rejects documents with too many elements', async () => {
    await finishes('many elements', docx('<a/>'.repeat(6_000_000)))
})
