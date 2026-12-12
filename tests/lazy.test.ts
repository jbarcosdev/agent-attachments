import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extract, extractPdf } from '../dist/index.js'
import { pdf } from './support/files.ts'

test('loads pdf.js only when a pdf is read', async () => {
    await extract({ data: Buffer.from('hola') })
    assert.equal((globalThis as any).pdfjsLib, undefined)

    await extractPdf(pdf([['Hola']]))
    assert.notEqual((globalThis as any).pdfjsLib, undefined)
})
