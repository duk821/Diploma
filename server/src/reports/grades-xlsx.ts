// Үзлэг/хамгаалалтын дүнгийн Excel: тэнхимийн «Дипломын үзлэг … sem.xlsx» загвар.
//  · Багш бүрийн хуудас: төрөл бүрийн рубрик (шалгуур × түвшний тайлбар), оюутан бүр нэг багана, SUM.
//  · «Дипломын сэдвүүд»: анги бүрээр хуваарь (эхлэх, дуусах).
//  · «Санал зөвлөмж өгөх»: оюутан × багшийн санал зөвлөмж (үнэлгээний feedback).
//  · «Нэгтгэл»: төрөл бүрээр шалгуур × (оюутан × багш), багшийн хуудас руу томьёо, оюутан бүрийн дундаж.
//  · «Нэгтгэсэн дүн»: анги бүрээр, багшийн хуудсуудын нийлбэр рүү томьёо, «Авсан оноо», «<үзлэгийн жин> оноо авахаас».
// Явцын үнэлгээ: үзлэг тус бүр нэг файл; эцсийн тайлан: эцсийн хамгаалалтын файл.
import ExcelJS from 'exceljs'
import type { Queryable } from '../db/database.js'
import { notFound } from '../common/errors.js'

type Fill = ExcelJS.Fill
const THIN: Partial<ExcelJS.Borders> = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } }
const fill = (theme: number, tint?: number): Fill => ({ type: 'pattern', pattern: 'solid', fgColor: tint ? { theme, tint } : { theme } } as Fill)
const arial = (size = 11, bold = false): Partial<ExcelJS.Font> => ({ name: 'Arial', family: 2, size, bold, color: { theme: 1 } })
const calibri = (bold = false): Partial<ExcelJS.Font> => ({ name: 'Calibri', family: 2, scheme: 'minor', size: 11, bold, color: { theme: 1 } })

interface Project {
  id: number
  title: string
  thesis_type: string
  type_name: string
  advisor: string | null
  room: string
  starts_at: string | null
  ends_at: string | null
  postponed: boolean
  members: { code: string; name: string }[]
}
interface Criterion {
  id: number
  thesis_type: string
  name: string
  max_score: number
  levels: { label: string; min_score: number; max_score: number; description: string }[]
}
interface Evaluation {
  project_id: number
  evaluator_id: number
  evaluator: string
  feedback: string
  scores: Record<string, number>
}

/** Ганц үзлэг/хамгаалалтын загвартай файл. */
export async function milestoneWorkbook(q: Queryable, milestoneId: number) {
  const ms = await q.query<{ id: number; name: string; year: string; weight: number }>(
    `select m.id, m.name, y.name as year, m.max_score::float as weight from milestones m join academic_years y on y.id = m.academic_year_id where m.id = $1`,
    [milestoneId],
  )
  const m = ms.rows[0]
  if (!m) throw notFound('Үзлэг олдсонгүй.')
  const [projects, criteria, evaluations] = await Promise.all([
    q.query<Project>(
      `select p.id, t.title, criteria_type(m.id, t.thesis_type) as thesis_type, tt.name as type_name, a.full_name as advisor,
              coalesce(nullif(btrim(ss.room), ''), nullif(btrim(m.room), ''), '') as room, ss.starts_at, ss.ends_at,
              project_postponed(p.id) as postponed,
              (select json_agg(json_build_object('code', u.student_code, 'name', u.full_name) order by pm.is_leader desc, u.full_name)
                 from project_members pm join users u on u.id = pm.student_id where pm.project_id = p.id) as members
         from milestones m
         join projects p on p.academic_year_id = m.academic_year_id and p.status = 'approved'
         join topics t on t.id = p.topic_id
         join thesis_types tt on tt.code = t.thesis_type
         left join users a on a.id = p.advisor_id
         left join schedule_slots ss on ss.milestone_id = m.id and ss.project_id = p.id
        where m.id = $1
        order by 6, ss.starts_at nulls last, t.title`,
      [milestoneId],
    ),
    q.query<Criterion>(
      `select c.id, c.thesis_type, c.name, c.max_score::float as max_score,
              coalesce((select json_agg(json_build_object('label', r.label, 'min_score', r.min_score::float, 'max_score', r.max_score::float,
                                                          'description', r.description) order by r.max_score desc)
                          from rubric_levels r where r.criterion_id = c.id), '[]') as levels
         from criteria c where c.milestone_id = $1 order by c.thesis_type, c.sort_order`,
      [milestoneId],
    ),
    q.query<Evaluation>(
      `select e.project_id, e.evaluator_id, u.full_name as evaluator, e.feedback,
              coalesce((select json_object_agg(s.criterion_id, s.score::float) from evaluation_scores s where s.evaluation_id = e.id), '{}') as scores
         from evaluations e join users u on u.id = e.evaluator_id
        where e.milestone_id = $1 and e.status = 'submitted'
        order by u.full_name`,
      [milestoneId],
    ),
  ])

  const wb = new ExcelJS.Workbook()
  wb.creator = 'ДТЯУС'
  const title = (room: string) => `  Диплом ${m.name}${room ? ` ${room} тоот` : ''}`
  const rooms = [...new Set(projects.rows.map((p) => p.room))]
  const byType = new Map<string, Criterion[]>()
  for (const c of criteria.rows) byType.set(c.thesis_type, [...(byType.get(c.thesis_type) ?? []), c])
  const maxTotal = (p: Project) => (byType.get(p.thesis_type) ?? []).reduce((a, c) => a + c.max_score, 0)
  const typeName = new Map(projects.rows.map((p) => [p.thesis_type, p.type_name]))

  // 1. Багш бүрийн хуудас; нийлбэрийн нүдийг «Нэгтгэсэн дүн»-д томьёогоор холбоно
  const sumCell = new Map<string, { ref: string; value: number }>() // `${evaluator_id}:${project_id}`
  const scoreCell = new Map<string, { ref: string; value: number | null }>() // `${evaluator_id}:${project_id}:${criterion_id}`
  const sheetNames = new Set<string>()
  const evaluators = [...new Map(evaluations.rows.map((e) => [e.evaluator_id, e.evaluator])).entries()]
  for (const [evaluatorId, evaluator] of evaluators) {
    const ws = wb.addWorksheet(uniqueName(sheetNames, shortName(evaluator)), { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
    const mine = evaluations.rows.filter((e) => e.evaluator_id === evaluatorId)
    const types = [...new Set(projects.rows.filter((p) => mine.some((e) => e.project_id === p.id)).map((p) => p.thesis_type))]
    let r = 1
    let levelCols = 4
    for (const type of types) {
      const crit = byType.get(type) ?? []
      const levels = crit[0]?.levels.length ? crit[0].levels : DEFAULT_LEVELS
      levelCols = Math.max(levelCols, levels.length)
      const list = projects.rows.filter((p) => p.thesis_type === type && mine.some((e) => e.project_id === p.id))
      const first = 3 + levels.length // эхний оюутны багана
      ws.mergeCells(r, 2, r, 2 + levels.length)
      const t = ws.getCell(r, 2)
      t.value = `${typeName.get(type) ?? type}: Диплом ${genitive(m.name)} үнэлгээний рубрик`
      t.font = arial(14, true)
      t.alignment = { horizontal: 'center', vertical: 'middle' }
      ws.getRow(r).height = 17.65
      ws.getCell(r + 2, 2).value = `Багш: ${evaluator}`
      ws.getCell(r + 2, 2).font = arial(10)
      const h = ws.getRow(r + 3)
      h.values = ['№', 'Шалгуур', ...levels.map((l) => `${l.label} (${l.min_score === l.max_score ? fmt(l.max_score) : `${fmt(l.min_score)}–${fmt(l.max_score)}`})`), ...list.map(studentLabel)]
      h.height = 37.5
      h.eachCell((c, i) => {
        c.font = i >= first ? { ...arial(11, true), color: { argb: 'FF000000' } } : arial(11, true)
        c.fill = fill(i >= first ? 9 : 7)
        c.alignment = i === 1 ? { vertical: 'middle' } : { horizontal: i >= first ? 'left' : 'center', vertical: 'middle', wrapText: true }
        c.border = THIN
      })
      crit.forEach((c, k) => {
        const row = ws.getRow(r + 4 + k)
        row.values = [k + 1, c.name, ...levels.map((l) => c.levels.find((x) => x.label === l.label)?.description ?? ''), ...list.map((p) => mine.find((e) => e.project_id === p.id)?.scores[c.id] ?? null)]
        list.forEach((p, j) => scoreCell.set(`${evaluatorId}:${p.id}:${c.id}`, { ref: `${quote(ws.name)}!${ws.getColumn(first + j).letter}${r + 4 + k}`, value: mine.find((e) => e.project_id === p.id)?.scores[c.id] ?? null }))
        row.height = 60
        for (let i = 1; i < first + list.length; i++) {
          const cell = row.getCell(i)
          cell.border = THIN
          if (i <= 2) {
            cell.font = arial(11, i === 2)
            cell.fill = fill(5, 0.7999816888943144)
            cell.alignment = { horizontal: 'left', vertical: 'top', wrapText: true }
          } else if (i < first) {
            cell.font = arial(11)
            cell.alignment = { horizontal: 'left', vertical: 'top', wrapText: true }
          } else {
            cell.font = arial(12)
            cell.fill = fill(9, 0.7999816888943144)
          }
        }
      })
      const sumRow = r + 4 + crit.length
      list.forEach((p, j) => {
        const col = first + j
        const letter = ws.getColumn(col).letter
        const value = round(crit.reduce((a, c) => a + (mine.find((e) => e.project_id === p.id)?.scores[c.id] ?? 0), 0))
        const cell = ws.getCell(sumRow, col)
        cell.value = { formula: `SUM(${letter}${r + 4}:${letter}${sumRow - 1})`, result: value }
        cell.font = arial(11)
        sumCell.set(`${evaluatorId}:${p.id}`, { ref: `${quote(ws.name)}!${letter}${sumRow}`, value })
      })
      r = sumRow + 2
    }
    ws.columns.forEach((c, i) => (c.width = i === 0 ? 3 : i === 1 ? 24.27 : i < 2 + levelCols ? 30 : 16.13))
  }

  // 2. Дипломын сэдвүүд: анги бүрээр хуваарь
  const topics = wb.addWorksheet('Дипломын сэдвүүд')
  let tr = 1
  for (const room of rooms) {
    caption(topics.getCell(tr, 4), title(room))
    topics.getRow(tr).height = 20.65
    const h = topics.getRow(tr + 1)
    h.values = ['№', 'Оюутны код', 'Оюутны нэр', 'Дипломын сэдэв', 'Дипломын төслийн төрөл', 'Удирдагч багш', 'Эхлэх', 'Дуусах']
    h.height = 29.25
    h.eachCell((c, i) => {
      c.font = { ...arial(11, true), color: { argb: 'FF000000' } }
      c.fill = fill(9)
      c.alignment = { horizontal: i === 1 ? 'center' : 'left', vertical: 'middle', wrapText: true }
      c.border = THIN
    })
    tr += 2
    let n = 0
    for (const p of projects.rows.filter((x) => x.room === room)) {
      for (const s of p.members) {
        const row = topics.getRow(tr++)
        row.values = [++n, s.code, s.name, p.title, p.type_name, p.advisor, time(p.starts_at), time(p.ends_at), p.postponed ? 'хойшилсон' : null]
        row.height = 27
        for (let i = 1; i <= 8; i++) {
          const c = row.getCell(i)
          c.border = THIN
          c.font = arial(11, i >= 7)
          if (i >= 7) c.numFmt = 'h:mm'
          else c.alignment = { horizontal: i === 1 ? 'center' : 'left', vertical: 'middle', wrapText: true }
        }
      }
    }
    tr++
  }
  ;[6.27, 14, 17.27, 58.73, 27.86, 17.73, 10.73, 10.73].forEach((w, i) => (topics.getColumn(i + 1).width = w))

  // 3. Санал зөвлөмж өгөх: оюутан бүр нэг мөр, багш бүр нэг багана
  const advice = wb.addWorksheet('Санал зөвлөмж өгөх', { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
  caption(advice.getCell(1, 4), title(''))
  const ah = advice.getRow(2)
  ah.values = ['№', 'Оюутны код', 'Оюутны нэр', 'Дипломын сэдэв', 'Дипломын төслийн төрөл', 'Удирдагч багш', ...evaluators.map(([, n]) => lastName(n))]
  ah.height = 28.5
  ah.eachCell((c) => {
    c.font = { ...arial(11, true), color: { argb: 'FF000000' } }
    c.fill = fill(4, 0.7999816888943144)
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    c.border = THIN
  })
  let ar = 3
  for (const p of projects.rows) {
    const notes = evaluators.map(([id]) => evaluations.rows.find((e) => e.project_id === p.id && e.evaluator_id === id)?.feedback.trim() || null)
    if (p.postponed && !notes.some(Boolean)) notes[0] = 'хойшилсон'
    for (const s of p.members) {
      const row = advice.getRow(ar)
      row.values = [ar - 2, s.code, s.name, p.title, p.type_name, p.advisor, ...notes]
      for (let i = 1; i <= 6 + evaluators.length; i++) {
        const c = row.getCell(i)
        c.border = THIN
        c.font = arial(11)
        c.alignment = { horizontal: i === 1 ? 'center' : 'left', vertical: 'top', wrapText: true }
      }
      ar++
    }
  }
  ;[6.27, 14, 17.27, 58.73, 27.86, 17.73, ...evaluators.map(() => 40)].forEach((w, i) => (advice.getColumn(i + 1).width = w))

  // 4. Нэгтгэл: төрөл бүрээр шалгуур × (оюутан × багш), багшийн хуудас руу томьёо; оюутан бүрийн доор дундаж
  const cmp = wb.addWorksheet('Нэгтгэл', { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
  let cr = 1
  let cmpLevels = 4
  for (const type of [...new Set(projects.rows.map((p) => p.thesis_type))]) {
    const crit = byType.get(type) ?? []
    const list = projects.rows
      .filter((p) => p.thesis_type === type)
      .map((p) => ({ p, evs: evaluators.filter(([id]) => sumCell.has(`${id}:${p.id}`)) }))
      .filter((x) => x.evs.length)
    if (!crit.length || !list.length) continue
    const levels = crit[0].levels.length ? crit[0].levels : DEFAULT_LEVELS
    cmpLevels = Math.max(cmpLevels, levels.length)
    const first = 3 + levels.length
    const last = first + list.reduce((a, x) => a + x.evs.length, 0) - 1
    cmp.mergeCells(cr, 2, cr, 2 + levels.length)
    const t = cmp.getCell(cr, 2)
    t.value = `${typeName.get(type) ?? type}: Диплом ${genitive(m.name)} үнэлгээний рубрик`
    t.font = arial(14, true)
    t.alignment = { horizontal: 'center', vertical: 'middle' }
    const head = cmp.getRow(cr + 3)
    head.values = ['№', 'Шалгуур', ...levels.map((l) => `${l.label} (${l.min_score === l.max_score ? fmt(l.max_score) : `${fmt(l.min_score)}–${fmt(l.max_score)}`})`)]
    head.height = 37.5
    let col = first
    for (const { p, evs } of list) {
      if (evs.length > 1) cmp.mergeCells(cr + 3, col, cr + 3, col + evs.length - 1)
      cmp.getCell(cr + 3, col).value = p.members.map((s) => s.name).join('\n')
      evs.forEach(([, n], k) => {
        const c = cmp.getCell(cr + 2, col + k)
        c.value = lastName(n)
        c.font = arial(10)
        c.alignment = { horizontal: 'center' }
      })
      col += evs.length
    }
    for (let i = 1; i <= last; i++) {
      const c = head.getCell(i)
      c.font = i >= first ? { ...arial(11, true), color: { argb: 'FF000000' } } : arial(11, true)
      c.fill = fill(i >= first ? 9 : 7)
      c.alignment = i === 1 ? { vertical: 'middle' } : { horizontal: 'center', vertical: 'middle', wrapText: true }
      c.border = THIN
    }
    crit.forEach((c, k) => {
      const row = cmp.getRow(cr + 4 + k)
      row.values = [k + 1, c.name, ...levels.map((l) => c.levels.find((x) => x.label === l.label)?.description ?? '')]
      row.height = 60
      let j = first
      for (const { p, evs } of list)
        for (const [id] of evs) {
          const s = scoreCell.get(`${id}:${p.id}:${c.id}`)
          if (s) row.getCell(j).value = { formula: s.ref, result: s.value ?? undefined } as ExcelJS.CellFormulaValue
          j++
        }
      for (let i = 1; i <= last; i++) {
        const cell = row.getCell(i)
        cell.border = THIN
        cell.font = i < first ? arial(11, i === 2) : arial(12)
        if (i <= 2) cell.fill = fill(5, 0.7999816888943144)
        else if (i >= first) cell.fill = fill(9, 0.7999816888943144)
        if (i < first) cell.alignment = { horizontal: 'left', vertical: 'top', wrapText: true }
      }
    })
    const sumRow = cr + 4 + crit.length
    col = first
    for (const { p, evs } of list) {
      evs.forEach(([id], k) => {
        const letter = cmp.getColumn(col + k).letter
        const c = cmp.getCell(sumRow, col + k)
        c.value = { formula: `SUM(${letter}${cr + 4}:${letter}${sumRow - 1})`, result: sumCell.get(`${id}:${p.id}`)!.value }
        c.font = arial(11)
      })
      const end = col + evs.length - 1
      const avg = cmp.getCell(sumRow + 1, end)
      avg.value = { formula: `AVERAGE(${cmp.getColumn(col).letter}${sumRow}:${cmp.getColumn(end).letter}${sumRow})`, result: round(evs.reduce((a, [id]) => a + sumCell.get(`${id}:${p.id}`)!.value, 0) / evs.length) }
      avg.font = arial(11, true)
      avg.numFmt = '0.0'
      col = end + 1
    }
    cr = sumRow + 3
  }
  for (let i = 1; i <= Math.max(cmp.columnCount, 2 + cmpLevels); i++) cmp.getColumn(i).width = i === 1 ? 3 : i === 2 ? 21 : i <= 2 + cmpLevels ? 27 : 9

  // 5. Нэгтгэсэн дүн: анги бүрээр, үнэлэгч бүр нэг багана (багшийн хуудас руу томьёо)
  const sum = wb.addWorksheet('Нэгтгэсэн дүн', { pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
  let sr = 1
  let widest = 0
  for (const room of rooms) {
    const list = projects.rows.filter((x) => x.room === room)
    const evs = evaluators.filter(([id]) => list.some((p) => sumCell.has(`${id}:${p.id}`)))
    widest = Math.max(widest, evs.length)
    caption(sum.getCell(sr, 4), title(room))
    sum.getRow(sr).height = 17.65
    const h = sum.getRow(sr + 1)
    const total = 7 + evs.length // «Авсан оноо» багана
    h.values = ['№', 'Оюутны код', 'Оюутны нэр', 'Дипломын сэдэв', 'Дипломын төслийн төрөл', 'Удирдагч багш', ...evs.map(([, n]) => lastName(n)), 'Авсан оноо', `${fmt(m.weight)} оноо авахаас`]
    h.height = 28.5
    h.eachCell((c, i) => {
      c.border = THIN
      if (i <= 6) {
        c.font = { ...arial(11, true), color: { argb: 'FF000000' } }
        c.fill = fill(4, 0.7999816888943144)
        c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
      } else if (i < total) {
        c.font = calibri(true)
        c.fill = fill(4, 0.7999816888943144)
        c.alignment = { horizontal: 'center', vertical: 'middle' }
      } else {
        c.font = calibri(true)
        c.alignment = { horizontal: 'center', wrapText: true }
      }
    })
    sr += 2
    let n = 0
    for (const p of list) {
      const links = evs.map(([id]) => sumCell.get(`${id}:${p.id}`))
      for (const s of p.members) {
        const row = sum.getRow(sr)
        const first = sum.getColumn(7).letter
        const last = sum.getColumn(total - 1).letter
        const got = links.filter((l) => l).map((l) => l!.value)
        const k = round(got.reduce((a, v) => a + v, 0))
        const range = `${first}${sr}:${last}${sr}`
        const kRef = `${sum.getColumn(total).letter}${sr}`
        row.values = [
          ++n, s.code, s.name, p.title, p.type_name, p.advisor,
          ...links.map((l) => (l ? { formula: l.ref, result: l.value } : null)),
          evs.length ? { formula: `SUM(${range})`, result: k } : null,
          evs.length && got.length ? { formula: `${m.weight}*${kRef}/(${maxTotal(p)}*COUNT(${range}))`, result: (m.weight * k) / (maxTotal(p) * got.length) } : null,
        ]
        row.height = 27
        for (let i = 1; i <= total + 1; i++) {
          const c = row.getCell(i)
          c.border = THIN
          if (i <= 6) {
            c.font = i === 1 || i === 4 ? { ...arial(11), color: { argb: 'FF000000' } } : arial(11)
            c.alignment = { horizontal: i === 1 ? 'center' : 'left', vertical: 'middle', wrapText: true }
          } else c.font = calibri()
        }
        row.getCell(total + 1).numFmt = '0.0'
        sr++
      }
    }
  }
  ;[6.27, 14, 17.27, 59.73, 26.27, 15.6, ...Array(widest).fill(12.46), 11.33, 10.6].forEach((w, i) => (sum.getColumn(i + 1).width = w))

  return { name: `${m.name} - ${m.year}`, buffer: Buffer.from(await wb.xlsx.writeBuffer()) }
}

/** Нарийн бичиг рубрикийн түвшин тохируулаагүй үед (0–4 оноо, src/components/RubricLevel.tsx-ийн нэр). */
const DEFAULT_LEVELS: Criterion['levels'] = [
  { label: 'Маш сайн', min_score: 4, max_score: 4, description: '' },
  { label: 'Сайн', min_score: 3, max_score: 3, description: '' },
  { label: 'Дунд', min_score: 2, max_score: 2, description: '' },
  { label: 'Хангалтгүй', min_score: 0, max_score: 1, description: '' },
]

function caption(c: ExcelJS.Cell, text: string) {
  c.value = text
  c.font = arial(14, true)
}
/** «Д.Хулан» → «Хулан», «Амарбаясгалан Ууганбаяр» → «Ууганбаяр» (загварын багшийн нэр). */
const lastName = (n: string) => n.split(/[.\s]+/).filter(Boolean).at(-1) ?? n
const shortName = (n: string) => lastName(n).replace(/[:\\/?*[\]]/g, ' ').slice(0, 31)
const RESERVED = ['Дипломын сэдвүүд', 'Санал зөвлөмж өгөх', 'Нэгтгэл', 'Нэгтгэсэн дүн']
function uniqueName(used: Set<string>, base: string) {
  let name = base
  for (let i = 2; used.has(name.toLowerCase()) || RESERVED.includes(name); i++) name = `${base.slice(0, 28)} ${i}`
  used.add(name.toLowerCase())
  return name
}
const quote = (sheet: string) => (/^[\p{L}\d_]+$/u.test(sheet) ? sheet : `'${sheet.replace(/'/g, "''")}'`)
const studentLabel = (p: Project) => p.members.map((s) => `${s.code} ${s.name}`).join('\n')
/** «I үзлэг» → «I үзлэгийн», «Урьдчилсан хамгаалалт» → «Урьдчилсан хамгаалалтын». */
const genitive = (n: string) => (n.endsWith('т') ? `${n}ын` : n.endsWith('г') ? `${n}ийн` : `${n}-ийн`)
const fmt = (v: number) => String(Math.round(v * 100) / 100)
const round = (v: number) => Math.round(v * 100) / 100
/** Хуваарийн цаг УБ-аар, Excel-ийн өдрийн хэсэг (h:mm). */
function time(ts: string | null) {
  if (!ts) return null
  const [h, mi] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ulaanbaatar', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ts)).split(':').map(Number)
  return (h * 60 + mi) / 1440
}
