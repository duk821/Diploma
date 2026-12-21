// Дүнгийн тайлангууд (.xlsx), тэнхимийн «Нэгтгэсэн дүн» загвараар: эцсийн тайлан (эцсийн хамгаалалт) ба явцын үнэлгээ.
import ExcelJS from 'exceljs'
import type { Queryable } from '../db/database.js'
import { loadGradebook, progressTable, statsTable, type Gradebook } from '../gradebook/gradebook.controller.js'

const BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin' },
  left: { style: 'thin' },
  bottom: { style: 'thin' },
  right: { style: 'thin' },
}

export async function gradesWorkbook(q: Queryable, yearId: number) {
  const g = await loadGradebook(q, yearId)
  const wb = new ExcelJS.Workbook()
  wb.creator = 'ДТЯУС'
  // Эцсийн тайлан: зөвхөн эцсийн хамгаалалт (тэнхимийн «Нэгтгэсэн дүн» загвар) + эцсийн дүн; бусад үе шат «Явцын үнэлгээ»-нд
  const rows = (await loadSheetRows(q, yearId)).filter((r) => r.code === 'final_defense')
  templateSheet(wb, 'Дүнгийн тайлан', `МСМТ · Дипломын ажлын дүнгийн тайлан · ${term(g)}`, rows, true)

  const cols = { ...g, milestones: g.milestones.filter((m) => m.code === 'final_defense') }
  const st = wb.addWorksheet('Статистик')
  st.addRows(statsTable(cols))
  st.getRow(1).font = { bold: true }
  st.columns.forEach((c) => (c.width = 26))

  return { name: g.year.name, buffer: Buffer.from(await wb.xlsx.writeBuffer()) }
}

/** Явцын үнэлгээ: үзлэг, урьдчилсан хамгаалалт тус бүр нэг хуудас (тэнхимийн загвар) + бүх үе шатын нэгтгэл. */
export async function progressWorkbook(q: Queryable, yearId: number) {
  const g = await loadGradebook(q, yearId)
  const rows = await loadSheetRows(q, yearId)
  const wb = new ExcelJS.Workbook()
  wb.creator = 'ДТЯУС'
  for (const m of g.milestones.filter((x) => x.code !== 'final_defense' && x.code !== 'review')) {
    templateSheet(wb, m.name, `МСМТ · Дипломын ${m.name} · ${term(g)}`, rows.filter((r) => r.milestone_id === m.id), false)
  }
  const table = progressTable(g)
  styledSheet(wb, 'Нэгтгэл', `МСМТ · Дипломын ажлын явцын үнэлгээ · ${term(g)}`, table, [5, 12, 24, 40, 20, ...table[0].slice(4).map(() => 12)])
  return { name: g.year.name, buffer: Buffer.from(await wb.xlsx.writeBuffer()) }
}

interface SheetRow {
  milestone_id: number
  code: string
  name: string
  max_score: number
  room: string
  student_code: string
  full_name: string
  title: string
  type_name: string
  advisor: string | null
  points: number | null
  evals: { name: string; total: number }[]
  final_points: number | null
  letter: string | null
  missing_count: number
  postponed: boolean
}

/** Оюутан бүрээр (баг бол гишүүн тус бүр) үе шат × анги, үнэлэгч бүрийн нийт оноо (зөвхөн илгээсэн). */
async function loadSheetRows(q: Queryable, yearId: number): Promise<SheetRow[]> {
  const { rows } = await q.query<SheetRow>(
    `select m.id as milestone_id, m.code, m.name, m.max_score::float as max_score,
            coalesce(nullif(btrim(ss.room), ''), nullif(btrim(m.room), ''), '') as room,
            u.student_code, u.full_name, t.title, tt.name as type_name, a.full_name as advisor, ms.points::float as points,
            coalesce((select json_agg(json_build_object('name', ev.full_name, 'total', et.total::float) order by ev.full_name)
                        from v_evaluator_totals et join users ev on ev.id = et.evaluator_id
                       where et.project_id = p.id and et.milestone_id = m.id), '[]') as evals,
            g.final_points::float as final_points, g.letter, coalesce(g.missing_count, 0) as missing_count, coalesce(g.postponed, false) as postponed
       from milestones m
       join projects p on p.academic_year_id = m.academic_year_id and p.status = 'approved'
       join project_members pm on pm.project_id = p.id
       join users u on u.id = pm.student_id
       join topics t on t.id = p.topic_id
       join thesis_types tt on tt.code = t.thesis_type
       left join users a on a.id = p.advisor_id
       left join schedule_slots ss on ss.milestone_id = m.id and ss.project_id = p.id
       left join v_milestone_scores ms on ms.project_id = p.id and ms.milestone_id = m.id
       left join v_student_grades g on g.student_id = u.id and g.project_id = p.id
      where m.academic_year_id = $1 and m.code <> 'review'
      order by m.sort_order, 5, ss.starts_at nulls last, u.full_name`,
    [yearId],
  )
  return rows
}

/**
 * Тэнхимийн «Нэгтгэсэн дүн» загвар: анги бүр тусдаа хүснэгт (гарчиг мөр + толгой), багана бүр нэг үнэлэгч,
 * «Нийт оноо» = үнэлэгчдийн нийлбэр, «10 онооноос» = системийн үе шатын оноо (үнэлэгчдийн дундаж хувь) × 10.
 */
function templateSheet(wb: ExcelJS.Workbook, name: string, title: string, rows: SheetRow[], final: boolean) {
  const ws = wb.addWorksheet(name.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31), { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
  const rooms = [...new Set(rows.map((r) => r.room))]
  const evaluators = rooms.map((room) => [...new Set(rows.filter((r) => r.room === room).flatMap((r) => r.evals.map((e) => e.name)))].sort())
  const extra = final ? ['Эцсийн оноо', 'Үсэг', 'Тайлбар'] : []
  const width = 6 + Math.max(0, ...evaluators.map((e) => e.length)) + 2 + extra.length
  ws.mergeCells(1, 1, 1, width)
  ws.getCell(1, 1).value = title
  ws.getCell(1, 1).font = { bold: true, size: 13 }
  ws.getCell(1, 1).alignment = { horizontal: 'center' }
  if (!rows.length) ws.addRow([]).getCell(1).value = 'Оюутан алга'
  rooms.forEach((room, gi) => {
    const evs = evaluators[gi]
    ws.addRow([])
    const caption = ws.addRow([])
    ws.mergeCells(caption.number, 1, caption.number, 6 + evs.length + 2 + extra.length)
    caption.getCell(1).value = `${name}${room ? ` · ${room} анги` : ''}`
    caption.getCell(1).font = { bold: true }
    caption.getCell(1).alignment = { horizontal: 'center' }
    const head = ws.addRow(['№', 'Оюутны код', 'Оюутны нэр', 'Дипломын сэдэв', 'Дипломын төслийн төрөл', 'Удирдагч багш', ...evs, 'Нийт оноо', '10 онооноос', ...extra])
    head.height = 32
    head.eachCell((c) => {
      c.font = { bold: true }
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7EEF8' } }
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
      c.border = BORDER
    })
    rows.filter((r) => r.room === room).forEach((r, i) => {
      const scores = evs.map((n) => r.evals.find((e) => e.name === n)?.total ?? null)
      const sum = r.evals.length ? round(r.evals.reduce((a, e) => a + e.total, 0)) : null
      const ten = r.points == null ? null : round((r.points / r.max_score) * 10, 1)
      const note = r.postponed ? 'Хойшилсон' : r.final_points == null ? `${r.missing_count} үе шат дутуу` : ''
      const row = ws.addRow([i + 1, r.student_code, r.full_name, r.title, r.type_name, r.advisor, ...scores, sum, ten, ...(final ? [r.final_points, r.letter, note] : [])])
      row.eachCell({ includeEmpty: true }, (c) => {
        c.border = BORDER
        c.alignment = { vertical: 'top', wrapText: true }
      })
    })
  })
  ws.columns.forEach((c, i) => (c.width = [5, 12, 24, 44, 22, 18][i] ?? 12))
}

const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d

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
