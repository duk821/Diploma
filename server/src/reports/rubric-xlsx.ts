// СҮД (суралцахуйн үр дүн)-ийн шинжилгээний Excel самбар: «Самбар» (KPI, хүчтэй/сайжруулах 5, төлөвийн тархалт),
// «Шалгуур бүрээр» (улирлаар, data bar), «Өгөгдөл» (түүхий мөр — pivot хийхэд).
import ExcelJS from 'exceljs'
import type { RubricRow } from './reports.controller.js'

const STRONG = 80
const WEAK = 60
const BRAND = 'FF3B6BFF'
const HEAD_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7EEF8' } }
const BORDER: Partial<ExcelJS.Borders> = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } }
const SCOPE = { semester: 'Улирал', year: 'Хичээлийн жил', '3y': 'Сүүлийн 3 жил' } as const
const status = (v: number) => (v >= STRONG ? 'Хүчтэй' : v < WEAK ? 'Сайжруулах' : 'Дунд')
const STATUS_FILL: Record<string, string> = { Хүчтэй: 'FFD1FAE5', Дунд: 'FFFEF3C7', Сайжруулах: 'FFFEE2E2' }
const period = (r: { year: string; semester: number }) => `${r.year} · ${r.semester === 1 ? 'I' : 'II'}`

/** Шалгуураар нэгтгэнэ: жигнэсэн дундаж (n-ээр), улирал бүрийн хувь. Өндрөөс нам руу. */
export function summarize(rows: RubricRow[]) {
  const periods = [...new Set(rows.map(period))].sort()
  const map = new Map<string, { stage: string; criterion: string; by: Record<string, number>; sum: number; n: number }>()
  for (const r of rows) {
    const key = `${r.stage}|${r.criterion}`
    const it = map.get(key) ?? { stage: r.stage, criterion: r.criterion, by: {}, sum: 0, n: 0 }
    it.by[period(r)] = r.avg_pct
    it.sum += r.avg_pct * r.n
    it.n += r.n
    map.set(key, it)
  }
  const items = [...map.values()].map((x) => ({ ...x, avg: Math.round((x.sum / x.n) * 10) / 10 })).sort((a, b) => b.avg - a.avg)
  return { periods, items }
}

function header(ws: ExcelJS.Worksheet, values: string[]) {
  const row = ws.addRow(values)
  row.eachCell((c) => {
    c.font = { bold: true }
    c.fill = HEAD_FILL
    c.border = BORDER
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
  })
  row.height = 22
  return row
}

function dataBar(ws: ExcelJS.Worksheet, ref: string) {
  ws.addConditionalFormatting({
    ref,
    rules: [{ type: 'dataBar', priority: 1, minLength: 0, maxLength: 100, gradient: false, cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 100 }], color: { argb: BRAND } } as ExcelJS.DataBarRuleType],
  })
}

export async function rubricWorkbook(rows: RubricRow[], scope: keyof typeof SCOPE, year?: { name: string; semester: number }) {
  const { periods, items } = summarize(rows)
  const wb = new ExcelJS.Workbook()
  wb.creator = 'ДТЯУС'
  const title = `МСМТ · СҮД (суралцахуйн үр дүн)-ийн шинжилгээ · ${year ? `${year.name} ${year.semester === 1 ? 'өвлийн' : 'зуны'} төгсөлт` : ''} · ${SCOPE[scope]}`
  const total = items.reduce((a, x) => a + x.n, 0)
  const avg = total ? Math.round((items.reduce((a, x) => a + x.avg * x.n, 0) / total) * 10) / 10 : 0
  const count = (s: string) => items.filter((x) => status(x.avg) === s).length

  // ---------------------------------------------------------------- Самбар
  const d = wb.addWorksheet('Самбар', { views: [{ showGridLines: false }] })
  d.columns = [{ width: 3 }, { width: 22 }, { width: 40 }, { width: 12 }, { width: 3 }, { width: 22 }, { width: 40 }, { width: 12 }]
  d.mergeCells('B1:H1')
  d.getCell('B1').value = title
  d.getCell('B1').font = { bold: true, size: 14 }
  d.addRow([])
  // KPI картууд: нэр (жижиг) → утга (том)
  const kpis: [string, string | number, string][] = [
    ['Нийт дундаж', `${avg}%`, 'FFEEF3FF'],
    ['Шалгуурын тоо', items.length, 'FFF1F5F9'],
    [`Хүчтэй (≥${STRONG}%)`, count('Хүчтэй'), STATUS_FILL.Хүчтэй],
    [`Сайжруулах (<${WEAK}%)`, count('Сайжруулах'), STATUS_FILL.Сайжруулах],
  ]
  const kpiCols = ['B', 'C', 'F', 'G']
  kpis.forEach(([label, value, fill], i) => {
    const col = kpiCols[i]
    const l = d.getCell(`${col}3`)
    const v = d.getCell(`${col}4`)
    l.value = label
    v.value = value
    l.font = { size: 10, color: { argb: 'FF64748B' }, bold: true }
    v.font = { size: 22, bold: true, color: { argb: 'FF0F172A' } }
    for (const c of [l, v]) {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }
      c.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 }
    }
  })
  d.getRow(4).height = 34
  d.addRow([])

  const top = items.slice(0, Math.min(5, Math.ceil(items.length / 2)))
  const bottom = items.slice(top.length).slice(-5).reverse()
  const listStart = 7
  d.getCell(`B${listStart - 1}`).value = 'Хүчтэй үр дүн — хамгийн өндөр 5'
  d.getCell(`F${listStart - 1}`).value = 'Сайжруулах шаардлагатай — хамгийн бага 5'
  d.getCell(`B${listStart - 1}`).font = d.getCell(`F${listStart - 1}`).font = { bold: true, size: 12 }
  ;[['B', 'C', 'D'], ['F', 'G', 'H']].forEach((cols, side) => {
    ;['Үе шат', 'Шалгуур', 'Дундаж %'].forEach((h, i) => {
      const c = d.getCell(`${cols[i]}${listStart}`)
      c.value = h
      c.font = { bold: true }
      c.fill = HEAD_FILL
      c.border = BORDER
    })
    const list = side === 0 ? top : bottom
    list.forEach((it, i) => {
      const r = listStart + 1 + i
      d.getCell(`${cols[0]}${r}`).value = it.stage
      d.getCell(`${cols[1]}${r}`).value = it.criterion
      d.getCell(`${cols[2]}${r}`).value = it.avg
      for (const col of cols) d.getCell(`${col}${r}`).border = BORDER
      d.getCell(`${cols[1]}${r}`).alignment = { wrapText: true, vertical: 'top' }
    })
    if (list.length) dataBar(d, `${cols[2]}${listStart + 1}:${cols[2]}${listStart + list.length}`)
  })

  // Төлөвийн тархалт
  const distRow = listStart + 8
  d.getCell(`B${distRow}`).value = 'Шалгуурын төлөвийн тархалт'
  d.getCell(`B${distRow}`).font = { bold: true, size: 12 }
  ;['Төлөв', 'Тайлбар', 'Тоо'].forEach((h, i) => {
    const c = d.getCell(`${['B', 'C', 'D'][i]}${distRow + 1}`)
    c.value = h
    c.font = { bold: true }
    c.fill = HEAD_FILL
    c.border = BORDER
  })
  ;[['Хүчтэй', `Дундаж ≥ ${STRONG}%`], ['Дунд', `${WEAK}–${STRONG}%`], ['Сайжруулах', `Дундаж < ${WEAK}%`]].forEach(([s, desc], i) => {
    const r = distRow + 2 + i
    d.getCell(`B${r}`).value = s
    d.getCell(`C${r}`).value = desc
    d.getCell(`D${r}`).value = count(s)
    d.getCell(`B${r}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STATUS_FILL[s] } }
    for (const col of ['B', 'C', 'D']) d.getCell(`${col}${r}`).border = BORDER
  })

  // ---------------------------------------------------------------- Шалгуур бүрээр
  const t = wb.addWorksheet('Шалгуур бүрээр', { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
  t.addRow([title]).font = { bold: true, size: 13 }
  t.addRow([])
  const multi = periods.length > 1
  header(t, ['№', 'Үе шат', 'Шалгуур', ...(multi ? periods : []), 'Дундаж %', 'Үнэлгээний тоо', 'Төлөв'])
  items.forEach((it, i) => {
    const row = t.addRow([i + 1, it.stage, it.criterion, ...(multi ? periods.map((p) => it.by[p] ?? null) : []), it.avg, it.n, status(it.avg)])
    row.eachCell({ includeEmpty: true }, (c) => {
      c.border = BORDER
      c.alignment = { vertical: 'top', wrapText: true }
    })
    row.getCell(row.cellCount).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STATUS_FILL[status(it.avg)] } }
  })
  const avgCol = 4 + (multi ? periods.length : 0)
  const letter = t.getColumn(avgCol).letter
  if (items.length) dataBar(t, `${letter}4:${letter}${3 + items.length}`)
  t.views = [{ state: 'frozen', ySplit: 3 }]
  t.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: avgCol + 2 } }
  t.columns.forEach((c, i) => (c.width = [5, 20, 44][i] ?? 13))

  // ---------------------------------------------------------------- Өгөгдөл
  const raw = wb.addWorksheet('Өгөгдөл')
  header(raw, ['Эх сурвалж', 'Үе шат', 'Шалгуур', 'Хичээлийн жил', 'Улирал', 'Дундаж %', 'Тоо'])
  for (const r of rows) raw.addRow([r.source === 'review' ? 'Шүүмж' : 'Үнэлгээ', r.stage, r.criterion, r.year, r.semester === 1 ? 'I' : 'II', r.avg_pct, r.n])
  raw.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 7 } }
  raw.columns.forEach((c, i) => (c.width = [12, 20, 44, 14, 8, 11, 8][i]))

  return Buffer.from(await wb.xlsx.writeBuffer())
}
