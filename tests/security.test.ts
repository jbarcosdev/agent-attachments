import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AttachmentErrorCode, extract, extractHtml } from '../dist/index.js'
import { flatePdf, zip } from './support/files.ts'

const SHOW = 'BT /F1 12 Tf 50 700 Td (compressed text) Tj ET\n'

test('reads a compressed PDF', async () => {
    assert.equal((await extract({ data: flatePdf(Buffer.from(SHOW)) })).content, 'compressed text')
})

test('rejects a PDF that decompresses into a huge buffer', async () => {
    await assert.rejects(extract({ data: flatePdf(Buffer.alloc(300_000_000, ' ')) }), { code: AttachmentErrorCode.TOO_LARGE })
})

test('stops a PDF that takes too long', async () => {
    const data = flatePdf(Buffer.alloc(SHOW.length * 1_000_000, SHOW))
    const start = Date.now()

    await assert.rejects(extract({ data }, { timeoutMs: 500 }), { code: AttachmentErrorCode.TIMEOUT })
    assert.ok(Date.now() - start < 5_000)
})

test('reads many runs against a large theme in linear time', async () => {
    const run = '<a:r><a:rPr><a:solidFill><a:schemeClr val="zz"/></a:solidFill></a:rPr><a:t>x</a:t></a:r>'
    const data = zip({
        'ppt/presentation.xml': '<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId r:id="a"/></p:sldIdLst></p:presentation>',
        'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="a" Target="slides/s.xml"/></Relationships>',
        'ppt/slides/s.xml': `<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:lstStyle>${'<a:q/>'.repeat(100_000)}</a:lstStyle><a:p>${run.repeat(50_000)}</a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
        'ppt/slides/_rels/s.xml.rels': '<Relationships><Relationship Id="l" Type="x/slideLayout" Target="../l.xml"/></Relationships>',
        'ppt/l.xml': '<p:sldLayout/>',
        'ppt/_rels/l.xml.rels': '<Relationships><Relationship Id="m" Type="x/slideMaster" Target="m.xml"/></Relationships>',
        'ppt/m.xml': '<p:sldMaster/>',
        'ppt/_rels/m.xml.rels': '<Relationships><Relationship Id="t" Type="x/theme" Target="t.xml"/></Relationships>',
        'ppt/t.xml': `<a:theme><a:clrScheme>${'<a:q/>'.repeat(100_000)}</a:clrScheme></a:theme>`,
    })
    const start = Date.now()

    await extract({ data })

    assert.ok(Date.now() - start < 8_000)
})

test('keeps only web links in HTML', async () => {
    for (const href of ['java&#9;script:alert(1)', 'jav&#10;ascript:alert(1)', '&#1;javascript:alert(1)', 'vbscript:x', 'file:///etc/passwd', 'data:text/html,x']) {
        assert.equal((await extractHtml(Buffer.from(`<a href="${href}">click</a>`))).content, 'click', href)
    }
})

test('keeps a Word link inside its Markdown syntax', async () => {
    const data = zip({
        'word/document.xml': '<w:document xmlns:w="w" xmlns:r="r"><w:body><w:p><w:hyperlink r:id="a"><w:r><w:t>report</w:t></w:r></w:hyperlink></w:p></w:body></w:document>',
        'word/_rels/document.xml.rels': '<Relationships><Relationship Id="a" TargetMode="External" Target="https://ok.co/) [open](javascript:alert(1))"/></Relationships>',
    })

    assert.equal((await extract({ data })).content, '[report](https://ok.co/%29%20[open]%28javascript:alert%281%29%29)')
})

test('reports an internal limit as an AttachmentError', async () => {
    const attributes = Array.from({ length: 3_000_000 }, (_, index) => `a${index}=""`).join(' ')
    const data = zip({ 'word/document.xml': `<w:document xmlns:w="w"><w:body><w:p ${attributes}/></w:body></w:document>` })

    await assert.rejects(extract({ data }), { name: 'AttachmentError' })
})
