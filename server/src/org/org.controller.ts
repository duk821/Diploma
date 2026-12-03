// Байгууллагын нийтийн хуудас (logic.docx 4.7): нэвтрэлтгүй, нээлттэй сэдвүүд + сэдэв санал болгох.
// Токен байгууллага тус бүрт; эрхлэгч, НБ үүсгэж хаана. Санал proposed төлөвтэй, холбоо барих мэдээлэл зөвхөн багш нарт.
import { Body, Controller, Get, Headers, Inject, Ip, Param, Patch, Post } from '@nestjs/common'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import { ANONYMOUS, type Database, type Queryable } from '../db/database.js'
import { HttpError, notFound } from '../common/errors.js'
import { optionalText, parseId } from '../common/validation.js'
import { asUser, CurrentUser, Public, Roles, type AuthUser } from '../auth/auth.guard.js'
import { hashToken } from '../auth/signup.js'
import { managerIds, notify } from '../notify/notify.js'

const MANAGERS = ['head', 'secretary'] as const
const HOURLY_LIMIT = 10
const linkSchema = z.object({ name: z.string({ error: 'Байгууллагын нэрээ оруулна уу.' }).trim().min(2, { error: 'Байгууллагын нэрээ оруулна уу.' }).max(200) })
const toggleSchema = z.object({ is_active: z.boolean() })
const tokenParam = z.string().regex(/^[\w-]{16,64}$/)
const proposalSchema = z.object({
  organization: z.string({ error: 'Байгууллагаа оруулна уу.' }).trim().min(2, { error: 'Байгууллагаа оруулна уу.' }).max(200),
  contact_name: z.string({ error: 'Холбоо барих хүнээ оруулна уу.' }).trim().min(2, { error: 'Холбоо барих хүнээ оруулна уу.' }).max(120),
  email: z.string({ error: 'Имэйлээ оруулна уу.' }).trim().toLowerCase().pipe(z.email({ error: 'Имэйл хаяг буруу байна.' })),
  phone: optionalText(30),
  title: z.string({ error: 'Сэдвийн нэрийг оруулна уу.' }).trim().min(5, { error: 'Сэдвийн нэр хамгийн багадаа 5 тэмдэгт.' }).max(300),
  thesis_type: z.string({ error: 'Төрлөө сонгоно уу.' }).min(1, { error: 'Төрлөө сонгоно уу.' }),
  problem: z.string().trim().max(4000).default(''),
  expected_result: z.string().trim().max(4000).default(''),
  website: z.string().optional(), // далд талбар: робот бөглөнө
})

@Controller()
export class OrgController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get('org-links')
  @Roles(...MANAGERS)
  async list(@CurrentUser() user: AuthUser) {
    return asUser(this.db, user, (q) => this.loadLinks(q))
  }

  @Post('org-links')
  @Roles(...MANAGERS)
  async create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const v = linkSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      await q.query(`insert into org_links (name, token, created_by) values ($1, $2, $3)`, [v.name, randomBytes(18).toString('base64url'), user.id])
      return this.loadLinks(q)
    })
  }

  @Patch('org-links/:id')
  @Roles(...MANAGERS)
  async toggle(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const { is_active } = toggleSchema.parse(body)
    return asUser(this.db, user, async (q) => {
      const r = await q.query(`update org_links set is_active = $2 where id = $1 returning id`, [id, is_active])
      if (!r.rows[0]) throw notFound('Холбоос олдсонгүй.')
      return this.loadLinks(q)
    })
  }

  @Public()
  @Get('public/org/:token')
  async page(@Param('token') token: string) {
    return this.db.tx(ANONYMOUS, async (q) => {
      const link = await this.link(q, token)
      const y = await q.query<{ id: number; name: string }>(`select id, name from academic_years where is_active`)
      const year = y.rows[0] ?? null
      // Багшийн нэр, хүсэлт харуулахгүй (4.7)
      const topics = year
        ? (await q.query(
            `select t.id, t.title, t.problem, t.expected_result, tt.name as thesis_type_name
               from topics t join thesis_types tt on tt.code = t.thesis_type
              where t.academic_year_id = $1 and t.status = 'open'
                and not exists (select 1 from projects p where p.topic_id = t.id and p.status in ('submitted', 'revision_requested', 'approved'))
              order by t.title`,
            [year.id],
          )).rows
        : []
      const types = await q.query(`select code, name from thesis_types order by name`)
      return { organization: link.name, year: year?.name ?? null, topics, thesis_types: types.rows }
    })
  }

  @Public()
  @Post('public/org/:token/topics')
  async propose(@Param('token') token: string, @Body() body: unknown, @Ip() ip: string, @Headers('x-forwarded-for') fwd?: string) {
    const v = proposalSchema.parse(body)
    // shortcut: x-forwarded-for-ийн эхнийх (Vercel үүнийг өөрөө тавина); өөр proxy-гүй сервер дээр хуурч болно — тэр үед trust proxy тохируулна.
    const ipHash = hashToken(`org:${fwd?.split(',')[0].trim() || ip}`)
    return this.db.tx(ANONYMOUS, async (q) => {
      const link = await this.link(q, token)
      const n = await q.query<{ n: number }>(`select count(*)::int as n from org_submissions where ip_hash = $1 and created_at > now() - interval '1 hour'`, [ipHash])
      if (n.rows[0].n >= HOURLY_LIMIT) throw new HttpError(429, 'rate_limited', 'Хэт олон санал илгээсэн байна. Нэг цагийн дараа дахин оролдоно уу.')
      await q.query(`insert into org_submissions (ip_hash) values ($1)`, [ipHash])
      if (v.website) return { ok: true } // робот: амжилттай мэт, хадгалахгүй
      const y = await q.query<{ id: number }>(`select id from academic_years where is_active`)
      if (!y.rows[0]) throw notFound('Тэнхим одоогоор санал хүлээн авахгүй байна.')
      const t = await q.query(`select 1 from thesis_types where code = $1`, [v.thesis_type])
      if (!t.rows[0]) throw new HttpError(400, 'validation', 'Оруулсан мэдээллээ шалгана уу.', { thesis_type: 'Төрлөө сонгоно уу.' })
      const contact = { contact_name: v.contact_name, email: v.email, phone: v.phone ?? null }
      const { rows } = await q.query<{ id: number }>(
        `insert into topics (academic_year_id, thesis_type, title, problem, expected_result, organization, proposed_by, org_link_id, org_contact)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
        [y.rows[0].id, v.thesis_type, v.title, v.problem, v.expected_result, v.organization, link.created_by, link.id, JSON.stringify(contact)],
      )
      await notify(q, await managerIds(q), { kind: 'topic', title: `Байгууллагаас сэдвийн санал ирлээ: ${link.name}`, body: v.title, link: `/topics/${rows[0].id}` })
      return { ok: true }
    })
  }

  private async link(q: Queryable, raw: string) {
    const token = tokenParam.safeParse(raw)
    const { rows } = token.success
      ? await q.query<{ id: number; name: string; created_by: number }>(`select id, name, created_by from org_links where token = $1 and is_active`, [token.data])
      : { rows: [] }
    if (!rows[0]) throw notFound('Холбоос хүчингүй эсвэл хаагдсан байна.')
    return rows[0]
  }

  private async loadLinks(q: Queryable) {
    const { rows } = await q.query(
      `select l.id, l.name, l.token, l.is_active, l.created_at, u.full_name as created_by_name,
              (select count(*)::int from topics t where t.org_link_id = l.id) as proposals
         from org_links l join users u on u.id = l.created_by order by l.created_at desc`,
    )
    return { links: rows }
  }
}
