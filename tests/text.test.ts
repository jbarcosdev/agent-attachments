import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AttachmentErrorCode, AttachmentFormat, extract, extractHtml } from '../dist/index.js'

test('reads text, markdown, csv and json as they are', async () => {
    const cases: [string, AttachmentFormat][] = [['a.txt', AttachmentFormat.TEXT], ['a.md', AttachmentFormat.MARKDOWN], ['a.csv', AttachmentFormat.CSV], ['a.json', AttachmentFormat.JSON]]

    for (const [name, format] of cases) {
        const result = await extract({ name, data: Buffer.from('uno,dos\r\ntres,año') })
        assert.equal(result.format, format)
        assert.equal(result.content, 'uno,dos\r\ntres,año')
    }
})

test('decodes latin1 and utf-16 files', async () => {
    assert.equal((await extract({ data: Buffer.from('España', 'latin1') })).content, 'España')
    assert.equal((await extract({ data: Buffer.from('﻿España', 'utf16le') })).content, 'España')
})

test('converts html and separates table cells', async () => {
    const html = '<!doctype html><html><head><title>x</title></head><body><h2>Pagos</h2><table><tr><th>Mes</th><th>Total</th></tr><tr><td></td><td>10</td></tr></table><script>no()</script></body></html>'
    const result = await extract({ data: Buffer.from(html) })

    assert.equal(result.format, AttachmentFormat.HTML)
    assert.equal(result.content, '## Pagos\n\nMes | Total\n| 10')
    const link = await extractHtml(Buffer.from('<a href="/a">ver</a>'), { baseUrl: 'https://openloopsai.co' })
    assert.equal(link.content, 'ver (https://openloopsai.co/a)')
})

test('truncates at maxChars', async () => {
    const result = await extract({ data: Buffer.from('abcdefghij') }, { maxChars: 4 })

    assert.equal(result.content, 'abcd')
    assert.equal(result.truncated, true)
})

test('rejects what it cannot read', async () => {
    await assert.rejects(extract({ data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d]) }), { code: AttachmentErrorCode.UNSUPPORTED })
    await assert.rejects(extract({ data: Buffer.from([0xd0, 0xcf, 0x11, 0xe0]) }), { code: AttachmentErrorCode.UNSUPPORTED })
    await assert.rejects(extract({ data: Buffer.from([0x00, 0x01, 0x02, 0x03]) }), { code: AttachmentErrorCode.UNSUPPORTED })
    await assert.rejects(extract({ data: Buffer.from('   ') }), { code: AttachmentErrorCode.NO_TEXT })
    await assert.rejects(extract({ data: Buffer.from('abcdef') }, { maxBytes: 3 }), { code: AttachmentErrorCode.TOO_LARGE })
})

test('does not take a text that mentions the pdf header as a pdf', async () => {
    const result = await extract({ name: 'notas.md', data: Buffer.from('El archivo empieza con %PDF-1.7') })

    assert.equal(result.format, AttachmentFormat.MARKDOWN)
})

test('rejects limits that are not positive numbers', async () => {
    await assert.rejects(extract({ data: Buffer.from('a') }, { timeoutMs: Infinity }), /timeoutMs/)
})

test('returns plain formats exactly as they are written', async () => {
    const text = '  \n{"a": 1,}\r\n\r\n'
    const result = await extract({ name: 'a.json', data: Buffer.from(text) })

    assert.equal(result.content, text)
    assert.equal(result.format, AttachmentFormat.JSON)
    await assert.rejects(extract({ name: 'a.txt', data: Buffer.alloc(0) }), { code: AttachmentErrorCode.NO_TEXT })
})

test('keeps the text after the last tag and reads html without tags', async () => {
    const read = async (html: string) => (await extractHtml(Buffer.from(html))).content

    assert.equal(await read('<p>uno</p> dos'), 'uno\n\ndos')
    assert.equal(await read('solo texto, 2 < 3 &amp; listo'), 'solo texto, 2 < 3 & listo')
    assert.equal(await read('<b>fin</b> resto <div class="x'), 'fin resto')
})

test('stays linear with many unclosed tags', async () => {
    const hostile = ['<a ', '<div', '<!', '<?', '</', '<!--', '<script ', '<a href="', '<', '<td']
    const started = Date.now()

    for (const piece of hostile) {
        for (const suffix of ['', '>']) {
            const data = Buffer.from(`<p>ok</p>${piece.repeat(100_000)}${suffix}`)
            const result = await extractHtml(data)

            assert.ok(result.content.startsWith('ok'), piece)
        }
    }

    assert.ok(Date.now() - started < 5000)
})
