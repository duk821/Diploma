'use client'

// Үзлэг, хамгаалалтын хуваарь (logic.docx 4.10): комисс, дараалуулж бөглөх, мөр дээрх засвар (нэг дор хадгална),
// урьдчилсан хамгаалалтын шийдвэр, хурлын тэмдэглэл, гадны гишүүний оноо (нарийн бичиг).
import Link from 'next/link'
import { useState } from 'react'
import { CheckCircle2, ClipboardPen, UserRoundPen, XCircle } from 'lucide-react'
import { RoleGate, useUser } from '@/components/auth'
import { ExternalScores } from '@/components/ExternalScores'
import { useToast } from '@/components/toast'
import { Badge, Button, Card, CardBody, Dialog, EmptyState, ErrorState, Field, Input, LoadingState, Notice, PageHeader, Tabs, Textarea } from '@/components/ui'
import { get, post, put } from '@/lib/api'
import type { Board, BoardRow, Defense, Milestone, ProtocolNote } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { formatDateTime, TIME_ZONE } from '@/lib/utils'

interface Slot {
  project_id: number
  starts_at: string
  ends_at: string
  room: string | null
}
interface Edit {
  start: string // YYYY-MM-DDTHH:MM (Улаанбаатар), хоосон бол хуваарийг устгана
  minutes: number
  room: string
}
type Suggestion = Defense['suggestion']
interface PreRow {
  project_id: number
  suggestion: Suggestion
  decision: 'passed' | 'failed' | null
}

const ubDate = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date(iso))
const ubTime = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))
const toLocal = (iso: string) => `${ubDate(iso)}T${ubTime(iso)}`
const toIso = (local: string) => `${local}:00+08:00`
const addMin = (local: string, m: number) => new Date(new Date(toIso(local)).getTime() + m * 60000).toISOString()
const ROLE = { chair: 'дарга', member: 'гишүүн', secretary: 'нарийн бичиг' } as const
const ROLE_ORDER = { chair: 0, member: 1, secretary: 2 } as const

export default function SchedulePage() {
  return (
    <RoleGate roles={['head', 'secretary', 'advisor', 'reviewer']}>
      <Schedule />
    </RoleGate>
  )
}

function Schedule() {
  const ms = useAsync(() => get<{ milestones: Milestone[] }>('/milestones'))
  const [sel, setSel] = useState<number | null>(null)
  if (ms.loading) return <LoadingState />
  if (ms.error || !ms.data) return <ErrorState error={ms.error} onRetry={ms.reload} />
  const list = ms.data.milestones.filter((m) => m.code !== 'review').sort((a, b) => a.sort_order - b.sort_order)
  const current = sel ?? list.find((m) => m.is_open)?.id ?? list[0]?.id ?? null
  return (
    <>
      <PageHeader title="Үзлэг, хамгаалалтын хуваарь" />
      {current === null ? (
        <EmptyState title="Үзлэг тохируулаагүй байна" />
      ) : (
        <>
          <div className="mb-5">
            <Tabs value={String(current)} onChange={(v) => setSel(Number(v))} label="Үзлэг" items={list.map((m) => ({ value: String(m.id), label: m.name }))} />
          </div>
          {/* key: таб солиход засварууд цэвэрлэгдэнэ */}
          <MilestoneSchedule key={current} milestone={list.find((m) => m.id === current)!} />
        </>
      )}
    </>
  )
}

function MilestoneSchedule({ milestone }: { milestone: Milestone }) {
  const user = useUser()
  const toast = useToast()
  const manager = user.role === 'head' || user.role === 'secretary'
  const isPre = milestone.code === 'pre_defense'
  const isFinal = milestone.code === 'final_defense'
  const board = useAsync(() => get<Board & { rows: (BoardRow & { advisor_name: string | null })[] }>(`/milestones/${milestone.id}/board`), [milestone.id])
  const slots = useAsync(() => get<{ schedule: Slot[] }>(`/milestones/${milestone.id}/schedule`), [milestone.id])
  const pre = useAsync(() => (isPre && manager ? get<{ projects: PreRow[] }>('/pre-defense/suggestions') : Promise.resolve({ projects: [] as PreRow[] })), [isPre, manager])
  const { run, busy } = useAction()
  const [edits, setEdits] = useState<Record<number, Edit>>({})
  const [notifyStudents, setNotifyStudents] = useState(true)
  const [fill, setFill] = useState({ date: (milestone.due_date ?? '').slice(0, 10), time: '09:00', minutes: 20, room: milestone.room ?? '' })
  const [protocol, setProtocol] = useState<number | null>(null)
  const [external, setExternal] = useState<BoardRow | null>(null)

  if (board.loading || slots.loading) return <LoadingState />
  if (board.error || !board.data) return <ErrorState error={board.error} onRetry={board.reload} />
  if (slots.error || !slots.data) return <ErrorState error={slots.error} onRetry={slots.reload} />
  const byProject = new Map(slots.data.schedule.map((s) => [s.project_id, s]))
  const rows = [...board.data.rows].sort((a, b) => {
    const sa = byProject.get(a.project_id)?.starts_at ?? '~'
    const sb = byProject.get(b.project_id)?.starts_at ?? '~'
    return sa.localeCompare(sb) || a.title.localeCompare(b.title)
  })
  const preBy = new Map((pre.data?.projects ?? []).map((p) => [p.project_id, p]))
  const committee = [...milestone.committee].sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.full_name.localeCompare(b.full_name))

  const current = (pid: number): Edit => {
    if (edits[pid]) return edits[pid]
    const s = byProject.get(pid)
    return s
      ? { start: toLocal(s.starts_at), minutes: Math.max(5, Math.round((new Date(s.ends_at).getTime() - new Date(s.starts_at).getTime()) / 60000)), room: s.room ?? '' }
      : { start: '', minutes: 20, room: '' }
  }
  const setRow = (pid: number, patch: Partial<Edit>) => setEdits((e) => ({ ...e, [pid]: { ...current(pid), ...patch } }))
  const editable = rows.filter((r) => !(isFinal && r.postponed))

  function autoFill() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fill.date) || !/^\d{2}:\d{2}$/.test(fill.time)) return toast.error('Огноо, эхлэх цагаа оруулна уу.')
    const minutes = Math.max(5, fill.minutes || 20)
    const start = new Date(toIso(`${fill.date}T${fill.time}`)).getTime()
    const next: Record<number, Edit> = {}
    editable.forEach((r, i) => (next[r.project_id] = { start: toLocal(new Date(start + i * minutes * 60000).toISOString()), minutes, room: fill.room }))
    setEdits(next)
  }

  async function save() {
    const body = {
      notify: notifyStudents,
      slots: Object.entries(edits).map(([pid, e]) =>
        e.start ? { project_id: Number(pid), starts_at: toIso(e.start), ends_at: addMin(e.start, Math.max(5, e.minutes || 20)), room: e.room.trim() || null } : { project_id: Number(pid), starts_at: null, ends_at: null, room: null },
      ),
    }
    const r = await run('save', () => put<{ schedule: Slot[] }>(`/milestones/${milestone.id}/schedule`, body), notifyStudents ? 'Хуваарь хадгалагдаж, оюутнуудад мэдэгдлээ.' : 'Хуваарь хадгалагдлаа.')
    if (r) {
      slots.setData(r)
      setEdits({})
    }
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardBody>
          <p className="mb-2 text-xs font-bold tracking-wide text-slate-500">КОМИСС</p>
          {committee.length ? (
            <ul className="flex flex-wrap gap-2 text-sm">
              {committee.map((c) => (
                <li key={c.user_id} className="rounded-md bg-muted px-2.5 py-1">
                  {c.full_name} <span className="text-slate-500">&lt;{ROLE[c.role]}&gt;</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600">
              Комисс томилоогүй. {manager && <Link href={`/settings/milestones/${milestone.id}`} className="font-medium text-brand-700 hover:underline">Үзлэгийн тохиргоо</Link>}
            </p>
          )}
        </CardBody>
      </Card>

      {manager && editable.length > 0 && (
        <Card>
          <CardBody>
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] sm:items-end">
              <Field label="Огноо">{(id) => <Input id={id} type="date" value={fill.date} onChange={(e) => setFill({ ...fill, date: e.target.value })} />}</Field>
              <Field label="Эхлэх цаг">{(id) => <Input id={id} type="time" value={fill.time} onChange={(e) => setFill({ ...fill, time: e.target.value })} />}</Field>
              <Field label="Нэг төсөлд (мин)">{(id) => <Input id={id} type="number" min={5} value={fill.minutes} onChange={(e) => setFill({ ...fill, minutes: Number(e.target.value) })} />}</Field>
              <Field label="Өрөө">{(id) => <Input id={id} placeholder="С-205" value={fill.room} onChange={(e) => setFill({ ...fill, room: e.target.value })} />}</Field>
              <Button variant="secondary" onClick={autoFill}>Дараалуулж бөглөх</Button>
            </div>
          </CardBody>
        </Card>
      )}

      {rows.length === 0 ? (
        <EmptyState title="Батлагдсан төсөл алга" />
      ) : (
        <Card>
          <ul className="divide-y divide-line">
            {rows.map((r) => {
              const s = byProject.get(r.project_id)
              const e = current(r.project_id)
              const blocked = isFinal && r.postponed
              return (
                <li key={r.project_id} className="space-y-3 px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-slate-600">{r.members || '—'}</p>
                      <Link href={`/projects/${r.project_id}`} className="line-clamp-1 font-medium text-slate-900 hover:text-brand-700">{r.title}</Link>
                      <p className="text-xs text-slate-500">Удирдагч: {r.advisor_name ?? '—'}</p>
                    </div>
                    {blocked ? (
                      <Badge tone="red" dot>Хойшилсон</Badge>
                    ) : manager ? (
                      <div className="flex flex-wrap items-end gap-2">
                        <Field label="Эхлэх цаг">{(id) => <Input id={id} type="datetime-local" className="w-[200px]" value={e.start} onChange={(ev) => setRow(r.project_id, { start: ev.target.value })} />}</Field>
                        <Field label="Үргэлжлэх минут">{(id) => <Input id={id} type="number" min={5} className="w-24" value={e.minutes} onChange={(ev) => setRow(r.project_id, { minutes: Number(ev.target.value) })} />}</Field>
                        <Field label="Өрөө">{(id) => <Input id={id} className="w-28" maxLength={60} value={e.room} onChange={(ev) => setRow(r.project_id, { room: ev.target.value })} />}</Field>
                      </div>
                    ) : (
                      <p className="text-sm tabular whitespace-nowrap">
                        {s ? `${ubDate(s.starts_at).replaceAll('-', '.')} ${ubTime(s.starts_at)}–${ubTime(s.ends_at)}${s.room ? ` ${s.room}` : ''}` : <span className="text-slate-400">Цаг тавиагүй</span>}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {isPre && manager ? <PreDefenseDecision projectId={r.project_id} row={preBy.get(r.project_id)} onChange={pre.reload} /> : <span />}
                    <span className="flex gap-1">
                      <Button size="sm" variant="ghost" icon={<ClipboardPen className="size-4" />} aria-expanded={protocol === r.project_id} onClick={() => setProtocol(protocol === r.project_id ? null : r.project_id)}>Протокол</Button>
                      {user.role === 'secretary' && !blocked && <Button size="sm" variant="ghost" icon={<UserRoundPen className="size-4" />} onClick={() => setExternal(r)}>Гадны гишүүн</Button>}
                    </span>
                  </div>
                  {protocol === r.project_id && <ProtocolPanel projectId={r.project_id} milestoneId={milestone.id} />}
                </li>
              )
            })}
          </ul>
          {manager && (
            <div className="flex flex-wrap items-center justify-end gap-4 border-t border-line px-4 py-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={notifyStudents} onChange={(e) => setNotifyStudents(e.target.checked)} className="size-4" />
                Оюутнуудад цагийг нь мэдэгдэх
              </label>
              <Button loading={busy === 'save'} disabled={Object.keys(edits).length === 0} onClick={save}>Хуваарь хадгалах</Button>
            </div>
          )}
        </Card>
      )}
      <Dialog open={external !== null} size="xl" onClose={() => setExternal(null)} title="Гадны гишүүний оноо" description={external ? `${external.members} · ${external.title}` : ''}>
        {external && (
          <div className="space-y-4">
            <Notice tone="blue">Гадны гишүүн системд нэвтэрдэггүй тул түүний рубрикийн оноог нарийн бичиг оруулна. Оноо комиссын дундажид орно.</Notice>
            <ExternalScores projectId={external.project_id} milestoneId={milestone.id} onSaved={board.reload} />
          </div>
        )}
      </Dialog>
    </div>
  )
}

const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x)}%`)

function PreDefenseDecision({ projectId, row, onChange }: { projectId: number; row: PreRow | undefined; onChange: () => void }) {
  const { run, busy, fields } = useAction()
  const [ask, setAsk] = useState<'passed' | 'failed' | null>(null)
  const [reason, setReason] = useState('')
  const s = row?.suggestion
  const share = s && s.points !== null && s.max_score ? (s.points / s.max_score) * 100 : null
  const hint = s?.result ? `Онооны хувь ${pct(share)} (босго ${pct(s.pass_pct)}) — систем «${s.result === 'passed' ? 'тэнцэнэ' : 'тэнцэхгүй'}» гэж санал болгож байна.` : 'Урьдчилсан хамгаалалтын оноо хараахан гараагүй тул санал алга.'

  async function decide(result: 'passed' | 'failed' | null, note = '') {
    const msg = result === 'passed' ? 'Тэнцсэн гэж тэмдэглэлээ.' : result === 'failed' ? 'Тэнцээгүй: төгсөлт хойшилсон.' : 'Шийдвэрийг цуцаллаа.'
    if (await run(`pre${projectId}`, () => post(`/projects/${projectId}/pre-defense`, { result, reason: note }), msg)) {
      setAsk(null)
      setReason('')
      onChange()
    }
  }
  // «Тэнцээгүй» үргэлж, «Тэнцсэн» нь санал тэнцэхгүй байхад л шалтгаан асууна
  const pick = (r: 'passed' | 'failed') => (r === 'failed' || s?.result === 'failed' ? setAsk(r) : decide(r))

  return (
    <div className="flex flex-wrap items-center gap-2">
      {s?.result && (
        <span title={`Систем санал: урьдчилсан хамгаалалтын оноо ${pct(share)} (босго ${pct(s.pass_pct)})`}>
          <Badge tone={s.result === 'passed' ? 'green' : 'red'}>Санал: {s.result === 'passed' ? 'тэнцэнэ' : 'тэнцэхгүй'} · {pct(share)}</Badge>
        </span>
      )}
      {row?.decision ? (
        <>
          <Badge tone={row.decision === 'passed' ? 'green' : 'red'} dot>{row.decision === 'passed' ? 'Тэнцсэн' : 'Тэнцээгүй'}</Badge>
          <Button size="sm" variant="ghost" loading={busy === `pre${projectId}`} onClick={() => decide(null)}>цуцлах</Button>
        </>
      ) : (
        <>
          <Button size="sm" variant="secondary" icon={<CheckCircle2 className="size-4 text-emerald-600" />} loading={busy === `pre${projectId}`} onClick={() => pick('passed')}>Тэнцсэн</Button>
          <Button size="sm" variant="secondary" icon={<XCircle className="size-4 text-red-600" />} onClick={() => pick('failed')}>Тэнцээгүй</Button>
        </>
      )}
      <Dialog
        open={ask !== null}
        onClose={() => setAsk(null)}
        title={ask === 'failed' ? 'Урьдчилсан хамгаалалтад тэнцээгүй' : 'Системийн саналаас өөр шийдвэр'}
        description={
          ask === 'failed'
            ? 'Оюутны төгсөлт хойшилж, жинхэнэ хамгаалалтад материал илгээх, үнэлэх боломжгүй болно.'
            : 'Систем онооны хувиар «тэнцэхгүй» гэж санал болгосон. Тэнцүүлэх бол шалтгааныг бичнэ; санал, шийдвэр хоёул аудитад хадгалагдана.'
        }
        footer={<Button loading={busy === `pre${projectId}`} disabled={!reason.trim()} onClick={() => ask && decide(ask, reason.trim())}>Хадгалах</Button>}
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600">{hint}</p>
          <Field label="Шалтгаан" required error={fields.reason}>{(id) => <Textarea id={id} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
        </div>
      </Dialog>
    </div>
  )
}

function ProtocolPanel({ projectId, milestoneId }: { projectId: number; milestoneId: number }) {
  const url = `/projects/${projectId}/protocol-notes`
  const notes = useAsync(() => get<{ notes: ProtocolNote[] }>(url), [url])
  const { run, busy } = useAction()
  const [note, setNote] = useState('')
  async function add() {
    const r = await run('note', () => post<{ notes: ProtocolNote[] }>(url, { milestone_id: milestoneId, note: note.trim() }), 'Тэмдэглэгдлээ.')
    if (r) {
      notes.setData(r)
      setNote('')
    }
  }
  const list = (notes.data?.notes ?? []).filter((n) => n.milestone_id === milestoneId)
  return (
    <div className="space-y-3 rounded-lg border border-line bg-paper p-3">
      <p className="text-xs font-bold tracking-wide text-slate-500">ХУРЛЫН ТЭМДЭГЛЭЛ</p>
      {notes.error ? (
        <ErrorState error={notes.error} onRetry={notes.reload} />
      ) : list.length === 0 ? (
        <p className="text-sm text-slate-500">{notes.loading ? 'Ачаалж байна…' : 'Тэмдэглэл алга.'}</p>
      ) : (
        <ul className="space-y-2">
          {list.map((n) => (
            <li key={n.id} className="text-sm">
              <p className="whitespace-pre-line">{n.note}</p>
              <p className="text-xs text-slate-500">{n.author_name} · {formatDateTime(n.created_at)}</p>
            </li>
          ))}
        </ul>
      )}
      <Field label="Шинэ тэмдэглэл">{(id) => <Textarea id={id} maxLength={8000} placeholder="Асуулт, хариулт, комиссын зөвлөмж…" value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      <Button size="sm" loading={busy === 'note'} disabled={!note.trim()} onClick={add}>Тэмдэглэх</Button>
    </div>
  )
}
