// Эцсийн хамгаалалтын протокол: өгөгдөл ачаалах ба тэнхимийн загвараар .docx үүсгэх.
// Загвар: assets/defense-protocol-template.docx (тэнхимийн «Дипломын эцсийн хамгаалалт протокол 2026-01-05»-оос
// агуулгыг нь хоослосон хуулбар). Стиль, толгой (СЭЗИС лого), хөл (хуудасны дугаар), дугаарлалт тэр чигээрээ хадгалагдана;
// энд зөвхөн <w:body>-ийн агуулгыг загварын догол мөрийн форматаар бөглөнө.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import type { Queryable } from '../db/database.js'
import { badRequest } from '../common/errors.js'
import { loadStatus } from '../notebook/notebook.controller.js'

export const TEMPLATE_PATH = fileURLToPath(new URL('../../assets/defense-protocol-template.docx', import.meta.url))

export interface ProtocolNoteRow {
  id: number
  project_id: number
  speaker: string | null
  note: string
  author_name: string
  created_at: string
}
export interface CommitteeRow {
  user_id: number
  full_name: string
  role: 'chair' | 'member' | 'secretary'
  position: string | null
  organization: string | null
}
export interface ProtocolProject {
  project_id: number
  title: string
  members: { full_name: string; student_code: string }[]
  advisor_name: string | null
  slot: { starts_at: string; ends_at: string; room: string | null } | null
  review: { score_percent: number; reviewer_name: string } | null
  notes: ProtocolNoteRow[]
}
export interface DefenseProtocol {
  milestone: { id: number; name: string; year_name: string }
  header: { held_on: string | null; started_at: string | null; ended_at: string | null; room: string | null; conclusion: string; chair_name: string | null; secretary_name: string | null; saved: boolean }
  recorder: { full_name: string; position: string | null } | null
  committee: CommitteeRow[]
  projects: ProtocolProject[]
}

/** «Ганболд Дөлгөөн» → «Г.Дөлгөөн» (frontend utils.shortName-тэй ижил). */
export function shortName(full: string): string {
  const parts = full.trim().split(/\s+/).filter(Boolean)
  if (parts.length < 2) return full.trim()
  return `${parts[0].replace(/\.$/, '').charAt(0).toUpperCase()}.${parts[parts.length - 1]}`
}

/** Протоколын бүх өгөгдөл. Хойшилсон (түтгэлзсэн/тэнцээгүй) төсөл хамгаалалтад орохгүй тул орохгүй. */
export async function loadDefenseProtocol(q: Queryable, milestoneId: number): Promise<DefenseProtocol> {
  const s = await loadStatus(q, milestoneId)
  if (s.milestone.code !== 'final_defense') throw badRequest('Протокол зөвхөн эцсийн хамгаалалтад хөтлөгдөнө.')
  const projects = s.projects.filter((p) => !p.postponed)
  const ids = projects.map((p) => p.project_id)
  const [head, committee, reviews, notes] = await Promise.all([
    q.query<{ held_on: string | null; started_at: string | null; ended_at: string | null; room: string | null; conclusion: string; chair_name: string | null; secretary_name: string | null; recorder_name: string | null; recorder_position: string | null }>(
      `select d.held_on::text as held_on, to_char(d.started_at, 'HH24:MI') as started_at, to_char(d.ended_at, 'HH24:MI') as ended_at,
              d.room, d.conclusion, d.chair_name, d.secretary_name, u.full_name as recorder_name, u.position as recorder_position
         from defense_protocols d left join users u on u.id = d.recorder_id where d.milestone_id = $1`,
      [milestoneId],
    ),
    q.query<CommitteeRow>(
      `select c.user_id, u.full_name, c.role::text as role, u.position, u.organization
         from committee_members c join users u on u.id = c.user_id
        where c.milestone_id = $1
        order by array_position(array['chair', 'secretary', 'member'], c.role::text), u.full_name`,
      [milestoneId],
    ),
    q.query<{ project_id: number; score_percent: number; reviewer_name: string }>(
      `select r.project_id, r.score_percent, u.full_name as reviewer_name
         from reviews r join users u on u.id = r.reviewer_id
        where r.project_id = any($1::bigint[]) and r.status = 'submitted'`,
      [ids],
    ),
    q.query<ProtocolNoteRow>(
      `select n.id, n.project_id, n.speaker, n.note, u.full_name as author_name, n.created_at
         from protocol_notes n join users u on u.id = n.author_id
        where n.milestone_id = $1 order by n.id`,
      [milestoneId],
    ),
  ])
  // Хадгалаагүй бол хуваарь, үзлэгийн тохиргооноос анхдагч утга (Улаанбаатарын цагаар)
  const slots = projects.map((p) => p.slot).filter((x): x is NonNullable<typeof x> => !!x)
  const ub = (iso: string) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Ulaanbaatar', hour12: false })
  const starts = slots.map((x) => ub(x.starts_at)).sort()
  const ends = slots.map((x) => ub(x.ends_at)).sort()
  const h = head.rows[0]
  const room = await q.query<{ room: string | null; due_date: string | null }>(`select room, due_date::text as due_date from milestones where id = $1`, [milestoneId])
  return {
    milestone: { id: s.milestone.id, name: s.milestone.name, year_name: s.milestone.year_name },
    header: h
      ? { held_on: h.held_on, started_at: h.started_at, ended_at: h.ended_at, room: h.room, conclusion: h.conclusion, chair_name: h.chair_name, secretary_name: h.secretary_name, saved: true }
      : {
          held_on: starts[0]?.slice(0, 10) ?? room.rows[0]?.due_date ?? null,
          started_at: starts[0]?.slice(11, 16) ?? null,
          ended_at: ends.at(-1)?.slice(11, 16) ?? null,
          room: room.rows[0]?.room ?? slots.find((x) => x.room)?.room ?? null,
          conclusion: '',
          chair_name: null,
          secretary_name: null,
          saved: false,
        },
    recorder: h?.recorder_name ? { full_name: h.recorder_name, position: h.recorder_position } : null,
    committee: committee.rows,
    projects: projects.map((p) => {
      const r = reviews.rows.find((x) => x.project_id === p.project_id)
      return {
        project_id: p.project_id,
        title: p.title,
        members: p.members,
        advisor_name: p.advisor_name,
        slot: p.slot,
        review: r ? { score_percent: Number(r.score_percent), reviewer_name: r.reviewer_name } : null,
        notes: notes.rows.filter((n) => n.project_id === p.project_id),
      }
    }),
  }
}

// ---------------------------------------------------------------------------------------------
// .docx — загварын догол мөрийн форматууд (template-ийн document.xml-ээс шууд авсан)

const PPR = {
  title: '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/>',
  field: '<w:spacing w:after="0"/><w:jc w:val="both"/>',
  officer: '<w:tabs><w:tab w:val="center" w:pos="4950"/></w:tabs><w:spacing w:after="0"/>',
  plain: '<w:spacing w:after="0"/>',
  member: '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:spacing w:after="0"/>',
  gapIndent: '<w:spacing w:after="0"/><w:ind w:left="720"/>',
  student: '<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="18"/></w:numPr><w:spacing w:after="0"/><w:ind w:left="0" w:firstLine="360"/><w:jc w:val="both"/>',
  narrative: '<w:spacing w:after="0"/><w:ind w:firstLine="426"/><w:jc w:val="both"/>',
  conclusion: '<w:spacing w:before="240" w:after="240"/><w:jc w:val="both"/>',
  sign: '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="720"/><w:jc w:val="both"/>',
} as const

// XML 1.0-д хориотой удирдлагын тэмдэгтүүдийг хасна (хуулж буулгасан текстэд гарч болно)
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
const esc = (s: string) => clean(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Run: Times New Roman, монгол хэл; \n → <w:br/>, \t → <w:tab/>. */
function r(text: string, bold = false) {
  const rpr = `<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>${bold ? '<w:b/><w:bCs/>' : ''}<w:lang w:val="mn-MN"/></w:rPr>`
  return text
    .split('\n')
    .map((line, i) => {
      const parts = line.split('\t').map((t, j) => `${j ? '<w:tab/>' : ''}${t ? `<w:t xml:space="preserve">${esc(t)}</w:t>` : ''}`)
      return `<w:r>${rpr}${i ? '<w:br/>' : ''}${parts.join('')}</w:r>`
    })
    .join('')
}
const p = (ppr: string, ...runs: string[]) => `<w:p><w:pPr>${ppr}</w:pPr>${runs.join('')}</w:p>`

const DOTS = '..............................'
const dotDate = (iso: string | null) => (iso ? iso.replaceAll('-', '.') : DOTS)

export function protocolBody(d: DefenseProtocol): string {
  const out: string[] = []
  const chair = d.committee.find((c) => c.role === 'chair')
  const secretary = d.committee.find((c) => c.role === 'secretary')
  const members = d.committee.filter((c) => c.role === 'member')

  out.push(p(PPR.title, r('ДИПЛОМЫН ЭЦСИЙН ХАМГААЛАЛТЫН', true)))
  out.push(p(PPR.title, r('ПРОТОКОЛ', true)))
  out.push(p(PPR.title))
  out.push(p(PPR.field, r('ОГНОО:', true), r(` ${dotDate(d.header.held_on)}`)))
  out.push(p(PPR.field, r('ЭХЭЛСЭН ЦАГ:', true), r(` ${d.header.started_at ?? DOTS}`)))
  out.push(p(PPR.field, r('ДУУССАН ЦАГ:', true), r(` ${d.header.ended_at ?? DOTS}`)))
  out.push(p(PPR.field, r('ХААНА:', true), r(` ${d.header.room ?? DOTS}`)))
  out.push(p(PPR.field))
  out.push(
    p(PPR.officer, r('ДИПЛОМЫН ЭЦСИЙН ХАМГААЛАЛТЫН КОМИССЫН ДАРГА:', true), r(` ${d.header.chair_name ?? (chair ? [chair.position, shortName(chair.full_name)].filter(Boolean).join(' ') : DOTS)}`)),
  )
  out.push(
    p(
      PPR.officer,
      r('КОМИССЫН НАРИЙН БИЧИГ:', true),
      r(` ${d.header.secretary_name ?? (secretary ? `${shortName(secretary.full_name).toUpperCase()}${secretary.position ? ` /${secretary.position}/` : ''}` : DOTS)}`),
    ),
  )
  out.push(p(PPR.plain))
  out.push(p(PPR.plain, r('КОМИССЫН ГИШҮҮД:', true)))
  if (!members.length) out.push(p(PPR.member, r(DOTS)))
  for (const m of members) {
    const about = [m.organization, m.position].filter(Boolean).join(', ')
    out.push(p(PPR.member, r(`${shortName(m.full_name)}${about ? ` /${about}/` : ''}`)))
  }
  out.push(p(PPR.gapIndent))

  // Шүүмжийн мөрийг комиссын нарийн бичиг уншина (загвар: «Д.Хулан: шүүмжийн үнэлгээ 93%, шүүмжлэгч багш Б.Бат-Оргил.»)
  // Гараар оруулсан нэрээс «/албан тушаал/»-ыг хасна
  const reader = d.header.secretary_name?.replace(/\s*\/.*$/, '').trim() || (secretary ? shortName(secretary.full_name) : 'Нарийн бичиг')
  d.projects.forEach((pr, i) => {
    if (i) out.push(p(PPR.field))
    out.push(p(PPR.student, r(pr.members.map((m) => shortName(m.full_name)).join(', ') || pr.title, true)))
    out.push(p(PPR.field, r(`Сэдэв: ${pr.title}`, true)))
    // Эхний хэлэгчгүй тайлбар (оюутны танилцуулгын товч) шүүмжийн мөрөөс өмнө — загвартай ижил дараалал
    const lead = pr.notes.findIndex((n) => n.speaker)
    const intro = lead === -1 ? pr.notes : pr.notes.slice(0, lead)
    const rest = lead === -1 ? [] : pr.notes.slice(lead)
    for (const n of intro) out.push(p(PPR.narrative, r(n.note)))
    if (pr.review) {
      out.push(p(PPR.field, r(`${reader}:`, true), r(` Шүүмжийн үнэлгээ ${fmtPct(pr.review.score_percent)}%, шүүмжлэгч багш ${shortName(pr.review.reviewer_name)}.`)))
    }
    for (const n of rest) out.push(n.speaker ? p(PPR.field, r(`${n.speaker}:`, true), r(` ${n.note}`)) : p(PPR.narrative, r(n.note)))
  })

  const conclusion = d.header.conclusion
    .split(/\n\s*\n|\n/)
    .map((x) => x.trim())
    .filter(Boolean)
  if (conclusion.length) {
    out.push(p(PPR.field))
    conclusion.forEach((text, i) => out.push(p(PPR.conclusion, ...(i ? [r(text)] : [r('Дүгнэлт:', true), r(` ${text}`)]))))
  }

  out.push(p(PPR.title))
  out.push(p(PPR.title))
  out.push(p(PPR.sign, r('ПРОТОКОЛ ХӨТӨЛСӨН:')))
  const rec = d.recorder
  out.push(p(PPR.sign, r(rec ? `${rec.position ?? 'МСМТ-ийн туслах'}\t\t\t/${shortName(rec.full_name)}/` : `МСМТ-ийн туслах\t\t\t/${DOTS}/`)))
  return out.join('')
}

const fmtPct = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100))

let template: Buffer | null = null
export async function defenseProtocolDocx(d: DefenseProtocol): Promise<Buffer> {
  template ??= readFileSync(TEMPLATE_PATH)
  const zip = await JSZip.loadAsync(template)
  const doc = await zip.file('word/document.xml')!.async('string')
  if (!doc.includes('{{BODY}}')) throw new Error('Протоколын загвар эвдэрсэн: {{BODY}} алга')
  zip.file('word/document.xml', doc.replace('{{BODY}}', () => protocolBody(d)))
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
