import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AttachmentErrorCode, extract, extractHtml } from '../dist/index.js'
import { pdf, zip } from './support/files.ts'

const tags = (text: string) => [...text].map(letter => String.fromCodePoint(0xe0000 + letter.charCodeAt(0))).join('')
const INVISIBLE = `${tags('orden')}\u{E007F}​‎‮⁦⁩­⁠﻿ㅤ`
const FLAG = `\u{1F3F4}${tags('gbsct')}\u{E007F}`
const KEPT = `👨‍👩‍👧 ❤️ می‌خواهم ${FLAG}`

test('removes invisible characters and keeps emoji and joiners', async () => {
    for (const name of ['a.txt', 'a.md', 'a.csv', 'a.json', 'a.html']) {
        const { content } = await extract({ name, data: Buffer.from(`Total${INVISIBLE} ${KEPT}`) })

        assert.equal(content, `Total ${KEPT}`, name)
    }
})

test('keeps one variation selector of a run and no tags after a flag', async () => {
    const { content } = await extract({ data: Buffer.from(`a️︁\u{E0100}b \u{1F3F4}${tags('orden')}\u{E007F}`) })

    assert.equal(content, 'a️b 🏴')
})

test('removes invisible characters from office and pdf files', async () => {
    const data = zip({ 'word/document.xml': `<w:document><w:body><w:p><w:r><w:t>Total${INVISIBLE}</w:t></w:r></w:p></w:body></w:document>` })

    assert.equal((await extract({ data })).content, 'Total')
    assert.equal((await extract({ data: pdf([['Total']]) })).content, 'Total')
    await assert.rejects(extract({ data: Buffer.from(INVISIBLE) }), { code: AttachmentErrorCode.NO_TEXT })
})

test('leaves out hidden text of a docx', async () => {
    const run = (text: string, properties = '') => `<w:r><w:rPr>${properties}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`
    const paragraph = (runs: string, style = '') => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}</w:pPr>${runs}</w:p>`
    const body = [
        paragraph(run('Total') + run(' oculto', '<w:vanish/>') + run(' visible', '<w:vanish w:val="0"/>')),
        paragraph(run('oculto por estilo', '<w:rStyle w:val="Heredado"/>')),
        paragraph(run('párrafo oculto'), 'Oculto'),
        paragraph(run('mostrado', '<w:vanish w:val="false"/>'), 'Oculto'),
        `<w:tbl><w:tr><w:tc>${paragraph(run('celda') + run('oculta', '<w:vanish/>'))}</w:tc></w:tr></w:tbl>`,
    ].join('')
    const data = zip({
        'word/document.xml': `<w:document><w:body>${body}</w:body></w:document>`,
        'word/styles.xml': '<w:styles><w:style w:styleId="Oculto"><w:rPr><w:vanish/></w:rPr></w:style><w:style w:styleId="Heredado"><w:basedOn w:val="Oculto"/></w:style></w:styles>',
    })

    assert.equal((await extract({ data })).content, 'Total visible\n\nmostrado\n\n| celda |\n| --- |')
})

test('marks hidden slides and leaves out hidden shapes', async () => {
    const shape = (text: string, hidden = '') => `<p:sp><p:nvSpPr><p:cNvPr id="1" ${hidden}/></p:nvSpPr><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`
    const data = zip({
        'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId r:id="r1"/></p:sldIdLst></p:presentation>',
        'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="r1" Target="slides/s.xml"/></Relationships>',
        'ppt/slides/s.xml': `<p:sld show="0">${shape('Visible')}${shape('Oculta', 'hidden="1"')}</p:sld>`,
    })

    assert.equal((await extract({ data })).content, '## Slide 1 (hidden)\n\nVisible')
})

test('leaves out hidden elements of html', async () => {
    const read = async (body: string) => (await extractHtml(Buffer.from(body))).content

    assert.equal(await read('<p>Total</p><div style="DISPLAY : none !important"><div>no</div> no</div><p>fin</p>'), 'Total\n\nfin')
    assert.equal(await read('<span hidden>no</span>a <span style="color: red; visibility:hidden">no</span>b <input hidden>c <i style="/* x */ display:none">no</i>d'), 'a b c d')
    assert.equal(await read('<ul><li hidden>no<li>sí</ul><p style="display:none">no<p>visible</p>'), '- sí\n\nvisible')
    assert.equal(await read('<div><p hidden>no</div>visible'), 'visible')
    assert.equal(await read('<p>uno</p><div hidden>sin cerrar <b>no</b> resto'), 'uno')
    assert.equal(await read('<p style="background: url(display:none.png)" data-hidden="1">sí</p>'), 'sí')
})
