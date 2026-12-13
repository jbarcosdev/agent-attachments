import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AttachmentFormat, extract, extractHtml } from '../dist/index.js'
import { pdf, zip } from './support/files.ts'

const read = async (html: string) => (await extractHtml(Buffer.from(html), { baseUrl: 'https://openloopsai.co' })).content

test('keeps the text after a self closed element', async () => {
    for (const tag of ['svg width="1" ', 'object data="a"', 'canvas ', 'head']) {
        assert.equal(await read(`<p>before</p><${tag}/><p>after</p>`), 'before\n\nafter', tag)
    }
})

test('removes a whole nested element', async () => {
    assert.equal(await read('<svg><svg></svg><svg/><text>inside</text></svg><p>after</p>'), 'after')
})

test('reads angle brackets inside attribute values as part of the tag', async () => {
    assert.equal(await read('<p><img alt="a > b" src="x">hello <a href="/y" title=\'x>y\'>link</a></p>'), 'hello link (https://openloopsai.co/y)')
    assert.equal(await read('<svg aria-label="a/>b"><text>no</text></svg><p title="a<b">yes</p>'), 'yes')
    assert.equal(await read('<p title="never closed>first</p><p>second</p>'), 'first\n\nsecond')
})

test('closes a hidden paragraph when a block starts', async () => {
    assert.equal(await read('<p style="display:none">secret<div>shown</div><h2>Title</h2>'), 'shown\n\n## Title')
    assert.equal(await read('<p hidden><span>secret<ul><li>shown</ul>'), '- shown')
})

test('decodes only real entities', async () => {
    assert.equal(await read('<p>&constructor; &toString; &valueOf;</p>'), '&constructor; &toString; &valueOf;')
    assert.equal(await read('<p>25&deg; &pound;5 fran&ccedil;ais S&atilde;o &#146;s &#x80;</p>'), '25° £5 français São ’s €')
    assert.equal((await extract({ data: Buffer.from('hi'), mimeType: 'constructor' })).format, AttachmentFormat.TEXT)
})

test('keeps UTF-8 with a damaged byte and still reads Windows-1252', async () => {
    const damaged = Buffer.concat([Buffer.from('año café '), Buffer.from([0xff])])

    assert.equal((await extract({ data: damaged })).content, 'año café \uFFFD')
    assert.equal((await extract({ data: Buffer.from([0x93, 0x80, 0x35, 0x94, 0x20, 0x61, 0xf1, 0x6f]) })).content, '“€5” año')
})

test('does not cut a character in half', async () => {
    const result = await extract({ data: Buffer.from('ab😀cd') }, { maxChars: 3 })

    assert.equal(result.content, 'ab')
    assert.equal(result.truncated, true)
})

test('accepts a timeout longer than a timer can hold', async () => {
    const warnings: string[] = []
    const listen = (warning: Error) => warnings.push(warning.name)

    process.on('warning', listen)
    await extract({ data: pdf([['hello']]) }, { timeoutMs: Number.MAX_SAFE_INTEGER })
    await new Promise(resolve => setImmediate(resolve))
    process.off('warning', listen)

    assert.ok(!warnings.includes('TimeoutOverflowWarning'))
})

test('writes Excel durations as elapsed time', async () => {
    const cell = (style: number, value: number) => `<c s="${style}"><v>${value}</v></c>`
    const data = zip({
        'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="S" r:id="a"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="a" Target="worksheets/s.xml"/></Relationships>',
        'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="[h]:mm"/><numFmt numFmtId="165" formatCode="[mm]:ss"/></numFmts><cellXfs><xf numFmtId="46"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>',
        'xl/worksheets/s.xml': `<worksheet><sheetData><row>${cell(0, 1.5)}${cell(1, 1.5)}${cell(2, 0.0625)}${cell(1, -0.25)}</row></sheetData></worksheet>`,
    })

    assert.equal((await extract({ data })).content.split('\n')[2], '| 36:00:00 | 36:00 | 90:00 | -6:00 |')
})

test('keeps the non breaking hyphen of Word', async () => {
    const data = zip({ 'word/document.xml': '<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>e</w:t><w:noBreakHyphen/><w:t>mail</w:t></w:r></w:p></w:body></w:document>' })

    assert.equal((await extract({ data })).content, 'e-mail')
})
