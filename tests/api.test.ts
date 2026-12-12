import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as library from '../dist/index.js'
import { AttachmentErrorCode, AttachmentFormat, type ExtractOptions, type Extraction } from '../dist/index.js'
import { pdf, zip } from './support/files.ts'

type Extractor = (data: Uint8Array, options?: ExtractOptions) => Promise<Extraction>

const extractorOf = (format: string): Extractor => (library as any)[`extract${format[0].toUpperCase()}${format.slice(1)}`]

const SAMPLES: Record<AttachmentFormat, Buffer> = {
    [AttachmentFormat.TEXT]: Buffer.from('Hola'),
    [AttachmentFormat.MARKDOWN]: Buffer.from('# Hola'),
    [AttachmentFormat.CSV]: Buffer.from('a,b'),
    [AttachmentFormat.JSON]: Buffer.from('{"a":1}'),
    [AttachmentFormat.HTML]: Buffer.from('<p>Hola</p>'),
    [AttachmentFormat.DOCX]: zip({ 'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>Hola</w:t></w:r></w:p></w:body></w:document>' }),
    [AttachmentFormat.PPTX]: zip({
        'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId r:id="rId1"/></p:sldIdLst></p:presentation>',
        'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="rId1" Target="slides/slide1.xml"/></Relationships>',
        'ppt/slides/slide1.xml': '<p:sld><a:p><a:r><a:t>Hola</a:t></a:r></a:p></p:sld>',
    }),
    [AttachmentFormat.XLSX]: zip({
        'xl/workbook.xml': '<workbook><sheets><sheet name="Uno" r:id="rId1"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
        'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row><c><v>1</v></c></row></sheetData></worksheet>',
    }),
    [AttachmentFormat.PDF]: pdf([['Hola']]),
}

const CONVERTED = [AttachmentFormat.HTML, AttachmentFormat.DOCX, AttachmentFormat.PPTX, AttachmentFormat.XLSX, AttachmentFormat.PDF]

const PLAIN: [AttachmentFormat, string][] = [[AttachmentFormat.TEXT, 'a.txt'], [AttachmentFormat.MARKDOWN, 'a.md'], [AttachmentFormat.CSV, 'a.csv'], [AttachmentFormat.JSON, 'a.json']]

test('has one function for each format that needs conversion and nothing else', () => {
    const functions = Object.keys(library).filter(name => /^extract./.test(name)).map(name => name.slice(7).toLowerCase())

    assert.deepEqual(functions.sort(), [...CONVERTED].sort())
})

test('reads plain formats with extract', async () => {
    for (const [format, name] of PLAIN) assert.equal((await library.extract({ name, data: SAMPLES[format] })).format, format)
})

test('each function reads its format', async () => {
    for (const format of CONVERTED) {
        const result = await extractorOf(format)(SAMPLES[format])

        assert.equal(result.format, format)
        assert.ok(result.content.includes(format === AttachmentFormat.XLSX ? '1' : 'Hola'), format)
    }
})

test('each function applies the limits and rejects other binary formats', async () => {
    const image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d])

    for (const format of CONVERTED) {
        const read = extractorOf(format)

        await assert.rejects(read(SAMPLES[format], { maxBytes: 1 }), { code: AttachmentErrorCode.TOO_LARGE }, format)
        await assert.rejects(read(image), { code: AttachmentErrorCode.UNSUPPORTED }, format)

        for (const other of [AttachmentFormat.DOCX, AttachmentFormat.PDF, AttachmentFormat.XLSX]) {
            if (other !== format) await assert.rejects(read(SAMPLES[other]), { code: AttachmentErrorCode.UNSUPPORTED }, `${format} with ${other}`)
        }
    }
})

test('keeps html with control characters and reports an empty page', async () => {
    assert.equal((await library.extractHtml(Buffer.from('<p>a\u0000b</p>'))).content, 'a\u0000b')
    await assert.rejects(library.extractHtml(Buffer.from([0, 1, 2, 3])), { code: AttachmentErrorCode.UNSUPPORTED })
    await assert.rejects(library.extractHtml(Buffer.from('<script>x()</script>')), { code: AttachmentErrorCode.NO_TEXT })
})
