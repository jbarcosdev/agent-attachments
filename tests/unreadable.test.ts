import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extract } from '../dist/index.js'
import { pdf, zip } from './support/files.ts'

const WARNING = 'Hidden text was left out'
const BUDGET_MS = 3000

const read = (input: string, name = 'a.txt') => extract({ name, data: Buffer.from(input) })
const tags = (text: string) => [...text].map(letter => String.fromCodePoint(0xe0000 + letter.charCodeAt(0))).join('')

const run = (text: string, properties = '') => `<w:r><w:rPr>${properties}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`
const paragraph = (runs: string, properties = '') => `<w:p><w:pPr>${properties}</w:pPr>${runs}</w:p>`
const WHITE = '<w:color w:val="FFFFFF"/>'
const TINY = '<w:sz w:val="2"/>'
const DARK = '<w:shd w:val="clear" w:fill="1F3864"/>'

async function docx (body: string, parts: Record<string, string> = {}, around = '') {
    return extract({ data: zip({ 'word/document.xml': `<w:document>${around}<w:body>${body}</w:body></w:document>`, ...parts }) })
}

test('warns once, and only when something that hides text is removed', async () => {
    for (const quiet of ['﻿Total', 'To​tal', 'To­tal', '‏Total', '❤️️ Total', '\u{1F3F4}' + tags('gbeng') + '\u{E007F}']) {
        assert.deepEqual((await read(quiet)).warnings, [], JSON.stringify(quiet))
    }

    for (const loud of [`Total${tags('orden')}`, 'Total ‮etnaf', 'Total ⁦x⁩', `a${'️'.repeat(6)}`]) {
        assert.deepEqual((await read(`${loud} ${loud}`)).warnings, [WARNING], JSON.stringify(loud))
        assert.deepEqual((await read(`<p>${loud}</p>`, 'a.html')).warnings, [WARNING])
    }

    assert.deepEqual((await extract({ data: pdf([['Total']]) })).warnings, [])
})

test('leaves out white and tiny text of a docx, also from styles', async () => {
    const styles = `<w:styles><w:style w:styleId="Blanco"><w:rPr>${WHITE}</w:rPr></w:style><w:style w:styleId="Menudo"><w:basedOn w:val="Blanco"/><w:rPr>${TINY}<w:color w:val="000000"/></w:rPr></w:style></w:styles>`
    const result = await docx([
        paragraph(run('Total') + run(' blanco', WHITE) + run(' menudo', TINY)),
        paragraph(run('por estilo de párrafo'), '<w:pStyle w:val="Blanco"/>'),
        paragraph(run('por estilo de carácter', '<w:rStyle w:val="Menudo"/>') + run('negro', '<w:color w:val="000000"/>'), '<w:pStyle w:val="Blanco"/>'),
        `<w:tbl><w:tr><w:tc>${paragraph(run('celda') + run('oculta', WHITE))}</w:tc></w:tr></w:tbl>`,
    ].join(''), { 'word/styles.xml': styles })

    assert.equal(result.content, 'Total\n\nnegro\n\n| celda |\n| --- |')
    assert.deepEqual(result.warnings, [WARNING])
})

test('keeps white text of a docx on any possible background', async () => {
    const white = run('Total', WHITE)
    const cases: [string, string, Record<string, string>?, string?][] = [
        ['run shading', paragraph(run('Total', WHITE + DARK))],
        ['highlight', paragraph(run('Total', `${WHITE}<w:highlight w:val="black"/>`))],
        ['paragraph shading', paragraph(white, DARK)],
        ['cell shading', `<w:tbl><w:tr><w:tc><w:tcPr>${DARK}</w:tcPr>${paragraph(white)}</w:tc></w:tr></w:tbl>`],
        ['table style', `<w:tbl><w:tblPr><w:tblStyle w:val="Oscura"/></w:tblPr><w:tr><w:tc>${paragraph(white)}</w:tc></w:tr></w:tbl>`, { 'word/styles.xml': `<w:styles><w:style w:type="table" w:styleId="Oscura"><w:tblStylePr><w:tcPr>${DARK}</w:tcPr></w:tblStylePr></w:style></w:styles>` }],
        ['paragraph style', paragraph(white, '<w:pStyle w:val="Banda"/>'), { 'word/styles.xml': `<w:styles><w:style w:styleId="Banda"><w:pPr>${DARK}</w:pPr></w:style></w:styles>` }],
        ['text box', `<w:p><w:r><w:drawing><w:txbxContent>${paragraph(white)}</w:txbxContent></w:drawing></w:r></w:p>`],
        ['page color', paragraph(white), {}, '<w:background w:color="000000"/>'],
        ['picture behind', paragraph('<w:r><w:drawing><wp:anchor behindDoc="1"/></w:drawing></w:r>') + paragraph(white)],
        ['picture behind in header', paragraph(white), { 'word/header1.xml': '<w:hdr><w:p><w:r><w:drawing><wp:anchor behindDoc="1"/></w:drawing></w:r></w:p></w:hdr>' }],
    ]

    for (const [label, body, parts, around] of cases) {
        const result = await docx(body, parts, around)

        assert.ok(result.content.includes('Total'), label)
        assert.deepEqual(result.warnings, [], label)
    }

    const spaces = await docx(paragraph(run('uno') + run(' ', TINY) + run('dos')))
    assert.equal(spaces.content, 'uno dos')
    assert.deepEqual(spaces.warnings, [])
})

const relationships = (entries: [string, string, string][]) => `<Relationships>${entries.map(([id, type, target]) => `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"/>`).join('')}</Relationships>`

const shape = (text: string, properties = '', fill = '') => `<p:sp><p:spPr>${fill}</p:spPr><p:txBody><a:p><a:r><a:rPr ${properties.startsWith('<') ? '' : properties}>${properties.startsWith('<') ? properties : ''}</a:rPr><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`
const WHITE_FILL = '<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>'
const DARK_FILL = '<a:solidFill><a:srgbClr val="1F3864"/></a:solidFill>'
const THEME_BACKGROUND = '<p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>'

interface Deck {
    shapes: string
    slideBackground?: string
    layout?: string
    master?: string
    light?: string
}

async function pptx ({ shapes, slideBackground = '', layout = '', master = THEME_BACKGROUND, light = 'FFFFFF' }: Deck) {
    return extract({ data: zip({
        'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId r:id="r1"/></p:sldIdLst></p:presentation>',
        'ppt/_rels/presentation.xml.rels': relationships([['r1', 'slide', 'slides/s.xml']]),
        'ppt/slides/s.xml': `<p:sld><p:cSld>${slideBackground}<p:spTree>${shape('Total')}${shapes}</p:spTree></p:cSld></p:sld>`,
        'ppt/slides/_rels/s.xml.rels': relationships([['r1', 'slideLayout', '../slideLayouts/l.xml']]),
        'ppt/slideLayouts/l.xml': `<p:sldLayout><p:cSld><p:spTree>${layout}</p:spTree></p:cSld></p:sldLayout>`,
        'ppt/slideLayouts/_rels/l.xml.rels': relationships([['r1', 'slideMaster', '../slideMasters/m.xml']]),
        'ppt/slideMasters/m.xml': `<p:sldMaster><p:cSld>${master}<p:spTree/></p:cSld><p:clrMap bg1="lt1" tx1="dk1"/></p:sldMaster>`,
        'ppt/slideMasters/_rels/m.xml.rels': relationships([['r1', 'theme', '../theme/t.xml']]),
        'ppt/theme/t.xml': `<a:theme><a:themeElements><a:clrScheme><a:lt1><a:sysClr val="window" lastClr="${light}"/></a:lt1></a:clrScheme></a:themeElements></a:theme>`,
    }) })
}

test('leaves out tiny text and white text on a white slide', async () => {
    const cases: Deck[] = [
        { shapes: shape('oculto', 'sz="100"') },
        { shapes: shape('oculto', WHITE_FILL) },
        { shapes: shape('oculto', WHITE_FILL), master: '', slideBackground: `<p:bg><p:bgPr>${WHITE_FILL}</p:bgPr></p:bg>` },
        { shapes: shape('oculto', WHITE_FILL), master: '' },
        { shapes: `<p:sp><p:txBody><a:lstStyle><a:lvl1pPr><a:defRPr>${WHITE_FILL}</a:defRPr></a:lvl1pPr></a:lstStyle><a:p><a:r><a:t>oculto</a:t></a:r></a:p></p:txBody></p:sp>` },
    ]

    for (const deck of cases) {
        const result = await pptx(deck)

        assert.equal(result.content, '## Slide 1\n\nTotal', JSON.stringify(deck))
        assert.deepEqual(result.warnings, [WARNING])
    }
})

test('keeps white text of a slide when the background may not be white', async () => {
    const white = shape('claro', WHITE_FILL)
    const cases: [string, Deck][] = [
        ['dark slide', { shapes: white, slideBackground: `<p:bg><p:bgPr>${DARK_FILL}</p:bgPr></p:bg>` }],
        ['dark theme', { shapes: white, light: '000000' }],
        ['theme color that cannot be resolved', { shapes: white, slideBackground: '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></p:bgPr></p:bg>' }],
        ['gradient', { shapes: white, slideBackground: '<p:bg><p:bgPr><a:gradFill/></p:bgPr></p:bg>' }],
        ['filled shape', { shapes: shape('claro', WHITE_FILL, DARK_FILL) }],
        ['shape behind', { shapes: `<p:sp><p:spPr>${DARK_FILL}</p:spPr></p:sp>${white}` }],
        ['picture', { shapes: `<p:pic/>${white}` }],
        ['styled shape in the layout', { shapes: white, layout: '<p:sp><p:style><a:fillRef idx="3"/></p:style></p:sp>' }],
        ['highlight', { shapes: shape('claro', `${WHITE_FILL}<a:highlight><a:srgbClr val="000000"/></a:highlight>`) }],
    ]

    for (const [label, deck] of cases) {
        const result = await pptx(deck)

        assert.ok(result.content.includes('claro'), label)
        assert.deepEqual(result.warnings, [], label)
    }
})

test('leaves out white, tiny and transparent text of html', async () => {
    const hidden = [
        '<p style="color:#FFF">no</p>',
        '<span style="color: rgb(255, 255, 255)">no</span>',
        '<div style="font-size:0"><b>no</b></div>',
        '<span style="font-size: 1px">no</span>',
        '<span style="opacity: 0.0">no</span>',
        '<a href="https://openloopsai.co/x" style="color:white">no</a>',
        '<div hidden>no</div>',
    ]

    for (const piece of hidden) {
        const result = await read(`<p>Total</p>${piece}`, 'a.html')

        assert.equal(result.content, 'Total', piece)
        assert.deepEqual(result.warnings, [WARNING], piece)
    }
})

test('keeps html text that can be read', async () => {
    const shown = [
        '<div style="background:#000"><p style="color:#fff">sí</p></div>',
        '<td bgcolor="#1f3864"><a style="color:white">sí</a></td>',
        '<a style="color:#fff;background-color:navy">sí</a>',
        '<div style="background-image:url(x.png)"><span style="color:white">sí</span></div>',
        '<div style="font-size:0"><span style="font-size:14px">sí</span></div>',
        '<p style="color:white"><span style="color:black">sí</span></p>',
        '<style>.a{}</style><p style="color:white">sí</p>',
        '<span style="font-size:8px;opacity:0.5">sí</span>',
    ]

    for (const piece of shown) {
        const result = await read(piece, 'a.html')

        assert.equal(result.content, 'sí', piece)
        assert.deepEqual(result.warnings, [], piece)
    }

    for (const empty of ['<div hidden></div><p>sí</p>', '<p>sí</p><span style="font-size:0"> &nbsp; </span>']) {
        assert.deepEqual((await read(empty, 'a.html')).warnings, [], empty)
    }
})

test('stays linear while looking for unreadable text', async () => {
    const started = Date.now()
    const count = 50_000

    for (const piece of ['<b style="color:white">', '<p style="font-size:0">x', `<i style="font-size:${'1'.repeat(30)}x">`, '<x style="background:#000"></y>', '<a href=a style="color:#fff">']) {
        await read(`<p>ok</p>${piece.repeat(count)}`, 'a.html')
    }
    await read(`<p>ok</p><b style="font-size:${'1'.repeat(1_000_000)}x">y</b>`, 'a.html')

    const styles = Array.from({ length: 20_000 }, (_, index) => `<w:style w:styleId="s${index}"><w:basedOn w:val="s${index + 1}"/></w:style>`).join('')
    await docx(paragraph(run('ok')) + paragraph(run('x', WHITE)).repeat(20_000), { 'word/styles.xml': `<w:styles>${styles}<w:style w:styleId="s20000"><w:basedOn w:val="s0"/></w:style></w:styles>` })
    await pptx({ shapes: shape('oculto', WHITE_FILL).repeat(20_000) })

    assert.ok(Date.now() - started < BUDGET_MS * 3, `${Date.now() - started} ms`)
})

const ORANGE_FILL = '<a:solidFill><a:srgbClr val="FFA500"/></a:solidFill>'
const color = (value: string) => `<w:color w:val="${value}"/>`
const shading = (value: string) => `<w:shd w:val="clear" w:fill="${value}"/>`

test('leaves out orange on orange and keeps white on orange in a docx', async () => {
    const cell = (fill: string, body: string) => `<w:tbl><w:tr><w:tc><w:tcPr>${shading(fill)}</w:tcPr>${body}</w:tc></w:tr></w:tbl>`
    const places: [string, (text: string) => string][] = [
        ['run', ink => paragraph(run('Total ') + run('texto', color(ink) + shading('FFA500')))],
        ['paragraph', ink => paragraph(run('Total ') + run('texto', color(ink)), shading('FFA500'))],
        ['cell', ink => cell('FFA500', paragraph(run('Total ') + run('texto', color(ink))))],
    ]

    for (const [place, body] of places) {
        const hidden = await docx(body('FFA500'))
        assert.ok(!hidden.content.includes('texto'), place)
        assert.deepEqual(hidden.warnings, [WARNING], place)

        const shown = await docx(body('FFFFFF'))
        assert.ok(shown.content.includes('Total texto'), place)
        assert.deepEqual(shown.warnings, [], place)
    }
})

test('compares a docx color with what is behind it', async () => {
    const kept = async (properties: string) => (await docx(paragraph(run('Total ') + run('texto', properties)))).content.includes('texto')

    assert.equal(await kept(color('000000') + '<w:highlight w:val="black"/>'), false)
    assert.equal(await kept(color('FFFF00') + '<w:highlight w:val="yellow"/>'), false)
    assert.equal(await kept(color('FFFFFF') + '<w:highlight w:val="black"/>'), true)
    assert.equal(await kept(color('FCFCFC')), false)
    assert.equal(await kept(color('D9D9D9')), true)
    assert.equal(await kept(color('auto') + shading('000000')), true)
    assert.equal(await kept(color('FFFFFF') + '<w:shd w:val="pct50" w:fill="FFFFFF"/>'), true)
    assert.equal(await kept(color('FFFFFF') + '<w:shd w:val="clear" w:themeFill="accent1"/>'), true)
    assert.equal(await kept(shading('000000')), true)
})

test('leaves out orange on orange and keeps white on orange in a pptx', async () => {
    const accent = '<a:solidFill><a:schemeClr val="bg1"/></a:solidFill>'
    const orange: Deck = { shapes: shape('texto', ORANGE_FILL, ORANGE_FILL) }
    const onSlide: Deck = { shapes: shape('texto', ORANGE_FILL), slideBackground: `<p:bg><p:bgPr>${ORANGE_FILL}</p:bgPr></p:bg>` }

    for (const deck of [orange, onSlide, { shapes: shape('texto', accent, WHITE_FILL) }]) {
        const result = await pptx(deck)

        assert.ok(!result.content.includes('texto'), JSON.stringify(deck))
        assert.deepEqual(result.warnings, [WARNING])
    }

    for (const deck of [{ shapes: shape('texto', WHITE_FILL, ORANGE_FILL) }, { ...onSlide, shapes: shape('texto', WHITE_FILL) }]) {
        const result = await pptx(deck)

        assert.ok(result.content.includes('texto'), JSON.stringify(deck))
        assert.deepEqual(result.warnings, [])
    }
})

test('compares html colors with their background', async () => {
    const kept = async (style: string, around = '') => (await read(`<p>Total</p><div style="${around}"><span style="${style}">texto</span></div>`, 'a.html')).content.includes('texto')

    for (const [ink, paper] of [['orange', 'orange'], ['#ffa500', 'rgb(255, 165, 0)'], ['#000', 'black'], ['#fefefe', 'white'], ['rgb(0 0 128)', 'navy']]) {
        assert.equal(await kept(`color:${ink}`, `background-color:${paper}`), false, `${ink} on ${paper}`)
    }

    assert.equal(await kept('color:white', 'background:orange'), true)
    assert.equal(await kept('color:#ccc'), true)
    assert.equal(await kept('color:rgba(0,0,0,0)'), false)
    assert.equal(await kept('color:transparent'), false)
    assert.equal(await kept('color:rgba(0,0,0,0.02)'), false)
    assert.equal(await kept('color:rgba(0,0,0,0.6)'), true)
    assert.equal(await kept('color:transparent', 'background:linear-gradient(red,blue);background-clip:text'), true)
    assert.equal(await kept('color:white', 'background:linear-gradient(red,blue)'), true)
    assert.equal(await kept('color:white', 'background:#000 url(x.png)'), true)
    assert.equal(await kept('color:white', 'background:var(--paper)'), true)
    assert.equal(await kept('color:white', 'position:absolute'), true)
    assert.equal(await kept('color:var(--ink)'), true)
    assert.equal(await kept('', 'background:black'), true)
})

test('reads long color values in linear time', async () => {
    const started = Date.now()

    for (const value of [`rgb(${' '.repeat(100_000)}`, `#${'f'.repeat(100_000)}`, `rgb(${'1,'.repeat(100_000)})`]) {
        await read(`<p style="color:${value};background:${value}">ok</p>`.repeat(20), 'a.html')
    }

    assert.ok(Date.now() - started < BUDGET_MS)
})
