'use client'

// Үзлэг, даалгавар (design.html pg-assignments; logic.docx 4.9): үзлэгүүдийн timeline, дэлгэхэд хуудаснаас гаралгүй ажиллана.
import { useState } from 'react'
import { FileSpreadsheet, Search, X } from 'lucide-react'
import { isSecretary, useUser } from '@/components/auth'
import { EvaluationFormView } from '@/components/EvaluationForm'
import { ExternalScores } from '@/components/ExternalScores'
import { SubmissionsCard } from '@/components/ProjectView'
import { Badge, buttonClass, Dialog, EmptyState, ErrorState, Input, LoadingState, Notice, PageHeader } from '@/components/ui'
import { get, put } from '@/lib/api'
import { RECORD_STATUS } from '@/lib/labels'
import type { AssignmentMilestone, Assignments, Board, BoardRow, EvaluationForm } from '@/lib/types'
import { useAsync } from '@/lib/useAsync'
import { cn, formatScore, scoreColor, TIME_ZONE, toTen } from '@/lib/utils'

/** УБ цагаар өнөөдрөөс хугацаа хүртэлх хоног (R1). Сөрөг = хэтэрсэн. */
function daysLeft(due: string | null) {
  if (!due) return null
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date())
  return Math.round((Date.parse(due.slice(0, 10)) - Date.parse(today)) / 86_400_000)
}
const done = (m: AssignmentMilestone, student: boolean) => (student ? (m.submissions ?? 0) > 0 : (m.my_done ?? 0) >= (m.my_total ?? 0))

export default function AssignmentsPage() {
  const user = useUser()
  const s = useAsync(() => get<Assignments>('/assignments'))
  // Олон үзлэгийг зэрэг дэлгэж харьцуулна
  const [open, setOpen] = useState<Set<number> | null>(null)
  if (s.loading && !s.data) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const { milestones, view, project_id } = s.data
  const student = view === 'student'
  // Оюутанд хамгийн ойрын хийх үзлэг, багшид хамгийн ойрын үзлэг автоматаар дэлгэгдэнэ
  const auto = milestones.find((m) => (daysLeft(m.due_date) ?? 0) >= 0 && !(student && done(m, true)))?.id ?? milestones.at(-1)?.id ?? null
  const current = open ?? new Set(auto === null ? [] : [auto])
  const toggle = (id: number) => setOpen(() => { const n = new Set(current); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const shown = milestones.filter((m) => current.has(m.id))

  return (
    <>
      <PageHeader title="Явцын үзлэг" />
      {milestones.length === 0 ? (
        <EmptyState title="Үзлэг тохируулаагүй байна" description="Нарийн бичиг Үзлэгийн тохиргооноос үзлэгүүдийг үүсгэнэ." />
      ) : (
        <>
          {/* Хөндлөн timeline: дарж үзлэгийг нэмж/хасна */}
          <ol className="relative mb-6 flex gap-3 overflow-x-auto pb-2">
            {milestones.map((m, i) => {
              const d = daysLeft(m.due_date)
              const finished = done(m, student)
              const overdue = d !== null && d < 0 && !finished && m.is_open
              const expanded = current.has(m.id)
              const circle = overdue ? 'bg-red-600 text-white' : d !== null && d < 0 ? 'bg-emerald-600 text-white' : m.id === auto ? 'bg-brand-600 text-white ring-4 ring-brand-100' : 'bg-surface text-brand-600 ring-2 ring-brand-200'
              const date = m.due_date ? new Date(`${m.due_date.slice(0, 10)}T00:00:00`) : null
              return (
                <li key={m.id} className="relative min-w-44 flex-1">
                  {i < milestones.length - 1 && <span className="absolute top-7 left-1/2 h-0.5 w-[calc(100%+0.75rem)] bg-line" aria-hidden="true" />}
                  <button type="button" aria-pressed={expanded} onClick={() => toggle(m.id)}
                    className={cn('relative flex w-full flex-col items-center gap-2 rounded-xl border-2 px-2 py-1 text-center transition', expanded ? 'border-brand-500 bg-brand-50 shadow-card' : 'border-transparent opacity-70 hover:bg-muted hover:opacity-100')}>
                    <span className={cn('relative z-10 flex size-14 shrink-0 flex-col items-center justify-center rounded-full', circle)}>
                      <span className="text-lg leading-none font-bold tabular">{date ? date.getDate() : '—'}</span>
                      {date && <span className="mt-0.5 text-[9.5px] font-semibold">{date.getMonth() + 1}-р сар</span>}
                    </span>
                    <span className={cn('text-[13.5px] leading-tight font-bold', expanded ? 'text-brand-700' : 'text-heading')}>{m.name}</span>
                    <span className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] text-slate-500">
                      {d !== null && d >= 0 && <DaysChip d={d} />}
                      {!m.is_open && <span>Хаагдсан</span>}
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
          {shown.length === 0 && <EmptyState title="Үзлэг сонгоогүй байна" description="Дээрх timeline-аас нэг эсвэл хэд хэдэн үзлэг сонгоно уу." />}
          <div className="space-y-5">
            {shown.map((m) => (
              <section key={m.id} className="panel shadow-lift">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-line px-5 py-4">
                  <p className="min-w-0 flex-1 text-[15px] font-bold text-heading">{m.name}</p>
                  {!student && <a href={`/api/gradebook/progress.xlsx?milestone_id=${m.id}`} className={buttonClass('success', 'sm')}><FileSpreadsheet className="size-4" aria-hidden />Дүн (.xlsx)</a>}
                  <div className="w-14 text-right leading-tight" title={student ? '10 онооноос' : `Дээд оноо ${formatScore(m.max_score)}`}>
                    <p className={cn('text-base font-bold text-navy-900 tabular', student && scoreColor(m.points, m.max_score))}>
                      {student ? formatScore(toTen(m.points, m.max_score)) : '—'}
                      <span className="text-xs font-normal text-slate-400">/{student ? 10 : formatScore(m.max_score)}</span>
                    </p>
                    <p className="text-[10px] text-slate-500">оноо</p>
                  </div>
                  <button type="button" onClick={() => toggle(m.id)} aria-label={`${m.name} хаах`} className="rounded-md p-1 text-slate-400 hover:bg-muted"><X className="size-4" /></button>
                </div>
                <div className="px-5 pt-4 pb-5">
                  {student ? (
                    m.locked ? (
                      <Notice tone="amber">Өмнөх үзлэгт тэнцээгүй тул энэ үзлэгт орох боломжгүй.</Notice>
                    ) : project_id ? (
                      <SubmissionsCard projectId={project_id} canUpload milestone={m.id} />
                    ) : (
                      <Notice tone="amber">Танд энэ улиралд батлагдсан төсөл алга. Сэдвийн сангаас сонгоно уу.</Notice>
                    )
                  ) : (
                    <BoardPanel milestoneId={m.id} secretary={isSecretary(user)} onChange={s.reload} />
                  )}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </>
  )
}

function DaysChip({ d }: { d: number }) {
  const cls = d < 0 ? 'bg-red-50 text-red-600' : d <= 3 ? 'bg-accent-50 text-accent-600' : 'bg-muted text-slate-500'
  const title = d < 0 ? `${-d} хоног хэтэрсэн` : `${d} хоног үлдсэн`
  return <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-semibold tabular', cls)} title={title}>{d < 0 ? `+${-d} хоног` : `${d} хоног`}</span>
}

function BoardPanel({ milestoneId, secretary, onChange }: { milestoneId: number; secretary: boolean; onChange: () => void }) {
  const b = useAsync(() => get<Board>(`/milestones/${milestoneId}/board`), [milestoneId])
  const [q, setQ] = useState('')
  const [row, setRow] = useState<BoardRow | null>(null)
  if (b.loading && !b.data) return <LoadingState />
  if (b.error || !b.data) return <ErrorState error={b.error} onRetry={b.reload} />
  const { milestone, rows } = b.data
  const needle = q.trim().toLowerCase()
  const base = rows.filter((r) => !needle || `${r.title} ${r.members}`.toLowerCase().includes(needle))
  const list = base

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" aria-hidden="true" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Сэдэв, оюутнаар хайх" aria-label="Хайх" className="h-9 pl-9" />
        </div>
      </div>
      {list.length === 0 ? (
        <EmptyState title="Төсөл алга" description={rows.length ? 'Хайлтаа өөрчилнө үү.' : 'Энэ үзлэгт материал илгээсэн төсөл алга.'} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm [&_tbody_tr:hover]:bg-muted [&_tbody_tr:nth-child(odd)]:bg-paper">
            <thead>
              <tr>
                {['Төсөл', 'Илгээмж', 'AI нийцэл', 'Миний үнэлгээ', 'Оноо'].map((h, i) => (
                  <th key={h} className={cn('border-b border-line bg-surface px-3 py-4 text-sm font-bold text-navy-950', (i === 2 || i === 3) && 'text-center', i === 4 && 'text-right')}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.project_id} className="group cursor-pointer transition-colors hover:bg-brand-50" onClick={() => setRow(r)}>
                  <td className="max-w-[360px] border-b border-line px-3 py-4 align-middle">
                    <button type="button" className="block text-left">
                      <p className="line-clamp-1 font-medium text-slate-900 group-hover:text-brand-600">{r.title}</p>
                      <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                        {r.members}
                        {r.as_advisor && <span className="ml-1.5 text-brand-600">· миний оюутан</span>}
                        {r.postponed && <span className="ml-1.5 text-red-600">· хойшилсон</span>}
                        {r.locked && <span className="ml-1.5 text-red-600">· өмнөх үзлэгт тэнцээгүй</span>}
                      </p>
                    </button>
                  </td>
                  <td className="border-b border-line px-3 py-4 align-middle">
                    {r.submission ? <Badge tone={r.submission.late ? 'amber' : 'green'}>v{r.submission.version}{r.submission.late && ' · хоцорсон'}</Badge> : <Badge>Илгээгээгүй</Badge>}
                  </td>
                  <td className="border-b border-line px-3 py-4 text-center align-middle"><span className="text-slate-300" title="AI шалгалт P11-д">—</span></td>
                  <td className="border-b border-line px-3 py-4 text-center align-middle">
                    {r.can_evaluate ? <Badge tone={RECORD_STATUS[r.my_status].tone}>{RECORD_STATUS[r.my_status].label}</Badge> : <span className="text-slate-300">—</span>}
                  </td>
                  <td className="border-b border-line px-3 py-4 text-right align-middle">
                    <span className={cn('font-semibold text-navy-900 tabular', scoreColor(r.points, milestone.max_score))}>{r.points == null ? '—' : formatScore(r.points)}</span>
                    <span className="text-xs text-slate-400">/{formatScore(milestone.max_score)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog
        open={row !== null}
        size="xl"
        onClose={() => {
          setRow(null)
          b.reload()
          onChange()
        }}
        title={row?.title ?? ''}
        description={row ? `${milestone.name} · ${row.members}` : undefined}
      >
        {row && (
          <div className="space-y-6">
            <SubmissionsCard projectId={row.project_id} canUpload={false} milestone={milestoneId} />
            {row.can_evaluate ? (
              // Материалаа харж, рубрикийн дагуу оноо өгөөд санал, зөвлөмжтэй илгээнэ
              <EvaluationFormView
                embedded
                deps={[row.project_id, milestoneId]}
                load={() => get<EvaluationForm>(`/projects/${row.project_id}/milestones/${milestoneId}/evaluation`)}
                save={(body) => put<EvaluationForm>(`/projects/${row.project_id}/milestones/${milestoneId}/evaluation`, body)}
              />
            ) : row.locked ? (
              <Notice tone="amber">Өмнөх үзлэгт тэнцээгүй тул энэ үзлэгт үнэлэхгүй.</Notice>
            ) : (
              <Notice tone="blue">Та энэ төслийг энэ үзлэгт үнэлэх эрхгүй; зөвхөн харна.</Notice>
            )}
            {secretary && (
              <section>
                <h3 className="mb-3 font-bold text-heading">Гадны гишүүний оноо</h3>
                <ExternalScores projectId={row.project_id} milestoneId={milestoneId} />
              </section>
            )}
          </div>
        )}
      </Dialog>
    </>
  )
}
