// PGlite JS массив параметр авдаггүй тул id-г JSON-оор дамжуулна.
// notify(): мэдэгдэл бичнэ; чухал төрлийг имэйлийн дараалалд давхар оруулна (logic.docx 5.5).
import type { Queryable } from '../db/database.js'

export type NotifyKind =
  | 'reminder' | 'decision' | 'grade' | 'schedule' | 'pre_defense' | 'review' | 'plan' | 'registration'
  | 'comment' | 'topic' | 'post'
// Сэтгэгдэл, сэдвийн санал, сувгийн пост имэйлээр очихгүй
const EMAIL_KINDS = new Set<NotifyKind>(['reminder', 'decision', 'grade', 'schedule', 'pre_defense', 'review', 'plan', 'registration'])

export async function notify(q: Queryable, userIds: (number | null | undefined)[], n: { kind: NotifyKind; title: string; body?: string; link?: string }) {
  const ids = [...new Set(userIds.filter((x): x is number => typeof x === 'number'))]
  if (!ids.length) return
  await q.query(
    `with u as (select id, email from users where id in (select jsonb_array_elements_text($1::jsonb)::bigint) and is_active),
          n as (insert into notifications (user_id, kind, title, body, link) select id, $2, $3, $4, $5 from u returning user_id)
     insert into email_outbox (to_email, subject, body, link) select email, $3, $4, $5 from u where $6`,
    [JSON.stringify(ids), n.kind, n.title, n.body ?? '', n.link ?? null, EMAIL_KINDS.has(n.kind)],
  )
}

/** Төслийн гишүүд (оюутнууд). */
export async function memberIds(q: Queryable, projectId: number): Promise<number[]> {
  const { rows } = await q.query<{ id: number }>(`select student_id as id from project_members where project_id = $1`, [projectId])
  return rows.map((r) => r.id)
}

export async function managerIds(q: Queryable): Promise<number[]> {
  const { rows } = await q.query<{ id: number }>(`select id from users where is_active and (role in ('head', 'secretary') or id = (select secretary_id from academic_years where is_active limit 1))`)
  return rows.map((r) => r.id)
}
