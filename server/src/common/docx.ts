// Хамгийн бага .docx (#4): гарчиг, догол мөр, хүснэгт. Протокол ба шүүмжид хангалттай.
// shortcut: загвар (styles.xml) ашиглахгүй, форматыг run бүрт шууд өгнө — тэнхимийн .dotx загвар ирвэл түүнийг дүүргэх рүү шилжинэ.
import JSZip from 'jszip'

export type Block =
  | { h: string; level?: 1 | 2 }
  | { p: string; bold?: boolean; align?: 'center' | 'right'; size?: number }
  | { table: (string | number | null)[][]; widths?: number[] }
  | { gap: true }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Мөр таслалтыг <w:br/> болгоно. size = pt. */
function run(text: string, o: { bold?: boolean; size?: number } = {}) {
  const props = `<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>${o.bold ? '<w:b/>' : ''}<w:sz w:val="${(o.size ?? 12) * 2}"/></w:rPr>`
  return text
    .split('\n')
    .map((line, i) => `<w:r>${props}${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(line)}</w:t></w:r>`)
    .join('')
}

const para = (text: string, o: { bold?: boolean; align?: string; size?: number; after?: number } = {}) =>
  `<w:p><w:pPr><w:spacing w:after="${o.after ?? 120}"/>${o.align ? `<w:jc w:val="${o.align}"/>` : ''}</w:pPr>${run(text, o)}</w:p>`

function table(rows: (string | number | null)[][], widths?: number[]) {
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('')
  const grid = widths ? `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>` : ''
  const tr = rows
    .map(
      (r, ri) =>
        `<w:tr>${r
          .map((c, ci) => `<w:tc><w:tcPr>${widths?.[ci] ? `<w:tcW w:w="${widths[ci]}" w:type="dxa"/>` : ''}</w:tcPr>${para(c == null ? '' : String(c), { bold: ri === 0, size: 11, after: 0 })}</w:tc>`)
          .join('')}</w:tr>`,
    )
    .join('')
  return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${border}</w:tblBorders></w:tblPr>${grid}${tr}</w:tbl>${para('', { after: 0 })}`
}

export async function docx(blocks: Block[]): Promise<Buffer> {
  const body = blocks
    .map((b) => {
      if ('h' in b) return para(b.h, { bold: true, size: b.level === 2 ? 12 : 14, align: b.level === 2 ? undefined : 'center', after: 160 })
      if ('p' in b) return para(b.p, b)
      if ('table' in b) return table(b.table, b.widths)
      return para('')
    })
    .join('')
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
  )
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  )
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="1418" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

/** Content-Disposition: ASCII нөөц нэр + UTF-8 жинхэнэ нэр (RFC 5987). */
export const attachment = (name: string, fallback: string) => `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`
