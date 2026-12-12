import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AttachmentErrorCode, AttachmentFormat, extract } from '../dist/index.js'
import { extractPdfPages } from '../dist/formats/pdf.js'
import { pdf } from './support/files.ts'

test('reads the text of a pdf page by page', async () => {
    const data = pdf([['Factura 1042', 'Total: 1250 EUR'], ['Segunda hoja']])
    const result = await extract({ data })

    assert.equal(result.format, AttachmentFormat.PDF)
    assert.equal(result.pages, 2)
    assert.equal(result.content, '## Page 1\n\nFactura 1042\nTotal: 1250 EUR\n\n## Page 2\n\nSegunda hoja')
})

test('does not change the given bytes and can be called again', async () => {
    const data = pdf([['Hola']])
    const size = data.byteLength
    const [first, second] = await Promise.all([extractPdfPages(data), extractPdfPages(data)])

    assert.deepEqual(first, second)
    assert.equal(data.byteLength, size)
})

test('warns about pages without text and limits the pages', async () => {
    const mixed = await extract({ data: pdf([['Hola'], []]) })
    assert.deepEqual(mixed.warnings, ['Pages without text, maybe scanned: 2'])

    const limited = await extract({ data: pdf([['Uno'], ['Dos']]) }, { maxPages: 1 })
    assert.equal(limited.truncated, true)
    assert.equal(limited.warnings.length, 1)
})

test('reports scanned and damaged files', async () => {
    await assert.rejects(extract({ data: pdf([[]]) }), { code: AttachmentErrorCode.NO_TEXT })
    await assert.rejects(extract({ data: Buffer.from('%PDF-1.7\nnada') }), { code: AttachmentErrorCode.CORRUPT })
})
