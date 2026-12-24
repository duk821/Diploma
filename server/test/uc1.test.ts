// UC1 — нэвтрэлт, эрх, хэрэглэгч удирдах API тест (Express хувилбарын 18 тестийн шилжүүлэг + cookie/CSRF).
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { ANONYMOUS } from '../src/db/database.js'
import { createCtx, ORIGIN, PASS, type Ctx } from './helpers.js'

let c: Ctx

beforeAll(async () => {
  c = await createCtx()
  await c.addUser('sec', 'secretary')
  await c.addUser('head', 'head')
  await c.addUser('adv', 'advisor')
  await c.addUser('stu', 'student', 'B21FA0001')
  await c.addUser('locky', 'student', 'B21FA0002')
})
afterAll(async () => {
  await c.app.close()
})

describe('UC1 нэвтрэх (FR-01)', () => {
  test('health шалгалт', async () => {
    expect((await c.http().get('/api/health')).status).toBe(200)
  })

  test('зөв нууц үгээр нэвтэрч httpOnly cookie, хэрэглэгч авна; токен body-д, hash буцаахгүй', async () => {
    const res = await c.login('stu')
    expect(res.status).toBe(200)
    expect(res.body.user.role).toBe('student')
    expect(res.body.user.password_hash).toBeUndefined()
    expect(res.body.token).toBeUndefined()
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0]
    expect(cookie).toMatch(/^dtpms_session=/)
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
  })

  test('имэйлийг том үсгээр бичсэн ч нэвтэрнэ', async () => {
    expect((await c.http().post('/api/auth/login').send({ email: 'STU@test.mn', password: PASS })).status).toBe(200)
  })

  test('буруу нууц үг ба байхгүй имэйл ижил мессеж буцаана', async () => {
    const a = await c.login('adv', 'wrong-password')
    const b = await c.http().post('/api/auth/login').send({ email: 'nobody@test.mn', password: 'x' })
    expect(a.status).toBe(401)
    expect(b.status).toBe(401)
    expect(a.body.error.message).toBe('Имэйл эсвэл нууц үг буруу байна.')
    expect(a.body.error.message).toBe(b.body.error.message)
  })

  test('имэйл буруу форматтай бол талбарын алдаа', async () => {
    const res = await c.http().post('/api/auth/login').send({ email: 'abc', password: 'x' })
    expect(res.status).toBe(400)
    expect(res.body.error.fields.email).toBe('Имэйл хаяг буруу байна.')
  })

  test('буруу JSON → 400 монгол мессежтэй', async () => {
    const res = await c.http().post('/api/auth/login').set('Content-Type', 'application/json').send('{bad')
    expect(res.status).toBe(400)
    expect(res.body.error.message).toBe('Хүсэлтийн өгөгдөл буруу байна.')
  })

  test('5 удаа буруу оролдвол зөв нууц үгээр ч 15 минут түгжинэ (UC1 2a)', async () => {
    for (let i = 0; i < 5; i++) expect((await c.login('locky', 'bad')).status).toBe(401)
    const res = await c.login('locky')
    expect(res.status).toBe(429)
    expect(res.body.error.message).toMatch(/15 минутын дараа/)
  })

  test('cookie-гүй, хуурамч cookie-тэй /me → 401', async () => {
    expect((await c.http().get('/api/auth/me')).status).toBe(401)
    expect((await c.http().get('/api/auth/me').set('Cookie', 'dtpms_session=abc.def.ghi')).status).toBe(401)
  })

  test('cookie-тэй /me өөрийн мэдээллийг буцаана', async () => {
    const res = await c.http().get('/api/auth/me').set('Cookie', await c.cookieOf('adv'))
    expect(res.status).toBe(200)
    expect(res.body.user.id).toBe(c.ids.adv)
  })

  test('гарах: cookie-г устгана', async () => {
    const res = await c.http().post('/api/auth/logout')
    expect(res.status).toBe(204)
    expect((res.headers['set-cookie'] as unknown as string[])[0]).toMatch(/dtpms_session=;.*Expires=Thu, 01 Jan 1970/)
  })

  test('нууц үг солих: буруу одоогийн нууц үг → 400; зөв бол шинэ нууц үгээр нэвтэрнэ', async () => {
    const ck = await c.cookieOf('adv')
    const post = (body: object) => c.http().post('/api/auth/password').set('Cookie', ck).send(body)
    const bad = await post({ current_password: 'nope', new_password: 'NewPass-2026' })
    expect(bad.status).toBe(400)
    expect(bad.body.error.fields.current_password).toBe('Одоогийн нууц үг буруу байна.')
    expect((await post({ current_password: PASS, new_password: 'short' })).status).toBe(400)
    expect((await post({ current_password: PASS, new_password: 'NewPass-2026' })).status).toBe(204)
    expect((await c.login('adv')).status).toBe(401)
    expect((await c.login('adv', 'NewPass-2026')).status).toBe(200)
  })
})

describe('CSRF (Origin шалгалт)', () => {
  test('өөр Origin-оос өөрчлөх хүсэлт → 403, зөвшөөрөгдсөн Origin → хэвийн', async () => {
    const ck = await c.cookieOf('sec')
    const evil = await c.http().post('/api/users').set('Cookie', ck).set('Origin', 'https://evil.example').send({})
    expect(evil.status).toBe(403)
    const ok = await c.http().post('/api/users').set('Cookie', ck).set('Origin', ORIGIN).send({})
    expect(ok.status).toBe(400) // хамгаалалтыг давж validation хүртэл очсон
  })

  test('GET хүсэлтэд Origin шалгахгүй', async () => {
    const res = await c.http().get('/api/auth/me').set('Cookie', await c.cookieOf('sec')).set('Origin', 'https://evil.example')
    expect(res.status).toBe(200)
  })
})

describe('UC1 эрхийн хяналт ба хэрэглэгч удирдах (FR-02, FR-03)', () => {
  test('оюутан, багш хэрэглэгчийн жагсаалт авч чадахгүй → 403', async () => {
    expect((await c.http().get('/api/users').set('Cookie', await c.cookieOf('stu'))).status).toBe(403)
    expect((await c.http().get('/api/users').set('Cookie', await c.cookieOf('adv', 'NewPass-2026'))).status).toBe(403)
  })

  test('нарийн бичиг жагсаалт авна, эрхээр шүүнэ; hash буцаахгүй', async () => {
    const res = await c.http().get('/api/users?role=student').set('Cookie', await c.cookieOf('sec'))
    expect(res.status).toBe(200)
    expect(res.body.users.length).toBeGreaterThanOrEqual(2)
    expect(res.body.users.every((u: { role: string; password_hash?: string }) => u.role === 'student' && u.password_hash === undefined)).toBe(true)
  })

  test('ангиллаар шүүнэ; оюутны судалгаа/хураамж/Turnitin/бүтээлийн сан/диплом тэмдэглэнэ', async () => {
    const ck = await c.cookieOf('sec')
    const roles = async (g: string) => ((await c.http().get(`/api/users?group=${g}`).set('Cookie', ck)).body.users as { role: string }[]).map((u) => u.role)
    expect((await roles('student')).every((r) => r === 'student')).toBe(true)
    expect((await roles('teacher')).every((r) => r === 'advisor' || r === 'head')).toBe(true)
    expect((await roles('other')).some((r) => r === 'advisor' || r === 'head' || r === 'student')).toBe(false)
    const res = await c.http().patch(`/api/users/${c.ids.stu}`).set('Cookie', ck).send({ fee_paid: true, turnitin: true, diploma: 'Д-12345', rombo_paid: true, gown: true })
    expect(res.status).toBe(200)
    expect(res.body.user).toMatchObject({ fee_paid: true, turnitin: true, survey_done: false, repository: false, diploma: 'Д-12345', rombo_paid: true, rombo: false, diploma_get: false, sash: false, gown: true })
  })

  test('оюутныг кодгүй үүсгэхгүй; кодыг том үсэгт хөрвүүлнэ', async () => {
    const ck = await c.cookieOf('sec')
    const noCode = await c.http().post('/api/users').set('Cookie', ck).send({ email: 'new1@test.mn', full_name: 'Шинэ Оюутан', role: 'student', password: PASS })
    expect(noCode.status).toBe(400)
    expect(noCode.body.error.fields.student_code).toBe('Оюутны кодыг заавал оруулна.')
    const ok = await c.http().post('/api/users').set('Cookie', ck).send({ email: 'New1@Test.mn', full_name: 'Шинэ Оюутан', role: 'student', student_code: 'b21fa0099', password: PASS })
    expect(ok.status).toBe(201)
    expect(ok.body.user.student_code).toBe('B21FA0099')
    expect(ok.body.user.email).toBe('new1@test.mn')
    expect((await c.login('new1')).status).toBe(200)
  })

  test('давхардсан имэйл (өөр үсгээр) → 409', async () => {
    const res = await c.http().post('/api/users').set('Cookie', await c.cookieOf('sec')).send({ email: 'SEC@test.mn', full_name: 'Давхар', role: 'advisor', password: PASS })
    expect(res.status).toBe(409)
  })

  test('нарийн бичиг өөрийн эрхийг өөрчилж чадахгүй → 403', async () => {
    const res = await c.http().patch(`/api/users/${c.ids.sec}`).set('Cookie', await c.cookieOf('sec')).send({ role: 'head' })
    expect(res.status).toBe(403)
  })

  test('эрх өөрчлөхөд аудитад хэн өөрчилсөн нь бүртгэгдэж, дахин нэвтрэхгүйгээр шинэ эрх шууд үйлчилнэ', async () => {
    await c.addUser('rev', 'advisor')
    const revCookie = await c.cookieOf('rev')
    const res = await c.http().patch(`/api/users/${c.ids.rev}`).set('Cookie', await c.cookieOf('head')).send({ role: 'reviewer', organization: 'Гадны байгууллага' })
    expect(res.status).toBe(200)
    expect(res.body.user.role).toBe('reviewer')
    const { rows } = await c.db.tx(ANONYMOUS, (q) =>
      q.query<{ actor_id: number }>(`select actor_id from audit_log where table_name = 'users' and row_key = $1`, [String(c.ids.rev)]),
    )
    expect(rows.at(-1)?.actor_id).toBe(c.ids.head)
    // Хуучин cookie-ээр ч эрх DB-ээс уншигдана: багшийн эрхгүй болж, шүүмжлэгчээр ажиллана
    const me = await c.http().get('/api/auth/me').set('Cookie', revCookie)
    expect(me.status).toBe(200)
    expect(me.body.user.role).toBe('reviewer')
    expect((await c.http().get('/api/reviews/suggestions').set('Cookie', revCookie)).status).toBe(403)
  })

  test('идэвхгүй болгосон хэрэглэгчийн session ажиллахгүй, нэвтрэхэд 403', async () => {
    const stuCookie = await c.cookieOf('stu')
    expect((await c.http().patch(`/api/users/${c.ids.stu}`).set('Cookie', await c.cookieOf('sec')).send({ is_active: false })).status).toBe(200)
    expect((await c.http().get('/api/auth/me').set('Cookie', stuCookie)).status).toBe(401)
    expect((await c.login('stu')).status).toBe(403)
  })

  test('нарийн бичиг нууц үг шинэчилнэ; байхгүй хэрэглэгч → 404', async () => {
    const ck = await c.cookieOf('sec')
    expect((await c.http().post(`/api/users/${c.ids.locky}/reset-password`).set('Cookie', ck).send({ password: 'Reset-Pass-1' })).status).toBe(204)
    expect((await c.http().post(`/api/users/999999/reset-password`).set('Cookie', ck).send({ password: 'Reset-Pass-1' })).status).toBe(404)
  })

  test('мэдэгдээгүй хаяг → 404 монгол мессежтэй', async () => {
    const res = await c.http().get('/api/nope')
    expect(res.status).toBe(404)
    expect(res.body.error.message).toBe('Ийм хаяг алга.')
  })
})
