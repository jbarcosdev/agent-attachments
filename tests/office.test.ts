import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AttachmentErrorCode, AttachmentFormat, extract } from '../dist/index.js'
import { zip } from './support/files.ts'

const relationships = (entries: [string, string, string, string?][]) => `<?xml version="1.0"?><Relationships>${entries.map(([id, type, target, mode]) => `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"${mode ? ` TargetMode="${mode}"` : ''}/>`).join('')}</Relationships>`

const paragraph = (text: string, properties = '') => `<w:p><w:pPr>${properties}</w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
const item = (text: string, id: number) => paragraph(text, `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr>`)

test('reads headings, lists, tables and links of a docx', async () => {
    const body = [
        paragraph('Contrato &amp; anexos', '<w:pStyle w:val="Titulo1"/>'),
        item('uno', 1),
        item('dos', 1),
        item('primero', 2),
        `<w:tbl><w:tr><w:tc>${paragraph('Plan')}</w:tc><w:tc>${paragraph('a|b')}</w:tc></w:tr></w:tbl>`,
        '<w:p><w:hyperlink r:id="rId1"><w:r><w:t>web</w:t></w:r></w:hyperlink><w:del><w:r><w:delText>borrado</w:delText></w:r></w:del></w:p>',
        `<mc:AlternateContent><mc:Choice>${paragraph('caja')}</mc:Choice><mc:Fallback>${paragraph('caja')}</mc:Fallback></mc:AlternateContent>`,
    ].join('')
    const result = await extract({ data: zip({
        'word/document.xml': `<w:document><w:body>${body}</w:body></w:document>`,
        'word/styles.xml': '<w:styles><w:style w:styleId="Titulo1"><w:name w:val="heading 1"/></w:style></w:styles>',
        'word/numbering.xml': '<w:numbering><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>',
        'word/_rels/document.xml.rels': relationships([['rId1', 'hyperlink', 'https://openloopsai.co', 'External']]),
    }) })

    assert.equal(result.format, AttachmentFormat.DOCX)
    assert.equal(result.content, '# Contrato & anexos\n\n- uno\n- dos\n1. primero\n\n| Plan | a\\|b |\n| --- | --- |\n\n[web](https://openloopsai.co)\n\ncaja')
})

test('reads slides in order with their notes', async () => {
    const slide = (text: string) => `<p:sld><p:sp><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:sp></p:sld>`
    const data = zip({
        'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1"/></p:sldIdLst></p:presentation>',
        'ppt/_rels/presentation.xml.rels': relationships([['rId1', 'slide', 'slides/slide1.xml'], ['rId2', 'slide', 'slides/slide2.xml']]),
        'ppt/slides/slide1.xml': slide('Cierre'),
        'ppt/slides/slide2.xml': slide('Portada'),
        'ppt/slides/_rels/slide2.xml.rels': relationships([['rId1', 'notesSlide', '../notesSlides/notesSlide1.xml']]),
        'ppt/notesSlides/notesSlide1.xml': slide('Saludar'),
    })
    const result = await extract({ data })

    assert.equal(result.format, AttachmentFormat.PPTX)
    assert.equal(result.pages, 2)
    assert.equal(result.content, '## Slide 1\n\nPortada\n\nNotes:\n\nSaludar\n\n## Slide 2\n\nCierre')

    const limited = await extract({ data }, { maxPages: 1 })
    assert.equal(limited.warnings.length, 1)
    assert.equal(limited.truncated, true)
})

const workbook = (sheet: string) => zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Ventas" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': relationships([['rId1', 'worksheet', 'worksheets/sheet1.xml']]),
    'xl/sharedStrings.xml': '<sst><si><t>Fecha</t></si><si><r><t>Mar</t></r><r><t>gen</t></r><rPh><t>no</t></rPh></si></sst>',
    'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="10"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheet}</sheetData></worksheet>`,
})

test('reads a sheet with shared strings, dates, percentages and gaps', async () => {
    const result = await extract({ data: workbook('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" s="1"><v>45292</v></c><c r="C2" s="2"><v>0.155</v></c></row><row r="3"><c r="A3"><v>0.30000000000000004</v></c><c r="C3"><f>A3*2</f></c></row>') })

    assert.equal(result.format, AttachmentFormat.XLSX)
    assert.equal(result.content, '## Ventas\n\n| Fecha | Margen |\n| --- | --- |\n| 2024-01-01 | 15.50% |\n| 0.3 | =A3*2 |')
})

test('rejects empty, unknown and oversized documents', async () => {
    await assert.rejects(extract({ data: workbook('') }), { code: AttachmentErrorCode.NO_TEXT })
    await assert.rejects(extract({ data: zip({ 'a.txt': 'x' }) }), { code: AttachmentErrorCode.UNSUPPORTED })
    await assert.rejects(extract({ data: zip({ 'word/document.xml': '<w:document><w:body>' }) }), { code: AttachmentErrorCode.CORRUPT })
    await assert.rejects(extract({ data: zip({ 'word/document.xml': ' '.repeat(5000) }) }, { maxUncompressedBytes: 1000 }), { code: AttachmentErrorCode.TOO_LARGE })
    await assert.rejects(extract({ data: zip({ 'word/document.xml': '<a>'.repeat(5000) }) }), { code: AttachmentErrorCode.CORRUPT })
    await assert.rejects(extract({ data: Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]) }), { code: AttachmentErrorCode.CORRUPT })
})
