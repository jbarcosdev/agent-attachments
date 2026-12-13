import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extract, extractPdf } from '../dist/index.js'
import { pdf } from './support/files.ts'

test('never loads pdf.js in the calling thread', async () => {
    await extract({ data: Buffer.from('hola') })
    assert.equal((globalThis as any).pdfjsLib, undefined)

    await extractPdf(pdf([['Hola']]))
    assert.equal((globalThis as any).pdfjsLib, undefined)
})
