import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractXlsx } from '../dist/index.js'
import { zip } from './support/files.ts'

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

async function cell (value: number, format: string | number, declaredId = 164): Promise<string> {
    const custom = typeof format === 'string'
    const { content } = await extractXlsx(zip({
        'xl/workbook.xml': '<workbook><sheets><sheet name="A" r:id="rId1"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
        'xl/styles.xml': `<styleSheet>${custom ? `<numFmts><numFmt numFmtId="${declaredId}" formatCode="${escape(format)}"/></numFmts>` : ''}<cellXfs><xf numFmtId="${custom ? declaredId : format}"/></cellXfs></styleSheet>`,
        'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row><c s="0"><v>${value}</v></c></row></sheetData></worksheet>`,
    }))

    return content.split('\n')[2].slice(2, -2)
}

async function check (cases: [number, string | number, string][]): Promise<void> {
    for (const [value, format, expected] of cases) assert.equal(await cell(value, format), expected, `${value} with ${format}`)
}

test('writes percentages with the decimals of the format', async () => {
    await check([
        [0.0123, '0.00%', '1.23%'],
        [-0.0123, '0.00%', '-1.23%'],
        [0.155, 9, '16%'],
        [0.07, 10, '7.00%'],
        [0.00035, '#,##0.00%', '0.04%'],
        [123.45, '0,0.00%', '12,345.00%'],
        [0.5, '0.##%', '50%'],
    ])
})

test('keeps the currency symbol, its place and the sign', async () => {
    await check([
        [1234.5, '"$"#,##0.00', '$1,234.50'],
        [-12.3, '$#,##0.00', '-$12.30'],
        [1234.5, '[$€-407]#,##0.00', '€1,234.50'],
        [1234.5, '#,##0.00 [$€-1]', '1,234.50 €'],
        [1234.5, '#,##0.00\\ "€"', '1,234.50 €'],
        [99, '"S/" #,##0.00', 'S/ 99.00'],
        [99, '"USD "0', 'USD 99'],
        [-1234.5, '_("$"* #,##0.00_);_("$"* \\(#,##0.00\\);_("$"* "-"??_);_(@_)', '$(1,234.50)'],
        [0, '_("$"* #,##0.00_);_("$"* \\(#,##0.00\\);_("$"* "-"??_);_(@_)', '$0.00'],
        [-3, '$0.00;[Red]$0.00', '-$3.00'],
        [-3, '$0.00;[Red]-$0.00', '-$3.00'],
        [1.005, '$0.00', '$1.01'],
        [12.3, '\\a $#.00" profit"', 'a $12.30 profit'],
    ])
})

test('does not scale a quoted or escaped percent sign', async () => {
    await check([
        [5, '0"%"', '5%'],
        [5, '0\\%', '5%'],
        [0.5, '"100% of "$0.00', '100% of $0.50'],
    ])
})

test('leaves the stored number when there is no currency or percentage, or the format is not understood', async () => {
    await check([
        [1234567.5, '#,##0.00', '1234567.5'],
        [1234567, 3, '1234567'],
        [1234567, 43, '1234567'],
        [1234567, '$#,##0,,"M"', '1234567'],
        [150, '[>100]$0;$0.00', '150'],
        [0.5, '0.00E+00%', '0.5'],
        [0.75, '# ?/?%', '0.75'],
        [12, '0 "kg"', '12'],
        [12, '$000-000', '12'],
        [0.30000000000000004, 'General', '0.3'],
    ])
})

test('does not assume a symbol for a built-in currency format that the file does not declare', async () => {
    for (const id of [5, 6, 7, 8, 41, 42, 43, 44]) assert.equal(await cell(-1234.5, id), '-1234.5', `built-in ${id}`)

    assert.equal(await cell(-1234.5, '"€"#,##0.00', 44), '-€1,234.50')
})
