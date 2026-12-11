// Шүүмжийн хуудас: тэнхимийн 4 загвар (assets/review-<thesis_type>.docx). Загвар нь сэдвийн төрлөөр автоматаар сонгогдоно.
// Загварууд «Шүүмжийн_хуудас_{СудалгааныАжил, БүтээгдэхүүнХөгжүүлэлт, ШинжилгээЗохиомж, ИнновацийнАжил}.doc»-оос бэлтгэгдсэн:
// толгой, шалгуурын хүснэгт/жагсаалт, хэв маяг хэвээр; {{…}} байрлалд утга орно.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'

export type ThesisType = 'research' | 'development' | 'analysis_design' | 'innovation'

/** Төрөл бүрийн шалгуур (загвар дахь дарааллаар; «Шүүмжийн ерөнхий дүн» = шалгууруудын дундаж). */
export const REVIEW_CRITERIA: Record<ThesisType, string[]> = {
  research: [
    'Сэдвийн шинэлэг тал, ач холбогдол',
    'Судалгааны аргазүй, зорилго, хүлээгдэх үр дүн',
    'Онолын суурь судалгаа, судлагдсан байдлын судалгаа',
    'Эмпирик шинжилгээ хийсэн байдал',
    'Дүгнэлт санал зөвлөмж боловсруулсан байдал',
    'Судалгааны бичиг баримт боловсруулсан байдал',
  ],
  development: [
    'Сэдвийн шинэлэг тал, ач холбогдол',
    'Онолын суурь судалгаа, судлагдсан байдлын судалгаа',
    'Бүтээгдэхүүний эхний хувилбар',
    'Хэрэглэгчийн тестийн үр дүн',
    'Дүгнэлт санал зөвлөмж боловсруулсан байдал',
    'Дипломын төслийн бичиг баримт (програмыг ашиглах гарын авлагын хамт)',
  ],
  analysis_design: [
    'Сэдвийн шинэлэг тал, ач холбогдол',
    'Байгууллагын шинжилгээ',
    'Системийн шинжилгээ',
    'Системийн зохиомж',
    'Судалгааны асуудлыг шийдсэн байдал, хүрсэн үр дүн, практик ач холбогдол',
    'Дүгнэлт, санал зөвлөмж',
    'Бусад: бичилтийн стандарт хангасан байдал г.м',
  ],
  innovation: [
    'Сэдвийн шинэлэг тал, ач холбогдол',
    'Онолын суурь судалгаа, судлагдсан байдлын судалгаа',
    'Өгөгдөл цуглуулсан байдал, өгөгдлийн найдвартай байдал, боловсруулалтын оновчтой байдал',
    'Загварын нарийвчлал, загварын оновчтой байдлыг үнэлсэн байх',
    'Дүгнэлт санал зөвлөмж боловсруулсан байдал',
    'Судалгааны бичиг баримт боловсруулсан байдал',
  ],
}

/** Шүүмжийн хуудасны текст хэсгүүд (загварын дарааллаар). */
export const REVIEW_SECTIONS = [
  { key: 'significance', label: 'Дипломын төслийн сэдвийн шинэлэг тал, ач холбогдол' },
  { key: 'ideas', label: 'Дипломын төслийн үндсэн санаа, шийдлүүд' },
  { key: 'analysis', label: 'Дипломын төслийн бүлэг бүрийн агуулгын шинжилгээ' },
  { key: 'weaknesses', label: 'Дипломын төслийн болон програм хангамжийн бүтээгдэхүүний дутагдал' },
  { key: 'conclusion', label: 'Дүгнэлт' },
] as const
export type SectionKey = (typeof REVIEW_SECTIONS)[number]['key']

export const criteriaFor = (type: string) => REVIEW_CRITERIA[(type in REVIEW_CRITERIA ? type : 'research') as ThesisType]

/** Ерөнхий дүн = шалгуурын дундаж (бүгд бөглөгдсөн үед), 0.1 нарийвчлалтай. */
export function overall(scores: (number | null)[], n: number): number | null {
  if (scores.length !== n || scores.some((s) => s == null)) return null
  return Math.round(((scores as number[]).reduce((a, b) => a + b, 0) / n) * 10) / 10
}

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const pct = (v: number | null | undefined) => (v == null ? '' : `${Number(v)}%`)
const templates = new Map<string, Buffer>()
function template(type: string) {
  const t = type in REVIEW_CRITERIA ? type : 'research'
  if (!templates.has(t)) templates.set(t, readFileSync(fileURLToPath(new URL(`../../assets/review-${t}.docx`, import.meta.url))))
  return templates.get(t)!
}

export interface ReviewSheet {
  thesis_type: string
  title: string
  students: string
  reviewer: string
  criteria: (number | null)[]
  score_percent: number | null
  sections: Record<SectionKey, string>
  draft: boolean
}

export async function reviewSheetDocx(r: ReviewSheet): Promise<Buffer> {
  const zip = await JSZip.loadAsync(template(r.thesis_type))
  let xml = await zip.file('word/document.xml')!.async('string')
  // Олон мөрт текст: placeholder-тэй догол мөрийг мөр бүрт хувилна
  xml = xml.replace(/<w:p>(?:(?!<w:p>).)*?\{\{BODY:(\w+)\}\}.*?<\/w:p>/gs, (para: string, key: SectionKey) => {
    const lines = (r.sections[key] ?? '').split(/\r?\n/).map((l) => l.trimEnd())
    return (lines.length ? lines : ['']).map((l) => para.replace(`{{BODY:${key}}}`, esc(l))).join('')
  })
  const n = criteriaFor(r.thesis_type).length
  const values: Record<string, string> = {
    student: r.students,
    title: r.title,
    reviewer: r.reviewer,
    total: pct(r.score_percent),
    ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`c${i + 1}`, pct(r.criteria[i])])),
  }
  xml = xml.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in values ? esc(values[k]) : m))
  if (r.draft) {
    // Ноорог тэмдэг: гарчгийн өмнө баруун талд
    xml = xml.replace('<w:body>', '<w:body><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="C00000"/></w:rPr><w:t>НООРОГ — илгээгээгүй</w:t></w:r></w:p>')
  }
  const left = xml.match(/\{\{[^}]+\}\}/)
  if (left) throw new Error(`Шүүмжийн загварт бөглөгдөөгүй талбар үлдлээ: ${left[0]}`)
  zip.file('word/document.xml', xml)
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
