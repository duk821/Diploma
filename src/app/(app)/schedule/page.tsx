'use client'

// Хуваарь, протокол (logic.docx 4.10): үзлэг бүрт төслийн цаг, өрөө (нэг өрөөнд давхцахыг DB хориглоно),
// протокол (төслийн хуудсанд), гадны гишүүний оноо (нарийн бичиг).
import Link from 'next/link'
import { useState } from 'react'
import { CalendarClock, ClipboardPen, Trash2, UserRoundPen } from 'lucide-react'
import { RoleGate, useUser } from '@/components/auth'
import { ExternalScores } from '@/components/ExternalScores'
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader, Tabs } from '@/components/ui'
import { del, get, put } from '@/lib/api'
import type { Board, BoardRow, Milestone } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { cn, TIME_ZONE } from '@/lib/utils'

interface Slot {
  project_id: number
  starts_at: string
  ends_at: string
  room: string | null
}
const ubDate = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date(iso))
const ubTime = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))

export default function SchedulePage() {
  return (
    <RoleGate roles={['head', 'secretary', 'advisor']}>
      <Schedule />
    </RoleGate>
  )
}

function Schedule() {
  const ms = useAsync(() => get<{ milestones: Milestone[] }>('/milestones'))
  const [sel, setSel] = useState<number | null>(null)
  if (ms.loading) return <LoadingState />
  if (ms.error || !ms.data) return <ErrorState error={ms.error} onRetry={ms.reload} />
  const list = ms.data.milestones.filter((m) => m.code !== 'review')
  const current = sel ?? list[0]?.id ?? null
  return (
    <>
      <PageHeader title="Хуваарь, протокол" />
      {current === null ? (
        <EmptyState title="Үзлэг тохируулаагүй байна" />
      ) : (
        <>
          <div className="mb-5">
            <Tabs value={String(current)} onChange={(v) => setSel(Number(v))} label="Үзлэг" items={list.map((m) => ({ value: String(m.id), label: m.name }))} />
          </div>
          <MilestoneSchedule key={current} milestone={list.find((m) => m.id === current)!} />
        </>
      )}
    </>
  )
}

function MilestoneSchedule({ milestone }: { milestone: Milestone }) {
  const user = useUser()
  const manager = user.role === 'head' || user.role === 'secretary'
  const board = useAsync(() => get<Board>(`/milestones/${milestone.id}/board`), [milestone.id])
  const slots = useAsync(() => get<{ schedule: Slot[] }>(`/milestones/${milestone.id}/schedule`), [milestone.id])
  const { run, busy, fields } = useAction()
  const [edit, setEdit] = useState<{ row: BoardRow; date: string; start: string; end: string; room: string } | null>(null)
  const [external, setExternal] = useState<BoardRow | null>(null)
  if (board.loading || slots.loading) return <LoadingState />
  if (board.error || !board.data) return <ErrorState error={board.error} onRetry={board.reload} />
  if (slots.error || !slots.data) return <ErrorState error={slots.error} onRetry={slots.reload} />
  const byProject = new Map(slots.data.schedule.map((s) => [s.project_id, s]))
  const rows = [...board.data.rows].sort((a, b) => (byProject.get(a.project_id)?.starts_at ?? '~').localeCompare(byProject.get(b.project_id)?.starts_at ?? '~'))
  const isFinal = milestone.code === 'final_defense'

  function open(row: BoardRow) {
    const s = byProject.get(row.project_id)
    setEdit({ row, date: s ? ubDate(s.starts_at) : (milestone.due_date ?? '').slice(0, 10), start: s ? ubTime(s.starts_at) : '09:00', end: s ? ubTime(s.ends_at) : '09:20', room: s?.room ?? milestone.room ?? '' })
  }
  async function save() {
    if (!edit) return
    const body = { project_id: edit.row.project_id, starts_at: `${edit.date}T${edit.start}:00+08:00`, ends_at: `${edit.date}T${edit.end}:00+08:00`, room: edit.room || undefined }
    const r = await run('save', () => put<{ schedule: Slot[] }>(`/milestones/${milestone.id}/schedule`, body), 'Хуваарь хадгалагдлаа.')
    if (r) {
      slots.setData(r)
      setEdit(null)
    }
  }
  async function remove(pid: number) {
    if (await run(`del${pid}`, () => del(`/milestones/${milestone.id}/schedule/${pid}`), 'Хуваарь цуцлагдлаа.')) slots.reload()
  }

  if (!rows.length) return <EmptyState title="Төсөл алга" description="Энэ үзлэгт харагдах батлагдсан төсөл алга." />
  return (
    <section className="panel">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-left text-sm [&_tbody_tr:hover]:bg-muted [&_tbody_tr:nth-child(odd)]:bg-paper">
          <thead>
            <tr>
              {['Төсөл', 'Огноо, цаг', 'Өрөө', ''].map((h, i) => <th key={i} className="border-b border-line bg-surface px-3 py-4 text-sm font-bold text-navy-950">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const s = byProject.get(r.project_id)
              const blocked = isFinal && r.postponed
              return (
                <tr key={r.project_id}>
                  <td className="max-w-[360px] border-b border-line px-3 py-3 align-middle">
                    <Link href={`/projects/${r.project_id}`} className="line-clamp-1 font-medium text-slate-900 hover:text-brand-700">{r.title}</Link>
                    <p className="line-clamp-1 text-xs text-slate-500">{r.members}</p>
                  </td>
                  <td className="border-b border-line px-3 py-3 align-middle whitespace-nowrap tabular">
                    {blocked ? <Badge tone="red" dot>Хойшилсон</Badge> : s ? `${ubDate(s.starts_at)} · ${ubTime(s.starts_at)}–${ubTime(s.ends_at)}` : <span className="text-slate-400">Товлоогүй</span>}
                  </td>
                  <td className="border-b border-line px-3 py-3 align-middle">{s?.room ?? '—'}</td>
                  <td className="border-b border-line px-3 py-3 text-right align-middle">
                    <div className="flex justify-end gap-1">
                      {manager && !blocked && <Button size="sm" variant="ghost" icon={<CalendarClock className="size-4" />} onClick={() => open(r)}>{s ? 'Засах' : 'Товлох'}</Button>}
                      {manager && s && <Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} aria-label="Хуваарь цуцлах" loading={busy === `del${r.project_id}`} onClick={() => remove(r.project_id)} />}
                      <Link href={`/projects/${r.project_id}#protocol`} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm text-slate-700 hover:bg-paper"><ClipboardPen className="size-4" aria-hidden="true" />Протокол</Link>
                      {user.role === 'secretary' && !blocked && <Button size="sm" variant="ghost" icon={<UserRoundPen className="size-4" />} onClick={() => setExternal(r)}>Гадны оноо</Button>}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <Dialog
        open={edit !== null}
        onClose={() => setEdit(null)}
        title={edit ? `${milestone.name}: ${edit.row.title}` : ''}
        description="Цаг Улаанбаатарын цагаар. Нэг өрөөнд цаг давхцвал хадгалагдахгүй."
        footer={<Button loading={busy === 'save'} disabled={!edit?.date || !edit.start || !edit.end} onClick={save}>Хадгалах</Button>}
      >
        {edit && (
          <div className={cn('grid gap-4 sm:grid-cols-2')}>
            <Field label="Огноо" required>{(id) => <Input id={id} type="date" value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} />}</Field>
            <Field label="Өрөө" error={fields.room}>{(id) => <Input id={id} value={edit.room} onChange={(e) => setEdit({ ...edit, room: e.target.value })} />}</Field>
            <Field label="Эхлэх" required>{(id) => <Input id={id} type="time" value={edit.start} onChange={(e) => setEdit({ ...edit, start: e.target.value })} />}</Field>
            <Field label="Дуусах" required error={fields.ends_at}>{(id) => <Input id={id} type="time" value={edit.end} onChange={(e) => setEdit({ ...edit, end: e.target.value })} />}</Field>
          </div>
        )}
      </Dialog>
      <Dialog open={external !== null} size="xl" onClose={() => setExternal(null)} title={external ? `Гадны гишүүний оноо · ${external.title}` : ''} description={milestone.name}>
        {external && <ExternalScores projectId={external.project_id} milestoneId={milestone.id} onSaved={board.reload} />}
      </Dialog>
    </section>
  )
}
