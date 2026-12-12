import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const VERSION = '6.5.438'
const INTEGRITY = 'sha512-vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA=='

const response = await fetch(`https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-${VERSION}.tgz`)
if (!response.ok) throw new Error(`Download failed with status ${response.status}`)

const tarball = Buffer.from(await response.arrayBuffer())
const integrity = `sha512-${createHash('sha512').update(tarball).digest('base64')}`
if (integrity !== INTEGRITY) throw new Error(`Integrity mismatch: ${integrity}`)

const work = mkdtempSync(join(tmpdir(), 'pdfjs-'))
const target = fileURLToPath(new URL('../vendor/pdfjs/', import.meta.url))

try {
    writeFileSync(join(work, 'pdfjs.tgz'), tarball)
    execFileSync('tar', ['-xzf', 'pdfjs.tgz'], { cwd: work })

    const source = join(work, 'package')

    rmSync(target, { recursive: true, force: true })
    mkdirSync(target, { recursive: true })
    cpSync(join(source, 'legacy', 'build', 'pdf.min.mjs'), join(target, 'pdf.min.mjs'))
    cpSync(join(source, 'legacy', 'build', 'pdf.worker.min.mjs'), join(target, 'pdf.worker.min.mjs'))
    cpSync(join(source, 'cmaps'), join(target, 'cmaps'), { recursive: true })
    cpSync(join(source, 'LICENSE'), join(target, 'LICENSE'))
    writeFileSync(join(target, 'VERSION'), `${VERSION}\n`)
} finally {
    rmSync(work, { recursive: true, force: true })
}
