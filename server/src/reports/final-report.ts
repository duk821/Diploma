// Дипломын хамгаалалтын эцсийн тайлан: өгөгдөл цуглуулах ба тэнхимийн загвараар .docx үүсгэх.
// Загвар: assets/final-report-template.docx (тэнхимийн «МСМТ Дипломын хамгаалалт тайлан»-аас бэлтгэсэн; нүүр хуудас,
// лого, стиль, хөл, статик текст хэвээр). Динамик хэсэг нь {{нэр}} placeholder, хүснэгтүүд нь {{TABLE:…}}.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import type { Queryable } from '../db/database.js'
import { notFound } from '../common/errors.js'
import { shortName } from '../defense/protocol.js'

export const FINAL_REPORT_TEMPLATE = fileURLToPath(new URL('../../assets/final-report-template.docx', import.meta.url))

export interface FinalReportForm {
  report_date: string | null
  decree_date: string | null
  decree_no: string
  topic_discussion_date: string | null
  inspection_rooms: string
  talk_minutes: number
  course_code: string
}
export interface StudentRow { code: string; name: string; topic: string; type: string; advisor: string; reviewer: string }
export interface GradeRow { code: string; last_name: string; first_name: string; points: number | null; letter: string | null }
export type WorkloadKey = 'topic_discussion' | 'insp1' | 'insp2' | 'insp3' | 'pre_defense' | 'final_defense' | 'review' | 'chair' | 'secretary' | 'advisor'
/** cells = эцсийн утга (засвар орсон), auto = системийн тооцоо, edited = нарийн бичиг гараар зассан баганууд. */
export interface WorkloadRow { user_id: number; name: string; cells: Record<WorkloadKey, number>; auto: Record<WorkloadKey, number>; edited: WorkloadKey[]; total: number }
export type WorkloadOverrides = Record<string, Partial<Record<WorkloadKey, number>>>
export const WORKLOAD_KEYS: WorkloadKey[] = ['topic_discussion', 'insp1', 'insp2', 'insp3', 'pre_defense', 'final_defense', 'review', 'chair', 'secretary', 'advisor']
export interface FinalReport {
  year: { id: number; name: string; semester: number }
  form: FinalReportForm & { saved: boolean }
  prepared_by: { full_name: string; position: string | null } | null
  students: StudentRow[]
  thesis_types: string[]
  schedule: { label: string; date: string | null }[]
  committee: { full_name: string; role: string; position: string | null; organization: string | null }[]
  final: { room: string | null; date: string | null; time: string | null }
  grades: GradeRow[]
  breakdown: string
  workload: WorkloadRow[]
  reviewed_by: { full_name: string; position: string | null } | null
  rates_missing: string[]
  warnings: string[]
}

const DEFAULT_FORM: FinalReportForm = { report_date: null, decree_date: null, decree_no: '', topic_discussion_date: null, inspection_rooms: '', talk_minutes: 15, course_code: 'ISFP431' }
const TYPE_ORDER = ['research', 'development', 'analysis_design', 'innovation', 'certificate'] // загварын дараалал
const RATE_LABEL: Record<string, string> = {
  topic_discussion: 'Сэдвийн хэлэлцүүлэг', inspection: 'Явцын үзлэг', pre_defense: 'Урьдчилсан хамгаалалт', final_committee: 'Жинхэнэ хамгаалалтын комисс',
  review: 'Шүүмж', chair: 'Комиссын дарга', secretary: 'Нарийн бичиг', advisor: 'Ментор багш',
}

export async function loadFinalReport(q: Queryable, yearId: number): Promise<FinalReport> {
  const y = await q.query<{ id: number; name: string; semester: number; secretary_id: number | null; workload_rates: Record<string, number> }>(
    `select id, name, semester, secretary_id, workload_rates from academic_years where id = $1`,
    [yearId],
  )
  const year = y.rows[0]
  if (!year) throw notFound('Хичээлийн жил олдсонгүй.')
  const [form, ms, students, types, grades, protocol] = await Promise.all([
    q.query<FinalReportForm & { prepared_name: string | null; prepared_position: string | null; workload_overrides: WorkloadOverrides; has_form: boolean }>(
      `select f.report_date::text as report_date, f.decree_date::text as decree_date, f.decree_no, f.topic_discussion_date::text as topic_discussion_date,
              f.inspection_rooms, f.talk_minutes, f.course_code, u.full_name as prepared_name, u.position as prepared_position, f.workload_overrides,
              (f.report_date is not null or f.decree_date is not null or f.topic_discussion_date is not null or f.decree_no <> '' or f.inspection_rooms <> '') as has_form
         from final_reports f left join users u on u.id = f.prepared_by where f.academic_year_id = $1`,
      [yearId],
    ),
    q.query<{ id: number; code: string; name: string; max_score: number; due_date: string | null; room: string | null }>(
      `select id, code::text as code, name, max_score, due_date::text as due_date, room from milestones where academic_year_id = $1 order by sort_order`,
      [yearId],
    ),
    // Хамгаалалтад орсон (батлагдсан, хойшлоогүй) оюутан бүр нэг мөр, жинхэнэ хамгаалалтын хуваарийн дарааллаар
    q.query<{ code: string; full_name: string; topic: string; type: string; advisor: string | null; reviewer: string | null }>(
      `select su.student_code as code, su.full_name, t.title as topic, tt.name as type, a.full_name as advisor, rv.full_name as reviewer
         from projects p
         join project_members pm on pm.project_id = p.id join users su on su.id = pm.student_id
         join topics t on t.id = p.topic_id join thesis_types tt on tt.code = t.thesis_type
         left join users a on a.id = p.advisor_id
         left join reviews r on r.project_id = p.id left join users rv on rv.id = r.reviewer_id
         left join milestones fm on fm.academic_year_id = p.academic_year_id and fm.code = 'final_defense'
         left join schedule_slots s on s.milestone_id = fm.id and s.project_id = p.id
        where p.academic_year_id = $1 and p.status = 'approved' and not project_postponed(p.id)
        order by s.starts_at nulls last, su.full_name`,
      [yearId],
    ),
    q.query<{ code: string; name: string }>(`select code, name from thesis_types`),
    q.query<GradeRow>(
      `select u.student_code as code, coalesce(nullif(u.last_name, ''), '') as last_name, coalesce(u.first_name, u.full_name) as first_name,
              g.final_points as points, g.letter
         from v_student_grades g join users u on u.id = g.student_id
        where g.academic_year_id = $1 and not g.postponed
        order by u.student_code`,
      [yearId],
    ),
    q.query<{ held_on: string | null; started_at: string | null; room: string | null }>(
      `select d.held_on::text as held_on, to_char(d.started_at, 'HH24:MI') as started_at, d.room
         from defense_protocols d join milestones m on m.id = d.milestone_id where m.academic_year_id = $1 and m.code = 'final_defense'`,
      [yearId],
    ),
  ])
  const final = ms.rows.find((m) => m.code === 'final_defense')
  const firstSlot = final
    ? (await q.query<{ starts_at: string; room: string | null }>(`select starts_at, room from schedule_slots where milestone_id = $1 order by starts_at limit 1`, [final.id])).rows[0]
    : undefined
  const ub = (iso: string) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Ulaanbaatar', hour12: false })
  const p = protocol.rows[0]
  const finalInfo = {
    room: p?.room ?? final?.room ?? firstSlot?.room ?? null,
    date: p?.held_on ?? (firstSlot ? ub(firstSlot.starts_at).slice(0, 10) : (final?.due_date ?? null)),
    time: p?.started_at ?? (firstSlot ? ub(firstSlot.starts_at).slice(11, 16) : null),
  }
  const committee = final
    ? (
        await q.query<{ user_id: number; full_name: string; role: string; position: string | null; organization: string | null }>(
          `select c.user_id, u.full_name, c.role::text as role, u.position, u.organization
             from committee_members c join users u on u.id = c.user_id where c.milestone_id = $1
            order by array_position(array['chair', 'member', 'secretary'], c.role::text), u.full_name`,
          [final.id],
        )
      ).rows
    : []
  const f = form.rows[0]
  const prepared = f?.prepared_name
    ? { full_name: f.prepared_name, position: f.prepared_position }
    : year.secretary_id
      ? ((await q.query<{ full_name: string; position: string | null }>(`select full_name, position from users where id = $1`, [year.secretary_id])).rows[0] ?? null)
      : null

  // Оноо задаргаа: явцын үзлэгүүд тэнцүү бол «тус бүр N хувь буюу нийт M хувь»
  const insp = ms.rows.filter((m) => m.code.startsWith('insp'))
  const pct = (n: number) => String(Math.round(Number(n) * 100) / 100)
  const by = (code: string) => ms.rows.find((m) => m.code === code)
  const inspText = !insp.length
    ? ''
    : insp.every((m) => Number(m.max_score) === Number(insp[0].max_score))
      ? `явцын үзлэг тус бүр ${pct(insp[0].max_score)} хувь буюу нийт ${pct(insp.reduce((s, m) => s + Number(m.max_score), 0))} хувь`
      : insp.map((m) => `${m.name} ${pct(m.max_score)} хувь`).join(', ')
  const parts = [
    inspText,
    by('pre_defense') && `урьдчилсан хамгаалалт үнэлгээ ${pct(by('pre_defense')!.max_score)} хувь`,
    by('review') && `шүүмжийн үнэлгээ ${pct(by('review')!.max_score)} хувь`,
    by('final_defense') && `эцсийн хамгаалалтын үнэлгээ ${pct(by('final_defense')!.max_score)} хувь`,
  ].filter(Boolean)
  const breakdown = `Дүнгийн задаргааны хувьд ${parts.join(', ')} байсан.`

  const schedule = [
    { label: 'Сэдвийн хэлэлцүүлэг', date: f?.topic_discussion_date ?? null },
    ...ms.rows.filter((m) => m.code !== 'review').map((m) => ({ label: m.name, date: m.code === 'final_defense' ? (finalInfo.date ?? m.due_date) : m.due_date })),
  ]

  const { workload, ratesMissing } = await loadWorkload(q, yearId, year.workload_rates ?? {}, year.secretary_id, ms.rows, f?.workload_overrides ?? {})
  // «Хянасан»: тэнхимийн эрхлэгч
  const head = (await q.query<{ full_name: string; position: string | null }>(`select full_name, position from users where role = 'head' and is_active order by id limit 1`)).rows[0] ?? null

  const studentRows: StudentRow[] = students.rows.map((s) => ({
    code: s.code,
    name: shortName(s.full_name),
    topic: s.topic,
    type: s.type,
    advisor: s.advisor ? shortName(s.advisor) : '',
    reviewer: s.reviewer ? shortName(s.reviewer) : '',
  }))
  const warnings: string[] = []
  if (!f?.has_form) warnings.push('Тайлангийн мэдээллийг (огноо, тушаал, өрөө) хадгалаагүй байна.')
  if (!committee.some((c) => c.role === 'chair')) warnings.push('Жинхэнэ хамгаалалтын комиссын дарга томилоогүй.')
  const noReviewer = studentRows.filter((s) => !s.reviewer).length
  if (noReviewer) warnings.push(`${noReviewer} оюутанд шүүмжлэгч оноогоогүй.`)
  const ungraded = grades.rows.filter((g) => g.points == null).length
  if (ungraded) warnings.push(`${ungraded} оюутны эцсийн дүн гараагүй (үнэлгээ дутуу).`)
  if (ratesMissing.length) warnings.push(`Цагийн тооцооны хувь тохируулаагүй: ${ratesMissing.join(', ')} («Үзлэгийн тохиргоо»).`)

  return {
    year: { id: year.id, name: year.name, semester: year.semester },
    form: f ? { report_date: f.report_date, decree_date: f.decree_date, decree_no: f.decree_no, topic_discussion_date: f.topic_discussion_date, inspection_rooms: f.inspection_rooms, talk_minutes: f.talk_minutes, course_code: f.course_code, saved: f.has_form } : { ...DEFAULT_FORM, saved: false },
    prepared_by: prepared,
    students: studentRows,
    thesis_types: types.rows.sort((a, b) => TYPE_ORDER.indexOf(a.code) - TYPE_ORDER.indexOf(b.code)).map((t) => t.name),
    schedule,
    committee: committee.map(({ full_name, role, position, organization }) => ({ full_name, role, position, organization })),
    final: finalInfo,
    grades: grades.rows,
    breakdown,
    workload,
    reviewed_by: head,
    rates_missing: ratesMissing,
    warnings,
  }
}

/**
 * Цагийн тооцоо: улирлын workload_rates (Үзлэгийн тохиргоо) × оролцоо.
 * сэдвийн хэлэлцүүлэг = энэ улиралд сэдэв дэвшүүлсэн эсвэл удирдсан багш; үзлэг/хамгаалалт = тухайн үе шатны комисс;
 * шүүмж = илгээсэн шүүмж тутам; дарга = жинхэнэ хамгаалалтын комиссын дарга; нарийн бичиг = улирлын нарийн бичиг; ментор багш = оюутан тутам.
 */
async function loadWorkload(q: Queryable, yearId: number, rates: Record<string, number>, secretaryId: number | null, ms: { id: number; code: string }[], overrides: WorkloadOverrides) {
  const rate = (k: string) => Number(rates[k] ?? 0)
  const ratesMissing = Object.keys(RATE_LABEL).filter((k) => rates[k] === undefined).map((k) => RATE_LABEL[k])
  const msId = (code: string) => ms.find((m) => m.code === code)?.id ?? 0
  const { rows } = await q.query<{
    id: number; full_name: string; role: string; proposed: boolean; advised_students: number; reviews: number
    insp1: boolean; insp2: boolean; insp3: boolean; pre_defense: boolean; final_defense: boolean; chair: boolean
  }>(
    `select u.id, u.full_name, u.role::text as role,
            exists (select 1 from topics t where t.academic_year_id = $1 and t.proposed_by = u.id) as proposed,
            (select count(*)::int from projects p join project_members pm on pm.project_id = p.id
              where p.academic_year_id = $1 and p.status = 'approved' and p.advisor_id = u.id) as advised_students,
            (select count(*)::int from reviews r join projects p on p.id = r.project_id
              where p.academic_year_id = $1 and r.reviewer_id = u.id and r.status = 'submitted') as reviews,
            exists (select 1 from committee_members c where c.user_id = u.id and c.milestone_id = $2) as insp1,
            exists (select 1 from committee_members c where c.user_id = u.id and c.milestone_id = $3) as insp2,
            exists (select 1 from committee_members c where c.user_id = u.id and c.milestone_id = $4) as insp3,
            exists (select 1 from committee_members c where c.user_id = u.id and c.milestone_id = $5) as pre_defense,
            exists (select 1 from committee_members c where c.user_id = u.id and c.milestone_id = $6) as final_defense,
            exists (select 1 from committee_members c where c.user_id = u.id and c.milestone_id = $6 and c.role = 'chair') as chair
       from users u
      where u.role <> 'student'
      order by u.full_name`,
    [yearId, msId('insp1'), msId('insp2'), msId('insp3'), msId('pre_defense'), msId('final_defense')],
  )
  const r1 = (n: number) => Math.round(n * 100) / 100
  const workload: WorkloadRow[] = rows
    .map((u) => {
      const auto: Record<WorkloadKey, number> = {
        topic_discussion: u.proposed || u.advised_students > 0 ? rate('topic_discussion') : 0,
        insp1: u.insp1 ? rate('inspection') : 0,
        insp2: u.insp2 ? rate('inspection') : 0,
        insp3: u.insp3 ? rate('inspection') : 0,
        pre_defense: u.pre_defense ? rate('pre_defense') : 0,
        final_defense: u.final_defense ? rate('final_committee') : 0,
        review: r1(u.reviews * rate('review')),
        chair: u.chair ? rate('chair') : 0,
        secretary: secretaryId === u.id ? rate('secretary') : 0,
        advisor: r1(u.advised_students * rate('advisor')),
      }
      // Нарийн бичгийн засвар автомат утгыг дарна
      const own = overrides[String(u.id)] ?? {}
      const edited = WORKLOAD_KEYS.filter((k) => typeof own[k] === 'number')
      const cells = { ...auto }
      for (const k of edited) cells[k] = Number(own[k])
      const total = r1(Object.values(cells).reduce((a, b) => a + b, 0))
      const active = edited.length > 0 || u.proposed || u.advised_students > 0 || u.reviews > 0 || u.insp1 || u.insp2 || u.insp3 || u.pre_defense || u.final_defense || secretaryId === u.id
      return { user_id: Number(u.id), name: shortName(u.full_name), cells, auto, edited, total, active, head: u.role === 'head' }
    })
    .filter((w) => w.active)
    // эрхлэгч эхэнд (тэнхимийн загвар), дараа нь нийт кредитээр
    .sort((a, b) => Number(b.head) - Number(a.head) || b.total - a.total || a.name.localeCompare(b.name))
    .map(({ user_id, name, cells, auto, edited, total }) => ({ user_id, name, cells, auto, edited, total }))
  return { workload, ratesMissing }
}

// ---------------------------------------------------------------------------------------------
// .docx

// eslint-disable-next-line no-control-regex
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const FONT = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/>'
const DOTS = '..........'

/** «2026 оны 01 сарын 15» (long) эсвэл «2026 оны 1 сарын 15» (short). */
export function mnDate(iso: string | null, short = false) {
  if (!iso) return `${DOTS} оны ${DOTS} сарын ${DOTS}`
  const [y, m, d] = iso.split('-')
  return short ? `${y} оны ${Number(m)} сарын ${Number(d)}` : `${y} оны ${m} сарын ${d}`
}
const slash = (iso: string | null) => (iso ? iso.replaceAll('-', '/') : '—')
const num = (n: number) => (n ? String(Math.round(n * 100) / 100) : '')

function cell(text: string, w: number, o: { bold?: boolean; fill?: string; align?: 'left' | 'center' | 'right'; size?: number; color?: string } = {}) {
  const border = ['top', 'left', 'bottom', 'right'].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('')
  const sz = (o.size ?? 10) * 2
  const rpr = `<w:rPr>${FONT}${o.bold ? '<w:b/><w:bCs/>' : ''}${o.color ? `<w:color w:val="${o.color}"/>` : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>`
  return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:tcBorders>${border}</w:tcBorders>${o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : ''}<w:tcMar><w:left w:w="57" w:type="dxa"/><w:right w:w="57" w:type="dxa"/></w:tcMar><w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="${o.align ?? 'left'}"/></w:pPr><w:r>${rpr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p></w:tc>`
}
function table(widths: number[], header: string[], rows: string[][], o: { size?: number; align?: ('left' | 'center' | 'right')[]; headerFill?: string } = {}) {
  const grid = `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
  const head = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${header.map((h, i) => cell(h, widths[i], { bold: true, fill: o.headerFill ?? 'D9E2F3', align: 'center', size: o.size })).join('')}</w:tr>`
  const body = rows.map((r) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map((c, i) => cell(c, widths[i], { size: o.size, align: o.align?.[i] })).join('')}</w:tr>`).join('')
  return `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:jc w:val="center"/><w:tblLayout w:type="fixed"/></w:tblPr>${grid}${head}${body}</w:tbl>`
}
const para = (text: string, o: { bold?: boolean; align?: 'left' | 'center' | 'right' | 'both'; size?: number; before?: number; after?: number } = {}) => {
  const sz = (o.size ?? 12) * 2
  return `<w:p><w:pPr><w:spacing w:before="${o.before ?? 0}" w:after="${o.after ?? 0}" w:line="276" w:lineRule="auto"/><w:jc w:val="${o.align ?? 'left'}"/></w:pPr><w:r><w:rPr>${FONT}${o.bold ? '<w:b/><w:bCs/>' : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`
}

export function studentsTable(d: FinalReport) {
  const rows = d.students.map((s, i) => [String(i + 1), s.code, s.name, s.topic, s.type, s.advisor, s.reviewer])
  return table([400, 1150, 1350, 2900, 1300, 1150, 1150], ['№', 'Оюутны код', 'Оюутны нэр', 'Дипломын сэдэв', 'Дипломын төслийн төрөл', 'Ментор багш', 'Шүүмж'], rows, {
    align: ['center', 'left', 'left', 'left', 'left', 'left', 'left'],
  })
}

export function gradeStats(grades: GradeRow[]) {
  const graded = grades.filter((g) => g.points != null)
  const count = (l: string) => graded.filter((g) => (g.letter ?? '').startsWith(l)).length
  const by = { A: count('A'), B: count('B'), C: count('C'), D: count('D'), F: count('F') }
  const pct = (n: number) => (graded.length ? `${Math.round((n / graded.length) * 100)}%` : '—')
  return { graded: graded.length, ...by, success: pct(graded.length - by.F), quality: pct(by.A + by.B) }
}

function gradesSection(d: FinalReport) {
  const s = gradeStats(d.grades)
  const rows = d.grades.map((g, i) => [String(i + 1), g.code, g.last_name, g.first_name, g.points != null ? g.points.toFixed(2) : '—', g.points != null ? `${g.points} ${g.letter ?? ''}`.trim() : '—'])
  return [
    para(`ДИПЛОМЫН ТӨСӨЛ /${d.form.course_code}/`, { bold: true, align: 'center', before: 120 }),
    para('ДҮНГИЙН ХУУДАС', { bold: true, align: 'center', after: 120 }),
    table([500, 1500, 1800, 1800, 1500, 1300], ['№', 'Оюутны код', 'Овог', 'Нэр', 'Улирал дундын шалгалт 100.0 %', 'Нийт'], rows, {
      align: ['center', 'left', 'left', 'left', 'center', 'center'],
    }),
    para(`Дүгнэгдсэн : ${s.graded}`, { before: 120 }),
    para(`A : ${s.A}    B : ${s.B}    C : ${s.C}    D : ${s.D}    F : ${s.F}`),
    para(`Амжилт : ${s.success}    Чанар : ${s.quality}`, { after: 120 }),
  ].join('')
}

const WL_COLS: [WorkloadKey, string][] = [
  ['topic_discussion', 'Сэдвийн хэлэлцүүлэг'], ['insp1', 'Үзлэг-1'], ['insp2', 'Үзлэг-2'], ['insp3', 'Үзлэг-3'], ['pre_defense', 'Урьдчилсан хамгаалалт'],
  ['final_defense', 'Жинхэнэ хамгаалалт'], ['review', 'Дипломын шүүмж'], ['chair', 'Комиссын дарга'], ['secretary', 'Нарийн бичиг'], ['advisor', 'Ментор багш'],
]
function workloadSection(d: FinalReport) {
  const sem = d.year.semester === 1 ? '1' : '2'
  const rows = d.workload.map((w, i) => [String(i + 1), w.name, ...WL_COLS.map(([k]) => num(w.cells[k])), num(w.total)])
  return [
    para('МЭДЭЭЛЛИЙН СИСТЕМИЙН МЕНЕЖМЕНТИЙН ТЭНХИМ', { bold: true, align: 'center', before: 120 }),
    para(`${d.year.name} ОНЫ ${sem}-Р СЕМЕСТРИЙН ДИПЛОМЫН ТӨСЛИЙН ХАМГААЛАЛТЫН`, { bold: true, align: 'center' }),
    para(`ЦАГИЙН ТООЦОО / ${mnDate(d.form.report_date, true).replace(' сарын', '-р сарын')}/`, { bold: true, align: 'center', after: 120 }),
    table([360, 1500, ...WL_COLS.map(() => 690), 760], ['№', 'Багшийн нэр', ...WL_COLS.map(([, l]) => l), 'Нийт тооцох кредит'], rows, {
      size: 9,
      align: ['center', 'left', ...WL_COLS.map(() => 'center' as const), 'center'],
    }),
  ].join('')
}

/** Нэг мөрийн placeholder-уудыг утгаар солино (XML escape хийгдэнэ). */
const fill = (xml: string, vals: Record<string, string>) => xml.replace(/\{\{([a-z_]+)\}\}/g, (m, k: string) => (k in vals ? esc(vals[k]) : m))

/** {{token}}-тэй догол мөрийг item бүрт хуулна (загварт тэр мөр `<w:p>`-ээр эхэлдэг). */
function repeatPara(xml: string, token: string, items: string[]) {
  const at = xml.indexOf(`{{${token}}}`)
  if (at < 0) throw new Error(`Тайлангийн загварт {{${token}}} алга`)
  const start = xml.lastIndexOf('<w:p>', at)
  const end = xml.indexOf('</w:p>', at) + '</w:p>'.length
  const p = xml.slice(start, end)
  return xml.slice(0, start) + items.map((it) => p.replace(`{{${token}}}`, esc(it))).join('') + xml.slice(end)
}

let template: Buffer | null = null
export async function finalReportDocx(d: FinalReport): Promise<Buffer> {
  template ??= readFileSync(FINAL_REPORT_TEMPLATE)
  const zip = await JSZip.loadAsync(template)
  let xml = await zip.file('word/document.xml')!.async('string')

  const chair = d.committee.find((c) => c.role === 'chair')
  const others = d.committee.filter((c) => c.role === 'member')
  const spaced = (n: string) => shortName(n).replace('.', '. ')
  const members = [
    ...(chair ? [`${spaced(chair.full_name)}${chair.position ? `, ${chair.position}` : ''}`] : []),
    ...others.map((c) => {
      const about = [c.organization, c.position].filter(Boolean).join(', ')
      return `${spaced(c.full_name)}${about ? ` (${about})` : ''}`
    }),
  ]
  xml = repeatPara(xml, 'type', d.thesis_types)
  xml = repeatPara(xml, 'member', members.length ? members : [DOTS])

  // Хуваарийн хүснэгт: загварын мөрийг хуваарийн мөр бүрт хуулна
  const row = /<!--ROW:schedule-->(.*?)<!--\/ROW-->/s.exec(xml)
  if (!row) throw new Error('Тайлангийн загварт хуваарийн мөр алга')
  xml = xml.replace(row[0], () => d.schedule.map((s) => fill(row[1], { sch_label: s.label, sch_date: slash(s.date) })).join(''))

  const tableSlot = (name: string, content: string) => {
    const before = xml
    xml = xml.replace(`{{TABLE:${name}}}`, () => content)
    if (before === xml) throw new Error(`Тайлангийн загварт {{TABLE:${name}}} алга`)
  }
  tableSlot('students', studentsTable(d))
  tableSlot('grades', gradesSection(d))
  tableSlot('workload', workloadSection(d))

  const prep = d.prepared_by ? [d.prepared_by.position, shortName(d.prepared_by.full_name)].filter(Boolean).join(' ') : DOTS
  const reportYear = (d.form.report_date ?? new Date().toISOString()).slice(0, 4)
  xml = fill(xml, {
    year_title: d.year.name,
    sem_roman: d.year.semester === 1 ? 'I' : 'II',
    prepared_by: prep,
    year: reportYear,
    report_date_long: mnDate(d.form.report_date),
    report_date_short: mnDate(d.form.report_date, true),
    decree_date_long: mnDate(d.form.decree_date),
    decree_no: d.form.decree_no || DOTS,
    n_students: String(d.students.length),
    inspection_rooms: d.form.inspection_rooms || DOTS,
    final_room: d.final.room ?? DOTS,
    final_date_long: mnDate(d.final.date),
    final_time: d.final.time ?? DOTS,
    talk_minutes: String(d.form.talk_minutes),
    breakdown: d.breakdown,
  })
  const left = /\{\{[A-Za-z_:]+\}\}/.exec(xml)
  if (left) throw new Error(`Тайлангийн загварт бөглөгдөөгүй placeholder: ${left[0]}`)
  zip.file('word/document.xml', xml)
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
