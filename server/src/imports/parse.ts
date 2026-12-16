// Тэнхимийн Excel (хуудас «Багш нар», «Дипломын сэдвүүд») болон зурагтай zip-ийг уншина.
// Баганыг нэрээр нь танина (дараалал өөрчлөгдөж болно). Мөр бүр үр дүнтэй: өгөгдөл эсвэл алдаа/анхааруулга.
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import type { Role } from '../db/database.js'

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
const MAX_UNZIPPED_BYTES = 40 * 1024 * 1024 // zip bomb хамгаалалт
const MAX_ENTRIES = 500
const MAX_PHOTO_BYTES = 2 * 1024 * 1024

export interface Issue {
  sheet: string
  row: number
  message: string
}
export interface Photo {
  mime: 'image/jpeg' | 'image/png' | 'image/webp'
  data: Buffer
}
export interface TeacherRow {
  row: number
  full_name: string
  email: string
  role: Role
  position: string | null
  degree: string | null
  phone: string | null
  room: string | null
  organization: string | null
  research: string | null
  courses: string | null
  bio: string | null
  is_active: boolean
  photo: Photo | null
}
export interface TopicRow {
  row: number
  year_name: string
  semester: 1 | 2
  title: string
  title_en: string | null
  thesis_type_name: string
  status: 'proposed' | 'open' | 'taken' | 'closed'
  proposer_name: string
  advisor_name: string | null
  organization: string | null
  problem: string
  objective: string
  expected_result: string
  created_at: string | null
}
export interface Parsed {
  teachers: TeacherRow[]
  topics: TopicRow[]
  errors: Issue[]
  warnings: Issue[]
}

const TEACHERS = 'Багш нар'
const TOPICS = 'Дипломын сэдвүүд'
const ROLE_MAP: Record<string, Role> = { 'тэнхимийн эрхлэгч': 'head', эрхлэгч: 'head', багш: 'advisor', удирдагч: 'advisor', 'ментор багш': 'advisor', ментор: 'advisor', 'нарийн бичиг': 'secretary', шүүмжлэгч: 'reviewer' }
const STATUS_MAP: Record<string, TopicRow['status']> = { нээлттэй: 'open', хэлэлцүүлэгт: 'proposed', сонгогдсон: 'taken', хаагдсан: 'closed' }
// Хэрэглэгчийн шийдвэр (2026-12-04): Намар/Хавар хэвээр; өвөл/намар → 1, хавар/зун → 2
const TERM_MAP: Record<string, 1 | 2> = { өвөл: 1, намар: 1, '1': 1, хавар: 2, зун: 2, '2': 2 }
const YES = new Set(['тийм', 'yes', 'true', '1', 'x', '✓'])

/** Нүдний утгыг текст болгоно (rich text, hyperlink, огноо, тоо). */
function text(v: ExcelJS.CellValue): string {
  if (v == null) return ''
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('').trim()
    if ('text' in v) return String(v.text).trim()
    if ('result' in v) return text(v.result as ExcelJS.CellValue)
    return ''
  }
  return String(v).trim()
}
const orNull = (s: string) => (s ? s : null)

export function imageMime(b: Buffer): Photo['mime'] | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
  return null
}

/** .xlsx эсвэл (xlsx + зураг)-тай .zip. Зургийн түлхүүр = zip доторх зам (жишээ нь zurag/01-Нэр.jpg). */
export async function unpack(buf: Buffer): Promise<{ xlsx: Buffer; files: Map<string, Buffer> }> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(buf)
  } catch {
    throw new Error('Файл .xlsx эсвэл .zip биш байна.')
  }
  const entries = Object.values(zip.files).filter((f) => !f.dir)
  if (entries.length > MAX_ENTRIES) throw new Error('Архивт хэт олон файл байна.')
  // jszip нь задлахаас өмнө хэмжээг өгдөг (дотоод талбар)
  const total = entries.reduce((s, f) => s + ((f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0), 0)
  if (total > MAX_UNZIPPED_BYTES) throw new Error('Архивын задарсан хэмжээ 40 MB-аас их байна.')
  if (zip.file('[Content_Types].xml')) return { xlsx: buf, files: new Map() }
  const book = entries.find((f) => /\.xlsx$/i.test(f.name) && !f.name.split('/').pop()!.startsWith('~$'))
  if (!book) throw new Error('Архивт .xlsx файл олдсонгүй.')
  const files = new Map<string, Buffer>()
  for (const f of entries) {
    if (/\.(jpe?g|png|webp)$/i.test(f.name)) files.set(f.name.normalize('NFC'), await f.async('nodebuffer'))
  }
  return { xlsx: await book.async('nodebuffer'), files }
}

export async function parseWorkbook(buf: Buffer): Promise<Parsed> {
  const { xlsx, files } = await unpack(buf)
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(xlsx as unknown as ArrayBuffer)
  } catch {
    throw new Error('Excel файлыг уншиж чадсангүй.')
  }
  const out: Parsed = { teachers: [], topics: [], errors: [], warnings: [] }
  const t = wb.getWorksheet(TEACHERS)
  const s = wb.getWorksheet(TOPICS)
  if (!t && !s) throw new Error(`«${TEACHERS}» эсвэл «${TOPICS}» нэртэй хуудас олдсонгүй.`)
  if (t) readTeachers(t, files, out)
  if (s) readTopics(s, out)
  return out
}

/** Толгойн мөрөөс багана → индекс; заавал баганыг шалгана. */
function headers(ws: ExcelJS.Worksheet, required: string[], out: Parsed) {
  const map = new Map<string, number>()
  ws.getRow(1).eachCell((c, i) => map.set(text(c.value).toLowerCase(), i))
  const missing = required.filter((h) => !map.has(h.toLowerCase()))
  if (missing.length) out.errors.push({ sheet: ws.name, row: 1, message: `Багана дутуу: ${missing.join(', ')}` })
  return (row: ExcelJS.Row, name: string) => {
    const i = map.get(name.toLowerCase())
    return i ? text(row.getCell(i).value) : ''
  }
}

function readTeachers(ws: ExcelJS.Worksheet, files: Map<string, Buffer>, out: Parsed) {
  const col = headers(ws, ['Овог нэр', 'Эрх', 'Имэйл'], out)
  if (out.errors.some((e) => e.sheet === ws.name)) return
  const seen = new Set<string>()
  ws.eachRow((row, n) => {
    if (n === 1) return
    const name = col(row, 'Овог нэр')
    const email = col(row, 'Имэйл').toLowerCase()
    if (!name && !email) return // хоосон мөр
    const err = (message: string) => out.errors.push({ sheet: ws.name, row: n, message })
    if (name.length < 2) return err('Овог нэр хоосон байна.')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err(`${name}: имэйл буруу.`)
    if (seen.has(email)) return err(`${email} давхардсан.`)
    seen.add(email)
    const role = ROLE_MAP[col(row, 'Эрх').toLowerCase()]
    if (!role) return err(`${name}: «${col(row, 'Эрх')}» эрх танигдсангүй (Тэнхимийн эрхлэгч, Багш, Нарийн бичиг, Шүүмжлэгч).`)
    let photo: Photo | null = null
    const path = col(row, 'Зургийн файл').replaceAll('\\', '/').normalize('NFC')
    if (path) {
      const data = files.get(path) ?? [...files.entries()].find(([k]) => k.endsWith(`/${path}`) || k.split('/').pop() === path.split('/').pop())?.[1]
      const mime = data && imageMime(data)
      if (!data) out.warnings.push({ sheet: ws.name, row: n, message: `${name}: зураг «${path}» архивт алга (зураггүй орно).` })
      else if (!mime) out.warnings.push({ sheet: ws.name, row: n, message: `${name}: зураг JPEG/PNG/WEBP биш (зураггүй орно).` })
      else if (data.length > MAX_PHOTO_BYTES) out.warnings.push({ sheet: ws.name, row: n, message: `${name}: зураг 2 MB-аас их (зураггүй орно).` })
      else photo = { mime, data }
    }
    const active = col(row, 'Идэвхтэй').toLowerCase()
    out.teachers.push({
      row: n,
      full_name: name,
      email,
      role,
      position: orNull(col(row, 'Албан тушаал')),
      degree: orNull(col(row, 'Эрдмийн зэрэг')),
      phone: orNull(col(row, 'Утас')),
      room: orNull(col(row, 'Өрөө')),
      organization: orNull(col(row, 'Байгууллага')),
      research: orNull(col(row, 'Судалгааны чиглэл')),
      courses: orNull(col(row, 'Заадаг хичээл')),
      bio: orNull(col(row, 'Товч намтар')),
      is_active: active === '' || YES.has(active),
      photo,
    })
  })
}

function readTopics(ws: ExcelJS.Worksheet, out: Parsed) {
  const col = headers(ws, ['Улирал', 'Сэдэв', 'Төрөл', 'Санал болгосон'], out)
  if (out.errors.some((e) => e.sheet === ws.name)) return
  ws.eachRow((row, n) => {
    if (n === 1) return
    const title = col(row, 'Сэдэв')
    if (!title && !col(row, 'Улирал')) return
    const err = (message: string) => out.errors.push({ sheet: ws.name, row: n, message })
    if (title.length < 5) return err('Сэдвийн нэр хамгийн багадаа 5 тэмдэгт.')
    const term = /^(\d{4}-\d{4})\s+(\S+)/.exec(col(row, 'Улирал'))
    const semester = term && TERM_MAP[term[2].toLowerCase()]
    if (!term || !semester) return err(`«${col(row, 'Улирал')}» улирал танигдсангүй (жишээ: 2026-2027 өвөл).`)
    const statusRaw = col(row, 'Төлөв').toLowerCase()
    let status = statusRaw ? STATUS_MAP[statusRaw] : 'open'
    if (!status) return err(`«${col(row, 'Төлөв')}» төлөв танигдсангүй.`)
    // Хэрэглэгчийн шийдвэр: аль нэг багана сонгогдсоныг заавал taken (R2: API-аар сонгогдохгүй)
    if (YES.has(col(row, 'Сонгогдсон').toLowerCase())) status = 'taken'
    else if (status === 'open' && YES.has(col(row, 'Зөвхөн багш нарт').toLowerCase())) status = 'proposed'
    const created = col(row, 'Үүсгэсэн')
    out.topics.push({
      row: n,
      year_name: term[1],
      semester,
      title,
      title_en: orNull(col(row, 'Англи нэр')),
      thesis_type_name: col(row, 'Төрөл'),
      status,
      proposer_name: col(row, 'Санал болгосон'),
      advisor_name: orNull(col(row, 'Ментор багш') || col(row, 'Удирдагч')), // хуучин загварын багана
      organization: orNull(col(row, 'Байгууллага')),
      problem: col(row, 'Шийдэх асуудал'),
      objective: col(row, 'Зорилго'),
      expected_result: col(row, 'Хүлээгдэж буй үр дүн'),
      created_at: /^\d{4}-\d{2}-\d{2}/.test(created) ? created.slice(0, 10) : null,
    })
  })
}
