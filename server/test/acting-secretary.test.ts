// Эрхлэгч өөрийгөө нарийн бичгээр томилбол нарийн бичгийн эрхтэй болно.
import { afterAll, beforeAll, expect, test } from 'vitest'
import { createCtx, type Ctx } from './helpers.js'
import { ANONYMOUS } from '../src/db/database.js'

let c: Ctx
const ck: Record<string, string> = {}
let yearId: number
let msId: number

beforeAll(async () => {
  c = await createCtx()
  yearId = (await c.db.tx(ANONYMOUS, (q) => q.query<{ id: number }>(`insert into academic_years (name, semester, start_date, end_date, is_active) values ('2026-2027', 1, '2026-09-01', '2027-01-31', true) returning id`))).rows[0].id
  msId = (await c.db.tx(ANONYMOUS, (q) => q.query<{ id: number }>(`insert into milestones (academic_year_id, code, name, sort_order, max_score, due_date) values ($1, 'insp1', 'I үзлэг', 1, 10, '2026-10-01') returning id`, [yearId]))).rows[0].id
  for (const [k, r] of [['head', 'head'], ['t1', 'advisor']] as const) {
    await c.addUser(k, r)
    ck[k] = await c.cookieOf(k)
  }
})
afterAll(async () => {
  await c.app.close()
})

const committee = () => c.http().put(`/api/milestones/${msId}/committee`).set('Cookie', ck.head).send({ members: [{ user_id: c.ids.t1 }] })

test('томилогдоогүй эрхлэгч нарийн бичгийн үйлдэл хийхгүй; өөрийгөө томилсны дараа хийнэ', async () => {
  expect((await committee()).status).toBe(403)
  expect((await c.http().get('/api/auth/me').set('Cookie', ck.head)).body.user.acting_secretary).toBe(false)

  const r = await c.http().patch(`/api/academic-years/${yearId}`).set('Cookie', ck.head).send({ secretary_id: c.ids.head })
  expect(r.status, JSON.stringify(r.body)).toBe(200)

  const me = (await c.http().get('/api/auth/me').set('Cookie', ck.head)).body.user
  expect(me).toMatchObject({ role: 'head', acting_secretary: true })
  const put = await committee()
  expect(put.status, JSON.stringify(put.body)).toBe(200)
})

test('багш нарийн бичгийн эрхийг зөвхөн томилогдсон улирал идэвхтэй үед авна', async () => {
  const me = async () => (await c.http().get('/api/auth/me').set('Cookie', ck.t1)).body.user.role
  expect((await c.http().patch(`/api/academic-years/${yearId}`).set('Cookie', ck.head).send({ secretary_id: c.ids.t1 })).status).toBe(200)
  expect(await me()).toBe('secretary')
  expect((await c.http().get('/api/users').set('Cookie', ck.t1)).status).toBe(200)

  // Өөр улирал идэвхжихэд дахин нэвтрэхгүйгээр багш болно; эргээд идэвхжүүлэхэд нарийн бичиг
  const other = (await c.db.tx(ANONYMOUS, (q) => q.query<{ id: number }>(`insert into academic_years (name, semester, start_date, end_date) values ('2026-2027', 2, '2027-02-15', '2027-05-31') returning id`))).rows[0].id
  expect((await c.http().post(`/api/academic-years/${other}/activate`).set('Cookie', ck.head)).status).toBeLessThan(300)
  expect(await me()).toBe('advisor')
  expect((await c.http().get('/api/users').set('Cookie', ck.t1)).status).toBe(403)
  expect((await c.http().post(`/api/academic-years/${yearId}/activate`).set('Cookie', ck.head)).status).toBeLessThan(300)
  expect(await me()).toBe('secretary')
  expect((await c.db.read<{ role: string }>(`select role from users where id = $1`, [c.ids.t1])).rows[0].role).toBe('advisor')
})
