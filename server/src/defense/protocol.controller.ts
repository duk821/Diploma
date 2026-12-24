// Эцсийн хамгаалалтын протокол: тэнхимийн туслах хамгаалалтын үеэр хэлсэн хүн бүрийн үгийг мөр мөрөөр хөтөлж,
// дуусаад тэнхимийн загвартай .docx татна. Эрхлэгч, нарийн бичиг зөвхөн харж, татна.
// Бичих эрх: @Roles('dept_assistant') + DB trigger (trg_defense_protocol_guard) — зөвхөн final_defense.
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Put, Query, Res, StreamableFile } from '@nestjs/common'
import type { Response } from 'express'
import { z } from 'zod'
import { DATABASE } from '../di.js'
import type { Database } from '../db/database.js'
import { badRequest, notFound } from '../common/errors.js'
import { isoDate, parseId, text } from '../common/validation.js'
import { attachment } from '../common/docx.js'
import { asUser, CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js'
import { defenseProtocolDocx, loadDefenseProtocol } from './protocol.js'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const hhmm = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: 'Цаг ЦЦ:ММ хэлбэртэй байна.' })
  .nullable()
const speaker = z
  .string()
  .trim()
  .max(120, { error: '120 тэмдэгтээс ихгүй байна.' })
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional()

const headerSchema = z.object({
  held_on: isoDate.nullable(),
  started_at: hhmm,
  ended_at: hhmm,
  room: z
    .string()
    .trim()
    .max(60, { error: '60 тэмдэгтээс ихгүй байна.' })
    .transform((v) => (v === '' ? null : v))
    .nullable(),
  conclusion: z.string().trim().max(8000, { error: '8000 тэмдэгтээс ихгүй байна.' }).default(''),
  // Протоколд гарах нэр (албан тушаалтай); хоосон бол комиссын бүрэлдэхүүнээс
  chair_name: speaker,
  secretary_name: speaker,
})
const noteSchema = z.object({ project_id: z.coerce.number().int().positive(), speaker, note: text(8000) })
/** Асуулт + хариулт гэх мэт хэд хэдэн мөрийг нэг транзакцад (хагас хадгалагдахгүй). */
const notesSchema = z.object({
  project_id: z.coerce.number().int().positive(),
  entries: z.array(z.object({ speaker, note: text(8000) })).min(1).max(20),
})
const notePatch = z
  .object({ speaker, note: text(8000) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { error: 'Өөрчлөх талбар алга.' })
const projectQuery = z.object({ project_id: z.coerce.number().int().positive().optional() })

@Controller()
export class ProtocolController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get('milestones/:id/defense-protocol')
  @Roles('dept_assistant', 'head') // нарийн бичигт харагдахгүй (2026-12)
  async get(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    return asUser(this.db, user, (q) => loadDefenseProtocol(q, parseId(raw)))
  }

  /** Толгой мэдээлэл: огноо, цаг, өрөө, дүгнэлт. Хадгалсан туслах «Протокол хөтөлсөн»-д гарна. */
  @Put('milestones/:id/defense-protocol')
  @Roles('dept_assistant')
  async saveHeader(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const v = headerSchema.parse(body ?? {})
    if (v.started_at && v.ended_at && v.started_at >= v.ended_at) throw badRequest('Дуусах цаг эхлэхээс хойш байна.', { ended_at: 'Эхэлсэн цагаас хойш байна.' })
    return asUser(this.db, user, async (q) => {
      await loadDefenseProtocol(q, id) // final_defense эсэх, байгаа эсэхийг шалгана
      await q.query(
        `insert into defense_protocols (milestone_id, held_on, started_at, ended_at, room, conclusion, recorder_id, chair_name, secretary_name)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         on conflict (milestone_id) do update set held_on = excluded.held_on, started_at = excluded.started_at, ended_at = excluded.ended_at,
           room = excluded.room, conclusion = excluded.conclusion, recorder_id = excluded.recorder_id,
           chair_name = excluded.chair_name, secretary_name = excluded.secretary_name, updated_at = now()`,
        [id, v.held_on, v.started_at, v.ended_at, v.room, v.conclusion, user.id, v.chair_name ?? null, v.secretary_name ?? null],
      )
      return loadDefenseProtocol(q, id)
    })
  }

  /** Мөр нэмнэ: { speaker, note } нэг мөр, эсвэл { entries: [...] } — асуулт + хариулт зэрэг олон мөрийг нэг дор. */
  @Post('milestones/:id/defense-protocol/notes')
  @Roles('dept_assistant')
  async addNote(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const id = parseId(raw)
    const raw0 = (body ?? {}) as { entries?: unknown }
    const v = raw0.entries !== undefined ? notesSchema.parse(raw0) : (({ project_id, speaker, note }) => ({ project_id, entries: [{ speaker, note }] }))(noteSchema.parse(raw0))
    return asUser(this.db, user, async (q) => {
      const d = await loadDefenseProtocol(q, id)
      if (!d.projects.some((p) => p.project_id === v.project_id)) throw badRequest('Энэ төсөл эцсийн хамгаалалтад ороогүй байна.', { project_id: 'Төсөл буруу.' })
      let last = 0
      for (const e of v.entries) {
        const { rows } = await q.query<{ id: number }>(
          `insert into protocol_notes (project_id, milestone_id, author_id, speaker, note) values ($1, $2, $3, $4, $5) returning id`,
          [v.project_id, id, user.id, e.speaker ?? null, e.note],
        )
        last = rows[0].id
      }
      return { id: last, ...(await loadDefenseProtocol(q, id)) }
    })
  }

  @Patch('protocol-notes/:id')
  @Roles('dept_assistant')
  async editNote(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Body() body: unknown) {
    const v = notePatch.parse(body ?? {})
    return asUser(this.db, user, async (q) => {
      const { rows } = await q.query<{ milestone_id: number }>(
        `update protocol_notes n set speaker = case when $2 then $3 else n.speaker end, note = coalesce($4, n.note), updated_at = now()
           from milestones m where n.id = $1 and m.id = n.milestone_id and m.code = 'final_defense'
         returning n.milestone_id`,
        [parseId(raw), 'speaker' in v, v.speaker ?? null, v.note ?? null],
      )
      if (!rows[0]) throw notFound('Протоколын мөр олдсонгүй.')
      return loadDefenseProtocol(q, rows[0].milestone_id)
    })
  }

  @Delete('protocol-notes/:id')
  @Roles('dept_assistant')
  @HttpCode(200)
  async deleteNote(@CurrentUser() user: AuthUser, @Param('id') raw: string) {
    return asUser(this.db, user, async (q) => {
      const { rows } = await q.query<{ milestone_id: number }>(
        `delete from protocol_notes n using milestones m where n.id = $1 and m.id = n.milestone_id and m.code = 'final_defense' returning n.milestone_id`,
        [parseId(raw)],
      )
      if (!rows[0]) throw notFound('Протоколын мөр олдсонгүй.')
      return loadDefenseProtocol(q, rows[0].milestone_id)
    })
  }

  /** Тэнхимийн загвартай .docx. project_id өгвөл зөвхөн тэр төсөл. */
  @Get('milestones/:id/protocol.docx')
  @Roles('dept_assistant', 'head', 'secretary')
  async docx(@CurrentUser() user: AuthUser, @Param('id') raw: string, @Query() query: unknown, @Res({ passthrough: true }) res: Response) {
    const f = projectQuery.parse(query)
    return asUser(this.db, user, async (q) => {
      const d = await loadDefenseProtocol(q, parseId(raw))
      if (f.project_id) {
        d.projects = d.projects.filter((p) => p.project_id === f.project_id)
        if (!d.projects.length) throw notFound('Төсөл олдсонгүй.')
      }
      const day = d.header.held_on ?? 'огноогүй'
      res.setHeader('Content-Type', DOCX)
      res.setHeader('Content-Disposition', attachment(`Дипломын эцсийн хамгаалалт протокол ${day}.docx`, `defense-protocol-${d.milestone.id}.docx`))
      return new StreamableFile(await defenseProtocolDocx(d))
    })
  }
}
