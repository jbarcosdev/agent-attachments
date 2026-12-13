import { deflateRawSync, deflateSync } from 'node:zlib'

export function zip (parts: Record<string, string>): Buffer {
    const locals: Buffer[] = []
    const directory: Buffer[] = []
    let offset = 0

    for (const [name, content] of Object.entries(parts)) {
        const fileName = Buffer.from(name)
        const raw = Buffer.from(content)
        const data = deflateRawSync(raw)
        const local = Buffer.alloc(30)
        local.writeUInt32LE(0x04034b50, 0)
        local.writeUInt16LE(8, 8)
        local.writeUInt32LE(data.length, 18)
        local.writeUInt32LE(raw.length, 22)
        local.writeUInt16LE(fileName.length, 26)

        const entry = Buffer.alloc(46)
        entry.writeUInt32LE(0x02014b50, 0)
        entry.writeUInt16LE(8, 10)
        entry.writeUInt32LE(data.length, 20)
        entry.writeUInt32LE(raw.length, 24)
        entry.writeUInt16LE(fileName.length, 28)
        entry.writeUInt32LE(offset, 42)

        locals.push(local, fileName, data)
        directory.push(entry, fileName)
        offset += local.length + fileName.length + data.length
    }

    const central = Buffer.concat(directory)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(Object.keys(parts).length, 8)
    end.writeUInt16LE(Object.keys(parts).length, 10)
    end.writeUInt32LE(central.length, 12)
    end.writeUInt32LE(offset, 16)

    return Buffer.concat([...locals, central, end])
}

export function flatePdf (content: Buffer): Buffer {
    const stream = deflateSync(content, { level: 1 })
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>',
    ]
    const head = `%PDF-1.4\n${objects.map((object, index) => `${index + 1} 0 obj\n${object}\nendobj\n`).join('')}5 0 obj\n<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`

    return Buffer.concat([Buffer.from(head), stream, Buffer.from('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF')])
}

export function pdf (pages: string[][]): Buffer {
    const objects: string[] = []
    const kids = pages.map((_, index) => `${4 + index * 2} 0 R`).join(' ')

    objects.push('<< /Type /Catalog /Pages 2 0 R >>')
    objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`)
    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')

    pages.forEach((lines, index) => {
        const stream = lines.map((line, row) => `BT /F1 12 Tf 50 ${750 - row * 16} Td (${line}) Tj ET`).join('\n')

        objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + index * 2} 0 R >>`)
        objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
    })

    let body = '%PDF-1.4\n'
    const offsets = objects.map((object, index) => {
        const offset = body.length
        body += `${index + 1} 0 obj\n${object}\nendobj\n`
        return offset
    })
    const xref = body.length

    body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`
    body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`

    return Buffer.from(body, 'latin1')
}
