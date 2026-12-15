// Тэнхимийн эрхлэгч: санал асуулга, рубрикийн шинжилгээ, нарийн бичгийн хяналт.
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { createCtx, type Ctx } from './helpers.js'
import { ANONYMOUS } from '../src/db/database.js'
import { summarize } from '../src/surveys/surveys.controller.js'
import { aggregateReviews } from '../src/reports/reports.controller.js'

let c: Ctx
const ck: Record<string, string> = {}
const as = (key: string) => ({
  get: (url: string) => c.http().get(url).set('Cookie', ck[key]),
  post: (url: string, body: object = {}) => c.http().post(url).set('Cookie', ck[key]).send(body),
  put: (url: string, body: object = {}) => c.http().put(url).set('Cookie', ck[key]).send(body),
  patch: (url: string, body: object = {}) => c.http().patch(url).set('Cookie', ck[key]).send(body),
})

beforeAll(async () => {
  c = await createCtx()
  await c.db.tx(ANONYMOUS, (q) => q.query(`insert into academic_years (name, semester, start_date, end_date, is_active) values ('2026-2027', 1, '2026-09-01', '2027-01-31', true)`))
  for (const [k, r, code] of [['head', 'head', null], ['sec', 'secretary', null], ['t1', 'advisor', null], ['s1', 'student', 'B21FA0001']] as const) {
    await c.addUser(k, r, code)
    ck[k] = await c.cookieOf(k)
  }
})
afterAll(async () => {
  await c.app.close()
})

describe('Санал асуулга', () => {
  let id: number
  test('эрхлэгч үүсгэнэ, бусад 403', async () => {
    const body = { title: 'Улирлын асуулга', audience: 'teacher', questions: [{ text: 'Ачаалал хэр байсан бэ?', kind: 'rating' }, { text: 'Санал', kind: 'text' }] }
    expect((await as('sec').post('/api/surveys', body)).status).toBe(403)
    const r = await as('head').post('/api/surveys', body)
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    id = r.body.id
  })

  test('багш хариулна, оюутанд хамаарахгүй; эрхлэгч үр дүн харна', async () => {
    expect((await as('t1').get('/api/surveys')).body.surveys).toHaveLength(1)
    expect((await as('s1').get('/api/surveys')).body.surveys).toHaveLength(0)
    expect((await as('s1').put(`/api/surveys/${id}/response`, { answers: [5, ''] })).status).toBe(403)
    expect((await as('t1').put(`/api/surveys/${id}/response`, { answers: [9, ''] })).status).toBe(400)
    expect((await as('t1').put(`/api/surveys/${id}/response`, { answers: [4, 'Сайн'] })).status).toBe(200)
    expect((await as('sec').put(`/api/surveys/${id}/response`, { answers: [2, ''] })).status).toBe(200)
    const list = await as('head').get('/api/surveys')
    expect(list.body.surveys[0]).toMatchObject({ responses: 2, eligible: 2 })
    const res = await as('head').get(`/api/surveys/${id}/results`)
    expect(res.body.questions[0]).toMatchObject({ avg: 3, dist: [0, 1, 0, 1, 0] })
    expect(res.body.questions[1].texts).toEqual(['Сайн'])
    expect((await as('head').patch(`/api/surveys/${id}`, { is_open: false })).status).toBe(200)
    expect((await as('t1').put(`/api/surveys/${id}/response`, { answers: [4, ''] })).status).toBe(400)
  })

  test('summarize: хариултгүй үед дундаж null', () => {
    expect(summarize([{ text: 'a', kind: 'rating' }], [])).toEqual([{ text: 'a', kind: 'rating', avg: null, dist: [0, 0, 0, 0, 0] }])
  })
})

describe('Тайлан: рубрик ба нарийн бичгийн хяналт', () => {
  test('рубрик: 3 хүрээ; нарийн бичгийн хяналт зөвхөн эрхлэгч', async () => {
    for (const scope of ['semester', 'year', '3y']) {
      const r = await as('head').get(`/api/reports/rubric?scope=${scope}`)
      expect(r.status, JSON.stringify(r.body)).toBe(200)
      expect(r.body.rows).toEqual([])
    }
    expect((await as('sec').get('/api/reports/secretary')).status).toBe(403)
    const s = await as('head').get('/api/reports/secretary')
    expect(s.status, JSON.stringify(s.body)).toBe(200)
    expect(s.body).toMatchObject({ projects: 0, report: false, milestones: [] })
  })

  test('aggregateReviews: шалгуурын нэрээр дундаж хувь', () => {
    const rows = aggregateReviews([
      { thesis_type: 'analysis_design', criteria: [80, 60, 40], year: '2026-2027', semester: 1 },
      { thesis_type: 'analysis_design', criteria: [100, null, 60], year: '2026-2027', semester: 1 },
    ])
    expect(rows.find((r) => r.criterion === 'Системийн шинжилгээ')).toMatchObject({ avg_pct: 50, n: 2 })
    expect(rows.find((r) => r.criterion === 'Байгууллагын шинжилгээ')).toMatchObject({ avg_pct: 60, n: 1 })
  })
})
