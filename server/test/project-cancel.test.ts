// Оюутан сэдвээ цуцлах: өөрийн сэдвийг шууд, сэдвийн сангийнхыг тэнхимийн зөвшөөрлөөр.
import { afterAll, beforeAll, expect, test } from 'vitest'
import { createCtx, type Ctx } from './helpers.js'
import { ANONYMOUS } from '../src/db/database.js'

let c: Ctx
const ck: Record<string, string> = {}
let year: number
const sql = <T = Record<string, unknown>>(text: string, params: unknown[] = []) => c.db.tx(ANONYMOUS, (q) => q.query<T>(text, params))
const as = (key: string) => ({
  get: (url: string) => c.http().get(url).set('Cookie', ck[key]),
  post: (url: string, body: object = {}) => c.http().post(url).set('Cookie', ck[key]).send(body),
  del: (url: string) => c.http().delete(url).set('Cookie', ck[key]),
})
const topic = async (by: string, status: string, title: string) =>
  (await sql<{ id: number }>(
    `insert into topics (academic_year_id, thesis_type, title, problem, objective, expected_result, proposed_by, status)
     values ($1, 'research', $2, 'Асуудал', 'Зорилго', 'Үр дүн', $3, $4) returning id`,
    [year, title, c.ids[by], status],
  )).rows[0].id
const approve = async (pid: number) => {
  const r = await as('head').post(`/api/projects/${pid}/decision`, { decision: 'approved', advisor_id: c.ids.t1 })
  expect(r.status, JSON.stringify(r.body)).toBe(200)
}

beforeAll(async () => {
  c = await createCtx()
  year = (await sql<{ id: number }>(`insert into academic_years (name, semester, start_date, end_date, is_active) values ('2026-2027', 1, '2026-09-01', '2027-01-31', true) returning id`)).rows[0].id
  for (const [k, r, code] of [['head', 'head', null], ['t1', 'advisor', null], ['s1', 'student', 'B21FA0001'], ['s2', 'student', 'B21FA0002']] as const) {
    await c.addUser(k, r, code)
    ck[k] = await c.cookieOf(k)
  }
})
afterAll(async () => {
  await c.app.close()
})

test('өөрийн санал болгосон, батлагдсан сэдвээ шууд цуцлахад төсөл, сэдэв хамт устна', async () => {
  const tid = await topic('s1', 'proposed', 'Оюутны өөрийн сэдэв')
  const pid = (await as('s1').post('/api/projects', { topic_id: tid })).body.project.id
  await approve(pid)
  expect((await as('s1').del(`/api/projects/${pid}`)).status).toBe(204)
  expect((await sql(`select 1 from projects where id = $1`, [pid])).rows).toHaveLength(0)
  expect((await sql(`select 1 from topics where id = $1`, [tid])).rows).toHaveLength(0)
})

test('сангийн сэдэв: шууд цуцлахгүй; хүсэлт → татгалзвал хэвээр, зөвшөөрвөл төсөл устаж сэдэв нээгдэнэ', async () => {
  const tid = await topic('t1', 'open', 'Багшийн нээлттэй сэдэв')
  const pid = (await as('s2').post('/api/projects', { topic_id: tid })).body.project.id
  await approve(pid)

  expect((await as('s2').del(`/api/projects/${pid}`)).status).toBe(400)
  expect((await as('s2').post(`/api/projects/${pid}/cancel-request`, { reason: '' })).status).toBe(400)
  const req = await as('s2').post(`/api/projects/${pid}/cancel-request`, { reason: 'Ажилд орсон' })
  expect(req.status, JSON.stringify(req.body)).toBe(200)
  expect(req.body.project.cancel_reason).toBe('Ажилд орсон')
  expect((await as('s2').post(`/api/projects/${pid}/cancel-request`, { reason: 'Дахин' })).status).toBe(400)
  expect((await as('s2').post(`/api/projects/${pid}/cancel-decision`, { approve: true })).status).toBe(403)

  const no = await as('head').post(`/api/projects/${pid}/cancel-decision`, { approve: false })
  expect(no.status).toBe(200)
  expect(no.body.project).toMatchObject({ status: 'approved', cancel_requested_at: null })

  await as('s2').post(`/api/projects/${pid}/cancel-request`, { reason: 'Ажилд орсон' })
  const yes = await as('head').post(`/api/projects/${pid}/cancel-decision`, { approve: true })
  expect(yes.status).toBe(200)
  expect((await sql(`select 1 from projects where id = $1`, [pid])).rows).toHaveLength(0)
  expect((await sql<{ status: string }>(`select status from topics where id = $1`, [tid])).rows[0].status).toBe('open')
})

test('тэнхим оюутны сэдвийг сангаас шууд батална: хүсэлтгүй бол төсөл үүснэ, нэг оюутанд нэг төсөл', async () => {
  const tid = await topic('s1', 'proposed', 'Хүсэлтгүй оюутны сэдэв')
  const url = '/api/projects/approve-topic'
  expect((await as('t1').post(url, { topic_id: tid, advisor_id: c.ids.t1 })).status).toBe(403)
  expect((await as('head').post(url, { topic_id: tid })).status).toBe(400)
  const r = await as('head').post(url, { topic_id: tid, advisor_id: c.ids.t1 })
  expect(r.status, JSON.stringify(r.body)).toBe(200)
  expect(r.body.project).toMatchObject({ status: 'approved', advisor_id: c.ids.t1, topic_id: tid })
  expect(r.body.project.members.map((m: { student_id: number }) => m.student_id)).toEqual([c.ids.s1])
  expect((await sql<{ status: string }>(`select status from topics where id = $1`, [tid])).rows[0].status).toBe('taken')
  expect((await as('head').post(url, { topic_id: tid, advisor_id: c.ids.t1 })).status).toBe(400)

  const second = await topic('s1', 'proposed', 'Хоёр дахь оюутны сэдэв')
  expect((await as('head').post(url, { topic_id: second, advisor_id: c.ids.t1 })).status).toBe(409)

  const asked = await topic('s2', 'proposed', 'Хүсэлттэй оюутны сэдэв')
  const pid = (await as('s2').post('/api/projects', { topic_id: asked })).body.project.id
  await as('head').post(`/api/projects/${pid}/decision`, { decision: 'revision_requested', comment: 'Тодруул' })
  const again = await as('head').post(url, { topic_id: asked, advisor_id: c.ids.t1 })
  expect(again.body.project).toMatchObject({ id: pid, status: 'approved' })
})
