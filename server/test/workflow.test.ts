// Дипломын бүрэн урсгал ба эрхийн хяналт (W1–W8 шийдвэр, 2026-12-03).
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { aiDeep, config, createCtx, type Ctx } from './helpers.js'
import { aiQueue } from '../src/ai/ai.controller.js'
import { docx } from '../src/common/docx.js'
import { protocolBody } from '../src/defense/protocol.js'
import { ANONYMOUS } from '../src/db/database.js'
import { JobsService } from '../src/notify/jobs.js'

let c: Ctx
const ck: Record<string, string> = {}
const ms: Record<string, number> = {}
let topicResearch: number
let topicDev: number
let pS1: number
let pS2: number
let pTeam: number
let critIds: number[] = []

const as = (key: string) => ({
  get: (url: string) => c.http().get(url).set('Cookie', ck[key]),
  post: (url: string, body: object = {}) => c.http().post(url).set('Cookie', ck[key]).send(body),
  put: (url: string, body: object = {}) => c.http().put(url).set('Cookie', ck[key]).send(body),
  patch: (url: string, body: object = {}) => c.http().patch(url).set('Cookie', ck[key]).send(body),
  del: (url: string) => c.http().delete(url).set('Cookie', ck[key]),
})

beforeAll(async () => {
  c = await createCtx()
  const users: [string, Parameters<Ctx['addUser']>[1], string | null][] = [
    ['sec', 'secretary', null], ['head', 'head', null], ['admin', 'admin', null],
    ['t1', 'advisor', null], ['t2', 'advisor', null], ['t3', 'advisor', null], ['rev', 'reviewer', null],
    ['s1', 'student', 'B21FA0001'], ['s2', 'student', 'B21FA0002'], ['s3', 'student', 'B21FA0003'], ['s4', 'student', 'B21FA0004'],
  ]
  for (const [k, r, code] of users) {
    await c.addUser(k, r, code)
    ck[k] = await c.cookieOf(k)
  }
})
afterAll(async () => {
  await c.app.close()
})

describe('W8 оюутны өөрийн бүртгэл (@ufe.edu.mn + имэйл баталгаажуулалт)', () => {
  // Оюутны код имэйлээс: B22FA0100@UFE.edu.mn → B22FA0100
  const body = { email: 'B22FA0100@UFE.edu.mn', full_name: 'Б. Бат', password: 'Signup-Pass-1' }

  test('өөр домэйн → 400', async () => {
    const res = await c.http().post('/api/auth/signup').send({ ...body, email: 'bat@gmail.com' })
    expect(res.status).toBe(400)
    expect(res.body.error.fields.email).toBe('Зөвхөн @ufe.edu.mn хаягаар бүртгүүлнэ.')
  })

  test('@-ийн өмнөх хэсэг оюутны код биш бол → 400 (код имэйлээс гарна)', async () => {
    const res = await c.http().post('/api/auth/signup').send({ ...body, email: 'bat@ufe.edu.mn' })
    expect(res.status).toBe(400)
    expect(res.body.error.fields.email).toBe('Оюутны кодтой сургуулийн имэйлээ оруулна уу (жишээ: b21fa0001@ufe.edu.mn).')
  })

  test('имэйл баталгаажуулалтгүй: бүртгүүлэнгүүт шууд нэвтэрнэ (cookie + user), имэйл явахгүй; дараа нь нэвтэрнэ', async () => {
    const before = c.mailer.sent.length
    const res = await c.http().post('/api/auth/signup').send({ ...body, student_code: 'IGNORED' })
    expect(res.status).toBe(201)
    expect(res.body.user).toMatchObject({ email: 'b22fa0100@ufe.edu.mn', role: 'student', student_code: 'B22FA0100' })
    expect(res.body.user.password_hash).toBeUndefined()
    expect(String(res.headers['set-cookie'])).toContain(config.cookieName)
    expect(c.mailer.sent.length).toBe(before)
    const ok = await c.http().post('/api/auth/login').send({ email: body.email, password: body.password })
    expect(ok.status).toBe(200)
    expect(ok.body.user.role).toBe('student')
  })

  test('багшаар бүртгүүлэхэд нэвтрэхгүй; нарийн бичиг идэвхжүүлсний дараа нэвтэрнэ', async () => {
    const t = { email: 'bat.teacher@ufe.edu.mn', full_name: 'Б. Багш', password: 'Signup-Pass-1' }
    const res = await c.http().post('/api/auth/signup').send({ ...t, role: 'advisor' })
    expect(res.status, JSON.stringify(res.body)).toBe(201)
    expect(res.body.user).toBeUndefined()
    expect(res.headers['set-cookie']).toBeUndefined()
    const login = () => c.http().post('/api/auth/login').send({ email: t.email, password: t.password })
    expect((await login()).status).toBe(403)
    expect((await as('sec').get('/api/notifications')).body.notifications[0]).toMatchObject({ link: '/users', body: t.email })
    const u = (await as('sec').get('/api/users?q=bat.teacher')).body.users[0]
    expect(u).toMatchObject({ role: 'advisor', is_active: false, student_code: null })
    expect((await as('sec').patch(`/api/users/${u.id}`, { is_active: true })).status).toBe(200)
    expect((await login()).body.user.role).toBe('advisor')
    await as('sec').patch(`/api/users/${u.id}`, { is_active: false }) // бусад тестийн багшийн жагсаалтад нөлөөлөхгүй
    for (const role of ['head', 'secretary', 'admin']) {
      expect((await c.http().post('/api/auth/signup').send({ ...t, email: `x.${role}@ufe.edu.mn`, role })).status).toBe(400)
    }
  })

  test('давхар бүртгэл → 409; баталгаажсан хаягт дахин имэйл явуулахгүй (204, задруулахгүй)', async () => {
    const dup = await c.http().post('/api/auth/signup').send(body)
    expect(dup.status).toBe(409)
    expect(dup.body.error.message).toBe('Энэ имэйл хаягаар бүртгэл аль хэдийн байна.')
    const before = c.mailer.sent.length
    expect((await c.http().post('/api/auth/resend-verification').send({ email: body.email })).status).toBe(204)
    expect((await c.http().post('/api/auth/resend-verification').send({ email: 'nobody@ufe.edu.mn' })).status).toBe(204)
    expect(c.mailer.sent.length).toBe(before)
  })

  test('профайлаа засна (утас)', async () => {
    const res = await as('s1').patch('/api/auth/me', { phone: '99112233' })
    expect(res.status).toBe(200)
    expect(res.body.user.phone).toBe('99112233')
  })
})

describe('W5 тохиргоо: хичээлийн жил, milestone, шалгуур (эрхлэгч, нарийн бичиг)', () => {
  test('идэвхтэй улиралгүй үед сэдэв харахад ойлгомжтой алдаа', async () => {
    const res = await as('s1').get('/api/topics')
    expect(res.status).toBe(404)
    expect(res.body.error.message).toMatch(/Идэвхтэй хичээлийн жил/)
  })

  test('оюутан, багш, admin улирал үүсгэхгүй; нарийн бичиг үүсгэж идэвхжүүлнэ', async () => {
    const y = { name: '2025-2026', semester: 1, start_date: '2025-09-01', end_date: '2026-01-31' }
    for (const k of ['s1', 't1', 'admin']) expect((await as(k).post('/api/academic-years', y)).status).toBe(403)
    const res = await as('sec').post('/api/academic-years', y)
    expect(res.status).toBe(201)
    expect((await as('sec').post(`/api/academic-years/${res.body.academic_year.id}/activate`)).status).toBe(200)
  })

  test('milestone-ууд (нийт 100), шалгуур, рубрик', async () => {
    const list: [string, string, number, number][] = [
      ['insp1', 'I үзлэг', 1, 10], ['insp2', 'II үзлэг', 2, 10], ['insp3', 'III үзлэг', 3, 10],
      ['pre_defense', 'Урьдчилсан хамгаалалт', 4, 20], ['review', 'Шүүмж', 5, 10], ['final_defense', 'Эцсийн хамгаалалт', 6, 40],
    ]
    expect((await as('t1').post('/api/milestones', { code: 'insp1', name: 'x', sort_order: 1, max_score: 10 })).status).toBe(403)
    for (const [code, name, sort_order, max_score] of list) {
      const res = await as(code === 'insp1' ? 'head' : 'sec').post('/api/milestones', { code, name, sort_order, max_score })
      expect(res.status, JSON.stringify(res.body)).toBe(201)
      ms[code] = res.body.milestone.id
    }
    const all = await as('s1').get('/api/milestones')
    expect(all.body.structure_ok).toBe(true)
    // Үзлэгийн тоо 2–4: IV үзлэг нэмж/хасна; хамгаалалтыг устгахгүй; 2-оос цөөрүүлэхгүй
    const i4 = await as('sec').post('/api/milestones', { code: 'insp4', name: 'IV үзлэг', max_score: 5 })
    expect(i4.body.milestone.sort_order).toBe(4)
    expect((await as('sec').del(`/api/milestones/${ms.pre_defense}`)).status).toBe(400)
    expect((await as('sec').del(`/api/milestones/${i4.body.milestone.id}`)).status).toBe(204)
    expect((await as('sec').del(`/api/milestones/${ms.insp3}`)).status).toBe(204)
    expect((await as('sec').del(`/api/milestones/${ms.insp2}`)).status).toBe(400)
    ms.insp3 = (await as('sec').post('/api/milestones', { code: 'insp3', name: 'III үзлэг', max_score: 10 })).body.milestone.id
    for (let i = 1; i <= 2; i++) {
      const r = await as('sec').post(`/api/milestones/${ms.insp1}/criteria`, { thesis_type: 'research', name: `Шалгуур ${i}`, max_score: 10, sort_order: i })
      expect(r.status).toBe(201)
      critIds.push(r.body.criterion.id)
    }
    expect((await as('sec').post(`/api/milestones/${ms.review}/criteria`, { thesis_type: 'research', name: 'x', max_score: 10, sort_order: 1 })).status).toBe(400)
    const rub = await as('sec').put(`/api/milestones/criteria/${critIds[0]}/rubric`, {
      levels: [{ label: 'Маш сайн', min_score: 9, max_score: 10 }, { label: 'Хангалтгүй', min_score: 0, max_score: 4 }],
    })
    expect(rub.status).toBe(200)
    expect(rub.body.rubric).toHaveLength(2)
    expect((await as('sec').put(`/api/milestones/criteria/${critIds[0]}/rubric`, { levels: [{ label: 'x', min_score: 0, max_score: 11 }] })).status).toBe(400)
  })
})

describe('Сэдвийн сан (logic.docx 4.6, 5.1): санал → хэлэлцүүлэг → нийтлэх', () => {
  const t = { thesis_type: 'research', title: 'Дипломын явцын систем судалгаа' }

  test('оюутан өөрийн сэдвийн санд хэдэн ч сэдэв оруулж, засаж, устгана; бусдад харагдахгүй', async () => {
    const ids: number[] = []
    for (const title of ['Оюутны санал А сэдэв', 'Оюутны санал Б сэдэв']) {
      const r = await as('s1').post('/api/topics', { ...t, title })
      expect(r.status).toBe(201)
      expect(r.body.topic).toMatchObject({ status: 'proposed', is_own: true })
      ids.push(r.body.topic.id)
    }
    expect((await as('s1').patch(`/api/topics/${ids[0]}`, { title: 'Оюутны санал А засвар' })).status).toBe(200)
    expect((await as('s2').get('/api/topics')).body.topics.some((x: { id: number }) => ids.includes(x.id))).toBe(false)
    expect((await as('s2').patch(`/api/topics/${ids[0]}`, { title: 'Өөр оюутан засна' })).status).toBe(403)
    for (const id of ids) expect((await as('s1').del(`/api/topics/${id}`)).status).toBe(204)
  })

  test('шүүмжлэгч сэдэв нэмэхгүй; багш нэмэхэд «proposed» (хэлэлцүүлэгт)', async () => {
    expect((await as('rev').post('/api/topics', t)).status).toBe(403)
    const r = await as('t1').post('/api/topics', t)
    expect(r.status).toBe(201)
    expect(r.body.topic.status).toBe('proposed')
    topicResearch = r.body.topic.id
    topicDev = (await as('t2').post('/api/topics', { thesis_type: 'development', title: 'Мобайл апп хөгжүүлэлт баг' })).body.topic.id
  })

  test('хэлэлцүүлэгт сэдэв оюутанд харагдахгүй; багш нар сэтгэгдэл бичнэ, оюутан бичихгүй', async () => {
    expect((await as('s1').get('/api/topics')).body.topics).toHaveLength(0)
    expect((await as('s1').get(`/api/topics/${topicResearch}`)).status).toBe(404)
    expect((await as('s1').post(`/api/topics/${topicResearch}/comments`, { body: 'x' })).status).toBe(403)
    const c2 = await as('t2').post(`/api/topics/${topicResearch}/comments`, { body: 'Зорилгыг тодруулах' })
    expect(c2.status).toBe(201)
    expect(c2.body.comments).toHaveLength(1)
    expect(c2.body.topic.comment_count).toBe(1)
  })

  test('засах: санал болгосон багш эсвэл тэнхим; өөр багш 403', async () => {
    expect((await as('t2').patch(`/api/topics/${topicResearch}`, { objective: 'x' })).status).toBe(403)
    expect((await as('t1').patch(`/api/topics/${topicResearch}`, { objective: 'Зорилго' })).status).toBe(200)
    expect((await as('sec').patch(`/api/topics/${topicResearch}`, { problem: 'Асуудал' })).status).toBe(200)
  })

  test('«Давхцаж магадгүй»: төстэй гарчигтай сэдвийг заана; өөрийн санал болгосныг устгана', async () => {
    const dup = await as('t3').post('/api/topics', { thesis_type: 'development', title: 'Мобайл апп хөгжүүлэлт систем' })
    const list = await as('t2').get('/api/topics')
    const dev = list.body.topics.find((x: { id: number }) => x.id === topicDev)
    expect(dev.similar.map((x: { id: number }) => x.id)).toEqual([dup.body.topic.id])
    expect((await as('t3').del(`/api/topics/${dup.body.topic.id}`)).status).toBe(204)
  })

  test('зөвхөн тэнхим нийтэлнэ → open, оюутанд харагдана', async () => {
    expect((await as('t1').post(`/api/topics/${topicResearch}/publish`)).status).toBe(403)
    const r = await as('sec').post(`/api/topics/${topicResearch}/publish`)
    expect(r.body.topic.status).toBe('open')
    expect((await as('head').post(`/api/topics/${topicDev}/publish`)).status).toBe(200)
    expect((await as('sec').post(`/api/topics/${topicDev}/publish`)).status).toBe(400)
    const seen = await as('s1').get(`/api/topics/${topicResearch}`)
    expect(seen.status).toBe(200)
    expect(seen.body.comments).toBeUndefined()
    expect(seen.body.topic.proposed_by).toBeUndefined()
  })
})

describe('Сонголт ба оюутны сэдэв (logic.docx 4.6, 4.8): хамтрагчийн кодтой нэг алхамт хүсэлт', () => {
  test('сонгоход шууд тэнхимд очно (submitted); өөр оюутанд сэдэв харагдахаа больж, API-аар ч сонгохгүй', async () => {
    const a = await as('s1').post('/api/projects', { topic_id: topicResearch })
    expect(a.status).toBe(201)
    expect(a.body.project.status).toBe('submitted')
    pS1 = a.body.project.id
    expect((await as('s3').get('/api/topics')).body.topics.map((x: { id: number }) => x.id)).not.toContain(topicResearch)
    const late = await as('s3').post('/api/projects', { topic_id: topicResearch })
    expect(late.status).toBe(409)
    expect(late.body.error.message).toBe('Энэ сэдвийг өөр баг түрүүлж илгээсэн байна.')
    const staff = (await as('sec').get('/api/topics')).body.topics.find((x: { id: number }) => x.id === topicResearch)
    expect([staff.request_status, staff.students]).toEqual(['submitted', 'Тест s1'])
  })

  test('хамтрагч: буруу код, өөрийн код, өөр төсөлд байгаа оюутан → татгалзана; зөв бол багаараа', async () => {
    const bad = await as('s3').post('/api/projects', { topic_id: topicDev, member_codes: ['ZZ000000'] })
    expect(bad.status).toBe(400)
    expect(bad.body.error.fields.member_codes).toMatch(/олдсонгүй/)
    expect((await as('s3').post('/api/projects', { topic_id: topicDev, member_codes: ['b21fa0003'] })).status).toBe(400)
    const busy = await as('s3').post('/api/projects', { topic_id: topicDev, member_codes: ['B21FA0001'] })
    expect(busy.status).toBe(409)
    expect(busy.body.error.message).toBe('Энэ оюутан энэ улиралд өөр төсөлд хамрагдсан байна.')
    expect((await as('s3').post('/api/projects', { topic_id: topicDev, member_codes: ['A', 'B', 'C'] })).status).toBe(400)
    const ok = await as('s3').post('/api/projects', { topic_id: topicDev, member_codes: ['b21fa0004'] })
    expect(ok.status).toBe(201)
    pTeam = ok.body.project.id
    expect(ok.body.project.members).toHaveLength(2)
    expect((await as('s4').get('/api/projects/mine')).body.project.id).toBe(pTeam)
  })

  test('оюутан өөрийн санал болгосон сэдвээ шийдвэр гарахаас өмнө цуцална: төсөл, сэдэв хамт устна', async () => {
    const r = await as('s2').post('/api/projects', { topic: { thesis_type: 'research', title: 'Цуцлах оюутны сэдэв' } })
    expect(r.body.project.status).toBe('submitted')
    expect((await as('s3').del(`/api/projects/${r.body.project.id}`)).status).toBe(403)
    expect((await as('s2').del(`/api/projects/${r.body.project.id}`)).status).toBe(204)
    expect((await as('s2').get('/api/projects/mine')).body.project).toBeNull()
    expect((await as('sec').get(`/api/topics/${r.body.project.topic_id}`)).status).toBe(404)
  })

  test('оюутан өөрийн сэдвээ санал болгоно: бусад оюутанд харагдахгүй, өөрт нь «миний»', async () => {
    const r = await as('s2').post('/api/projects', { topic: { thesis_type: 'research', title: 'Оюутны өөрийн сэдэв судалгаа' } })
    expect(r.status).toBe(201)
    pS2 = r.body.project.id
    expect(r.body.project.status).toBe('submitted')
    expect(r.body.project.proposed_by_role).toBe('student')
    const mine = (await as('s2').get('/api/topics')).body.topics
    expect(mine.filter((x: { is_mine: boolean }) => x.is_mine)).toHaveLength(1)
    expect((await as('s3').get('/api/topics')).body.topics.map((x: { id: number }) => x.id)).not.toContain(r.body.project.topic_id)
    expect((await as('sec').post(`/api/topics/${r.body.project.topic_id}/publish`)).status).toBe(400)
  })

  test('хамааралгүй оюутан бусдын төслийг харахгүй; admin төсөл харахгүй', async () => {
    expect((await as('s2').get(`/api/projects/${pS1}`)).status).toBe(403)
    expect((await as('admin').get('/api/projects')).status).toBe(403)
    expect((await as('admin').get('/api/users')).status).toBe(200)
    expect((await as('s1').get('/api/projects/mine')).body.project.id).toBe(pS1)
  })
})

describe('Тэнхимийн шийдвэр (logic.docx 4.8, 5.2): эрхлэгч ба нарийн бичиг; ментор багш оноох', () => {
  test('багш шийдвэр гаргахгүй; тайлбаргүй татгалзахгүй', async () => {
    expect((await as('t1').post(`/api/projects/${pS1}/decision`, { decision: 'approved' })).status).toBe(403)
    expect((await as('head').post(`/api/projects/${pS1}/decision`, { decision: 'rejected' })).status).toBe(400)
  })

  test('нарийн бичиг батлахад сэдвийн багш ментор багш болж, сэдэв taken', async () => {
    const res = await as('sec').post(`/api/projects/${pS1}/decision`, { decision: 'approved' })
    expect(res.status).toBe(200)
    expect(res.body.project.status).toBe('approved')
    expect(res.body.project.advisor_id).toBe(c.ids.t1)
    expect(res.body.warning).toBeNull()
    expect((await as('t1').get(`/api/topics/${topicResearch}`)).body.topic.status).toBe('taken')
    expect((await as('t1').patch(`/api/topics/${topicResearch}`, { objective: 'x' })).status).toBe(400)
  })

  test('оюутны сэдвийг ментор багшгүй батлахгүй; засвар хүсэхэд оюутан засаад дахин илгээнэ', async () => {
    const no = await as('head').post(`/api/projects/${pS2}/decision`, { decision: 'approved' })
    expect(no.status).toBe(400)
    expect(no.body.error.message).toMatch(/ментор багш оноох/)
    expect((await as('head').post(`/api/projects/${pS2}/decision`, { decision: 'revision_requested', comment: 'Зорилгоо тодруул' })).status).toBe(200)
    const topicId = (await as('s2').get(`/api/projects/${pS2}`)).body.project.topic_id
    expect((await as('s2').patch(`/api/topics/${topicId}`, { objective: 'Шинэчилсэн зорилго' })).status).toBe(200)
    const again = await as('s2').post(`/api/projects/${pS2}/resubmit`)
    expect(again.status).toBe(200)
    expect(again.body.project.status).toBe('submitted')
    expect((await as('s2').patch(`/api/topics/${topicId}`, { objective: 'y' })).status).toBe(400)
  })

  test('ментор багш солих: тэнхим; ачаалал хэтэрвэл анхааруулна (хориглохгүй)', async () => {
    const team = await as('head').post(`/api/projects/${pTeam}/decision`, { decision: 'approved' })
    expect(team.body.project.advisor_id).toBe(c.ids.t2)
    await c.db.exec('update academic_years set advisor_load_max = 1')
    expect((await as('t1').patch(`/api/projects/${pS1}/advisor`, { advisor_id: c.ids.t2 })).status).toBe(403)
    const moved = await as('sec').patch(`/api/projects/${pS1}/advisor`, { advisor_id: c.ids.t2 })
    expect(moved.status).toBe(200)
    expect(moved.body.project.advisor_id).toBe(c.ids.t2)
    expect(moved.body.warning).toMatch(/2 төсөл удирдаж байна \(хязгаар 1\)/)
    expect((await as('sec').patch(`/api/projects/${pS1}/advisor`, { advisor_id: c.ids.s1 })).status).toBe(400)
    await as('sec').patch(`/api/projects/${pS1}/advisor`, { advisor_id: c.ids.t1 })
    await c.db.exec('update academic_years set advisor_load_max = 8')
  })
  test('тэнхим батлагдсан төсөлд гишүүн нэмж баг бүрдүүлнэ, хасна; ахлагчийг хасахгүй; оюутан батлагдсан төсөлд нэмэхгүй', async () => {
    const u = await as('sec').post('/api/users', { email: 'b21fa0009@ufe.edu.mn', full_name: 'Тест s9', role: 'student', student_code: 'B21FA0009', password: 'Password123' })
    expect(u.status, JSON.stringify(u.body)).toBe(201)
    const sid = u.body.user.id
    expect((await as('s3').post(`/api/projects/${pTeam}/members`, { student_code: 'B21FA0009' })).status).toBe(400) // батлагдсан
    const add = await as('sec').post(`/api/projects/${pTeam}/members`, { student_code: 'B21FA0009' })
    expect(add.status, JSON.stringify(add.body)).toBe(201)
    expect(add.body.project.status).toBe('approved')
    expect(add.body.project.members.map((m: { student_code: string }) => m.student_code)).toContain('B21FA0009')
    const leader = add.body.project.members.find((m: { is_leader: boolean }) => m.is_leader).student_id
    expect((await as('sec').del(`/api/projects/${pTeam}/members/${leader}`)).status).toBe(400)
    expect((await as('sec').del(`/api/projects/${pTeam}/members/${sid}`)).status).toBe(200)
  })
})

describe('W6 үнэлгээ: эрхлэгч + ментор багш + комисс', () => {
  test('комисс, ментор багш биш багш үнэлэхгүй', async () => {
    expect((await as('t3').get(`/api/projects/${pS1}/milestones/${ms.insp1}/evaluation`)).status).toBe(403)
  })

  test('өөрийн төрлийн шалгуургүй төсөл (хөгжүүлэлт) үе шатны үндсэн шалгуураар (судалгаа) үнэлэгдэнэ', async () => {
    const r = await as('head').get(`/api/projects/${pTeam}/milestones/${ms.insp1}/evaluation`)
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body.criteria.map((x: { id: number }) => x.id)).toEqual(critIds)
  })

  test('ментор багш: дутуу илгээхгүй → бүрэн илгээнэ → дахин засахгүй → нарийн бичиг нээнэ', async () => {
    const url = `/api/projects/${pS1}/milestones/${ms.insp1}/evaluation`
    const form = await as('t1').get(url)
    expect(form.status).toBe(200)
    expect(form.body.criteria).toHaveLength(2)
    const partial = await as('t1').put(url, { feedback: 'Сайн', scores: [{ criterion_id: critIds[0], score: 9 }], submit: true })
    expect(partial.status).toBe(400)
    expect(partial.body.error.message).toMatch(/1 дутуу/)
    const over = await as('t1').put(url, { scores: [{ criterion_id: critIds[0], score: 11 }] })
    expect(over.status).toBe(400)
    const full = await as('t1').put(url, { feedback: 'Сайн', scores: [{ criterion_id: critIds[0], score: 9 }, { criterion_id: critIds[1], score: 8 }], submit: true })
    expect(full.status).toBe(200)
    expect(full.body.evaluation.status).toBe('submitted')
    expect((await as('t1').put(url, { scores: [] })).status).toBe(403)
    expect((await as('head').post(`/api/evaluations/${full.body.evaluation.id}/reopen`)).status).toBe(403)
    expect((await as('sec').post(`/api/evaluations/${full.body.evaluation.id}/reopen`)).status).toBe(200)
    await as('t1').put(url, { feedback: 'Сайн', scores: [], submit: true })
  })

  test('эрхлэгч комиссгүйгээр, комиссын гишүүн оноогдсоны дараа үнэлнэ; оноо дунджаар тооцогдоно', async () => {
    const url = `/api/projects/${pS1}/milestones/${ms.insp1}/evaluation`
    const full = (s1: number, s2: number) => ({ feedback: 'Зөвлөмж', scores: [{ criterion_id: critIds[0], score: s1 }, { criterion_id: critIds[1], score: s2 }], submit: true })
    expect((await as('head').put(url, full(10, 10))).status).toBe(200)
    expect((await as('t2').get(url)).status).toBe(403)
    expect((await as('t1').put(`/api/milestones/${ms.insp1}/committee`, { members: [{ user_id: c.ids.t2 }] })).status).toBe(403)
    expect((await as('head').put(`/api/milestones/${ms.insp1}/committee`, { members: [{ user_id: c.ids.t2 }] })).status).toBe(403) // зөвхөн нарийн бичиг
    expect((await as('sec').put(`/api/milestones/${ms.insp1}/committee`, { members: [{ user_id: c.ids.s1 }] })).status).toBe(400)
    expect((await as('sec').put(`/api/milestones/${ms.insp1}/committee`, { members: [{ user_id: c.ids.t2, role: 'chair' }] })).status).toBe(200)
    expect((await as('t2').put(url, full(7, 7))).status).toBe(200)
    const tasks = await as('t2').get('/api/evaluations/tasks')
    expect(tasks.body.tasks.some((t: { project_id: number; status: string }) => t.project_id === pS1 && t.status === 'submitted')).toBe(true)
    const p = await as('s1').get(`/api/projects/${pS1}`)
    const insp1 = p.body.milestone_scores.find((m: { code: string }) => m.code === 'insp1')
    // (17 + 20 + 14) / 60 × 10 = 8.5
    expect([insp1.points, insp1.evaluator_count]).toEqual([8.5, 3])
    const evals = await as('s1').get(`/api/projects/${pS1}/evaluations`)
    expect(evals.body.evaluations).toHaveLength(3)
  })

  test('ажлын самбар хугацаа өнгөрсөн төслүүдээс үнэлгээгүйг тоолно', async () => {
    expect((await as('s1').get('/api/task-board')).status).toBe(403)
    const milestone = `/api/milestones/${ms.insp1}`
    expect((await as('sec').patch(milestone, { due_date: '2025-11-07' })).status).toBe(200)
    try {
      const board = await as('sec').get('/api/task-board')
      expect(board.status, JSON.stringify(board.body)).toBe(200)
      const row = board.body.milestones.find((m: { code: string }) => m.code === 'insp1')
      expect(row.eligible).toBeGreaterThan(1)
      expect(row.short).toBe(row.eligible - row.evaluated)
    } finally {
      await as('sec').patch(milestone, { due_date: null })
    }
  })
})

describe('Шүүмж, протокол, хуваарь, тайлан', () => {
  let reviewId: number
  test('ментор багшийг шүүмжлэгч болгохгүй; шүүмжлэгч оноож, тэр бичнэ', async () => {
    const self = await as('sec').put(`/api/projects/${pS1}/review`, { reviewer_id: c.ids.t1 })
    expect(self.status).toBe(400)
    expect(self.body.error.message).toMatch(/Ментор багш/)
    expect((await as('head').put(`/api/projects/${pS1}/review`, { reviewer_id: c.ids.rev })).status).toBe(403) // зөвхөн нарийн бичиг
    const r = await as('sec').put(`/api/projects/${pS1}/review`, { reviewer_id: c.ids.rev, due_date: '2026-01-02' })
    expect(r.status).toBe(200)
    reviewId = r.body.review.id
    expect((await as('s1').get(`/api/reviews/${reviewId}`)).status).toBe(403)
    expect((await as('t1').get(`/api/reviews/${reviewId}`)).status).toBe(403) // ментор багш шүүмжийг харахгүй, зөвхөн оноогдсон шүүмжлэгч
    expect((await as('rev').get(`/api/reviews/${reviewId}`)).status).toBe(200)
    expect((await as('t2').put(`/api/reviews/${reviewId}`, { conclusion: 'x' })).status).toBe(403)
    const bad = await as('rev').put(`/api/reviews/${reviewId}`, { analysis: 'Шинжилгээ', submit: true })
    expect(bad.status).toBe(400)
    expect(Object.keys(bad.body.error.fields).sort()).toEqual(['conclusion', 'criteria'])
    // Загвар сэдвийн төрлөөр автоматаар: шалгуурын тоо төрлөөс хамаарна
    const sheet = (await as('rev').get(`/api/reviews/${reviewId}`)).body.sheet
    expect(sheet.criteria.length).toBeGreaterThanOrEqual(6)
    expect(sheet.sections.map((s: { key: string }) => s.key)).toEqual(['significance', 'ideas', 'analysis', 'weaknesses', 'conclusion'])
    expect((await as('rev').put(`/api/reviews/${reviewId}`, { criteria: Array(sheet.criteria.length + 1).fill(50) })).status).toBe(400)
    const half = await as('rev').put(`/api/reviews/${reviewId}`, { criteria: [80, 100], conclusion: 'x', submit: true })
    expect(half.status).toBe(400) // бүх шалгуур бөглөгдөөгүй
    const draft = await as('rev').put(`/api/reviews/${reviewId}`, { criteria: [80, 100], ideas: 'Санаа' })
    expect(draft.body.review).toMatchObject({ status: 'draft', ideas: 'Санаа', score_percent: null })
    const crit = Array(sheet.criteria.length).fill(90)
    const ok = await as('rev').put(`/api/reviews/${reviewId}`, { analysis: 'Шинжилгээ', ideas: 'Үндсэн санаа', conclusion: 'Хамгаалалтад оруулна', criteria: crit, submit: true })
    expect(ok.status).toBe(200)
    expect(Number(ok.body.review.score_percent)).toBe(90) // ерөнхий дүн = дундаж
    expect((await as('s1').get(`/api/reviews/${reviewId}`)).status).toBe(200)
    expect((await as('rev').get('/api/reviews/mine')).body.reviews).toHaveLength(1)
  })

  test('протокол: ментор багш, комисс, нарийн бичиг бичихгүй (зөвхөн тэнхимийн туслах, эцсийн хамгаалалтад)', async () => {
    const url = `/api/projects/${pS1}/protocol-notes`
    for (const k of ['s1', 't1', 't2', 'sec', 'head']) expect((await as(k).post(url, { milestone_id: ms.insp1, note: 'x' })).status, k).toBe(403)
    expect((await as('s1').get(url)).status).toBe(403)
    expect((await as('head').get(url)).body.notes).toHaveLength(0)
  })

  test('хуваарь (бөөнөөр): давхцал 409, өөр өрөө OK, эхлэх ≥ дуусах 400, цаггүй бол устгана, мэдэгдэл', async () => {
    const url = `/api/milestones/${ms.insp2}/schedule`
    const at = (h: string) => `2025-12-01T${h}:00+08:00`
    const slot = (pid: number, s: string | null, e: string | null, room: string | null) => ({ project_id: pid, starts_at: s && at(s), ends_at: e && at(e), room })
    expect((await as('s1').put(url, { slots: [slot(pS1, '09:00', '09:20', 'A')] })).status).toBe(403)
    expect((await as('t1').put(url, { slots: [slot(pS1, '09:00', '09:20', 'A')] })).status).toBe(403)
    expect((await as('sec').put(url, { slots: [slot(pS1, '09:20', '09:00', 'A')] })).status).toBe(400)
    const clash = await as('sec').put(url, { slots: [slot(pS1, '09:00', '09:20', 'A'), slot(pTeam, '09:10', '09:30', ' a ')] })
    expect(clash.status).toBe(409)
    expect(clash.body.error.message).toMatch(/Нэг өрөөнд \(A\)/)
    expect((await as('sec').put(url, { slots: [slot(pS1, '09:00', '09:20', null), slot(pTeam, '09:10', '09:30', null)] })).status).toBe(409)
    const notes = async () => (await c.db.tx(ANONYMOUS, (q) => q.query<{ n: number }>(`select count(*)::int as n from notifications where kind = 'schedule'`))).rows[0].n
    const before = await notes()
    const ok = await as('sec').put(url, { slots: [slot(pS1, '09:00', '09:20', 'A'), slot(pTeam, '09:10', '09:30', 'B')], notify: true })
    expect(ok.status, JSON.stringify(ok.body)).toBe(200)
    expect(ok.body.schedule).toHaveLength(2)
    expect(await notes()).toBeGreaterThan(before)
    // Цагийг солих (нэг өрөөнд) — түр давхцалгүй хадгалагдана; мэдэгдэлгүй
    const mid = await notes()
    expect((await as('sec').put(url, { slots: [slot(pS1, '09:20', '09:40', 'A'), slot(pTeam, '09:00', '09:20', 'A')] })).status).toBe(200)
    expect(await notes()).toBe(mid)
    const cleared = await as('sec').put(url, { slots: [slot(pS1, null, null, null), slot(pTeam, null, null, null)] })
    expect(cleared.body.schedule).toHaveLength(0)
  })

  test('хуваарь: батлагдсан төсөлд л ононо', async () => {
    const slot = { starts_at: '2025-11-07T09:00:00+08:00', ends_at: '2025-11-07T09:20:00+08:00', room: '301' }
    expect((await as('sec').put(`/api/milestones/${ms.insp1}/schedule`, { ...slot, project_id: pS2 })).status).toBe(400)
    const ok = await as('sec').put(`/api/milestones/${ms.insp1}/schedule`, { ...slot, project_id: pS1 })
    expect(ok.status).toBe(200)
    expect((await as('s1').get(`/api/projects/${pS1}`)).body.schedule).toHaveLength(1)
  })

  test('тайлан ба CSV: эрхлэгч/нарийн бичиг; оюутан, багш 403', async () => {
    for (const k of ['s1', 't1', 'admin']) expect((await as(k).get('/api/reports/scores')).status).toBe(403)
    const r = await as('head').get('/api/reports/scores')
    expect(r.status).toBe(200)
    expect(r.body.rows).toHaveLength(2) // батлагдсан 2 төсөл (pS1, pTeam)
    expect(r.body.rows.find((x: { project_id: number }) => x.project_id === pS1).total_points).toBe(17.5) // 8.5 + 90% × 10
    const csv = await as('sec').get('/api/reports/scores.csv')
    expect(csv.headers['content-type']).toMatch(/text\/csv/)
    expect(csv.text.startsWith('﻿Сэдэв,')).toBe(true)
  })
})

const binary = (res: NodeJS.ReadableStream, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = []
  res.on('data', (d: Buffer) => chunks.push(d))
  res.on('end', () => cb(null, Buffer.concat(chunks)))
}

describe('Тэмдэглэлийн дэвтэр, буцаалт, тайлан, протокол (#3–#7)', () => {
  type Ev = { role: string; status: string; user_id: number }
  type Pr = { project_id: number; complete: boolean; evaluators: Ev[]; slot: { room: string } | null }

  test('#6 үнэлгээний явц: ментор багш → комисс → эрхлэгч; багш, оюутан 403', async () => {
    for (const k of ['t1', 's1']) expect((await as(k).get(`/api/milestones/${ms.insp1}/evaluation-status`)).status).toBe(403)
    const s = await as('sec').get(`/api/milestones/${ms.insp1}/evaluation-status`)
    expect(s.status).toBe(200)
    const p1 = s.body.projects.find((p: Pr) => p.project_id === pS1)
    expect(p1.evaluators.map((e: Ev) => [e.role, e.status])).toEqual([['advisor', 'submitted'], ['committee', 'submitted'], ['head', 'submitted']])
    expect([p1.complete, p1.slot?.room]).toEqual([true, '301'])
    const team: Pr = s.body.projects.find((p: Pr) => p.project_id === pTeam)
    expect(team.evaluators.every((e) => e.status === 'none')).toBe(true)
    expect(s.body.summary).toEqual({ projects: 2, complete: 1, missing: team.evaluators.length })
  })

  test('#6 сануулга: зөвхөн илгээгээгүй үнэлэгч бүрт нэг мэдэгдэл', async () => {
    expect((await as('t1').post(`/api/milestones/${ms.insp1}/remind`)).status).toBe(403)
    const r = await as('sec').post(`/api/milestones/${ms.insp1}/remind`)
    expect(r.status).toBe(200)
    const { rows } = await c.db.tx(ANONYMOUS, (q) => q.query<{ user_id: number }>(`select user_id from notifications where title like 'I үзлэг: % дутуу байна'`))
    expect(rows.length).toBe(r.body.reminded)
    expect(r.body.reminded).toBeGreaterThan(0)
    const only = await as('sec').post(`/api/milestones/${ms.insp1}/remind`, { user_ids: [c.ids.t3] })
    expect(only.body.reminded).toBe(0) // t3 энэ үзлэгт үнэлэгч биш
  })

  test('#7 үнэлгээ буцаах: шалтгаан form дээр харагдаж, мэдэгдэнэ; дахин илгээхэд арилна', async () => {
    const url = `/api/projects/${pS1}/milestones/${ms.insp1}/evaluation`
    const form = await as('t1').get(url)
    const eid = form.body.evaluation.id
    expect((await as('head').post(`/api/evaluations/${eid}/return`, { reason: 'x' })).status).toBe(403)
    expect((await as('sec').post(`/api/evaluations/${eid}/return`, { reason: 'Шалгуур 2-ын оноог шалгана уу' })).status).toBe(200)
    const again = await as('t1').get(url)
    expect([again.body.evaluation.status, again.body.evaluation.return_reason]).toEqual(['draft', 'Шалгуур 2-ын оноог шалгана уу'])
    const { rows } = await c.db.tx(ANONYMOUS, (q) => q.query(`select 1 from notifications where user_id = $1 and body = 'Шалгуур 2-ын оноог шалгана уу'`, [c.ids.t1]))
    expect(rows).toHaveLength(1)
    const scores = again.body.evaluation.scores.map((x: { criterion_id: number; score: number }) => ({ criterion_id: x.criterion_id, score: x.score }))
    const re = await as('t1').put(url, { feedback: 'Сайн', scores, submit: true })
    expect([re.body.evaluation.status, re.body.evaluation.return_reason]).toEqual(['submitted', null])
  })

  test('#7 шүүмж буцаах ба дахин илгээх', async () => {
    const rid = (await as('rev').get('/api/reviews/mine')).body.reviews[0].id
    expect((await as('sec').post(`/api/reviews/${rid}/return`, { reason: 'Дүгнэлтээ тодруулна уу' })).status).toBe(200)
    const rv = await as('rev').get(`/api/reviews/${rid}`)
    expect([rv.body.review.status, rv.body.review.return_reason]).toEqual(['draft', 'Дүгнэлтээ тодруулна уу'])
    const n = rv.body.sheet.criteria.length
    expect(rv.body.review.criteria).toHaveLength(n) // буцаасан шүүмжид өмнөх оноо хадгалагдсан
    const ok = await as('rev').put(`/api/reviews/${rid}`, { analysis: 'Шинжилгээ', conclusion: 'Хамгаалалтад оруулна', criteria: Array(n).fill(90), submit: true })
    expect([ok.body.review.status, ok.body.review.return_reason]).toEqual(['submitted', null])
  })

  test('#5 үзлэгийн Excel тайлан, #4 протокол ба шүүмжийн .docx', async () => {
    expect((await as('t1').get(`/api/milestones/${ms.insp1}/report.xlsx`)).status).toBe(403)
    const x = await as('sec').get(`/api/milestones/${ms.insp1}/report.xlsx`).buffer(true).parse(binary)
    expect(x.status).toBe(200)
    expect(x.headers['content-disposition']).toMatch(/filename\*=UTF-8''/)
    const ExcelJS = (await import('exceljs')).default
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(x.body)
    const rows = wb.getWorksheet('Нэгтгэл')!.getSheetValues().filter(Boolean) as unknown[][]
    const r1 = rows.find((r) => r.includes('B21FA0001'))!
    expect(r1).toContain(8.5)
    expect(r1).toContain(3) // үнэлэгчийн тоо
    const JSZip = (await import('jszip')).default
    const docXml = async (res: { body: Buffer }) => (await JSZip.loadAsync(res.body)).file('word/document.xml')!.async('string')
    // Протокол зөвхөн эцсийн хамгаалалтад (загвартай .docx-ийг «Эцсийн хамгаалалтын протокол» тестэд шалгана)
    const proto = await as('sec').get(`/api/milestones/${ms.insp1}/protocol.docx?project_id=${pS1}`)
    expect(proto.status).toBe(400)
    expect(proto.body.error.message).toMatch(/эцсийн хамгаалалт/)
    const rid = (await as('rev').get('/api/reviews/mine')).body.reviews[0].id
    expect((await as('t3').get(`/api/reviews/${rid}/review.docx`)).status).toBe(403)
    expect((await as('t1').get(`/api/reviews/${rid}/review.docx`)).status).toBe(403) // ментор багш ч харахгүй
    const rev = await as('s1').get(`/api/reviews/${rid}/review.docx`).buffer(true).parse(binary)
    expect(rev.status).toBe(200)
    const xml = await docXml(rev)
    expect(xml).toContain('ДИПЛОМЫН ТӨСЛИЙН ШҮҮМЖИЙН ХУУДАС')
    expect(xml).toContain('90%')
    expect(xml).toContain('Хамгаалалтад оруулна')
    expect(xml).not.toMatch(/\{\{/)
    expect(xml).not.toContain('НООРОГ')
    // Загвар = сэдвийн төрөл: шалгуурын эхний мөр төрлийн загвараас
    const crit = (await as('rev').get(`/api/reviews/${rid}`)).body.sheet.criteria as string[]
    expect(xml).toContain(crit[1].slice(0, 15))
    expect((await as('rev').get('/api/reviews/export.csv')).status).toBe(403)
    const csv = await as('sec').get('/api/reviews/export.csv')
    expect(csv.status).toBe(200)
    expect(csv.text).toMatch(/^\uFEFFСэдэв,Оюутан/)
    expect(csv.text).toContain(',Илгээсэн,90')
  })

  test('#8 шүүмжлэгч сонгох: зөвхөн нарийн бичиг, ментор багшгүй, зөвхөн нэр; бөөнөөр оноох нэг транзакц', async () => {
    for (const k of ['t1', 'head']) expect((await as(k).get('/api/reviews/suggestions')).status).toBe(403)
    const s = await as('sec').get('/api/reviews/suggestions')
    expect(s.status).toBe(200)
    type Sug = { project_id: number; current: { reviewer_id: number } | null; suggestions: { user_id: number }[] }
    const p1: Sug = s.body.projects.find((p: Sug) => p.project_id === pS1)
    expect(p1.current?.reviewer_id).toBe(c.ids.rev)
    const team: Sug = s.body.projects.find((p: Sug) => p.project_id === pTeam)
    expect(team.current).toBeNull()
    const { rows: who } = await c.db.tx(ANONYMOUS, (q) =>
      q.query<{ id: number }>(`select advisor_id as id from projects where id = $1 union select student_id from project_members where project_id = $1`, [pTeam]),
    )
    const forbidden = who.map((r) => Number(r.id))
    expect(team.suggestions.length).toBeGreaterThan(0)
    expect(Object.keys(team.suggestions[0]).sort()).toEqual(['full_name', 'user_id'])
    expect(team.suggestions.some((x) => forbidden.includes(x.user_id))).toBe(false)
    // Ментор багшийг оноох нь trigger-ээр унаж, бүх багц буцна
    const bad = await as('sec').post('/api/reviews/assign', { assignments: [{ project_id: pTeam, reviewer_id: team.suggestions[0].user_id }, { project_id: pS1, reviewer_id: c.ids.t1 }] })
    expect(bad.status).toBe(400)
    expect((await as('sec').get('/api/reviews/suggestions')).body.projects.find((p: Sug) => p.project_id === pTeam).current).toBeNull()
    const ok = await as('sec').post('/api/reviews/assign', { assignments: [{ project_id: pTeam, reviewer_id: team.suggestions[0].user_id, due_date: '2026-12-20' }] })
    expect([ok.status, ok.body.assigned]).toEqual([200, 1])
    // Шүүмжлэгчийг болиулах: зөвхөн илгээгээгүй; багш 403; дахин болиулахад 404 (дараагийн тестийн төлөвийг ч хадгална)
    const picked = team.suggestions[0].user_id
    expect((await as('t1').del(`/api/projects/${pTeam}/review`)).status).toBe(403)
    expect((await as('sec').del(`/api/projects/${pS1}/review`)).status).toBe(400) // илгээсэн шүүмж
    expect((await as('sec').del(`/api/projects/${pTeam}/review`)).status).toBe(204)
    expect((await as('sec').del(`/api/projects/${pTeam}/review`)).status).toBe(404)
    const { rows: n } = await c.db.tx(ANONYMOUS, (q) => q.query<{ title: string }>(`select title from notifications where user_id = $1 order by id desc limit 1`, [picked]))
    expect(n[0].title).toBe('Шүүмж бичих даалгавар цуцлагдлаа')
    // Бүх боломжит багш жагсаалтад (зөвхөн 3 биш)
    expect(team.suggestions.length).toBeGreaterThanOrEqual(3)
  })

  test('#9 урьдчилсан хамгаалалтын санал; төслийн бэлэн байдал', async () => {
    expect((await as('t1').get('/api/pre-defense/suggestions')).status).toBe(403)
    const pre = await as('sec').get('/api/pre-defense/suggestions')
    expect(pre.status).toBe(200)
    expect(pre.body.projects.find((p: { project_id: number }) => p.project_id === pS1)).toMatchObject({ suggestion: { result: null }, decision: null, differs: false })
    const mine = await as('s1').get(`/api/projects/${pS1}/readiness`)
    expect([mine.status, mine.body.readiness.ready]).toEqual([200, false])
    expect(mine.body.readiness.items.find((i: { key: string }) => i.key === 'review').ok).toBe(true)
    expect((await as('s4').get(`/api/projects/${pS1}/readiness`)).status).toBe(403)
  })

  test('#10 дүн: шалгуураар задлах, статистик, багшийн ачаалал', async () => {
    expect((await as('t1').get('/api/gradebook/workload')).status).toBe(403)
    const cr = await as('sec').get(`/api/gradebook/criteria?milestone_id=${ms.insp1}`)
    expect(cr.status).toBe(200)
    const row = cr.body.rows.find((r: { project_id: number }) => r.project_id === pS1)
    // t1 (9, 8), эрхлэгч (10, 10), t2 (7, 7) → дундаж 8.67, 8.33
    expect([row.scores[critIds[0]], row.scores[critIds[1]]]).toEqual([8.67, 8.33])
    const st = await as('sec').get('/api/gradebook/stats')
    expect(st.status).toBe(200)
    expect(st.body.milestones.find((m: { milestone_id: number }) => m.milestone_id === ms.insp1)).toMatchObject({ count: 1, average: 8.5 })
    expect(st.body.histogram).toHaveLength(10)
    const wl = await as('head').get('/api/gradebook/workload')
    const t1 = wl.body.teachers.find((t: { user_id: number }) => t.user_id === c.ids.t1)
    expect(t1.evaluations_done).toBeGreaterThanOrEqual(1)
    expect(wl.body.teachers.find((t: { user_id: number }) => t.user_id === c.ids.rev)).toMatchObject({ reviews: 1, reviews_done: 1 })
  })
})

describe('P3 материал илгээх (Storage, signed URL)', () => {
  const PDF = 'application/pdf'
  const upload = async (key: string, pid: number, size = 1000, mime = PDF) => {
    const r = await as(key).post(`/api/projects/${pid}/submissions/upload-url`, { milestone_id: ms.insp1, file_name: 'Тайлан.pdf', mime_type: mime, size_bytes: size })
    return r
  }

  test('гишүүн бус, батлагдаагүй төсөл, буруу төрөл/хэмжээ → татгалзана', async () => {
    expect((await upload('t1', pS1)).status).toBe(403)
    expect((await upload('s2', pS2)).status).toBe(400) // draft
    expect((await upload('s1', pS1, 1000, 'application/x-msdownload')).status).toBe(400)
    expect((await upload('s1', pS1, 21 * 1024 * 1024)).status).toBe(400)
  })

  test('upload → Storage-д байхгүй бол бүртгэхгүй → байвал хувилбар 1, 2', async () => {
    const r = await upload('s1', pS1)
    expect(r.status).toBe(201)
    const key = r.body.storage_key as string
    expect(key.startsWith(`projects/${pS1}/${ms.insp1}/`)).toBe(true)
    const confirm = () => as('s1').post(`/api/projects/${pS1}/submissions`, { milestone_id: ms.insp1, storage_key: key, file_name: 'Тайлан.pdf' })
    expect((await confirm()).status).toBe(400)
    c.storage.put(key, { size: 1000, contentType: PDF })
    const ok = await confirm()
    expect(ok.status).toBe(201)
    expect(ok.body.submission.version).toBe(1)
    const r2 = await upload('s1', pS1)
    c.storage.put(r2.body.storage_key, { size: 2000, contentType: PDF })
    const v2 = await as('s1').post(`/api/projects/${pS1}/submissions`, { milestone_id: ms.insp1, storage_key: r2.body.storage_key, file_name: 'Тайлан v2.pdf' })
    expect(v2.body.submission.version).toBe(2)
  })

  test('өөр төслийн түлхүүрийг «өөрийнх» болгохгүй; бодит төрөл буруу бол файлыг устгана', async () => {
    const foreign = await as('s1').post(`/api/projects/${pS1}/submissions`, { milestone_id: ms.insp1, storage_key: `projects/${pS2}/${ms.insp1}/x.pdf`, file_name: 'x.pdf' })
    expect(foreign.status).toBe(403)
    const r = await upload('s1', pS1)
    c.storage.put(r.body.storage_key, { size: 500, contentType: 'text/html' })
    const bad = await as('s1').post(`/api/projects/${pS1}/submissions`, { milestone_id: ms.insp1, storage_key: r.body.storage_key, file_name: 'x.pdf' })
    expect(bad.status).toBe(400)
    expect(c.storage.objects.has(r.body.storage_key)).toBe(false)
  })

  test('жагсаалт, татах холбоос: ментор багш харна, хамааралгүй оюутан 403', async () => {
    const list = await as('t1').get(`/api/projects/${pS1}/submissions`)
    expect(list.body.submissions).toHaveLength(2)
    const id = list.body.submissions[0].id
    const dl = await as('t1').get(`/api/submissions/${id}/download`)
    expect(dl.status).toBe(200)
    expect(dl.body.url).toMatch(/^memory:\/\/download\//)
    expect((await as('s2').get(`/api/submissions/${id}/download`)).status).toBe(403)
  })

  test('хаагдсан үзлэгт материал илгээхгүй', async () => {
    await as('sec').patch(`/api/milestones/${ms.insp1}`, { is_open: false })
    expect((await upload('s1', pS1)).status).toBe(400)
    await as('sec').patch(`/api/milestones/${ms.insp1}`, { is_open: true })
  })

  test('хадгалах үед алдаа гарвал файл өнчин үлдэхгүй; бүртгэгдсэн файлыг давхар confirm устгахгүй', async () => {
    const r = await upload('s1', pS1)
    const key = r.body.storage_key as string
    c.storage.put(key, { size: 1000, contentType: PDF })
    // Хуулсны дараа үзлэг хаагдсан
    await as('sec').patch(`/api/milestones/${ms.insp1}`, { is_open: false })
    const closed = await as('s1').post(`/api/projects/${pS1}/submissions`, { milestone_id: ms.insp1, storage_key: key, file_name: 'x.pdf' })
    await as('sec').patch(`/api/milestones/${ms.insp1}`, { is_open: true })
    expect(closed.status).toBe(400)
    expect(c.storage.objects.has(key)).toBe(false)

    const r2 = await upload('s1', pS1)
    const key2 = r2.body.storage_key as string
    c.storage.put(key2, { size: 1000, contentType: PDF })
    const send = () => as('s1').post(`/api/projects/${pS1}/submissions`, { milestone_id: ms.insp1, storage_key: key2, file_name: 'x.pdf' })
    expect((await send()).status).toBe(201)
    expect((await send()).status).toBe(409)
    expect(c.storage.objects.has(key2)).toBe(true)
  })

  test('AI шалгалт: хурдан шууд, гүнзгий дараалалд; кэш, квот (оюутан 2), оноо бичихгүй', async () => {
    const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    const sql = (text: string, params: unknown[] = []) => c.db.tx(ANONYMOUS, (q) => q.query<Record<string, unknown>>(text, params))
    const created: number[] = []
    const send = async (text: string) => {
      const file = await docx([{ p: `${text} ${'Шалгуур нэг, шалгуур хоёрын дэлгэрэнгүй тайлбар. '.repeat(20)}` }])
      const r = await upload('s1', pS1, file.length, DOCX)
      c.storage.put(r.body.storage_key, { size: file.length, contentType: DOCX }, file)
      const res = await as('s1').post(`/api/projects/${pS1}/submissions`, { milestone_id: ms.insp1, storage_key: r.body.storage_key, file_name: 'Тайлан.docx' })
      expect(res.status, JSON.stringify(res.body)).toBe(201)
      created.push(res.body.submission.id)
      return `/api/submissions/${res.body.submission.id}/ai-check`
    }
    const scoresBefore = (await sql(`select count(*)::int as n from evaluation_scores`)).rows[0].n
    const url = await send('Хувилбар А')
    expect((await as('s2').post(url)).status).toBe(403)
    const quick = await as('s1').post(url)
    expect(quick.status, JSON.stringify(quick.body)).toBe(200)
    expect(quick.body.ai).toMatchObject({ kind: 'quick', status: 'done' })
    expect(quick.body.ai.result.criteria).toHaveLength(2)
    expect(quick.body.ai_deep).toBeNull()
    expect((await as('s1').post(url, { deep: true })).status).toBe(400) // heuristic горимд гүнзгий хаалттай

    config.aiEngine = 'claude'
    try {
      aiDeep.impl = async ({ criteria }) => ({ summary: 'Дүгнэлт', criteria: criteria.map((x) => ({ criterion_id: x.id, percent: 80, evidence: 'e', suggestion: '' })) })
      const calls = aiDeep.calls
      expect((await as('s1').post(url, { deep: true })).body.ai_deep.status).toBe('pending')
      await aiQueue.idle()
      const list = await as('t1').get(`/api/projects/${pS1}/submissions`)
      expect(list.body.ai_engine).toBe('claude')
      const row = list.body.submissions.find((x: { id: number }) => x.id === created[0])
      expect(row.ai_deep).toMatchObject({ status: 'done', verdict: 'ok' })
      expect(row.ai_deep.file_hash).toBeUndefined()
      // Ижил файл: дахин дуудахгүй; ижил агуулгатай шинэ хувилбар → кэш, квот хасахгүй
      await as('s1').post(url, { deep: true })
      const same = await send('Хувилбар А')
      expect((await as('s1').post(same, { deep: true })).body.ai_deep.status).toBe('done')
      await aiQueue.idle()
      expect(aiDeep.calls).toBe(calls + 1)

      // Алдаа → failed (хүсэлт унахгүй); оюутны 2 дахь бодит хүсэлт; 3 дахь нь 429
      aiDeep.impl = async () => {
        throw new Error('boom')
      }
      const other = await send('Хувилбар Б')
      await as('s1').post(other, { deep: true })
      await aiQueue.idle()
      const failed = await as('s1').post(other)
      expect(failed.body.ai_deep).toMatchObject({ status: 'failed', error: 'boom' })
      expect((await as('s1').post(other, { deep: true })).status).toBe(429)
      // Багшид квот үйлчлэхгүй
      expect((await as('t1').post(other, { deep: true })).status).toBe(200)
      await aiQueue.idle()
    } finally {
      config.aiEngine = 'heuristic'
    }
    expect((await sql(`select count(*)::int as n from evaluation_scores`)).rows[0].n).toBe(scoresBefore)
    await sql(`delete from submissions where id = any($1)`, [created])
  })
})

describe('P7 дүнгийн нэгтгэл (logic.docx 4.12, 5.3, 5.4): тулгах → батлах → дахин нээх', () => {
  type GRow = { student_code: string; total_points: number; final_points: number | null; missing_count: number; delta: number }
  const row = (body: { rows: GRow[] }, code: string) => body.rows.find((r) => r.student_code === code)!

  test('зөвхөн эрхлэгч, нарийн бичиг; оюутан тус бүр мөр, дутуу үе шаттай бол эцсийн дүн гарахгүй', async () => {
    for (const k of ['t1', 's1', 'rev']) expect((await as(k).get('/api/gradebook')).status).toBe(403)
    // Явцын үнэлгээ: багш нар ч харна (эцсийн хамгаалалтгүй), оюутан 403
    expect((await as('s1').get('/api/gradebook/progress')).status).toBe(403)
    const pr = await as('t1').get('/api/gradebook/progress')
    expect(pr.status).toBe(200)
    expect(pr.body.table[0].some((h: string) => h.startsWith('Эцсийн'))).toBe(false)
    expect((await as('t1').get('/api/gradebook/progress.xlsx')).status).toBe(400) // үзлэгээ сонгоно
    const px = await as('t1').get(`/api/gradebook/progress.xlsx?milestone_id=${ms.insp1}`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('end', () => cb(null, Buffer.concat(chunks)))
    })
    expect(px.status).toBe(200)
    const ExcelJS = (await import('exceljs')).default
    const pwb = new ExcelJS.Workbook()
    await pwb.xlsx.load(px.body)
    // Тэнхимийн загвар: үнэлэгч бүрийн рубрикийн хуудас + сэдвүүд + санал зөвлөмж + нэгтгэл + нэгтгэсэн дүн (багшийн хуудас руу томьёо)
    const names = pwb.worksheets.map((w) => w.name)
    expect(names.slice(-4)).toEqual(['Дипломын сэдвүүд', 'Санал зөвлөмж өгөх', 'Нэгтгэл', 'Нэгтгэсэн дүн'])
    expect(names.length).toBeGreaterThan(4)
    // Нэгтгэл: шалгуурын нүд бүр багшийн хуудасны тэр нүд рүү, оюутан бүрийн доор AVERAGE
    const cmp = pwb.getWorksheet('Нэгтгэл')!
    const formulas: string[] = []
    cmp.eachRow((row) => row.eachCell((c) => { const v = c.value as { formula?: string } | null; if (v?.formula) formulas.push(v.formula) }))
    expect(formulas.some((f) => /^\w+!E5$/.test(f))).toBe(true)
    expect(formulas.some((f) => f.startsWith('AVERAGE('))).toBe(true)
    const advice = pwb.getWorksheet('Санал зөвлөмж өгөх')!
    expect((advice.getRow(2).values as unknown[]).slice(1, 7)).toEqual(['№', 'Оюутны код', 'Оюутны нэр', 'Дипломын сэдэв', 'Дипломын төслийн төрөл', 'Удирдагч багш'])
    const teacher = pwb.worksheets[0]
    expect(String(teacher.getCell(1, 2).value)).toContain('Диплом I үзлэгийн үнэлгээний рубрик')
    expect(String(teacher.getCell(3, 2).value)).toMatch(/^Багш: /)
    expect((teacher.getRow(4).values as unknown[]).slice(1, 3)).toEqual(['№', 'Шалгуур'])
    const sum = pwb.getWorksheet('Нэгтгэсэн дүн')!
    const shead = (sum.getRow(2).values as unknown[]).slice(1)
    expect(shead.slice(0, 6)).toEqual(['№', 'Оюутны код', 'Оюутны нэр', 'Дипломын сэдэв', 'Дипломын төслийн төрөл', 'Удирдагч багш'])
    expect(shead.slice(-2)).toEqual(['Авсан оноо', '10 оноо авахаас'])
    const scored: { formula: string; result: number }[] = []
    let tenCol = 0 // анги бүр өөр тооны үнэлэгчтэй тул толгой мөр бүрээс
    sum.eachRow((row) => {
      const vals = row.values as unknown[]
      if (row.getCell(1).value === '№') return void (tenCol = vals.indexOf('10 оноо авахаас'))
      const v = tenCol ? (row.getCell(tenCol).value as { formula?: string; result?: number } | null) : null
      if (v?.formula && v.result != null) scored.push(v as never)
    })
    expect(scored.length).toBeGreaterThan(0)
    expect(scored[0].formula).toMatch(/^10\*/)
    const g = await as('head').get('/api/gradebook')
    expect(g.status).toBe(200)
    expect(g.body.year.grade_status).toBe('open')
    expect(g.body.milestones).toHaveLength(6)
    expect(g.body.rows.map((r: GRow) => r.student_code).sort()).toEqual(['B21FA0001', 'B21FA0003', 'B21FA0004'])
    const s1 = row(g.body, 'B21FA0001')
    expect([s1.total_points, s1.final_points, s1.missing_count]).toEqual([17.5, null, 4])
    expect((await as('sec').get('/api/gradebook/detail')).body.evaluations.length).toBe(3)
  })

  test('сургалтын албаны файл батлахаас өмнө 400; нэгтгэлийн xlsx/csv татагдана', async () => {
    const early = await as('sec').get('/api/gradebook/registrar.csv')
    expect(early.status).toBe(400)
    expect(early.body.error.message).toMatch(/батласны дараа/)
    const x = await as('sec').get('/api/gradebook/export.xlsx')
    expect(x.status).toBe(200)
    expect(x.headers['content-type']).toMatch(/spreadsheetml/)
    const csv = await as('head').get('/api/gradebook/export.csv')
    expect(csv.text.startsWith('\uFEFFКод,Оюутан,Сэдэв')).toBe(true)
  })

  test('Δ: Δmax = 0 үед хориотой; идэвхжүүлсний дараа шалтгаантай ±Δ, хязгаараас хэтрэхгүй', async () => {
    const s1 = c.ids.s1
    expect((await as('head').put('/api/gradebook/adjustments', { student_id: s1, delta: 2, reason: 'Идэвхтэй' })).status).toBe(400)
    const year = (await as('sec').get('/api/gradebook')).body.year.id
    expect((await as('sec').patch(`/api/academic-years/${year}`, { letter_scale: [{ letter: 'A', min: 90 }] })).status).toBe(400)
    expect((await as('sec').patch(`/api/academic-years/${year}`, { delta_max: 5 })).status).toBe(200)
    expect((await as('sec').put('/api/gradebook/adjustments', { student_id: s1, delta: 2, reason: 'Идэвхтэй' })).status).toBe(403)
    expect((await as('head').put('/api/gradebook/adjustments', { student_id: s1, delta: 2 })).status).toBe(400)
    expect((await as('head').put('/api/gradebook/adjustments', { student_id: s1, delta: 6, reason: 'Хэт их' })).status).toBe(400)
    expect((await as('head').put('/api/gradebook/adjustments', { student_id: c.ids.s2, delta: 1, reason: 'Төсөлгүй' })).status).toBe(400)
    const ok = await as('head').put('/api/gradebook/adjustments', { student_id: s1, delta: 2, reason: 'Идэвхтэй оролцоо' })
    expect(ok.status).toBe(200)
    expect(row(ok.body, 'B21FA0001').delta).toBe(2)
  })

  test('алхам: НБ тулгана → R3: оноо өөрчлөгдвөл тулгалт цуцлагдана → дахин тулгана → эрхлэгч батална', async () => {
    expect((await as('head').post('/api/gradebook/check')).status).toBe(403)
    expect((await as('sec').post('/api/gradebook/approve')).status).toBe(403)
    expect((await as('head').post('/api/gradebook/approve')).status).toBe(400) // тулгаагүй
    const checked = await as('sec').post('/api/gradebook/check')
    expect(checked.body.year.grade_status).toBe('checked')
    expect((await as('sec').post('/api/gradebook/check')).status).toBe(400)
    // R4: тулгасан үед жин өөрчлөгдөхгүй
    expect((await as('sec').patch(`/api/milestones/${ms.insp2}`, { max_score: 15 })).status).toBe(409)
    const evals = (await as('sec').get(`/api/projects/${pS1}/evaluations`)).body.evaluations as { id: number; evaluator_name: string; milestone_id: number }[]
    const t2Eval = evals.find((e) => e.evaluator_name === 'Тест t2' && e.milestone_id === ms.insp1)!
    expect((await as('sec').post(`/api/evaluations/${t2Eval.id}/reopen`)).status).toBe(200)
    expect((await as('sec').get('/api/gradebook')).body.year.grade_status).toBe('open')
    const url = `/api/projects/${pS1}/milestones/${ms.insp1}/evaluation`
    expect((await as('t2').put(url, { feedback: 'Засав', scores: [{ criterion_id: critIds[0], score: 8 }, { criterion_id: critIds[1], score: 7 }], submit: true })).status).toBe(200)
    await as('sec').post('/api/gradebook/check')
    const approved = await as('head').post('/api/gradebook/approve')
    expect(approved.body.year.grade_status).toBe('approved')
    expect(approved.body.year.grade_approved_at).not.toBeNull()
  })

  test('батлагдсаны дараа үнэлгээ, Δ, жин түгжээтэй; сургалтын албаны файл гарна', async () => {
    const evals = (await as('sec').get(`/api/projects/${pS1}/evaluations`)).body.evaluations as { id: number }[]
    const locked = await as('sec').post(`/api/evaluations/${evals[0].id}/reopen`)
    expect(locked.status).toBe(403)
    expect(locked.body.error.message).toMatch(/Дүн батлагдсан/)
    expect((await as('head').put('/api/gradebook/adjustments', { student_id: c.ids.s1, delta: 1, reason: 'Дахин' })).status).toBe(403)
    expect((await as('sec').patch(`/api/milestones/${ms.insp2}`, { max_score: 15 })).status).toBe(409)
    const yid = (await as('sec').get('/api/gradebook')).body.year.id
    const yl = await as('sec').patch(`/api/academic-years/${yid}`, { divergence_pct: 25 })
    expect(yl.status).toBe(409)
    expect(yl.body.error.message).toMatch(/Дүн батлагдсан/)
    expect((await as('sec').patch(`/api/academic-years/${yid}`, { review_days_before: 5 })).body.academic_year.review_days_before).toBe(5)
    await as('sec').patch(`/api/academic-years/${yid}`, { review_days_before: 3 })
    const reg = await as('sec').get('/api/gradebook/registrar.csv')
    expect(reg.status).toBe(200)
    expect(reg.text).toMatch(/B21FA0001,.*,4 үе шат дутуу/)
    expect((await as('head').get('/api/gradebook/registrar.xlsx')).status).toBe(200)
  })

  test('дахин нээх: зөвхөн эрхлэгч, шалтгаан заавал; түүхэнд алхам ба өөрчлөлт хадгалагдана', async () => {
    expect((await as('sec').post('/api/gradebook/reopen', { reason: 'Алдаа' })).status).toBe(403)
    expect((await as('head').post('/api/gradebook/reopen', { reason: '' })).status).toBe(400)
    const r = await as('head').post('/api/gradebook/reopen', { reason: 'Шүүмжийн оноо засах' })
    expect(r.body.year.grade_status).toBe('open')
    const h = await as('sec').get('/api/gradebook/history')
    expect(h.body.events.map((e: { action: string }) => e.action)).toEqual(['reopened', 'approved', 'checked', 'checked'])
    expect(h.body.events[0].reason).toBe('Шүүмжийн оноо засах')
    expect(h.body.changes.some((x: { table_name: string }) => x.table_name === 'grade_adjustments')).toBe(true)
    expect(h.body.changes.some((x: { table_name: string }) => x.table_name === 'evaluation_scores')).toBe(true)
  })
})

describe('/settings: төгсөлт, шалгуур, комисс', () => {
  test('нарийн бичгийг эрхлэгч л томилно; цагийн хувь хадгалагдана; оноотой шалгуур 409; шинэ комисст мэдэгдэл', async () => {
    const yid = (await as('sec').get('/api/gradebook')).body.year.id
    const url = `/api/academic-years/${yid}`
    expect((await as('sec').patch(url, { secretary_id: c.ids.t3 })).status).toBe(403)
    expect((await as('head').patch(url, { secretary_id: c.ids.s1 })).status).toBe(400)
    const y = await as('head').patch(url, { secretary_id: c.ids.t3, workload_rates: { inspection: 0.5, advisor: 2 } })
    expect(y.status, JSON.stringify(y.body)).toBe(200)
    expect(y.body.academic_year).toMatchObject({ secretary_id: c.ids.t3, workload_rates: { inspection: 0.5, advisor: 2 } })
    const roleOf = async (id: number) => (await c.db.read<{ role: string }>(`select role from users where id = $1`, [id])).rows[0].role
    const meRole = async (k: string) => (await as(k).get('/api/auth/me')).body.user.role
    // Томилогдсон багш идэвхтэй улиралд нарийн бичиг; DB-ийн эрх нь багш хэвээр. Томилгоогоор биш үүссэн нарийн бичиг (sec) хөндөгдөхгүй
    expect([await roleOf(c.ids.t3), await meRole('t3'), await roleOf(c.ids.sec)]).toEqual(['advisor', 'secretary', 'secretary'])
    expect((await as('head').patch(url, { secretary_id: c.ids.sec })).status).toBe(200)
    expect([await roleOf(c.ids.t3), await meRole('t3'), await roleOf(c.ids.sec)]).toEqual(['advisor', 'advisor', 'secretary'])
    expect((await as('head').patch(url, { workload_rates: { unknown: 1 } })).status).toBe(400)
    const roles = async (path: string) => (await as('sec').get(path)).body.teachers.map((t: { role: string }) => t.role)
    expect(await roles('/api/teachers')).not.toContain('reviewer')
    expect(await roles('/api/teachers?with=reviewers')).toContain('reviewer')

    const crit = `/api/milestones/criteria/${critIds[0]}`
    expect((await as('sec').patch(crit, { max_score: 12 })).status).toBe(409)
    expect((await as('sec').patch(crit, { description: 'Судалгааны асуулт тодорхой' })).status).toBe(200)
    const del = await as('sec').del(crit)
    expect(del.status).toBe(409)
    expect(del.body.error.message).toMatch(/устгах боломжгүй/)
    const created = await as('sec').post(`/api/milestones/${ms.insp3}/criteria`, { thesis_type: 'research', name: 'Шинэ', description: 'AI шаардлага', max_score: 5 })
    expect(created.status, JSON.stringify(created.body)).toBe(201)
    expect(created.body.criterion).toMatchObject({ description: 'AI шаардлага', sort_order: 1 })
    expect((await as('sec').del(`/api/milestones/criteria/${created.body.criterion.id}`)).status).toBe(204)
    // Дээд оноо өгөхгүй бол тогтмол 4; рубрик 0–4 түвшнээр
    const fixed = await as('sec').post(`/api/milestones/${ms.insp3}/criteria`, { thesis_type: 'research', name: 'Тогтмол' })
    expect(Number(fixed.body.criterion.max_score)).toBe(4)
    const fixedUrl = `/api/milestones/criteria/${fixed.body.criterion.id}`
    const five = ['Илгээгээгүй', 'Хангалтгүй', 'Дунд', 'Сайн', 'Маш сайн'].map((label, i) => ({ label, min_score: i, max_score: i }))
    expect((await as('sec').put(`${fixedUrl}/rubric`, { levels: five })).body.rubric).toHaveLength(5)
    expect((await as('sec').del(fixedUrl)).status).toBe(204)

    const titles = async () => (await as('t3').get('/api/notifications')).body.notifications?.map((n: { title: string }) => n.title) ?? []
    const committee = `/api/milestones/${ms.insp3}/committee`
    const prev = (await as('sec').get('/api/milestones')).body.milestones.find((m: { id: number }) => m.id === ms.insp3).committee
    await as('sec').put(committee, { members: [...prev, { user_id: c.ids.t3 }].map((m: { user_id: number; role?: string }) => ({ user_id: m.user_id, role: m.role ?? 'member' })) })
    expect((await titles()).filter((t: string) => t.includes('комисст орууллаа'))).toHaveLength(1)
    await as('sec').put(committee, { members: [...prev, { user_id: c.ids.t3 }].map((m: { user_id: number; role?: string }) => ({ user_id: m.user_id, role: m.role ?? 'member' })) })
    expect((await titles()).filter((t: string) => t.includes('комисст орууллаа'))).toHaveLength(1) // дахин хадгалахад давхар мэдэгдэхгүй
    await as('sec').put(committee, { members: prev })
  })
})

describe('P8 үзлэг, хамгаалалтын бэлтгэл (logic.docx 4.8–4.10)', () => {
  test('timeline: оюутанд өөрийн төсөл, багшид самбарын тоо; review орохгүй', async () => {
    const s = await as('s1').get('/api/assignments')
    expect(s.body.view).toBe('student')
    expect(s.body.project_id).toBe(pS1)
    expect(s.body.milestones.map((m: { code: string }) => m.code)).not.toContain('review')
    expect(s.body.milestones.find((m: { code: string }) => m.code === 'insp1').points).not.toBeNull()
    const t = await as('t1').get('/api/assignments')
    expect(t.body.view).toBe('staff')
    expect(t.body.milestones.find((m: { code: string }) => m.code === 'insp1').my_total).toBeGreaterThanOrEqual(1)
  })

  test('сэдвийн санал: багш бүр нэг санал, тайлбар заавал (зөвшөөрөхөөс бусад), дүн бүх багшид, оюутан 403', async () => {
    const t = await as('t1').post('/api/topics', { thesis_type: 'research', title: 'Санал хураах туршилтын сэдэв' })
    const url = `/api/topics/${t.body.topic.id}/vote`
    expect((await as('s1').put(url, { vote: 'approve' })).status).toBe(403)
    expect((await as('t2').put(url, { vote: 'reject' })).status).toBe(400)
    await as('t1').put(url, { vote: 'approve' })
    await as('t2').put(url, { vote: 'revise', comment: 'Зорилгоо тодруул' })
    await as('t2').put(url, { vote: 'approve' }) // дахин өгвөл солигдоно
    const r = await as('head').put(url, { vote: 'reject', comment: 'Давхардсан' })
    expect(r.body.topic.votes).toMatchObject({ approve: 2, revise: 0, reject: 1 })
    expect(r.body.topic.votes.voters).toHaveLength(3)
  })

  test('сэтгэгдэл: төсөлтэй оюутан бичнэ, тэнхим нийтэлсний дараа нийтэд харагдана, засвал дахин хянагдана', async () => {
    const body = { body: 'Диплом бичих явцад их зүйл сурлаа', advice: 'Эртнээс эхлээрэй' }
    expect((await as('t1').put('/api/testimonials/mine', body)).status).toBe(403)
    expect((await as('s1').put('/api/testimonials/mine', { body: 'богино' })).status).toBe(400)
    expect((await as('s1').put('/api/testimonials/mine', body)).body.testimonial.is_published).toBe(false)
    expect((await c.http().get('/api/testimonials/public')).body.testimonials).toHaveLength(0)
    expect((await as('t1').patch(`/api/testimonials/${c.ids.s1}`, { is_published: true })).status).toBe(403)
    expect((await as('head').patch(`/api/testimonials/${c.ids.s1}`, { is_published: true })).status).toBe(200)
    const pub = (await c.http().get('/api/testimonials/public')).body.testimonials
    expect(pub[0]).toMatchObject({ body: body.body, advice: body.advice })
    expect(pub[0].name).not.toContain(' ') // нэр товчилсон
    await as('s1').put('/api/testimonials/mine', { ...body, body: 'Засварласан сэтгэгдэл энд' })
    expect((await c.http().get('/api/testimonials/public')).body.testimonials).toHaveLength(0)
  })

  test('эрхлэгчийн самбар: чиглэл, үе шатын гүйцэтгэл, дүнгийн тархалт; багш 403', async () => {
    expect((await as('t1').get('/api/reports/overview')).status).toBe(403)
    const r = await as('head').get('/api/reports/overview')
    expect(r.status).toBe(200)
    expect(r.body.types.reduce((a: number, t: { n: number }) => a + t.n, 0)).toBeGreaterThan(0)
    expect(r.body.stages.find((s: { name: string }) => s.name === 'I үзлэг').pct).toBeGreaterThan(0)
    expect(Array.isArray(r.body.letters)).toBe(true)
    expect(r.body.funnel.approved).toBeGreaterThan(0)
    expect(r.body.funnel.selected).toBeGreaterThanOrEqual(r.body.funnel.approved)
    expect(r.body.funnel.registered).toBeGreaterThanOrEqual(r.body.funnel.selected)
  })

  test('багш нарын үнэлгээний самбар: эрхлэгч/НБ; түвшин 1–5, үе шатаар', async () => {
    expect((await as('t1').get('/api/reports/teachers')).status).toBe(403)
    const r = await as('head').get('/api/reports/teachers')
    expect(r.status).toBe(200)
    const t1 = r.body.teachers.find((t: { user_id: number }) => t.user_id === c.ids.t1)
    expect(t1.submitted).toBeGreaterThan(0)
    expect(t1.level).toBeGreaterThanOrEqual(0)
    expect(t1.level).toBeLessThanOrEqual(5)
    expect(t1.stages[ms.insp1]).not.toBeNull()
  })

  test('repository холбоос: гишүүн тавина, https заавал, хамааралгүй багш 403, хоосноор арилна', async () => {
    const url = `/api/projects/${pS1}/repo`
    expect((await as('s1').patch(url, { repo_url: 'ftp://x' })).status).toBe(400)
    expect((await as('t3').patch(url, { repo_url: 'https://github.com/x/y' })).status).toBe(403)
    const r = await as('s1').patch(url, { repo_url: 'https://huggingface.co/spaces/x/y' })
    expect(r.body.project.repo_url).toBe('https://huggingface.co/spaces/x/y')
    expect((await as('t1').patch(url, { repo_url: '' })).body.project.repo_url).toBeNull()
  })

  test('самбар: ментор багш өөрийн төслийг харна, хамааралгүй багшид хоосон, оюутан 403', async () => {
    expect((await as('s1').get(`/api/milestones/${ms.insp1}/board`)).status).toBe(403)
    const b = await as('t1').get(`/api/milestones/${ms.insp1}/board`)
    expect(b.body.rows.find((r: { project_id: number }) => r.project_id === pS1)).toMatchObject({ as_advisor: true, can_evaluate: true })
    expect((await as('t3').get(`/api/milestones/${ms.insp1}/board`)).body.rows).toHaveLength(0)
    expect(b.body.rows.every((r: { submission: unknown }) => r.submission)).toBe(true) // материал илгээгээгүй төсөл харагдахгүй
  })

  test('илгээлтийн сэтгэгдэл: гишүүн ба ментор багш; хамааралгүй 403', async () => {
    const subs = (await as('s1').get(`/api/projects/${pS1}/submissions`)).body.submissions as { id: number }[]
    expect(subs.length).toBeGreaterThan(0)
    const url = `/api/submissions/${subs[0].id}/comments`
    expect((await as('t3').post(url, { body: 'x' })).status).toBe(403)
    expect((await as('s1').post(url, { body: '' })).status).toBe(400)
    expect((await as('s1').post(url, { body: 'Хувилбар 1-ийг шалгана уу' })).status).toBe(201)
    const r = await as('t1').post(url, { body: 'Бүлэг 2-ыг өргөжүүл' })
    expect(r.body.comments.map((x: { body: string }) => x.body)).toEqual(['Хувилбар 1-ийг шалгана уу', 'Бүлэг 2-ыг өргөжүүл'])
  })

  test('гадны гишүүн: зөвхөн эцсийн хамгаалалтад, нэвтрэхгүй, холбоосоор үнэлж дүнд орно', async () => {
    const base = `/api/milestones/${ms.final_defense}/externals`
    const person = { full_name: 'Гадны Шинжээч', organization: 'Зохиомол ХХК' }
    expect((await as('sec').post(`/api/milestones/${ms.insp1}/externals`, person)).status).toBe(400)
    expect((await as('t1').post(base, person)).status).toBe(403)
    for (const i of [1, 2]) expect((await as('sec').post(`/api/milestones/${ms.final_defense}/criteria`, { thesis_type: 'research', name: `Хамгаалалт ${i}`, max_score: 10, sort_order: i })).status).toBe(201)
    const created = await as('sec').post(base, person)
    expect(created.status, JSON.stringify(created.body)).toBe(201)
    const ext = created.body.externals[0] as { user_id: number; token: string }
    // Нэвтрэх эрхгүй, хэрэглэгчийн жагсаалтад гарахгүй; багш нарын комиссыг хадгалахад хасагдахгүй
    expect((await as('admin').get('/api/users')).body.users.some((u: { id: number }) => u.id === ext.user_id)).toBe(false)
    expect((await as('sec').put(`/api/milestones/${ms.final_defense}/committee`, { members: [{ user_id: c.ids.t2, role: 'chair' }] })).status).toBe(200)
    const list = (await as('sec').get('/api/milestones')).body.milestones.find((m: { id: number }) => m.id === ms.final_defense)
    expect(list.committee.find((m: { user_id: number }) => m.user_id === ext.user_id)).toMatchObject({ external: true })

    expect((await c.http().get('/api/public/eval/aaaaaaaaaaaaaaaaaaaaaaaa')).status).toBe(404)
    // Ижил нэртэй сэдэвтэй хоёр төсөл: тус тусдаа мөр, оюутны нэрээр ялгагдана; баг нэг мөртэй
    const retitle = (title: string | null) => c.db.tx(ANONYMOUS, (q) => q.query(`update topics set title = coalesce($2, (select t.title from projects p join topics t on t.id = p.topic_id where p.id = $3)) where id = (select topic_id from projects where id = $1)`, [pTeam, title, pS1]))
    const { rows: [old] } = await c.db.tx(ANONYMOUS, (q) => q.query<{ title: string }>(`select t.title from projects p join topics t on t.id = p.topic_id where p.id = $1`, [pTeam]))
    await retitle(null)
    const form = await c.http().get(`/api/public/eval/${ext.token}`)
    type Row = { id: number; title: string; members: string; evaluation: unknown }
    const rowOf = (r: { body: { projects: Row[] } }, id: number) => r.body.projects.filter((x) => x.id === id)
    expect([rowOf(form, pS1).length, rowOf(form, pTeam).length]).toEqual([1, 1])
    expect(rowOf(form, pTeam)[0].title).toBe(rowOf(form, pS1)[0].title)
    expect(rowOf(form, pS1)[0].members).toBe('Тест s1')
    expect(rowOf(form, pTeam)[0].members.split(', ').sort()).toEqual(['Тест s3', 'Тест s4'])
    expect(form.status).toBe(200)
    const p = form.body.projects.find((x: { id: number }) => x.id === pS1) as { criteria: { id: number; max_score: number }[] }
    expect(p.criteria.length, 'final_defense criteria').toBeGreaterThan(1)
    const url = `/api/public/eval/${ext.token}/projects/${pS1}`
    const scores = p.criteria.map((x) => ({ criterion_id: x.id, score: x.max_score }))
    expect((await c.http().put(url).send({ scores: scores.slice(1), submit: true })).status).toBe(400)
    const sent = await c.http().put(url).send({ scores, feedback: 'Сайн', submit: true })
    expect(sent.status).toBe(200)
    expect(sent.body.projects.find((x: { id: number }) => x.id === pS1).evaluation.status).toBe('submitted')
    expect(rowOf(sent, pTeam)[0].evaluation).toBeNull() // нөгөө төслийн үнэлгээнд нөлөөлөхгүй
    await retitle(old.title)
    expect((await c.http().put(url).send({ scores, submit: true })).status).toBe(403)
    // НБ-ийн нэгтгэлд (комиссын үнэлгээ) орсон
    const g = await as('sec').get(`/api/projects/${pS1}/milestones/${ms.final_defense}/external`)
    expect(g.body.members.find((m: { user_id: number }) => m.user_id === ext.user_id).evaluation.status).toBe('submitted')
    // Жигнэсэн дундаж: 2 дотоод багш (100%, 0%) ба 1 гадны (100%) → (50% + 100%) / 2 = 75% (энгийн дундаж 66.7% биш)
    const fd = async () => (await c.db.tx(ANONYMOUS, (q) => q.query<{ points: string; max_score: string }>(`select points, max_score from v_milestone_scores where project_id = $1 and code = 'final_defense'`, [pS1]))).rows[0]
    await c.db.tx(ANONYMOUS, async (q) => {
      await q.query(`insert into committee_members (milestone_id, user_id) values ($1, $2)`, [ms.final_defense, c.ids.t3])
      for (const [who, pct] of [[c.ids.t2, 1], [c.ids.t3, 0]] as const) {
        const e = await q.query<{ id: number }>(`insert into evaluations (project_id, milestone_id, evaluator_id) values ($1, $2, $3) returning id`, [pS1, ms.final_defense, who])
        for (const x of p.criteria) await q.query(`insert into evaluation_scores (evaluation_id, criterion_id, score) values ($1, $2, $3)`, [e.rows[0].id, x.id, x.max_score * pct])
        await q.query(`update evaluations set status = 'submitted' where id = $1`, [e.rows[0].id])
      }
    })
    const w = await fd()
    expect(Number(w.points)).toBeCloseTo(Number(w.max_score) * 0.75, 1)
    await c.db.tx(ANONYMOUS, async (q) => {
      await q.query(`delete from evaluations where project_id = $1 and milestone_id = $2 and evaluator_id in ($3, $4)`, [pS1, ms.final_defense, c.ids.t2, c.ids.t3])
      await q.query(`delete from committee_members where milestone_id = $1 and user_id = $2`, [ms.final_defense, c.ids.t3])
    })
    // Холбоос хаагдвал 410
    expect((await as('sec').patch(`${base}/${ext.user_id}`, { is_active: false })).status).toBe(200)
    expect((await c.http().get(`/api/public/eval/${ext.token}`)).status).toBe(410)
    const regen = await as('sec').patch(`${base}/${ext.user_id}`, { is_active: true, regenerate: true })
    expect(regen.body.externals[0].token).not.toBe(ext.token)
    expect((await c.http().get(`/api/public/eval/${ext.token}`)).status).toBe(404)
    // Үнэлгээ өгсөн гишүүнийг хасна; үнэлгээ нь хадгалагдаж оноонд тооцогдсоор
    const before = await fd()
    expect((await as('sec').del(`${base}/${ext.user_id}`)).status).toBe(200)
    expect((await as('sec').get(base)).body.externals).toHaveLength(0)
    expect((await c.db.read(`select 1 from evaluations where evaluator_id = $1 and status = 'submitted'`, [ext.user_id])).rows).toHaveLength(1)
    expect(Number((await fd()).points)).toBe(Number(before.points))
  })

  test('урьдчилсан хамгаалалт: саналаас өөр шийдвэрт тайлбар; тэнцээгүй бол эцсийн хамгаалалт хаагдана', async () => {
    const url = `/api/projects/${pS1}/pre-defense`
    expect((await as('t1').post(url, { result: 'passed' })).status).toBe(403)
    const d = await as('s1').get(`/api/projects/${pS1}/defense`)
    expect(d.body.suggestion.result).toBeNull()
    expect((await as('sec').post(url, { result: 'failed' })).status).toBe(400)
    // Санал гараагүй (null) үед саналаас өөр гэж тооцохгүй; цуцлах (null) нь шийдвэрийг арилгана
    expect((await as('sec').post(url, { result: 'passed' })).body.defense.pre_defense_result).toBe('passed')
    const cancelled = await as('sec').post(url, { result: null })
    expect(cancelled.status).toBe(200)
    expect(cancelled.body.defense.pre_defense_result).toBeNull()
    const failed = await as('sec').post(url, { result: 'failed', reason: 'Бэлтгэл хангалтгүй' })
    expect(failed.body.postponed).toBe(true)
    const slot = { project_id: pS1, starts_at: '2026-01-10T09:00:00+08:00', ends_at: '2026-01-10T09:30:00+08:00', room: '401' }
    const sch = await as('sec').put(`/api/milestones/${ms.final_defense}/schedule`, slot)
    expect(sch.status).toBe(400)
    expect(sch.body.error.message).toMatch(/хойшилсон/)
    const ev = await as('head').put(`/api/projects/${pS1}/milestones/${ms.final_defense}/evaluation`, { scores: [] })
    expect(ev.status).toBe(400)
    const passed = await as('head').post(url, { result: 'passed', reason: 'Засвар хийсэн' })
    expect(passed.body.postponed).toBe(false)
    expect((await as('sec').put(`/api/milestones/${ms.final_defense}/schedule`, slot)).status).toBe(200)
  })

  test('түтгэлзүүлэх: тэнхим л, шалтгаантай; түтгэлзсэн төсөл хойшилж үнэлэгдэхгүй; цуцалбал сэргэнэ', async () => {
    const url = `/api/projects/${pS1}/suspend`
    expect((await as('t1').post(url, { suspended: true, reason: 'x' })).status).toBe(403)
    expect((await as('sec').post(url, { suspended: true })).status).toBe(400)
    const s = await as('sec').post(url, { suspended: true, reason: 'II үзлэгт шаардлага хангаагүй' })
    expect(s.status).toBe(200)
    expect(s.body).toMatchObject({ postponed: true, defense: { suspended_reason: 'II үзлэгт шаардлага хангаагүй' } })
    const ev = await as('head').put(`/api/projects/${pS1}/milestones/${ms.insp2}/evaluation`, { scores: [] })
    expect(ev.status).toBe(400)
    expect(ev.body.error.message).toMatch(/түтгэлзсэн/)
    const back = await as('sec').post(url, { suspended: false })
    expect(back.body).toMatchObject({ postponed: false, defense: { suspended_at: null } })
  })

  test('үзлэгийн хаалт: I үзлэгт босгоос (60%) доош авбал дараагийн бүх шат түгжигдэнэ; босгод хүрвэл нээгдэнэ', async () => {
    const rollback = new Error('rollback')
    const run = c.db.tx({ userId: c.ids.sec, role: 'secretary' }, async (q) => {
      await q.query(`update project_defense set pre_defense_result = null where project_id = $1`, [pS1])
      await q.query(`delete from evaluations where project_id = $1 and milestone_id <> $2`, [pS1, ms.insp1])
      const setPct = (pct: number) => q.query(
        `update evaluation_scores s set score = cr.max_score * $2::numeric from criteria cr, evaluations e
          where cr.id = s.criterion_id and e.id = s.evaluation_id and e.project_id = $1`, [pS1, pct])
      const locked = async () => (await q.query<{ code: string }>(
        `select code::text from milestones m where id = any($2::bigint[]) and project_stage_locked($1, id) order by sort_order`,
        [pS1, [ms.insp1, ms.insp2, ms.insp3, ms.pre_defense, ms.final_defense]])).rows.map((r) => r.code)
      await setPct(0.6)
      expect(await locked()).toEqual([])
      await setPct(0.5)
      expect(await locked()).toEqual(['insp2', 'insp3', 'pre_defense', 'final_defense'])
      await expect(q.query(`insert into evaluations (project_id, milestone_id, evaluator_id) values ($1, $2, $3)`, [pS1, ms.insp3, c.ids.head])).rejects.toThrow(/Өмнөх үзлэгт тэнцээгүй/)
      throw rollback
    })
    await expect(run).rejects.toBe(rollback)
  })

  test('хуваарь: нэг өрөөнд цаг давхцахыг хориглоно (409)', async () => {
    const base = { project_id: pTeam, starts_at: '2025-11-07T09:10:00+08:00', ends_at: '2025-11-07T09:30:00+08:00' }
    const clash = await as('sec').put(`/api/milestones/${ms.insp1}/schedule`, { ...base, room: ' 301 ' })
    expect(clash.status).toBe(409)
    expect(clash.body.error.message).toMatch(/өрөөнд/)
    expect((await as('sec').put(`/api/milestones/${ms.insp1}/schedule`, { ...base, room: '302' })).status).toBe(200)
  })

  test('ажлын самбар: Улаанбаатарын өдрийн зааг ба үнэлэгчийн хуваарьт хугацаа', async () => {
    const { rows: [dates] } = await c.db.tx(ANONYMOUS, (q) => q.query<{ day: string; on_time_slot: string; late_slot: string }>(
      `select day::text, (day + 3)::text as on_time_slot, (day + 2)::text as late_slot
         from (select (submitted_at at time zone 'Asia/Ulaanbaatar')::date as day from reviews where project_id = $1) r`, [pS1],
    ))
    const setSlot = (day: string) => as('sec').put(`/api/milestones/${ms.final_defense}/schedule`, {
      project_id: pS1, starts_at: `${day}T09:00:00+08:00`, ends_at: `${day}T09:30:00+08:00`, room: '401',
    })
    try {
      expect((await setSlot(dates.on_time_slot)).status).toBe(200)
      const onTime = await as('sec').get('/api/task-board')
      expect(onTime.status, JSON.stringify(onTime.body)).toBe(200)
      expect(onTime.body.projects.find((p: { id: number }) => p.id === pS1)).toMatchObject({ review_deadline: dates.day, review_timing: 'on_time' })
      expect(onTime.body.workload.find((p: { id: number }) => p.id === c.ids.t1)).toMatchObject({ minutes: 20, scheduled: 1 })
      expect(onTime.body.workload.some((p: { id: number }) => p.id === c.ids.t3)).toBe(false)
      expect((await setSlot(dates.late_slot)).status).toBe(200)
      const late = await as('sec').get('/api/task-board')
      expect(late.body.projects.find((p: { id: number }) => p.id === pS1).review_timing).toBe('late')
    } finally {
      expect((await setSlot('2026-01-10')).status).toBe(200)
    }
  })

  test('хавтас, Turnitin (НБ), тодорхойлолт (ментор багш) → бэлэн байдал', async () => {
    expect((await as('t1').post(`/api/projects/${pS1}/hardcopy`, { received: true })).status).toBe(403)
    await as('sec').post(`/api/projects/${pS1}/hardcopy`, { received: true })
    expect((await as('sec').post(`/api/projects/${pS1}/plagiarism`, { pct: 120 })).status).toBe(400)
    let d = await as('sec').post(`/api/projects/${pS1}/plagiarism`, { pct: 12.5 })
    expect(d.body.readiness.ready).toBe(false)
    expect((await as('t2').put(`/api/projects/${pS1}/reference`, { reference: 'Сайн ажилласан оюутан' })).status).toBe(403)
    d = await as('t1').put(`/api/projects/${pS1}/reference`, { reference: 'Судалгааг бие даан, цаг тухайд нь гүйцэтгэсэн.' })
    expect(d.body.readiness).toEqual({ ready: true, items: expect.any(Array) })
    expect(d.body.defense.plagiarism_pct).toBe(12.5)
  })

  test('ажлын төлөвлөгөө: гишүүн илгээнэ → ментор багш буцаана (тайлбартай) → дахин илгээнэ → батална', async () => {
    const url = `/api/projects/${pS1}/plan`
    expect((await as('t1').put(url, { content: 'x' })).status).toBe(403)
    expect((await as('s1').put(url, { content: 'Богино', submit: true })).status).toBe(400)
    const plan = '1-р сар: судалгаа; 2-р сар: шинжилгээ; 3-р сар: бичих'
    expect((await as('s1').put(url, { content: plan, submit: true })).body.plan.status).toBe('submitted')
    expect((await as('s1').put(url, { content: plan })).status).toBe(403)
    expect((await as('t1').post(`${url}/decision`, { decision: 'returned' })).status).toBe(400)
    expect((await as('t1').post(`${url}/decision`, { decision: 'returned', comment: 'Хугацааг тодорхой бич' })).body.plan.status).toBe('returned')
    await as('s1').put(url, { content: `${plan} (7 хоног бүр)`, submit: true })
    expect((await as('s2').post(`${url}/decision`, { decision: 'approved' })).status).toBe(403)
    expect((await as('t1').post(`${url}/decision`, { decision: 'approved' })).body.plan.status).toBe('approved')
  })
})

describe('Эцсийн хамгаалалтын протокол: тэнхимийн туслах хөтөлнө, загвартай .docx', () => {
  const base = () => `/api/milestones/${ms.final_defense}/defense-protocol`
  let noteId: number

  beforeAll(async () => {
    await c.addUser('asst', 'dept_assistant')
    ck.asst = await c.cookieOf('asst')
    await c.db.tx(ANONYMOUS, async (q) => {
      await q.query(`update users set full_name = 'Нямдорж Саранчимэг', position = 'МСМТ-ийн эрхлэгч' where id = $1`, [c.ids.t2])
      await q.query(`update users set full_name = 'Дорж Хулан', position = 'ахлах багш' where id = $1`, [c.ids.t3])
      await q.query(`update users set full_name = 'Алтан Наранцацрал', position = 'МСМТ-ийн туслах' where id = $1`, [c.ids.asst])
    })
    const r = await as('sec').put(`/api/milestones/${ms.final_defense}/committee`, { members: [{ user_id: c.ids.t2, role: 'chair' }, { user_id: c.ids.t3, role: 'secretary' }] })
    expect(r.status, JSON.stringify(r.body)).toBe(200)
  })

  test('migration: тэнхимийн туслахын данс автоматаар үүсч, нэвтрэх боломжтой (нууц үгийг profile-аас солино)', async () => {
    const { rows } = await c.db.tx(ANONYMOUS, (q) => q.query<{ role: string; position: string; is_active: boolean; n: number }>(
      `select role::text, position, is_active, (select count(*)::int from users where lower(email) = 'zohitsuulagch@ufe.edu.mn') as n from users where lower(email) = 'zohitsuulagch@ufe.edu.mn'`))
    expect(rows[0]).toMatchObject({ role: 'dept_assistant', position: 'МСМТ-ийн туслах', is_active: true, n: 1 })
  })

  test('эрх: туслах бичнэ; эрхлэгч зөвхөн харна; нарийн бичиг, багш, оюутан 403; бусад үзлэгт 400', async () => {
    expect((await as('t1').get(base())).status).toBe(403)
    expect((await as('s1').get(base())).status).toBe(403)
    expect((await as('sec').get(base())).status).toBe(403)
    expect((await as('head').get(base())).status).toBe(200)
    const g = await as('asst').get(base())
    expect(g.status, JSON.stringify(g.body)).toBe(200)
    // Хадгалаагүй үед хуваариас анхдагч утга
    expect(g.body.header).toMatchObject({ held_on: '2026-01-10', started_at: '09:00', ended_at: '09:30', saved: false })
    expect(g.body.committee.map((m: { role: string }) => m.role)).toEqual(expect.arrayContaining(['chair', 'secretary']))
    expect(g.body.projects.find((p: { project_id: number }) => p.project_id === pS1).review).toMatchObject({ score_percent: 90 })
    const insp = await as('asst').get(`/api/milestones/${ms.insp1}/defense-protocol`)
    expect(insp.status).toBe(400)
    for (const k of ['sec', 'head', 't2']) {
      expect((await as(k).post(`${base()}/notes`, { project_id: pS1, speaker: 'x', note: 'x' })).status, k).toBe(403)
      expect((await as(k).put(base(), { held_on: null, started_at: null, ended_at: null, room: null })).status, k).toBe(403)
    }
    expect((await as('asst').post(`/api/milestones/${ms.insp1}/defense-protocol/notes`, { project_id: pS1, note: 'x' })).status).toBe(400)
  })

  test('толгой: цагийн дараалал шалгана; хадгалсан туслах «протокол хөтөлсөн» болно', async () => {
    const bad = await as('asst').put(base(), { held_on: '2026-01-10', started_at: '16:30', ended_at: '10:00', room: 'C102' })
    expect(bad.status).toBe(400)
    expect(bad.body.error.fields.ended_at).toBeTruthy()
    expect((await as('asst').put(base(), { held_on: '2026-01-10', started_at: '9:00', ended_at: '10:00', room: 'C102' })).status).toBe(400)
    // Дарга, нарийн бичгийн нэрийг гараар оруулбал протоколд тэр нэр гарна; хоосон бол комиссоос
    const named = await as('asst').put(base(), { held_on: '2026-01-10', started_at: null, ended_at: null, room: null, chair_name: 'Доктор Б.Бат', secretary_name: 'Г.САРАА /багш/' })
    expect(named.body.header).toMatchObject({ chair_name: 'Доктор Б.Бат', secretary_name: 'Г.САРАА /багш/' })
    const xml = protocolBody(named.body)
    expect(xml).toContain('Доктор Б.Бат')
    expect(xml).toContain('Г.САРАА /багш/')
    const ok = await as('asst').put(base(), { held_on: '2026-01-10', started_at: '10:00', ended_at: '16:30', room: 'C102', conclusion: 'Хамгаалалт амжилттай болов.\nОюутнууд шаардлага хангасан.' })
    expect(ok.status, JSON.stringify(ok.body)).toBe(200)
    expect(ok.body.header).toMatchObject({ held_on: '2026-01-10', started_at: '10:00', ended_at: '16:30', room: 'C102', saved: true })
    expect(ok.body.recorder).toMatchObject({ full_name: 'Алтан Наранцацрал', position: 'МСМТ-ийн туслах' })
  })

  test('мөр: хэлсэн хүн + үг дарааллаар; хэлэгчгүй тайлбар; засах, устгах; хамгаалалтад ороогүй төсөл 400', async () => {
    const url = `${base()}/notes`
    expect((await as('asst').post(url, { project_id: pS1, speaker: 'О.Тулга', note: '' })).status).toBe(400)
    expect((await as('asst').post(url, { project_id: 999999, speaker: 'О.Тулга', note: 'x' })).status).toBe(400)
    const intro = await as('asst').post(url, { project_id: pS1, speaker: '', note: 'Оюутан судалгааныхаа зорилго, үр дүнг танилцуулав.' })
    expect(intro.status, JSON.stringify(intro.body)).toBe(201)
    const q1 = await as('asst').post(url, { project_id: pS1, speaker: 'О.Тулга', note: 'Яагаад энэ сэдвийг сонгосон бэ?' })
    noteId = q1.body.id
    await as('asst').post(url, { project_id: pS1, speaker: 'Т.s1', note: 'Байгууллагын бодит хэрэгцээнээс.' })
    // Асуулт + хариулт нэг дор; хоосон хариулттай бол бүхэлдээ 400, юу ч хадгалагдахгүй
    expect((await as('asst').post(url, { project_id: pS1, entries: [{ speaker: 'О.Тулга', note: 'Асуулт?' }, { speaker: 'Т.s1', note: '' }] })).status).toBe(400)
    const qa = await as('asst').post(url, { project_id: pS1, entries: [{ speaker: 'С.Цэвээнсүрэн', note: 'Хэдэн хэрэглэгчтэй вэ?' }, { speaker: 'Т.s1', note: 'Одоогоор 40 хэрэглэгчтэй.' }] })
    expect(qa.status, JSON.stringify(qa.body)).toBe(201)
    const qaNotes = qa.body.projects.find((p: { project_id: number }) => p.project_id === pS1).notes as { id: number; speaker: string; note: string }[]
    expect(qaNotes.slice(-2).map((n) => `${n.speaker}: ${n.note}`)).toEqual(['С.Цэвээнсүрэн: Хэдэн хэрэглэгчтэй вэ?', 'Т.s1: Одоогоор 40 хэрэглэгчтэй.'])
    for (const n of qaNotes.slice(-2)) expect((await as('asst').del(`/api/protocol-notes/${n.id}`)).status).toBe(200)
    const tmp = await as('asst').post(url, { project_id: pS1, speaker: 'Алдаа', note: 'устгах мөр' })
    const notes = (b: { projects: { project_id: number; notes: { speaker: string | null; note: string }[] }[] }) => b.projects.find((p) => p.project_id === pS1)!.notes
    expect(notes(tmp.body).map((n) => n.speaker)).toEqual([null, 'О.Тулга', 'Т.s1', 'Алдаа'])
    const del = await as('asst').del(`/api/protocol-notes/${tmp.body.id}`)
    expect(del.status).toBe(200)
    expect(notes(del.body)).toHaveLength(3)
    const ed = await as('asst').patch(`/api/protocol-notes/${noteId}`, { note: 'Яагаад энэ сэдвийг сонгосон бэ? Практик ач холбогдол?' })
    expect(ed.status).toBe(200)
    expect(notes(ed.body)[1]).toMatchObject({ speaker: 'О.Тулга', note: 'Яагаад энэ сэдвийг сонгосон бэ? Практик ач холбогдол?' })
    expect((await as('sec').patch(`/api/protocol-notes/${noteId}`, { note: 'x' })).status).toBe(403)
    expect((await as('sec').del(`/api/protocol-notes/${noteId}`)).status).toBe(403)
    // Хуучин endpoint: зөвхөн туслах, зөвхөн эцсийн хамгаалалт
    const old = `/api/projects/${pS1}/protocol-notes`
    expect((await as('asst').post(old, { milestone_id: ms.insp1, note: 'x' })).status).toBe(400)
    expect((await as('head').get(old)).body.notes.every((n: { milestone_id: number }) => n.milestone_id === ms.final_defense)).toBe(true)
  })

  test('DB trigger: API-г тойрсон ч нарийн бичиг бичихгүй, туслах бусад үзлэгт бичихгүй', async () => {
    const ins = (role: 'secretary' | 'dept_assistant', milestone: number) =>
      c.db.tx({ userId: c.ids[role === 'secretary' ? 'sec' : 'asst'], role }, (q) =>
        q.query(`insert into protocol_notes (project_id, milestone_id, author_id, note) values ($1, $2, app_user_id(), 'x')`, [pS1, milestone]),
      )
    await expect(ins('secretary', ms.final_defense)).rejects.toThrow(/тэнхимийн туслах/)
    await expect(ins('dept_assistant', ms.insp2)).rejects.toThrow(/эцсийн хамгаалалт/)
  })

  test('.docx: тэнхимийн загварын толгой/хөл/дугаарлалт, комисс, шүүмжийн мөр, хэлсэн хүн, дүгнэлт, гарын үсэг', async () => {
    expect((await as('t1').get(`/api/milestones/${ms.final_defense}/protocol.docx`)).status).toBe(403)
    const res = await as('head').get(`/api/milestones/${ms.final_defense}/protocol.docx`).buffer(true).parse(binary)
    expect(res.status).toBe(200)
    expect(decodeURIComponent(String(res.headers['content-disposition']))).toContain('Дипломын эцсийн хамгаалалт протокол 2026-01-10.docx')
    const JSZip = (await import('jszip')).default
    const zip = await JSZip.loadAsync(res.body)
    expect(Object.keys(zip.files)).toEqual(expect.arrayContaining(['word/header1.xml', 'word/footer1.xml', 'word/numbering.xml', 'word/styles.xml', 'word/media/image1.png']))
    expect(await zip.file('word/header1.xml')!.async('string')).toContain('Мэдээлэлийн Системийн Менежментийн тэнхим')
    const xml = await zip.file('word/document.xml')!.async('string')
    const text = xml.replace(/<w:tab\/>/g, '\t').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '')
    for (const s of [
      'ДИПЛОМЫН ЭЦСИЙН ХАМГААЛАЛТЫН\nПРОТОКОЛ',
      'ОГНОО: 2026.01.10',
      'ЭХЭЛСЭН ЦАГ: 10:00',
      'ДУУССАН ЦАГ: 16:30',
      'ХААНА: C102',
      'ДИПЛОМЫН ЭЦСИЙН ХАМГААЛАЛТЫН КОМИССЫН ДАРГА: МСМТ-ийн эрхлэгч Н.Саранчимэг',
      'КОМИССЫН НАРИЙН БИЧИГ: Д.ХУЛАН /ахлах багш/',
      'КОМИССЫН ГИШҮҮД:',
      'Сэдэв: ',
      'Оюутан судалгааныхаа зорилго, үр дүнг танилцуулав.\nД.Хулан: Шүүмжийн үнэлгээ 90%, шүүмжлэгч багш ',
      'О.Тулга: Яагаад энэ сэдвийг сонгосон бэ? Практик ач холбогдол?\nТ.s1: Байгууллагын бодит хэрэгцээнээс.',
      'Дүгнэлт: Хамгаалалт амжилттай болов.\nОюутнууд шаардлага хангасан.',
      'ПРОТОКОЛ ХӨТӨЛСӨН:\nМСМТ-ийн туслах\t\t\t/А.Наранцацрал/',
    ]) expect(text).toContain(s)
    // Оюутны нэр загварын дугаарлалттай (numId 18), гишүүд numId 1
    expect(xml).toMatch(/<w:numId w:val="18"\/><\/w:numPr>.*?Т\.s1/s)
    expect(xml).toContain('<w:numId w:val="1"/>')
    expect(xml).not.toContain('{{BODY}}')
  })

  test('туслахын нүүрэнд протоколын ажил; цэсийн эрхгүй хуудсанд 403', async () => {
    const h = await as('asst').get('/api/dashboard')
    expect(h.status, JSON.stringify(h.body)).toBe(200)
    expect(h.body.todo.some((t: { href: string }) => t.href === '/protocol')).toBe(true)
    expect((await as('asst').get(`/api/milestones/${ms.final_defense}/evaluation-status`)).status).toBe(403)
    expect((await as('asst').get('/api/gradebook')).status).toBe(403)
    expect((await as('asst').get('/api/users?group=student')).status).toBe(200) // хэрэглэгчийн бүртгэл хөтөлнө
  })
})

describe('Эцсийн тайлан (нарийн бичиг): тэнхимийн загвартай .docx', () => {
  const url = '/api/final-report'

  test('эрх: нарийн бичиг бэлтгэнэ, эрхлэгч харж татна; бусад 403; DB trigger', async () => {
    for (const k of ['t1', 's1', 'asst', 'rev']) expect((await as(k).get(url)).status, k).toBe(403)
    const g = await as('head').get(url)
    expect(g.status, JSON.stringify(g.body)).toBe(200)
    expect(g.body.form.saved).toBe(false)
    expect(g.body.warnings.join(' ')).toMatch(/хадгалаагүй/)
    expect((await as('head').put(url, { report_date: '2026-01-15', decree_date: null, topic_discussion_date: null })).status).toBe(403)
    await expect(c.db.tx({ userId: c.ids.head, role: 'head' }, (q) => q.query(`insert into final_reports (academic_year_id) select id from academic_years where is_active`))).rejects.toThrow(/нарийн бичиг/)
  })

  test('рубрикийн шинжилгээ: илгээсэн үнэлгээний оноо шалгуур бүрээр хувиар', async () => {
    const r = await as('head').get('/api/reports/rubric?scope=3y')
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    const ev = r.body.rows.filter((x: { source: string }) => x.source === 'evaluation')
    expect(ev.length).toBeGreaterThan(0)
    for (const x of ev) expect(x.avg_pct).toBeGreaterThanOrEqual(0), expect(x.avg_pct).toBeLessThanOrEqual(100)
    expect((await as('t1').get('/api/reports/rubric')).status).toBe(403)
  })

  test('СҮД-ийн шинжилгээ .xlsx: самбар, шалгуур бүрээр, өгөгдөл; багш 403', async () => {
    const res = await as('head').get('/api/reports/rubric.xlsx?scope=3y').buffer(true).parse(binary)
    expect(res.status).toBe(200)
    expect(decodeURIComponent(String(res.headers['content-disposition']))).toContain('СҮД-ийн шинжилгээ')
    const ExcelJS = (await import('exceljs')).default
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(res.body)
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Самбар', 'Шалгуур бүрээр', 'Өгөгдөл'])
    expect(wb.getWorksheet('Шалгуур бүрээр')!.rowCount).toBeGreaterThan(3)
    expect((await as('t1').get('/api/reports/rubric.xlsx')).status).toBe(403)
  })

  test('хадгалах: шалгалт; нарийн бичиг «тайлан бэлтгэсэн»; цагийн тооцоо хувиар', async () => {
    expect((await as('sec').put(url, { report_date: '2026-01-15', decree_date: null, topic_discussion_date: null, talk_minutes: 500 })).status).toBe(400)
    await c.db.tx(ANONYMOUS, (q) => q.query(`update academic_years set workload_rates = '{"topic_discussion":0.9,"inspection":0.8,"pre_defense":1.2,"final_committee":1.5,"review":0.2,"chair":1,"secretary":2,"advisor":1}', secretary_id = $1 where is_active`, [c.ids.sec]))
    const s = await as('sec').put(url, { report_date: '2026-01-15', decree_date: '2025-12-04', decree_no: 'А/315', topic_discussion_date: '2025-10-14', inspection_rooms: 'С703, С707', talk_minutes: 15, course_code: 'ISFP431' })
    expect(s.status, JSON.stringify(s.body)).toBe(200)
    expect(s.body.form).toMatchObject({ saved: true, decree_no: 'А/315', report_date: '2026-01-15' })
    expect(s.body.prepared_by.full_name).toBe('Тест sec')
    expect(s.body.schedule[0]).toEqual({ label: 'Сэдвийн хэлэлцүүлэг', date: '2025-10-14' })
    expect(s.body.schedule.map((x: { label: string }) => x.label)).not.toContain('Шүүмж')
    expect(s.body.thesis_types).toEqual(['Судалгааны ажил', 'Бүтээгдэхүүн хөгжүүлэлт', 'Системийн шинжилгээ ба зохиомж', 'Инновацийн судалгаа', 'Олон улсын сертификат'])
    const chair = s.body.workload.find((w: { name: string }) => w.name === 'Н.Саранчимэг')
    expect(chair.cells).toMatchObject({ chair: 1, final_defense: 1.5 })
    const sec = s.body.workload.find((w: { name: string }) => w.name === 'Т.sec')
    expect(sec.cells.secretary).toBe(2)
    expect(s.body.rates_missing).toEqual([])
  })

  test('цагийн тооцоо: нарийн бичиг нүд засна, null = автомат руу буцна; .xlsx загвараар', async () => {
    const before = (await as('sec').get(url)).body
    const chair = before.workload.find((w: { name: string }) => w.name === 'Н.Саранчимэг')
    expect(chair.edited).toEqual([])
    expect((await as('head').put(`${url}/workload`, { overrides: {} })).status).toBe(403)
    expect((await as('sec').put(`${url}/workload`, { overrides: { [c.ids.s1]: { advisor: 1 } } })).status).toBe(400) // оюутан орохгүй
    expect((await as('sec').put(`${url}/workload`, { overrides: { [chair.user_id]: { bogus: 1 } } })).status).toBe(400)
    const saved = await as('sec').put(`${url}/workload`, { overrides: { [chair.user_id]: { insp1: 0.8, chair: 0 }, [c.ids.t3]: { insp3: null } } })
    expect(saved.status, JSON.stringify(saved.body)).toBe(200)
    const after = saved.body.workload.find((w: { user_id: number }) => w.user_id === chair.user_id)
    expect(after.edited.sort()).toEqual(['chair', 'insp1'])
    expect(after.cells).toMatchObject({ insp1: 0.8, chair: 0 })
    expect(after.auto.chair).toBe(1) // системийн тооцоо хадгалагдана
    expect(after.total).toBeCloseTo(chair.total + 0.8 - 1 - chair.cells.insp1 + 0, 5)
    expect(saved.body.form.saved).toBe(before.form.saved) // засвар хадгалахад маягт «хадгалсан» болохгүй

    const x = await as('head').get(`${url}/workload.xlsx`).buffer(true).parse(binary)
    expect(x.status).toBe(200)
    const ExcelJS = (await import('exceljs')).default
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(x.body)
    const ws = wb.worksheets[0]
    expect(ws.getCell('A3').value).toBe('МЭДЭЭЛЛИЙН СИСТЕМИЙН МЕНЕЖМЕНТИЙН ТЭНХИМ')
    expect((ws.getRow(7).values as unknown[]).slice(1)).toEqual(['№', 'Багшийн нэр', 'Сэдвийн хэлэлцүүлэг', 'Үзлэг-1', 'Үзлэг-2', 'Үзлэг-3', 'Урьдчилсан хамгаалалт', 'Эцсийн хамгаалалт', 'Дипломын шүүмж', 'Комиссын дарга', 'Нарийн бичиг', 'Ментор багш', 'Нийт тооцох кредит'])
    expect(ws.getCell('B8').value).toBe('Н.Саранчимэг') // эрхлэгч эхэнд
    expect(ws.getCell('D8').value).toBe(0.8)
    expect((ws.getCell('M8').value as { formula: string }).formula).toBe('SUM(C8:L8)')
    const texts = ws.getSheetValues().flat().map(String).join(' ')
    const headName = (saved.body.reviewed_by.full_name as string).split(' ')
    expect(texts).toContain(`ХЯНАСАН : ........................................ ${headName[0][0]}.${headName.slice(1).join(' ')} /МСМТ-ийн эрхлэгч/`)
    expect(texts).toContain('БОЛОВСРУУЛСАН :')
    // буцаах
    expect((await as('sec').put(`${url}/workload`, { overrides: {} })).body.workload.find((w: { user_id: number }) => w.user_id === chair.user_id).edited).toEqual([])
  })

  test('.xlsx дүнгийн тайлан: оюутан бүрийн үе шатын оноо, нийт, үсэг; статистик хуудас', async () => {
    const res = await as('sec').get(`${url}/grades.xlsx`).buffer(true).parse(binary)
    expect(res.status).toBe(200)
    expect(decodeURIComponent(String(res.headers['content-disposition']))).toContain('Дипломын Эцсийн хамгаалалт - 2025-2026.xlsx')
    const ExcelJS = (await import('exceljs')).default
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(res.body)
    // Эцсийн хамгаалалтын тэнхимийн загвартай файл
    expect(wb.worksheets.map((w) => w.name).slice(-4)).toEqual(['Дипломын сэдвүүд', 'Санал зөвлөмж өгөх', 'Нэгтгэл', 'Нэгтгэсэн дүн'])
    const ws = wb.getWorksheet('Нэгтгэсэн дүн')!
    expect(String(ws.getCell(1, 4).value)).toContain('Диплом Эцсийн хамгаалалт')
    // «N оноо авахаас»: үзлэгийн жин (эцсийн хамгаалалт ≠ 10)
    expect((ws.getRow(2).values as unknown[]).slice(1).slice(-2)).toEqual(['Авсан оноо', expect.stringMatching(/^\d+ оноо авахаас$/)])
    expect(ws.rowCount).toBeGreaterThan(2)
    expect((await as('t1').get(`${url}/grades.xlsx`)).status).toBe(403)
  })

  test('.docx: нүүр, тушаал, оюутан, төрөл, хуваарь, комисс, дүн, цагийн тооцоо; placeholder үлдэхгүй', async () => {
    const res = await as('head').get(`${url}/report.docx`).buffer(true).parse(binary)
    expect(res.status).toBe(200)
    expect(decodeURIComponent(String(res.headers['content-disposition']))).toContain('МСМТ Дипломын хамгаалалт тайлан 2025-2026.docx')
    const JSZip = (await import('jszip')).default
    const zip = await JSZip.loadAsync(res.body)
    expect(Object.keys(zip.files)).toEqual(expect.arrayContaining(['word/media/image1.png', 'word/footer1.xml', 'word/numbering.xml']))
    expect(Object.keys(zip.files)).not.toContain('word/media/image2.png')
    const xml = await zip.file('word/document.xml')!.async('string')
    const text = xml.replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '')
    for (const s of [
      '2025-2026 ОНЫ ХИЧЭЭЛИЙН ЖИЛИЙН I УЛИРЛЫН ДИПЛОМЫН ТӨСӨЛ ХАМГААЛУУЛСАН ТАЙЛАН',
      'Улаанбаатар. 2026',
      '2026 оны 01 сарын 15',
      'СЭЗИС-ийн Ректорын 2025 оны 12 сарын 04 –ний өдрийн А/315 тоот',
      'С703, С707-р ангиудад',
      'Сэдвийн хэлэлцүүлэг\n2025/10/14',
      'Судалгааны ажил\nБүтээгдэхүүн хөгжүүлэлт\nСистемийн шинжилгээ ба зохиомж\nИнновацийн судалгаа',
      'Н. Саранчимэг, МСМТ-ийн эрхлэгч',
      'Дипломын төслийн эцсийн хамгаалалт C102 тоот ангид, 2026 оны 01 сарын 10-ний өдрийн 10:00 цагт',
      '/15 минут/',
      'B21FA0001',
      'ДҮНГИЙН ХУУДАС',
      'Дүгнэгдсэн : ',
      'ЦАГИЙН ТООЦОО / 2026 оны 1-р сарын 15/',
      'Нийт тооцох кредит',
      'Дүнгийн задаргааны хувьд явцын үзлэг тус бүр 10 хувь буюу нийт 30 хувь, урьдчилсан хамгаалалт үнэлгээ 20 хувь, шүүмжийн үнэлгээ 10 хувь, эцсийн хамгаалалтын үнэлгээ 40 хувь байсан.',
      '2026 оны 1 сарын 15',
    ]) expect(text, s).toContain(s)
    expect(xml).not.toMatch(/\{\{/)
  })
})

describe('P9 мэдэгдэл, сануулга, имэйл, хуанли, суваг (logic.docx 4.2–4.4, 5.5)', () => {
  const sql = (text: string, params: unknown[] = []) => c.db.tx(ANONYMOUS, (q) => q.query<Record<string, unknown>>(text, params))
  const jobs = () => c.app.get(JobsService)

  test('jobs endpoint: CRON_SECRET тохируулаагүй бол 404', async () => {
    expect((await c.http().post('/api/jobs/email')).status).toBe(404)
    expect((await c.http().post('/api/jobs/reminders').set('x-cron-secret', 'x')).status).toBe(404)
  })

  test('шийдвэр, төлөвлөгөө оюутанд мэдэгдэл + имэйлийн дараалал; сэтгэгдэл имэйлгүй; уншсан болгоно', async () => {
    const n = await as('s1').get('/api/notifications')
    const kinds = n.body.notifications.map((x: { kind: string }) => x.kind)
    expect(kinds).toEqual(expect.arrayContaining(['decision', 'plan']))
    expect(n.body.unread).toBeGreaterThan(0)
    const mail = await sql(`select count(*)::int as n from email_outbox where to_email = 's1@test.mn' and status = 'pending'`)
    expect(mail.rows[0].n).toBeGreaterThan(0)
    const before = (await sql(`select count(*)::int as n from email_outbox`)).rows[0].n
    await sql(`select 1`)
    await c.db.tx(ANONYMOUS, async (q) => (await import('../src/notify/notify.js')).notify(q, [c.ids.s1], { kind: 'comment', title: 'сэтгэгдэл' }))
    expect((await sql(`select count(*)::int as n from email_outbox`)).rows[0].n).toBe(before)
    const first = n.body.notifications[0].id
    expect((await as('s1').post('/api/notifications/read', { ids: [first] })).body.unread).toBe(n.body.unread)
    expect((await as('s1').post('/api/notifications/read')).body.unread).toBe(0)
    expect((await as('s2').get('/api/notifications')).body.notifications.some((x: { id: number }) => x.id === first)).toBe(false)
  })

  test('имэйл илгээгч: илгээнэ, @example.com болон 48 цагаас хуучныг алгасна, 5 алдаа → failed', async () => {
    await sql(`insert into email_outbox (to_email, subject, body) values ('x@example.com', 'a', 'b')`)
    await sql(`insert into email_outbox (to_email, subject, body, created_at) values ('old@test.mn', 'a', 'b', now() - interval '49 hours')`)
    const sentBefore = c.mailer.sent.length
    const r = await jobs().email()
    expect(r.sent).toBeGreaterThan(0)
    expect(c.mailer.sent.length - sentBefore).toBe(r.sent)
    expect(c.mailer.sent.some((m) => m.to.endsWith('@example.com') || m.to === 'old@test.mn')).toBe(false)
    expect((await sql(`select status from email_outbox where to_email = 'x@example.com'`)).rows[0].status).toBe('skipped')
    expect((await sql(`select status from email_outbox where to_email = 'old@test.mn'`)).rows[0].status).toBe('skipped')
    await sql(`insert into email_outbox (to_email, subject, body) values ('fail@test.mn', 'a', 'b')`)
    const send = c.mailer.send
    c.mailer.send = async () => { throw new Error('down') }
    try {
      for (let i = 0; i < 5; i++) await jobs().email()
    } finally {
      c.mailer.send = send
    }
    const f = await sql(`select status, attempts, last_error from email_outbox where to_email = 'fail@test.mn'`)
    expect(f.rows[0]).toMatchObject({ status: 'failed', attempts: 5, last_error: 'down' })
  })

  test('сануулга: хугацаанаас 3 хоногийн өмнө, нэг л удаа', async () => {
    const mid = (await sql(
      `insert into milestones (academic_year_id, code, name, sort_order, max_score, due_date)
       select academic_year_id, 'insp3', 'III үзлэг', 3, 10, (now() at time zone 'Asia/Ulaanbaatar')::date + 3 from milestones where id = $1
       on conflict (academic_year_id, code) do update set due_date = excluded.due_date, is_open = true returning id`,
      [ms.insp1],
    )).rows[0].id
    await sql(`delete from submissions where milestone_id = $1`, [mid])
    const n1 = await jobs().reminders()
    expect(n1).toBeGreaterThan(0)
    expect(await jobs().reminders()).toBe(0)
    const rem = await sql(`select title from notifications where user_id = $1 and kind = 'reminder'`, [c.ids.s1])
    expect(rem.rows.some((x) => String(x.title).includes('3 хоногийн'))).toBe(true)
  })

  test('хуанли: эрх (оюутан, тэнхимийн/уулзалт), харагдах хүрээ', async () => {
    const day = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10)
    const ev = { title: 'Тэнхимийн хурал', starts_on: day, start_time: '10:00', end_time: '11:00' }
    expect((await as('s1').post('/api/calendar/events', { ...ev, kind: 'personal' })).status).toBe(403)
    expect((await as('t1').post('/api/calendar/events', { ...ev, kind: 'department' })).status).toBe(403)
    expect((await as('t1').post('/api/calendar/events', { ...ev, kind: 'personal', end_time: '09:00' })).status).toBe(400)
    expect((await as('sec').post('/api/calendar/events', { ...ev, kind: 'department' })).status).toBe(201)
    const own = await as('t1').post('/api/calendar/events', { ...ev, kind: 'personal', title: 'Хувийн тэмдэглэл' })
    expect((await as('t2').post('/api/calendar/events', { ...ev, kind: 'meeting', project_id: pS1 })).status).toBe(403)
    expect((await as('t1').post('/api/calendar/events', { ...ev, kind: 'meeting', title: 'Ментор багшийн уулзалт', project_id: pS1 })).status).toBe(201)
    const range = `?from=${day}&to=${day}`
    const titles = async (k: string) => (await as(k).get(`/api/calendar${range}`)).body.items.map((x: { title: string }) => x.title)
    expect(await titles('s1')).toEqual(expect.arrayContaining(['Тэнхимийн хурал', 'Ментор багшийн уулзалт']))
    expect(await titles('s1')).not.toContain('Хувийн тэмдэглэл')
    expect(await titles('s2')).not.toContain('Ментор багшийн уулзалт')
    expect(await titles('t1')).toContain('Хувийн тэмдэглэл')
    expect((await as('t2').del(`/api/calendar/events/${own.body.id}`)).status).toBe(403)
    expect((await as('t1').del(`/api/calendar/events/${own.body.id}`)).status).toBe(204)
    expect((await as('s1').get('/api/calendar?from=2026-01-01&to=2026-12-31')).status).toBe(400)
  })

  test('суваг: пост зөвхөн багш; сэтгэгдэл, таалагдлаа бүгд; засах/тогтоох зохиогч эсвэл тэнхим; хавсралт ≤5', async () => {
    expect((await as('s1').post('/api/posts', { title: 'Оюутны пост' })).status).toBe(403)
    expect((await as('t1').post('/api/posts', { kind: 'task', title: 'Хугацаагүй даалгавар' })).status).toBe(400)
    const p = await as('t1').post('/api/posts', { title: 'Үзлэгийн тухай', body: 'Сайн байцгаана уу?' })
    expect(p.status).toBe(201)
    const id = p.body.post.id
    expect((await as('s2').get('/api/notifications')).body.notifications[0].link).toBe(`/channel#post-${id}`)
    expect((await as('s1').post(`/api/posts/${id}/comments`, { body: 'Ойлголоо' })).body.comments).toHaveLength(1)
    expect((await as('s1').post(`/api/posts/${id}/react`)).body).toEqual({ reacted: true, reactions: 1 })
    expect((await as('s1').post(`/api/posts/${id}/react`)).body).toEqual({ reacted: false, reactions: 0 })
    expect((await as('t2').post(`/api/posts/${id}/pin`, { pinned: true })).status).toBe(403)
    expect((await as('head').post(`/api/posts/${id}/pin`, { pinned: true })).body.post.pinned).toBe(true)
    const list = (await as('s1').get('/api/posts')).body.posts
    expect(list[0]).toMatchObject({ id, pinned: true, comments: 1, can_manage: false })
    const PDF = 'application/pdf'
    const keys: string[] = []
    for (let i = 0; i < 5; i++) {
      const u = await as('t1').post(`/api/posts/${id}/attachments/upload-url`, { file_name: `f${i}.pdf`, mime_type: PDF, size_bytes: 100 })
      c.storage.put(u.body.storage_key, { size: 100, contentType: PDF })
      expect((await as('t1').post(`/api/posts/${id}/attachments`, { storage_key: u.body.storage_key, file_name: `f${i}.pdf` })).status).toBe(201)
      keys.push(u.body.storage_key)
    }
    expect((await as('t1').post(`/api/posts/${id}/attachments/upload-url`, { file_name: 'f6.pdf', mime_type: PDF, size_bytes: 100 })).status).toBe(400)
    expect((await as('t1').post(`/api/posts/${id}/attachments`, { storage_key: 'projects/1/1/x.pdf', file_name: 'x.pdf' })).status).toBe(403)
    const att = (await as('s2').get('/api/posts')).body.posts.find((x: { id: number }) => x.id === id).attachments
    expect(att).toHaveLength(5)
    expect((await as('s2').get(`/api/post-attachments/${att[0].id}/download`)).body.url).toMatch(/^memory:\/\/download\/posts\//)
    expect((await as('t2').del(`/api/posts/${id}`)).status).toBe(403)
    expect((await as('t1').del(`/api/posts/${id}`)).status).toBe(204)
    expect(keys.every((k) => !c.storage.objects.has(k))).toBe(true)
  })

  test('нүүр: эрхээр ялгаатай карт ба ажил', async () => {
    const h = await as('head').get('/api/dashboard')
    expect(h.status).toBe(200)
    expect(h.body.stats).toEqual([])
    const labels = h.body.progress.map((x: { label: string }) => x.label)
    expect(labels.slice(0, 2)).toEqual(['Бүртгүүлсэн', 'Сэдэв батлагдсан'])
    // Хугацаатай үзлэг байвал түүний материал, үнэлгээний явц (эрхлэгч бүх төслийг үнэлнэ → «миний үнэлгээ»)
    if (labels.length > 2) expect(labels.slice(2).map((l: string) => l.split(' · ')[1])).toEqual(['материал илгээсэн', 'миний үнэлгээ'])
    const s = await as('s1').get('/api/dashboard')
    expect(s.body.stats[0]).toEqual({ label: 'Сэдэв', value: 'Батлагдсан' })
    expect((await as('admin').get('/api/dashboard')).status).toBe(200)
  })
})

describe('P10 бүртгэл, өөрийн үнэлгээ, байгууллага, профайл, нууц үг сэргээх (logic.docx 4.1, 4.5, 4.7, 4.14)', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

  test('нууц үг сэргээх: бүртгэлгүй имэйлд ч 204, токен нэг удаа, 30 минут, хуучин нууц үг хүчингүй', async () => {
    expect((await c.http().post('/api/auth/forgot').send({ email: 'nobody@test.mn' })).status).toBe(204)
    const before = c.mailer.sent.length
    expect((await c.http().post('/api/auth/forgot').send({ email: 'S3@test.mn' })).status).toBe(204)
    expect(c.mailer.sent.length).toBe(before + 1)
    await c.http().post('/api/auth/forgot').send({ email: 's3@test.mn' })
    expect(c.mailer.sent.length).toBe(before + 1) // 60 секундэд дахин илгээхгүй
    const token = /token=([\w-]+)/.exec(c.mailer.sent.at(-1)!.text)![1]
    expect((await c.http().post('/api/auth/reset').send({ token, password: 'short' })).status).toBe(400)
    expect((await c.http().post('/api/auth/reset').send({ token, password: 'New-Pass-2026' })).status).toBe(204)
    expect((await c.http().post('/api/auth/reset').send({ token, password: 'Other-Pass-2026' })).status).toBe(400)
    expect((await c.login('s3')).status).toBe(401)
    expect((await c.login('s3', 'New-Pass-2026')).status).toBe(200)
    const sql = (t: string) => c.db.tx(ANONYMOUS, (q) => q.query(t))
    await c.http().post('/api/auth/forgot').send({ email: 'head@test.mn' })
    await sql(`update password_resets set expires_at = now() - interval '1 minute' where used_at is null`)
    const old = /token=([\w-]+)/.exec(c.mailer.sent.at(-1)!.text)![1]
    expect((await c.http().post('/api/auth/reset').send({ token: old, password: 'New-Pass-2026' })).status).toBe(400)
  })

  test('профайл: овог/нэр тусдаа → full_name; зураг төрлөөр шалгана, солих, устгах', async () => {
    const r = await as('t2').patch('/api/auth/me', { last_name: 'Б', first_name: 'Сараа', position: 'Ахлах багш' })
    expect(r.body.user).toMatchObject({ last_name: 'Б', first_name: 'Сараа', full_name: 'Б.Сараа', position: 'Ахлах багш' })
    expect((await as('t2').patch('/api/auth/me', { last_name: 'Батын', first_name: 'Сараа' })).body.user.full_name).toBe('Батын Сараа')
    expect((await as('t2').patch('/api/auth/me', { first_name: '' })).status).toBe(400)
    const bad = await c.http().post('/api/auth/me/photo').set('Cookie', ck.t2).attach('photo', Buffer.from('<svg/>'), 'x.png')
    expect(bad.status).toBe(400)
    const up = await c.http().post('/api/auth/me/photo').set('Cookie', ck.t2).attach('photo', PNG, 'me.png')
    expect(up.body.user.has_photo).toBe(true)
    const img = await as('s1').get(`/api/people/${c.ids.t2}/photo`)
    expect(img.headers['content-type']).toBe('image/png')
    expect((await as('t2').del('/api/auth/me/photo')).body.user.has_photo).toBe(false)
  })

  test('өөрийн үнэлгээ: босго хангаагүй бол хадгална, анхааруулга; босгыг тохиргооноос', async () => {
    expect((await as('s1').get('/api/auth/me')).body.user.needs_self_assessment).toBe(true)
    expect((await as('t1').get('/api/auth/me')).body.user.needs_self_assessment).toBe(false)
    const empty = await as('s1').get('/api/self-assessment/me')
    expect(empty.body.flags).toEqual(['Өөрийн үнэлгээ бөглөөгүй'])
    expect(empty.body.thresholds).toMatchObject({ min_credits: 116, min_gpa: 2, min_exam: 75, courses: [{ code: 'ISP324', name: 'Мэдээллийн системийн төсөл' }] })
    expect((await as('s1').put('/api/self-assessment/me', { credits: 115, gpa: 5 })).status).toBe(400)
    const low = await as('s1').put('/api/self-assessment/me', { credits: 115, gpa: 1.73, exam_score: null, courses_done: [] })
    expect(low.status).toBe(200)
    expect(low.body.flags).toEqual(['Кредит 115 < 116', 'ҮГД 1.73 < 2.00', 'Нэгдсэн шалгалт өгөөгүй', 'ISP324 Мэдээллийн системийн төсөл судлаагүй'])
    expect((await as('s1').get('/api/auth/me')).body.user.needs_self_assessment).toBe(false)
    const flagged = (await as('sec').get('/api/notifications')).body.notifications.filter((n: { title: string }) => n.title.includes('өөрийн үнэлгээнд анхаарах'))
    expect(flagged).toHaveLength(1)
    await as('s1').put('/api/self-assessment/me', { credits: 114, gpa: 1.73, exam_score: null, courses_done: [] })
    expect((await as('sec').get('/api/notifications')).body.notifications.filter((n: { title: string }) => n.title.includes('өөрийн үнэлгээнд анхаарах'))).toHaveLength(1)
    const ok = await as('s1').put('/api/self-assessment/me', { credits: 120, gpa: 2.5, exam_score: 80, courses_done: ['isp324'] })
    expect(ok.body.flags).toEqual([])
    const year = (await as('sec').get('/api/academic-years')).body.academic_years.find((y: { is_active: boolean }) => y.is_active).id
    expect((await as('sec').patch(`/api/academic-years/${year}`, { sa_min_exam: 85 })).status).toBe(200)
    expect((await as('s1').get('/api/self-assessment/me')).body.flags).toEqual(['Нэгдсэн шалгалт 80 < 85'])
    expect((await as('t1').get('/api/self-assessment/me')).status).toBe(403)
  })

  test('бүртгэлийн маягт: илгээх → буцаах (тайлбартай) → дахин илгээх → батлах; батлагдсаныг засахгүй', async () => {
    const form = { phone: '99112233', thesis_type: 'research', interests: 'Өгөгдөл', preferred_advisor_id: c.ids.t1 }
    expect((await as('s1').put('/api/registrations/me', { ...form, phone: 'abc' })).status).toBe(400)
    expect((await as('s1').put('/api/registrations/me', { ...form, preferred_advisor_id: c.ids.s2 })).status).toBe(400)
    const r = await as('s1').put('/api/registrations/me', form)
    expect(r.body.registration.status).toBe('submitted')
    const id = r.body.registration.id
    expect((await as('t1').get('/api/registrations')).status).toBe(403)
    const list = await as('sec').get('/api/registrations')
    expect(list.body.counts.submitted).toBe(1)
    expect(list.body.rows.find((x: { student_id: number }) => x.student_id === c.ids.s2).status).toBe('none')
    expect((await as('sec').get('/api/registrations?q=B21FA0001')).body.rows).toHaveLength(1)
    expect((await as('sec').patch(`/api/registrations/${id}`, { status: 'returned' })).status).toBe(400)
    expect((await as('sec').patch(`/api/registrations/${id}`, { status: 'returned', comment: 'Утсаа шалга' })).body.row.status).toBe('returned')
    expect((await as('s1').get('/api/notifications')).body.notifications[0].kind).toBe('registration')
    expect((await as('s1').put('/api/registrations/me', form)).body.registration).toMatchObject({ status: 'submitted', comment: null })
    expect((await as('head').patch(`/api/registrations/${id}`, { status: 'approved' })).body.row.status).toBe('approved')
    expect((await as('s1').put('/api/registrations/me', form)).status).toBe(403)
    const x = await as('sec').get('/api/registrations/export.xlsx')
    expect(x.status).toBe(200)
    expect(x.headers['content-type']).toMatch(/spreadsheetml/)
    const csv = await as('sec').get('/api/registrations/export.csv')
    expect(csv.status).toBe(200)
    expect(csv.text).toMatch(/^\uFEFFОюутан,Код,Имэйл/)
    expect(csv.text).toContain('Баталсан')
  })

  test('нүүр: оюутан өөрийн үнэлгээ/бүртгэлийн ажил; тэнхимд бөглөөгүй оюутны тоо', async () => {
    const s2 = await as('s2').get('/api/dashboard')
    expect(s2.body.todo.map((t: { text: string }) => t.text)).toEqual(expect.arrayContaining([expect.stringMatching(/Өөрийн үнэлгээ/), expect.stringMatching(/бүртгэлийн мэдээллээ/)]))
    const h = await as('head').get('/api/dashboard')
    expect(h.body.todo.some((t: { text: string }) => /бүртгэлээ бөглөөгүй/.test(t.text))).toBe(true)
  })
})

describe('Санал асуулга оюутанд: эцсийн хамгаалалт дууссаны дараа нүүрэнд', () => {
  test('хамгаалалтын өдөр болоогүй, оноо гараагүй бол харагдахгүй; дууссаны дараа харагдаж хариулна', async () => {
    // Эцсийн хамгаалалтын оноо гараагүй төсөлтэй оюутан
    const { rows } = await c.db.tx(ANONYMOUS, (q) =>
      q.query<{ key: string }>(
        `select u.email as key from users u join project_members pm on pm.student_id = u.id
          where not exists (select 1 from v_milestone_scores ms where ms.project_id = pm.project_id and ms.code = 'final_defense' and ms.points is not null)
          limit 1`,
      ),
    )
    const key = rows[0].key.split('@')[0]
    const r = await as('head').post('/api/surveys', { title: 'Төгсөгчийн асуулга', audience: 'student', questions: [{ text: 'Сэтгэл ханамж', kind: 'rating' }] })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const setDue = (d: string) => c.db.tx(ANONYMOUS, (q) => q.query(`update milestones set due_date = $1 where id = $2`, [d, ms.final_defense]))
    await setDue('2099-01-01')
    expect((await as(key).get('/api/surveys')).body.surveys.find((x: { id: number }) => x.id === r.body.id)).toBeUndefined()
    expect((await as(key).put(`/api/surveys/${r.body.id}/response`, { answers: [5] })).status).toBe(403)
    await setDue('2020-01-01')
    expect((await as(key).get('/api/surveys')).body.surveys.find((x: { id: number }) => x.id === r.body.id)).toMatchObject({ answered: false })
    expect((await as(key).put(`/api/surveys/${r.body.id}/response`, { answers: [5] })).status).toBe(200)
    expect((await as(key).get('/api/surveys')).body.surveys.find((x: { id: number }) => x.id === r.body.id)).toMatchObject({ answered: true })
  })
})
