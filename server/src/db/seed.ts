// Demo өгөгдөл: хэрэглэгчид (6 эрх, тэнхимийн зохицуулагч орно), идэвхтэй улирал, milestone-ууд.
// Бүх нэр зохиомол; тэнхимийн бодит файлын хувийн мэдээллийг ашиглахгүй.
// Ажиллуулах: SEED_DEMO_PASSWORD=... npm run seed
import { loadConfig } from '../config.js'
import { hashPassword } from '../auth/tokens.js'
import { connect, migrate } from './migrate.js'
import type { Role } from './database.js'

const password = process.env.SEED_DEMO_PASSWORD ?? ''
if (password.length < 8) {
  console.error('SEED_DEMO_PASSWORD орчны хувьсагчийг (8+ тэмдэгт) .env файлд тохируулна уу.')
  process.exit(1)
}

const config = loadConfig()
const db = await connect(config)
await migrate(db)
const hash = await hashPassword(password, config.bcryptCost)

const users: { email: string; name: string; role: Role; code?: string; position?: string }[] = [
  { email: 'secretary@example.com', name: 'Б. Энхтуяа', role: 'secretary', position: 'Дипломын нарийн бичиг' },
  { email: 'head@example.com', name: 'Н. Сарангэрэл', role: 'head', position: 'Тэнхимийн эрхлэгч' },
  { email: 'advisor1@example.com', name: 'Д. Болдбаатар', role: 'advisor', position: 'Дэд профессор' },
  { email: 'advisor2@example.com', name: 'Г. Сарантуяа', role: 'advisor', position: 'Ахлах багш' },
  { email: 'advisor3@example.com', name: 'Л. Ганзориг', role: 'advisor', position: 'Багш' },
  { email: 'reviewer@example.com', name: 'Ц. Мөнхжаргал', role: 'reviewer', position: 'МТ-ийн мэргэжилтэн' },
  { email: 'assistant@example.com', name: 'А. Наранцацрал', role: 'dept_assistant', position: 'МСМТ-ийн зохицуулагч' },
  { email: 'student1@example.com', name: 'Т. Ану', role: 'student', code: 'B21FA9001' },
  { email: 'student2@example.com', name: 'Э. Тэмүүлэн', role: 'student', code: 'B21FA9002' },
  { email: 'student3@example.com', name: 'О. Номин', role: 'student', code: 'B21FA9003' },
]

await db.tx({ userId: null, role: 'secretary' }, async (q) => {
  for (const u of users) {
    await q.query(
      `insert into users (email, password_hash, full_name, role, student_code, position)
       values ($1, $2, $3, $4, $5, $6) on conflict do nothing`,
      [u.email, hash, u.name, u.role, u.code ?? null, u.position ?? null],
    )
  }
  const year = await q.query<{ id: number }>(
    `insert into academic_years (name, semester, start_date, end_date, is_active)
     values ('2025-2026', 1, '2025-09-01', '2026-01-31', true)
     on conflict (name, semester) do update set is_active = true returning id`,
  )
  const yearId = year.rows[0].id
  // Анхны онооны бүтэц: logic.docx 5.3 (10/10/10/20/10/40)
  const milestones: [string, string, number, number, string][] = [
    ['insp1', 'I үзлэг', 1, 10, '2025-11-07'],
    ['insp2', 'II үзлэг', 2, 10, '2025-11-28'],
    ['insp3', 'III үзлэг', 3, 10, '2025-12-08'],
    ['pre_defense', 'Урьдчилсан хамгаалалт', 4, 20, '2025-12-26'],
    ['review', 'Шүүмж', 5, 10, '2026-01-02'],
    ['final_defense', 'Жинхэнэ хамгаалалт', 6, 40, '2026-01-05'],
  ]
  for (const [code, name, order, max, due] of milestones) {
    await q.query(
      `insert into milestones (academic_year_id, code, name, sort_order, max_score, due_date)
       values ($1, $2, $3, $4, $5, $6) on conflict (academic_year_id, code) do nothing`,
      [yearId, code, name, order, max, due],
    )
  }
})

console.log(`Demo өгөгдөл бэлэн: ${users.length} хэрэглэгч, 1 улирал, 6 milestone. Нууц үг: SEED_DEMO_PASSWORD.`)
await db.close()
