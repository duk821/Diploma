// Тэнхимийн Excel импорт: урьдчилан харах, алдаатай үед хадгалахгүй, давхардуулахгүй, зураг. Өгөгдөл зохиомол.
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { createCtx, type Ctx } from './helpers.js'

let c: Ctx
const ck: Record<string, string> = {}
// 1×1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

const T_HEAD = ['Зураг', '№', 'Овог нэр', 'Эрх', 'Албан тушаал', 'Эрдмийн зэрэг', 'Имэйл', 'Утас', 'Өрөө', 'Байгууллага', 'Судалгааны чиглэл', 'Заадаг хичээл', 'Товч намтар', 'Идэвхтэй', 'Зургийн файл']
const S_HEAD = ['№', 'Улирал', 'Сэдэв', 'Англи нэр', 'Төрөл', 'Төлөв', 'Санал болгосон', 'Ментор багш', 'Шийдэх асуудал', 'Зөвхөн багш нарт', 'Сонгогдсон', 'Үүсгэсэн']
const teacher = (name: string, role: string, email: string, photo = '') => [null, 1, name, role, 'Ахлах багш', 'MSc', email, '', '101 тоот', 'Тэнхим', 'Өгөгдөл; AI', 'Програмчлал', 'Товч намтар', 'Тийм', photo]
const topic = (title: string, type: string, by: string, extra: Partial<Record<'status' | 'advisor' | 'staff' | 'sel', string>> = {}) =>
  [1, '2026-2027 өвөл', title, null, type, extra.status ?? 'Нээлттэй', by, extra.advisor ?? '', '', extra.staff ?? '', extra.sel ?? '', '2026-12-01']

async function bundle(teachers: unknown[][], topics: unknown[][]) {
  const wb = new ExcelJS.Workbook()
  wb.addWorksheet('Багш нар').addRows([T_HEAD, ...teachers])
  wb.addWorksheet('Дипломын сэдвүүд').addRows([S_HEAD, ...topics])
  const zip = new JSZip()
  zip.file('data.xlsx', Buffer.from(await wb.xlsx.writeBuffer()))
  zip.file('zurag/01-new.png', PNG)
  return zip.generateAsync({ type: 'nodebuffer' })
}
const upload = (who: string, buf: Buffer, commit = false) =>
  c.http().post(`/api/imports${commit ? '?commit=1' : ''}`).set('Cookie', ck[who]).attach('file', buf, 'data.zip')

const GOOD_TEACHERS = [teacher('А.Шинэбагш', 'Багш', 'new.teacher@test.mn', 'zurag/01-new.png'), teacher('Тест t1', 'Багш', 't1@test.mn')]
const GOOD_TOPICS = [
  topic('Шинэ багшийн санал болгосон сэдэв', 'Бүтээгдэхүүн хөгжүүлэлт', 'А.Шинэбагш'),
  topic('Багш нарт л харагдах сэдэв', 'Инновацийн судалгаа', 'А.Шинэбагш', { staff: 'Тийм' }),
  topic('Сонгогдсон боловч оюутангүй сэдэв', 'Системийн шинжилгээ ба зохиомж', 'Тест t1', { status: 'Нээлттэй', sel: 'Тийм' }),
  topic('Оюутны санал болгосон сэдэв', 'Бүтээгдэхүүн хөгжүүлэлт', 'Оюутан', { status: 'Сонгогдсон', advisor: 'Тест t1' }),
]

beforeAll(async () => {
  c = await createCtx()
  for (const [k, r, code] of [['sec', 'secretary', null], ['t1', 'advisor', null], ['s1', 'student', 'B21FA0001']] as const) {
    await c.addUser(k, r, code)
    ck[k] = await c.cookieOf(k)
  }
  const y = await c.http().post('/api/academic-years').set('Cookie', ck.sec).send({ name: '2026-2027', semester: 1, start_date: '2026-09-01', end_date: '2027-01-31' })
  expect(y.status).toBe(201)
  await c.http().post(`/api/academic-years/${y.body.academic_year.id}/activate`).set('Cookie', ck.sec)
})
afterAll(() => c.app.close())

describe('Excel импорт', () => {
  test('эрх: оюутан 403, файлгүй/буруу файл 400', async () => {
    expect((await upload('s1', await bundle([], []))).status).toBe(403)
    expect((await c.http().post('/api/imports').set('Cookie', ck.sec)).status).toBe(400)
    const bad = await upload('sec', Buffer.from('not a zip'))
    expect(bad.status).toBe(400)
    expect(bad.body.error.message).toMatch(/xlsx эсвэл .zip/)
  })

  test('алдаатай мөр байвал commit хийсэн ч юу ч хадгалахгүй', async () => {
    const r = await upload('sec', await bundle([...GOOD_TEACHERS, teacher('Б.Буруу', 'Багш', 'not-an-email')], [...GOOD_TOPICS, topic('Танигдаагүй төрөлтэй сэдэв', 'Байхгүй төрөл', 'Тест t1')]), true)
    expect(r.status).toBe(201)
    expect(r.body.committed).toBe(false)
    expect(r.body.errors.map((e: { row: number }) => e.row).sort()).toEqual([4, 6])
    const t = await c.http().get('/api/teachers').set('Cookie', ck.s1)
    expect(t.body.teachers.some((x: { email: string }) => x.email === 'new.teacher@test.mn')).toBe(false)
  })

  test('урьдчилан харах: тоолно, хадгалахгүй', async () => {
    const r = await upload('sec', await bundle(GOOD_TEACHERS, GOOD_TOPICS))
    expect(r.body).toMatchObject({ committed: false, errors: [], teachers: { created: 1, updated: 1, photos: 1 }, topics: { created: 4, skipped: 0 } })
    expect(r.body.warnings.some((w: { message: string }) => /ментор багш Тест t1/.test(w.message))).toBe(true)
  })

  test('оруулах: багш, зураг, сэдэв; сонгогдсон сэдэв оюутанд харагдахгүй (R2)', async () => {
    const r = await upload('sec', await bundle(GOOD_TEACHERS, GOOD_TOPICS), true)
    expect(r.body).toMatchObject({ committed: true, errors: [], topics: { created: 4 } })
    const t = await c.http().get('/api/teachers').set('Cookie', ck.s1)
    const nt = t.body.teachers.find((x: { email: string }) => x.email === 'new.teacher@test.mn')
    expect(nt).toMatchObject({ degree: 'MSc', room: '101 тоот', has_photo: true, open_topics: 1 })
    const ph = await c.http().get(`/api/people/${nt.id}/photo`).set('Cookie', ck.s1)
    expect(ph.status).toBe(200)
    expect(ph.headers['content-type']).toMatch(/image\/png/)
    expect([ph.body.length, ph.body.subarray(0, 8).toString('hex')]).toEqual([PNG.length, PNG.subarray(0, 8).toString('hex')])
    const staff = await c.http().get('/api/topics').set('Cookie', ck.sec)
    const st = Object.fromEntries(staff.body.topics.map((x: { title: string; status: string }) => [x.title, x.status]))
    expect(st).toMatchObject({ 'Шинэ багшийн санал болгосон сэдэв': 'open', 'Багш нарт л харагдах сэдэв': 'proposed', 'Сонгогдсон боловч оюутангүй сэдэв': 'taken', 'Оюутны санал болгосон сэдэв': 'taken' })
    const stu = await c.http().get('/api/topics').set('Cookie', ck.s1)
    expect(stu.body.topics.map((x: { title: string }) => x.title)).toEqual(['Шинэ багшийн санал болгосон сэдэв'])
    // Шинэ багшийн нууц үг мэдэгдэхгүй тул нэвтэрч чадахгүй
    expect((await c.http().post('/api/auth/login').send({ email: 'new.teacher@test.mn', password: 'anything-123' })).status).toBe(401)
  })

  test('дахин оруулахад давхардуулахгүй', async () => {
    const r = await upload('sec', await bundle(GOOD_TEACHERS, GOOD_TOPICS), true)
    expect(r.body).toMatchObject({ committed: true, teachers: { created: 0, updated: 2 }, topics: { created: 0, skipped: 4 } })
  })

  test('байхгүй улирал алдаа өгнө', async () => {
    const wrong = [[1, '2030-2031 хавар', 'Ирээдүйн улирлын сэдэв', null, 'Бүтээгдэхүүн хөгжүүлэлт', 'Нээлттэй', 'Тест t1', '', '', '', '', '']]
    const r = await upload('sec', await bundle([], wrong))
    expect(r.body.errors[0].message).toMatch(/2030-2031 хавар улирал системд алга/)
  })
})
