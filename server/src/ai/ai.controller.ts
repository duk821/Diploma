// POST /api/submissions/:id/ai-check — хурдан (түлхүүр үг) шалгалт шууд, {deep:true} бол Claude-оор дараалалд.
import { Body, Controller, HttpCode, Inject, Param, Post } from '@nestjs/common'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { z } from 'zod'
import { AI_DEEP, CONFIG, DATABASE, FILE_STORAGE } from '../di.js'
import type { Config } from '../config.js'
import type { Database, Queryable } from '../db/database.js'
import { badRequest, HttpError, notFound } from '../common/errors.js'
import { projectAccess } from '../common/access.js'
import { parseId } from '../common/validation.js'
import { asUser, CurrentUser, type AuthUser } from '../auth/auth.guard.js'
import type { FileStorage } from '../submissions/storage.js'
import { IMPORTED_PDF } from '../submissions/submissions.controller.js'
import {
  createAiQueue,
  extractText,
  heuristicCheck,
  mergeDeep,
  MIN_TEXT_CHARS,
  relevantSections,
  type AiCriterion,
  type AiResult,
  type DeepChecker,
} from './ai.js'

export const DEEP_QUOTA = 2
const bodySchema = z.object({ deep: z.boolean().optional() })

const CHECK_COLUMNS = `id, kind, status, overall_percent::float8 as overall_percent, verdict, result, error, model, created_at, updated_at`

export const aiQueue = createAiQueue()

@Controller('submissions')
export class AiController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(AI_DEEP) private readonly deep: DeepChecker,
  ) {}

  @Post(':id/ai-check')
  @HttpCode(200)
  async check(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const { deep } = bodySchema.parse(body ?? {})
    if (this.config.aiEngine === 'off') throw badRequest('AI шалгалт унтраалттай байна.')
    if (deep && this.config.aiEngine !== 'claude') throw badRequest('Гүнзгий (Claude) шалгалт тэнхимийн зөвшөөрлөөр асаагдаагүй байна.')

    const s = await asUser(this.db, user, async (q) => {
      const { rows } = await q.query<{ project_id: number; milestone_id: number; storage_key: string; mime_type: string; milestone: string; title: string }>(
        `select s.project_id, s.milestone_id, s.storage_key, s.mime_type, m.name as milestone, t.title
           from submissions s join milestones m on m.id = s.milestone_id
           join projects p on p.id = s.project_id join topics t on t.id = p.topic_id
          where s.id = $1`,
        [id],
      )
      if (!rows[0]) throw notFound('Материал олдсонгүй.')
      const access = await projectAccess(q, user, rows[0].project_id)
      return { ...rows[0], criteria: await loadCriteria(q, rows[0].milestone_id, access.project.thesis_type) }
    })
    if (!s.criteria.length) throw badRequest('Энэ үзлэгт шалгуур тохируулаагүй байна.')

    const data = await this.readFile(s.storage_key)
    if (!data) throw notFound('Файл Storage-д олдсонгүй.')
    const hash = createHash('sha256').update(data).digest('hex')
    let text: string
    try {
      text = await extractText(data, s.mime_type)
    } catch {
      throw badRequest('Файлаас текст уншиж чадсангүй.')
    }
    if (text.replace(/\s+/g, '').length < MIN_TEXT_CHARS) throw badRequest('Файлаас хангалттай текст гарсангүй (скан хийсэн PDF байж магадгүй).')

    await asUser(this.db, user, async (q) => {
      const cur = await q.query(`select 1 from ai_checks where submission_id = $1 and kind = 'quick' and status = 'done' and file_hash = $2`, [id, hash])
      if (!cur.rows[0]) await saveCheck(q, id, 'quick', hash, user.id, null, heuristicCheck(text, s.criteria))
    })

    if (deep) {
      const run = await asUser(this.db, user, async (q) => {
        const own = await q.query<{ status: string }>(`select status from ai_checks where submission_id = $1 and kind = 'deep' and file_hash = $2`, [id, hash])
        if (own.rows[0] && own.rows[0].status !== 'failed') return false // дууссан эсвэл явагдаж байна
        // Ижил файлыг энэ үзлэгт өмнө нь шалгасан бол (жишээ нь дахин илгээсэн хувилбар) кэшээс хуулна — квот хасахгүй
        const cached = await q.query<{ result: AiResult; model: string }>(
          `select a.result, a.model from ai_checks a join submissions s on s.id = a.submission_id
            where a.kind = 'deep' and a.status = 'done' and a.file_hash = $1 and s.milestone_id = $2 limit 1`,
          [hash, s.milestone_id],
        )
        if (cached.rows[0]) {
          await saveCheck(q, id, 'deep', hash, user.id, cached.rows[0].model, cached.rows[0].result)
          await q.query(`insert into ai_requests (user_id, submission_id, milestone_id, cached) values ($1, $2, $3, true)`, [user.id, id, s.milestone_id])
          return false
        }
        if (user.role === 'student') {
          const used = await q.query<{ n: number }>(
            `select count(*)::int as n from ai_requests where user_id = $1 and milestone_id = $2 and not cached`,
            [user.id, s.milestone_id],
          )
          if (used.rows[0].n >= DEEP_QUOTA) throw new HttpError(429, 'ai_quota', `Нэг үзлэгт гүнзгий шалгалтыг ${DEEP_QUOTA} удаа л хийнэ.`)
        }
        await q.query(`insert into ai_requests (user_id, submission_id, milestone_id) values ($1, $2, $3)`, [user.id, id, s.milestone_id])
        await q.query(
          `insert into ai_checks (submission_id, kind, status, file_hash, model, requested_by) values ($1, 'deep', 'pending', $2, $3, $4)
           on conflict (submission_id, kind) do update set status = 'pending', file_hash = excluded.file_hash, model = excluded.model,
             requested_by = excluded.requested_by, result = null, error = null, overall_percent = null, verdict = null, updated_at = now()`,
          [id, hash, this.config.aiModel, user.id],
        )
        return true
      })
      if (run) {
        const { text: sent, truncated } = relevantSections(text, s.criteria)
        aiQueue.enqueue(() => this.runDeep(user, id, hash, { title: s.title, milestone: s.milestone, criteria: s.criteria, text: sent }, truncated))
      }
    }
    return asUser(this.db, user, (q) => loadChecks(q, id))
  }

  /** Хэзээ ч throw хийхгүй: алдааг мөрөнд бичнэ. */
  private async runDeep(user: AuthUser, id: number, hash: string, input: Parameters<DeepChecker>[0], truncated: boolean) {
    try {
      const result = mergeDeep(await this.deep(input), input.criteria, truncated)
      await asUser(this.db, user, (q) => saveCheck(q, id, 'deep', hash, user.id, this.config.aiModel, result))
    } catch (e) {
      const msg = e instanceof Error ? e.message.slice(0, 500) : 'Тодорхойгүй алдаа'
      console.error(`AI deep check failed for submission ${id}:`, msg)
      await asUser(this.db, user, (q) =>
        q.query(`update ai_checks set status = 'failed', error = $2, updated_at = now() where submission_id = $1 and kind = 'deep'`, [id, msg]),
      ).catch(() => {})
    }
  }

  private async readFile(key: string): Promise<Buffer | null> {
    const m = IMPORTED_PDF.exec(key)
    if (m && !this.config.databaseUrl) return readFile(resolve(this.config.pgliteDir, 'imported-submissions', `${m[1]}.pdf`)).catch(() => null)
    return this.storage.read(key)
  }
}

async function loadCriteria(q: Queryable, milestoneId: number, thesisType: string): Promise<AiCriterion[]> {
  const { rows } = await q.query<AiCriterion>(
    `select c.id, c.name, c.max_score::float8 as max_score,
            concat_ws('; ', nullif(c.description, ''), (select string_agg(r.label || ': ' || r.description, '; ' order by r.max_score desc)
                                                      from rubric_levels r where r.criterion_id = c.id)) as rubric
       from criteria c where c.milestone_id = $1 and c.thesis_type = criteria_type($1, $2) order by c.sort_order`,
    [milestoneId, thesisType],
  )
  return rows
}

function saveCheck(q: Queryable, id: number, kind: 'quick' | 'deep', hash: string, by: number, model: string | null, r: AiResult) {
  return q.query(
    `insert into ai_checks (submission_id, kind, status, file_hash, overall_percent, verdict, result, model, requested_by)
     values ($1, $2, 'done', $3, $4, $5, $6, $7, $8)
     on conflict (submission_id, kind) do update set status = 'done', file_hash = excluded.file_hash, overall_percent = excluded.overall_percent,
       verdict = excluded.verdict, result = excluded.result, model = excluded.model, requested_by = excluded.requested_by, error = null, updated_at = now()`,
    [id, kind, hash, r.overall_percent, r.verdict, JSON.stringify(r), model, by],
  )
}

export async function loadChecks(q: Queryable, id: number) {
  const { rows } = await q.query<{ kind: string }>(`select ${CHECK_COLUMNS} from ai_checks where submission_id = $1`, [id])
  return { ai: rows.find((r) => r.kind === 'quick') ?? null, ai_deep: rows.find((r) => r.kind === 'deep') ?? null }
}
