// db/schema.sql-ийг локал PGlite (PostgreSQL WASM) дээр ажиллуулж бизнес дүрэм, онооны тооцоог шалгана.
// Ажиллуулах: npm run test:schema
// Онооны жишээ тоонууд нь тэнхимийн 2025-2026 I улирлын Excel-ийн нэргүй (хувийн мэдээлэлгүй) тоо.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const db = new PGlite()
let passed = 0
let failed = 0
const out = []
const ok = (n) => (passed++, out.push(`  ✓ ${n}`))
const bad = (n, d) => (failed++, out.push(`  ✗ ${n}\n      ${d}`))
const q = (sql, p) => db.query(sql, p)
const one = async (sql, p) => (await q(sql, p)).rows[0]

async function as(userId, role, fn) {
  await db.exec(`select set_config('app.user_id', '${userId ?? ''}', false), set_config('app.role', '${role ?? ''}', false)`)
  try {
    return await fn()
  } finally {
    await db.exec(`select set_config('app.user_id', '', false), set_config('app.role', '', false)`)
  }
}
async function expectOk(name, fn) {
  try {
    const r = await fn()
    ok(name)
    return r
  } catch (e) {
    bad(name, `алдаа гарах ёсгүй: ${e.message}`)
  }
}
async function expectErr(name, fn, re) {
  try {
    await fn()
    bad(name, 'алдаа гарах ёстой байсан')
  } catch (e) {
    if (re && !re.test(e.message)) bad(name, `өөр алдаа: ${e.message}`)
    else ok(name)
  }
}
const eq = (name, a, b) => (JSON.stringify(a) === JSON.stringify(b) ? ok(name) : bad(name, `хүлээсэн ${JSON.stringify(b)}, бодит ${JSON.stringify(a)}`))

// ------------------------------------------------------------------ schema
try {
  await db.exec(readFileSync(join(here, 'schema.sql'), 'utf8'))
  await db.exec(readFileSync(join(here, 'migrations', '008_stage_gate.sql'), 'utf8'))
  await db.exec(readFileSync(join(here, 'migrations', '009_stage_gate_chain.sql'), 'utf8'))
  ok('schema.sql алдаагүй үүслээ')
} catch (e) {
  bad('schema.sql', e.message)
  console.log(out.join('\n'))
  process.exit(1)
}
const tables = await one(`select count(*)::int n from information_schema.tables where table_schema='public' and table_type='BASE TABLE'`)
eq('39 хүснэгт үүссэн', tables.n, 39)

// ------------------------------------------------------------------ seed
const user = async (email, role, name, code = null) =>
  (await one(`insert into users (email, password_hash, full_name, role, student_code) values ($1,'x',$2,$3,$4) returning id`, [email, name, role, code])).id
const SEC = await user('sec@test.mn', 'secretary', 'Нарийн бичиг')
const HEAD = await user('head@test.mn', 'head', 'Эрхлэгч')
const T1 = await user('t1@test.mn', 'advisor', 'Удирдагч')
const T2 = await user('t2@test.mn', 'advisor', 'Комисс 2')
const T3 = await user('t3@test.mn', 'advisor', 'Комисс 3')
const T4 = await user('t4@test.mn', 'advisor', 'Комисс 4')
const REV = await user('rev@test.mn', 'reviewer', 'Шүүмжлэгч')
const S1 = await user('s1@test.mn', 'student', 'Оюутан 1', 'B21FA0001')
const S2 = await user('s2@test.mn', 'student', 'Оюутан 2', 'B21FA0002')
await expectOk('admin эрхтэй хэрэглэгч үүснэ', () => user('admin@test.mn', 'admin', 'Систем админ'))
eq('admin-ий үүсгэсэн хэрэглэгч баталгаажсан имэйлтэй', (await one(`select email_verified_at is not null v from users where id=$1`, [S1])).v, true)

await expectErr('имэйл том/жижиг үсгээр давхардахгүй', () => user('SEC@test.mn', 'secretary', 'Давхар'), /duplicate|users_email_uk/)
await expectErr('оюутны код жижиг үсгээр давхардахгүй (A2)', () => user('x@test.mn', 'student', 'Давхар', 'b21fa0001'), /duplicate|student_code/)
await expectErr('оюутан кодгүй бүртгэгдэхгүй', () => user('y@test.mn', 'student', 'Кодгүй'), /student_code_chk/)

const YEAR = (await one(`insert into academic_years (name, semester, start_date, end_date, is_active) values ('2025-2026',1,'2025-09-01','2026-01-31',true) returning id`)).id
await expectErr('нэг л идэвхтэй улирал байна', () =>
  q(`insert into academic_years (name, semester, start_date, end_date, is_active) values ('2025-2026',2,'2026-02-01','2026-06-30',true)`), /one_active|duplicate/)

const ms = {}
for (const [code, name, order, max] of [
  ['insp1', 'I үзлэг', 1, 10], ['insp2', 'II үзлэг', 2, 10], ['insp3', 'III үзлэг', 3, 10],
  ['pre_defense', 'Урьдчилсан хамгаалалт', 4, 20], ['review', 'Шүүмж', 5, 10], ['final_defense', 'Жинхэнэ хамгаалалт', 6, 40],
]) {
  ms[code] = (await one(`insert into milestones (academic_year_id, code, name, sort_order, max_score) values ($1,$2,$3,$4,$5) returning id`, [YEAR, code, name, order, max])).id
}
eq('онооны бүтэц нийт 100 (v_year_score_structure)', Number((await one(`select total_max from v_year_score_structure where academic_year_id=$1`, [YEAR])).total_max), 100)

const crit = {}
for (const code of ['insp1', 'final_defense']) {
  crit[code] = []
  for (let i = 1; i <= 6; i++) {
    crit[code].push((await one(`insert into criteria (milestone_id, thesis_type, name, max_score, sort_order) values ($1,'analysis_design',$2,10,$3) returning id`, [ms[code], `Ш${i}`, i])).id)
  }
}
const devCrit = (await one(`insert into criteria (milestone_id, thesis_type, name, max_score, sort_order) values ($1,'development','Хөгжүүлэлтийн шалгуур',10,1) returning id`, [ms.insp1])).id
await q(`insert into rubric_levels (criterion_id, label, min_score, max_score) values ($1,'Маш сайн',9,10),($1,'Сайн',7,8),($1,'Дунд',5,6),($1,'Хангалтгүй',0,4)`, [crit.insp1[0]])
ok('рубрикийн 4 түвшин хадгалагдлаа')

// ------------------------------------------------------------------ topic → project
const TOPIC = (await one(`insert into topics (academic_year_id, thesis_type, title, proposed_by) values ($1,'analysis_design','Тэнхимийн дипломын явцын систем',$2) returning id`, [YEAR, T1])).id
const P = (await one(`insert into projects (topic_id, academic_year_id, status) values ($1,$2,'submitted') returning id, submitted_at`, [TOPIC, YEAR]))
eq('илгээсэн огноо автоматаар бөглөгдөнө', P.submitted_at != null, true)
await expectOk('оюутан төсөлд гишүүнээр нэмэгдэнэ', () => q(`insert into project_members (project_id, academic_year_id, student_id, is_leader) values ($1,$2,$3,true)`, [P.id, YEAR, S1]))
await expectErr('Шинжилгээ-зохиомж төрөлд 2 дахь гишүүн нэмэгдэхгүй (max 1)', () =>
  q(`insert into project_members (project_id, academic_year_id, student_id) values ($1,$2,$3)`, [P.id, YEAR, S2]), /хамгийн ихдээ 1/)
await expectErr('багшийг төслийн гишүүн болгохгүй', () =>
  q(`insert into project_members (project_id, academic_year_id, student_id) values ($1,$2,$3)`, [P.id, YEAR, T2]), /оюутан/)
const TOPIC2 = (await one(`insert into topics (academic_year_id, thesis_type, title, proposed_by) values ($1,'development','Хоёр дахь сэдэв туршилт',$2) returning id`, [YEAR, T2])).id
const P2 = (await one(`insert into projects (topic_id, academic_year_id) values ($1,$2) returning id`, [TOPIC2, YEAR])).id
await expectErr('нэг оюутан нэг улиралд 2 төсөлд орохгүй', () =>
  q(`insert into project_members (project_id, academic_year_id, student_id) values ($1,$2,$3)`, [P2, YEAR, S1]), /one_per_year|duplicate/)
await expectErr('сэдвийн жил ба төслийн жил зөрөхгүй (composite FK)', async () => {
  const Y2 = (await one(`insert into academic_years (name, semester, start_date, end_date) values ('2026-2027',1,'2026-09-01','2027-01-31') returning id`)).id
  const T = (await one(`insert into topics (academic_year_id, thesis_type, title, proposed_by) values ($1,'research','Өөр жилийн сэдэв',$2) returning id`, [YEAR, T3])).id
  await q(`insert into projects (topic_id, academic_year_id) values ($1,$2)`, [T, Y2])
}, /projects_topic_fk|foreign key/)

await expectErr('батлагдаагүй төсөлд удирдагч оноохгүй', () => q(`update projects set advisor_id=$1 where id=$2`, [T1, P.id]), /advisor_chk/)
await expectErr('тайлбаргүй татгалзах боломжгүй', () => q(`select decide_project($1,'rejected','',$2)`, [P.id, HEAD]), /comment_chk/)
await as(HEAD, 'head', () => expectOk('эрхлэгч сэдэв батална', () => q(`select decide_project($1,'approved',null,$2)`, [P.id, HEAD])))
eq('батлахад сэдэв «taken» болно', (await one(`select status from topics where id=$1`, [TOPIC])).status, 'taken')
eq('батлахад сэдвийг санал болгосон багш автоматаар удирдагч болно', Number((await one(`select advisor_id from projects where id=$1`, [P.id])).advisor_id), T1)
await expectErr('батлагдсан төсөлд дахин шийдвэр гаргахгүй', () => q(`select decide_project($1,'rejected','x',$2)`, [P.id, HEAD]), /илгээсэн/)
await expectErr('оюутныг удирдагчаар оноохгүй', () => q(`update projects set advisor_id=$1 where id=$2`, [S2, P.id]), /багш/)
await as(HEAD, 'head', () => expectOk('удирдагч оноов', () => q(`update projects set advisor_id=$1 where id=$2`, [T1, P.id])))
const audit = await one(`select count(*)::int n, max(actor_id) actor from audit_log where table_name='projects' and row_key=$1`, [String(P.id)])
eq('төслийн өөрчлөлт аудитад үнэлэгчтэйгээ бүртгэгдэнэ (NFR-12)', [audit.n >= 2, Number(audit.actor)], [true, HEAD])

// ------------------------------------------------------------------ оюутны санал болгосон сэдэв: удирдагч заавал (logic.docx 4.8)
eq('шинэ сэдэв анхдагчаар «proposed» (хэлэлцүүлэгт)', (await one(`select status from topics where id=$1`, [TOPIC2])).status, 'proposed')
const STOPIC = (await one(`insert into topics (academic_year_id, thesis_type, title, proposed_by) values ($1,'research','Оюутны өөрийн санал сэдэв',$2) returning id`, [YEAR, S2])).id
const SP = (await one(`insert into projects (topic_id, academic_year_id, status) values ($1,$2,'submitted') returning id`, [STOPIC, YEAR])).id
await expectErr('оюутны сэдвийг удирдагчгүй батлахгүй', () => q(`select decide_project($1,'approved',null,$2)`, [SP, HEAD]), /удирдагч оноох/)
await as(SEC, 'secretary', () => expectOk('нарийн бичиг удирдагч сонгож батална', () => q(`select decide_project($1,'approved',null,$2,$3)`, [SP, SEC, T2])))
eq('сонгосон багш удирдагч болно', Number((await one(`select advisor_id from projects where id=$1`, [SP])).advisor_id), T2)
await expectOk('нарийн бичиг (багш) удирдагч байж болно', () => q(`update projects set advisor_id=$1 where id=$2`, [SEC, SP]))
await q(`delete from projects where id=$1`, [SP])

// ------------------------------------------------------------------ нэг сэдэв, олон баг: түрүүлж илгээсэн нь авна
const TOPIC3 = (await one(`insert into topics (academic_year_id, thesis_type, title, proposed_by) values ($1,'research','Өрсөлдөөнт сэдэв туршилт',$2) returning id`, [YEAR, T3])).id
const PA = (await one(`insert into projects (topic_id, academic_year_id) values ($1,$2) returning id`, [TOPIC3, YEAR])).id
const PB = (await one(`insert into projects (topic_id, academic_year_id) values ($1,$2) returning id`, [TOPIC3, YEAR])).id
ok('нэг сэдэвт 2 баг draft үүсгэж болно')
await expectOk('эхний баг илгээнэ', () => q(`update projects set status='submitted' where id=$1`, [PA]))
await expectErr('2 дахь баг тэр сэдвийг илгээж чадахгүй', () => q(`update projects set status='submitted' where id=$1`, [PB]), /topic_active_uk|duplicate/)
await as(HEAD, 'head', () => q(`select decide_project($1,'rejected','Сэдэвтэй нийцэхгүй',$2)`, [PA, HEAD]))
await expectOk('татгалзсаны дараа сэдэв чөлөөлөгдөж 2 дахь баг илгээнэ', () => q(`update projects set status='submitted' where id=$1`, [PB]))
eq('татгалзсан төсөлд удирдагч оноогдохгүй', (await one(`select advisor_id from projects where id=$1`, [PA])).advisor_id, null)

// ------------------------------------------------------------------ submissions
await expectErr('21 MB файл хадгалагдахгүй', () =>
  q(`insert into submissions (project_id, milestone_id, uploaded_by, file_name, storage_key, mime_type, size_bytes) values ($1,$2,$3,'a.pdf','k1','application/pdf',22020096)`, [P.id, ms.insp1, S1]), /size_chk/)
await expectErr('.exe файл хадгалагдахгүй', () =>
  q(`insert into submissions (project_id, milestone_id, uploaded_by, file_name, storage_key, mime_type, size_bytes) values ($1,$2,$3,'a.exe','k2','application/x-msdownload',100)`, [P.id, ms.insp1, S1]), /mime_chk/)
await expectErr('гишүүн бус хүн материал оруулахгүй', () =>
  q(`insert into submissions (project_id, milestone_id, uploaded_by, file_name, storage_key, mime_type, size_bytes) values ($1,$2,$3,'a.pdf','k3','application/pdf',100)`, [P.id, ms.insp1, S2]), /гишүүн/)
await expectOk('оюутан PDF материал оруулна', () =>
  q(`insert into submissions (project_id, milestone_id, uploaded_by, file_name, storage_key, mime_type, size_bytes) values ($1,$2,$3,'insp1.pdf','k4','application/pdf',1048576)`, [P.id, ms.insp1, S1]))

// ------------------------------------------------------------------ evaluations (I үзлэг: 3 багш)
for (const t of [T2, T3]) await q(`insert into committee_members (milestone_id, user_id) values ($1,$2)`, [ms.insp1, t])
await expectErr('комисст ороогүй багш үнэлэхгүй', () =>
  q(`insert into evaluations (project_id, milestone_id, evaluator_id) values ($1,$2,$3)`, [P.id, ms.insp1, T4]), /комисст/)
await expectErr('I үзлэгт тэнцээгүй (оноогүй) төслийг II үзлэгт үнэлэхгүй', () =>
  q(`insert into evaluations (project_id, milestone_id, evaluator_id) values ($1,$2,$3)`, [P.id, ms.insp2, HEAD]), /тэнцээгүй/)
await expectErr('I үзлэгт тэнцээгүй төсөл II үзлэгт материал оруулахгүй', () =>
  q(`insert into submissions (project_id, milestone_id, uploaded_by, file_name, storage_key, mime_type, size_bytes) values ($1,$2,$3,'i2.pdf','k5','application/pdf',100)`, [P.id, ms.insp2, S1]), /тэнцээгүй/)
await expectOk('тэнхимийн эрхлэгч комисст ороогүй ч үнэлнэ', async () => {
  const e = await one(`insert into evaluations (project_id, milestone_id, evaluator_id) values ($1,$2,$3) returning id`, [P.id, ms.insp1, HEAD])
  await q(`delete from evaluations where id=$1`, [e.id])
})

async function evaluate(evaluator, milestone, scores) {
  const e = (await one(`insert into evaluations (project_id, milestone_id, evaluator_id) values ($1,$2,$3) returning id`, [P.id, ms[milestone], evaluator])).id
  for (let i = 0; i < scores.length; i++) {
    await q(`insert into evaluation_scores (evaluation_id, criterion_id, score) values ($1,$2,$3)`, [e, crit[milestone][i], scores[i]])
  }
  return e
}
const E1 = (await one(`insert into evaluations (project_id, milestone_id, evaluator_id) values ($1,$2,$3) returning id`, [P.id, ms.insp1, T1])).id
await expectErr('шалгуурын дээд онооноос (10) хэтрэхгүй', () => q(`insert into evaluation_scores (evaluation_id, criterion_id, score) values ($1,$2,11)`, [E1, crit.insp1[0]]), /хэтэрсэн/)
await expectErr('өөр төрлийн шалгуураар үнэлэхгүй', () => q(`insert into evaluation_scores (evaluation_id, criterion_id, score) values ($1,$2,5)`, [E1, devCrit]), /хамаарахгүй/)
await q(`insert into evaluation_scores (evaluation_id, criterion_id, score) values ($1,$2,10)`, [E1, crit.insp1[0]])
await expectErr('бүх шалгуурт оноо өгөөгүй бол илгээхгүй', () => q(`update evaluations set status='submitted' where id=$1`, [E1]), /5 дутуу/)
for (let i = 1; i < 6; i++) await q(`insert into evaluation_scores (evaluation_id, criterion_id, score) values ($1,$2,$3)`, [E1, crit.insp1[i], i === 5 ? 9 : 10])
await expectOk('удирдагч (T1) 59/60 илгээнэ', () => q(`update evaluations set status='submitted' where id=$1`, [E1]))
const E2 = await evaluate(T2, 'insp1', [10, 10, 10, 10, 10, 10])
await q(`update evaluations set status='submitted' where id=$1`, [E2])
const E3 = await evaluate(T3, 'insp1', [10, 10, 10, 10, 9, 9])
eq('ноорог үнэлгээ онооны тооцоонд орохгүй', Number((await one(`select points from v_milestone_scores where project_id=$1 and code='insp1'`, [P.id])).points), 9.92)
await q(`update evaluations set status='submitted' where id=$1`, [E3])
const i1 = await one(`select points, evaluator_count from v_milestone_scores where project_id=$1 and code='insp1'`, [P.id])
eq('I үзлэг: 59+60+58 / 180 × 10 = 9.83 (тэнхимийн Excel-тэй ижил)', [Number(i1.points), i1.evaluator_count], [9.83, 3])
const i1q = await one(`select spread_pct from v_milestone_scores where project_id=$1 and code='insp1'`, [P.id])
eq('зөрүү = (60−58)/60 = 3.3%', Number(i1q.spread_pct), 3.3)

await expectErr('илгээсэн үнэлгээг багш ноорог болгохгүй', () => as(T3, 'advisor', () => q(`update evaluations set status='draft' where id=$1`, [E3])), /эрхгүй/)
await q(`update milestones set is_open=false where id=$1`, [ms.insp1])
await expectErr('хаагдсан үзлэгийн оноог багш өөрчлөхгүй', () => as(T3, 'advisor', () => q(`update evaluation_scores set score=8 where evaluation_id=$1 and criterion_id=$2`, [E3, crit.insp1[0]])), /хаагдсан/)
await expectOk('хаагдсан үзлэгийг нарийн бичиг засна', () => as(SEC, 'secretary', () => q(`update evaluation_scores set score=9 where evaluation_id=$1 and criterion_id=$2`, [E3, crit.insp1[5]])))
const sa = await one(`select count(*)::int n from audit_log where table_name='evaluation_scores' and actor_id=$1`, [SEC])
eq('онооны засвар нарийн бичгийн нэрээр аудитад бүртгэгдэнэ', sa.n >= 1, true)

// ------------------------------------------------------------------ final defense (4 гишүүн, 40 оноо)
for (const t of [T2, T3, T4, HEAD]) await q(`insert into committee_members (milestone_id, user_id) values ($1,$2)`, [ms.final_defense, t])
await expectErr('урьдчилсан хамгаалалтад тэнцээгүй (оноогүй) төслийг жинхэнэ хамгаалалтад үнэлэхгүй', () =>
  q(`insert into evaluations (project_id, milestone_id, evaluator_id) values ($1,$2,$3)`, [P.id, ms.final_defense, T2]), /тэнцээгүй/)
// Доорх онооны тооцооны шалгалтад л үе шатны дарааллыг түр унтраана
await q(`alter table evaluations disable trigger evaluations_stage_gate`)
for (const [t, s] of [[T2, [9, 9, 9, 9, 9, 9]], [T3, [10, 9, 9, 9, 9, 9]], [T4, [9, 9, 9, 9, 9, 9]], [HEAD, [10, 9, 9, 9, 9, 9]]]) {
  const e = await evaluate(t, 'final_defense', s)
  await q(`update evaluations set status='submitted' where id=$1`, [e])
}
await q(`alter table evaluations enable trigger evaluations_stage_gate`)
eq('Жинхэнэ хамгаалалт: 218 / 240 × 40 = 36.33 (тэнхимийн Excel-тэй ижил)',
  Number((await one(`select points from v_milestone_scores where project_id=$1 and code='final_defense'`, [P.id])).points), 36.33)

// ------------------------------------------------------------------ review
await expectErr('удирдагч өөрийн оюутны шүүмжлэгч болохгүй', () => q(`insert into reviews (project_id, reviewer_id) values ($1,$2)`, [P.id, T1]), /Удирдагч/)
await expectErr('оюутан шүүмжлэгч болохгүй', () => q(`insert into reviews (project_id, reviewer_id) values ($1,$2)`, [P.id, S2]), /шүүмжлэгч эрхтэй/)
const R = (await one(`insert into reviews (project_id, reviewer_id, assigned_by) values ($1,$2,$3) returning id`, [P.id, REV, HEAD])).id
await expectErr('дүгнэлтгүй шүүмж илгээхгүй', () => q(`update reviews set status='submitted', score_percent=93 where id=$1`, [R]), /submit_chk/)
await expectErr('101% оноо хадгалагдахгүй', () => q(`update reviews set score_percent=101 where id=$1`, [R]), /percent_chk/)
await q(`update reviews set status='submitted', score_percent=93, conclusion='Хамгаалалтад оруулахыг зөвлөж байна' where id=$1`, [R])
eq('Шүүмж: 93% × 10 = 9.30 (тэнхимийн Excel-тэй ижил)', Number((await one(`select points from v_milestone_scores where project_id=$1 and code='review'`, [P.id])).points), 9.3)
await expectErr('илгээсэн шүүмжийг шүүмжлэгч засахгүй', () => as(REV, 'reviewer', () => q(`update reviews set score_percent=99 where id=$1`, [R])), /засах боломжгүй/)

// ------------------------------------------------------------------ totals
const tot = await one(`select total_points, max_points, missing_count from v_project_totals where project_id=$1`, [P.id])
eq('нийт = 9.83 + 36.33 + 9.30 = 55.46 / 100, дутуу 3 milestone', [Number(tot.total_points), Number(tot.max_points), tot.missing_count], [55.46, 100, 3])
// ------------------------------------------------------------------ эцсийн дүн, түгжээ (logic.docx 5.3, 5.4; R3, R4)
for (const code of ['insp2', 'insp3', 'pre_defense']) {
  crit[code] = [(await one(`insert into criteria (milestone_id, thesis_type, name, max_score, sort_order) values ($1,'analysis_design','Ш1',10,1) returning id`, [ms[code]])).id]
}
await expectErr('II үзлэгт тэнцээгүй (оноогүй) төслийг III үзлэгт үнэлэхгүй', () =>
  q(`insert into evaluations (project_id, milestone_id, evaluator_id) values ($1,$2,$3)`, [P.id, ms.insp3, T1]), /тэнцээгүй/)
await expectErr('III үзлэгт тэнцээгүй (оноогүй) төслийг урьдчилсан хамгаалалтад үнэлэхгүй', () =>
  q(`insert into evaluations (project_id, milestone_id, evaluator_id) values ($1,$2,$3)`, [P.id, ms.pre_defense, T1]), /тэнцээгүй/)
// I үзлэг 9.83/10 ≥ 60% → II; II 8/10 → III; III 9/10 → урьдчилсан хамгаалалт (доорх давталт)
for (const [code, score] of [['insp2', 8], ['insp3', 9], ['pre_defense', 5]]) {
  const e = await evaluate(T1, code, [score])
  await q(`update evaluations set status='submitted' where id=$1`, [e])
}
const grade = () => one(`select total_points, missing_count, postponed, final_points, letter, delta from v_student_grades where student_id=$1`, [S1])
let g = await grade()
eq('урьдчилсан хамгаалалт 10/20 = 50% < θ 60% → «Хойшилсон», эцсийн дүн гарахгүй', [Number(g.total_points), g.missing_count, g.postponed, g.final_points], [82.46, 0, true, null])
const preEval = (await one(`select id from evaluations where milestone_id=$1 and evaluator_id=$2`, [ms.pre_defense, T1])).id
await q(`update evaluation_scores set score=7 where evaluation_id=$1`, [preEval])
g = await grade()
eq('14/20 = 70% → G = round(86.46) = 86, үсэг B (84–87)', [g.postponed, g.final_points, g.letter], [false, 86, 'B'])
await expectErr('Δmax = 0 үед тохируулга хориотой', () => q(`insert into grade_adjustments (academic_year_id, student_id, delta, reason) values ($1,$2,2,'Идэвхтэй оролцоо')`, [YEAR, S1]), /идэвхгүй/)
await q(`update academic_years set delta_max=5 where id=$1`, [YEAR])
await expectErr('|Δ| > Δmax хориотой', () => q(`insert into grade_adjustments (academic_year_id, student_id, delta, reason) values ($1,$2,6,'Хэт их')`, [YEAR, S1]), /хэтрэхгүй/)
await q(`insert into grade_adjustments (academic_year_id, student_id, delta, reason) values ($1,$2,2,'Идэвхтэй оролцоо')`, [YEAR, S1])
g = await grade()
eq('Δ = +2 → G = round(88.46) = 88, үсэг B+', [Number(g.delta), g.final_points, g.letter], [2, 88, 'B+'])

const status = async () => (await one(`select grade_status from academic_years where id=$1`, [YEAR])).grade_status
await q(`update academic_years set grade_status='checked' where id=$1`, [YEAR])
await expectErr('R4: тулгасан үед үе шатны жин өөрчлөгдөхгүй', () => q(`update milestones set max_score=15 where id=$1`, [ms.insp2]), /жин/)
await expectErr('тулгасан үед θ өөрчлөгдөхгүй', () => q(`update academic_years set pass_pct=50 where id=$1`, [YEAR]), /θ/)
await expectOk('тулгасан үед хугацаа өөрчилж болно', () => q(`update milestones set due_date='2026-01-10' where id=$1`, [ms.insp2]))
await q(`insert into committee_members (milestone_id, user_id) values ($1,$2)`, [ms.insp2, T2])
const draftE = (await one(`insert into evaluations (project_id, milestone_id, evaluator_id) values ($1,$2,$3) returning id`, [P.id, ms.insp2, T2])).id
eq('ноорог үнэлгээ тулгалтыг цуцлахгүй', await status(), 'checked')
await q(`update evaluation_scores set score=9 where evaluation_id=(select id from evaluations where milestone_id=$1 and evaluator_id=$2)`, [ms.insp2, T1])
eq('R3: тулгасны дараа оноо өөрчлөгдвөл тулгалт автоматаар цуцлагдана', await status(), 'open')
await q(`update academic_years set grade_status='approved' where id=$1`, [YEAR])
await expectErr('батлагдсан дүнгийн оноог өөрчлөхгүй', () => q(`update evaluation_scores set score=8 where evaluation_id=$1`, [preEval]), /батлагдсан/)
await expectErr('батлагдсан үед Δ өөрчлөхгүй', () => q(`update grade_adjustments set delta=1 where student_id=$1`, [S1]), /батлагдсан/)
await expectErr('батлагдсан үед шүүмж өөрчлөхгүй', () => as(SEC, 'secretary', () => q(`update reviews set score_percent=80 where id=$1`, [R])), /батлагдсан/)
await expectErr('батлагдсан үед ноорог үнэлгээг ч устгахгүй', () => q(`delete from evaluations where id=$1`, [draftE]), /батлагдсан/)
await q(`update academic_years set grade_status='open' where id=$1`, [YEAR])
await expectOk('дахин нээсний дараа засна', () => q(`update evaluation_scores set score=8 where evaluation_id=(select id from evaluations where milestone_id=$1 and evaluator_id=$2)`, [ms.insp2, T1]))

const auditHash = await one(`select count(*)::int n from audit_log where coalesce(old_data,new_data) ? 'password_hash'`)
eq('аудитад нууц үгийн hash хадгалагдахгүй', auditHash.n, 0)

// P10: овог/нэр ↔ full_name (4.14)
const nm = async (full) => one(`insert into users (email, password_hash, full_name, role) values ($1,'x',$2,'advisor') returning last_name, first_name, full_name`, [`n${Math.random()}@t.mn`, full])
eq('«Н.Саранчимэг» → Н / Саранчимэг', await nm('Н.Саранчимэг'), { last_name: 'Н', first_name: 'Саранчимэг', full_name: 'Н.Саранчимэг' })
eq('«Батын Сараа» → Батын / Сараа', await nm('Батын Сараа'), { last_name: 'Батын', first_name: 'Сараа', full_name: 'Батын Сараа' })
eq('нэг үгтэй нэр', await nm('Сараа'), { last_name: '', first_name: 'Сараа', full_name: 'Сараа' })
const nid = (await one(`insert into users (email, password_hash, full_name, role) values ('nn@t.mn','x','Батын Сараа','advisor') returning id`)).id
eq('нэг үсэгтэй овог оруулбал цэгтэй нийлнэ', (await one(`update users set last_name='Б', first_name='Сараа' where id=$1 returning full_name`, [nid])).full_name, 'Б.Сараа')
eq('full_name солиход дахин хуваана', (await one(`update users set full_name='Д. Хулан' where id=$1 returning last_name, first_name`, [nid])), { last_name: 'Д', first_name: 'Хулан' })

console.log(out.join('\n'))
console.log(`\nНийт: ${passed} амжилттай, ${failed} амжилтгүй`)
process.exit(failed ? 1 : 0)
