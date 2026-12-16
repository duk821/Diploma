// Цагийн тооцоо (.xlsx): тэнхимийн «Diploma_Цагийн-тооцоо» загварын бүтэц, хэв маягаар (Times New Roman 11, хэвтээ,
// A–M багана, SUM томьёо, «Боловсруулсан / Хянасан» гарын үсэг).
import ExcelJS from 'exceljs'
import type { FinalReport, WorkloadKey } from './final-report.js'
import { shortName } from '../defense/protocol.js'

const COLS: [WorkloadKey, string][] = [
  ['topic_discussion', 'Сэдвийн хэлэлцүүлэг'], ['insp1', 'Үзлэг-1'], ['insp2', 'Үзлэг-2'], ['insp3', 'Үзлэг-3'], ['pre_defense', 'Урьдчилсан хамгаалалт'],
  ['final_defense', 'Жинхэнэ хамгаалалт'], ['review', 'Дипломын шүүмж'], ['chair', 'Комиссын дарга'], ['secretary', 'Нарийн бичиг'], ['advisor', 'Ментор багш'],
]
const WIDTHS = [3, 13.875, 11, 7.375, 7.875, 7.5, 11.125, 10.625, 9.125, 9.625, 8.125, 9, 8.875]
const FONT = { name: 'Times New Roman', size: 11 }
const THIN = { style: 'thin' as const }
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN }
const MONTH = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return `${y} оны ${m}-р сарын ${d}`
}

export async function workloadWorkbook(d: FinalReport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'ДТЯУС'
  const ws = wb.addWorksheet('Sheet1', { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
  ws.columns = WIDTHS.map((width) => ({ width }))
  const sem = d.year.semester === 1 ? '1' : '2'

  ws.getCell('A1').value = 'ДИПЛОМ ХАМГААЛАЛТЫН ЦАГИЙН ТООЦОО '
  ws.mergeCells('G1:M1')
  ws.getCell('G1').value = `${d.year.name} ОНЫ ${sem}-Р УЛИРАЛ`
  ws.getCell('G1').alignment = { horizontal: 'right' }
  for (const [row, text] of [
    [3, 'МЭДЭЭЛЛИЙН СИСТЕМИЙН МЕНЕЖМЕНТИЙН ТЭНХИМ'],
    [4, `${d.year.name} ОНЫ ${sem}-Р СЕМЕСТРИЙН ДИПЛОМЫН ТӨСЛИЙН ХАМГААЛАЛТЫН`],
    [5, `ЦАГИЙН ТООЦОО${d.form.report_date ? ` / ${MONTH(d.form.report_date)}/` : ''}`],
  ] as const) {
    ws.mergeCells(row, 1, row, 13)
    const c = ws.getCell(row, 1)
    c.value = text
    c.font = { ...FONT, bold: true }
    c.alignment = { horizontal: 'center' }
  }

  const head = ws.getRow(7)
  head.values = ['№', 'Багшийн нэр', ...COLS.map(([, l]) => l), 'Нийт тооцох кредит']
  head.height = 38.25
  head.eachCell((c) => {
    c.font = { ...FONT, bold: true }
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    c.border = BORDER
  })

  const first = 8
  d.workload.forEach((w, i) => {
    const r = first + i
    const row = ws.getRow(r)
    row.values = [i + 1, w.name, ...COLS.map(([k]) => (w.cells[k] ? w.cells[k] : null))]
    row.getCell(13).value = { formula: `SUM(C${r}:L${r})`, result: w.total }
    for (let c = 1; c <= 13; c++) {
      const cell = row.getCell(c)
      cell.font = FONT
      cell.border = BORDER
      cell.alignment = { horizontal: c === 2 ? 'left' : 'center' }
    }
  })
  const last = first + d.workload.length - 1
  const sumRow = ws.getRow(last + 1)
  sumRow.getCell(2).value = 'Нийт'
  sumRow.getCell(13).value = { formula: `SUM(M${first}:M${Math.max(first, last)})`, result: Math.round(d.workload.reduce((s, w) => s + w.total, 0) * 100) / 100 }
  sumRow.eachCell((c) => (c.font = { ...FONT, bold: true }))
  sumRow.getCell(13).alignment = { horizontal: 'center' }

  const sign = (p: { full_name: string } | null) => (p ? shortName(p.full_name) : '')
  const s1 = ws.getCell(last + 3, 5)
  s1.value = `БОЛОВСРУУЛСАН : ......................... ${sign(d.prepared_by)} /МСМТ/`
  const s2 = ws.getCell(last + 4, 5)
  s2.value = `ХЯНАСАН : ........................................ ${sign(d.reviewed_by)} /МСМТ-ийн эрхлэгч/`
  for (const c of [ws.getCell('A1'), ws.getCell('G1'), s1, s2]) c.font = FONT

  return Buffer.from(await wb.xlsx.writeBuffer())
}
