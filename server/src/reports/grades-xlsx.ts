// Эцсийн тайлангийн Excel хувилбар: үнэлгээнээс автоматаар нэгтгэсэн дүн (v_milestone_scores → v_student_grades).
// «Дүнгийн нэгтгэл» хуудас хасагдсан тул дүнг эндээс татна.
import ExcelJS from 'exceljs'
import type { Queryable } from '../db/database.js'
import { loadGradebook, progressTable, statsTable, summaryTable, type Gradebook } from '../gradebook/gradebook.controller.js'

const BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin' },
  left: { style: 'thin' },
  bottom: { style: 'thin' },
  right: { style: 'thin' },
}

export async function gradesWorkbook(q: Queryable, yearId: number) {
  const g = await loadGradebook(q, yearId)
  // Эцсийн тайлан: зөвхөн эцсийн хамгаалалтын оноо + эцсийн дүн; бусад үе шат «Явцын үнэлгээ» тайланд
  const cols = { ...g, milestones: g.milestones.filter((m) => m.code === 'final_defense') }
  const wb = new ExcelJS.Workbook()
  wb.creator = 'ДТЯУС'
  styledSheet(wb, 'Дүнгийн тайлан', `МСМТ · Дипломын ажлын дүнгийн тайлан · ${term(g)}`, summaryTable(cols), [5, 12, 24, 40, 20, ...cols.milestones.map(() => 12), 9, 7, 11, 8, 18])

  const st = wb.addWorksheet('Статистик')
  st.addRows(statsTable(cols))
  st.getRow(1).font = { bold: true }
  st.columns.forEach((c) => (c.width = 26))

  return { name: g.year.name, buffer: Buffer.from(await wb.xlsx.writeBuffer()) }
}

/** Явцын үнэлгээний тайлан: дүнгийн тайлантай ижил загвар, эцсийн хамгаалалтаас бусад үе шат. */
export async function progressWorkbook(q: Queryable, yearId: number) {
  const g = await loadGradebook(q, yearId)
  const table = progressTable(g)
  const wb = new ExcelJS.Workbook()
  wb.creator = 'ДТЯУС'
  styledSheet(wb, 'Явцын үнэлгээ', `МСМТ · Дипломын ажлын явцын үнэлгээ · ${term(g)}`, table, [5, 12, 24, 40, 20, ...table[0].slice(4).map(() => 12)])
  return { name: g.year.name, buffer: Buffer.from(await wb.xlsx.writeBuffer()) }
}

const term = (g: Gradebook) => `${g.year.name} оны ${g.year.semester === 1 ? 'өвлийн' : 'зуны'} төгсөлт`

function styledSheet(wb: ExcelJS.Workbook, name: string, title: string, [header, ...rows]: unknown[][], widths: number[]) {
  const ws = wb.addWorksheet(name, { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
  const width = header.length + 1
  ws.mergeCells(1, 1, 1, width)
  ws.getCell(1, 1).value = title
  ws.getCell(1, 1).font = { bold: true, size: 13 }
  ws.getCell(1, 1).alignment = { horizontal: 'center' }
  ws.addRow([])
  const head = ws.addRow(['№', ...header])
  head.eachCell((c) => {
    c.font = { bold: true }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7EEF8' } }
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
    c.border = BORDER
  })
  head.height = 32
  rows.forEach((r, i) => {
    const row = ws.addRow([i + 1, ...r])
    row.eachCell({ includeEmpty: true }, (c) => {
      c.border = BORDER
      c.alignment = { vertical: 'top', wrapText: true }
    })
  })
  ws.views = [{ state: 'frozen', ySplit: 3 }]
  ws.columns.forEach((c, i) => (c.width = widths[i] ?? 12))
}
