'use client'

// Үзлэг, даалгавар (design.html pg-assignments; logic.docx 4.9): үзлэгүүдийн timeline, дэлгэхэд хуудаснаас гаралгүй ажиллана.
import { useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { useUser } from '@/components/auth'
import { EvaluationFormView } from '@/components/EvaluationForm'
import { ExternalScores } from '@/components/ExternalScores'
import { SubmissionsCard } from '@/components/ProjectView'
import { Badge, Dialog, EmptyState, ErrorState, Input, LoadingState, Notice, PageHeader, Tabs } from '@/components/ui'
import { get, put } from '@/lib/api'
import { RECORD_STATUS } from '@/lib/labels'
import type { AssignmentMilestone, Assignments, Board, BoardRow, EvaluationForm } from '@/lib/types'
import { useAsync } from '@/lib/useAsync'
import { cn, formatScore, TIME_ZONE } from '@/lib/utils'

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
  const [open, setOpen] = useState<number | null>(null)
  if (s.loading) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const { milestones, view, project_id } = s.data
  const student = view === 'student'
  // Оюутанд хамгийн ойрын хийх үзлэг, багшид хамгийн ойрын үзлэг автоматаар дэлгэгдэнэ
  const auto = milestones.find((m) => (daysLeft(m.due_date) ?? 0) >= 0 && !(student && done(m, true)))?.id ?? milestones.at(-1)?.id ?? null
  const current = open ?? auto

  return (
    <>
      <PageHeader title="Үзлэгүүд" />
      {milestones.length === 0 ? (
        <EmptyState title="Үзлэг тохируулаагүй байна" description="Нарийн бичиг Үзлэгийн тохиргооноос үзлэгүүдийг үүсгэнэ." />
      ) : (
        <ol>
          {milestones.map((m) => {
            const d = daysLeft(m.due_date)
            const finished = done(m, student)
            const overdue = d !== null && d < 0 && !finished && m.is_open
            const expanded = current === m.id
            const circle = overdue ? 'bg-red-600 text-white' : d !== null && d < 0 ? 'bg-emerald-600 text-white' : m.id === auto ? 'bg-brand-600 text-white ring-4 ring-brand-100' : 'bg-surface text-brand-600 ring-2 ring-brand-200'
            const dot = !m.is_open ? ['bg-slate-400', 'Хаагдсан'] : overdue ? ['bg-red-500', 'Хугацаа хэтэрсэн'] : ['bg-emerald-500', 'Нээлттэй']
            const date = m.due_date ? new Date(`${m.due_date.slice(0, 10)}T00:00:00`) : null
            return (
              <li key={m.id} className="relative flex gap-4 pb-5">
                <span className="absolute top-14 bottom-0 left-[27px] w-0.5 bg-line" aria-hidden="true" />
                <div className={cn('relative z-10 flex size-14 shrink-0 flex-col items-center justify-center rounded-full', circle)}>
                  <span className="text-lg leading-none font-bold tabular">{date ? date.getDate() : '—'}</span>
                  {date && <span className="mt-0.5 text-[9.5px] font-semibold">{date.getMonth() + 1}-р сар</span>}
                </div>
                <div className="min-w-0 flex-1">
                  <section className={cn('panel transition-shadow', expanded ? 'shadow-lift' : 'shadow-card')}>
                    <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? -1 : m.id)} className="flex w-full flex-wrap items-center gap-x-5 gap-y-3 px-5 py-4 text-left">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className={cn('size-2.5 shrink-0 rounded-full', dot[0])} title={dot[1]} aria-label={dot[1]} />
                          <p className="text-[15px] font-bold text-heading">{m.name}</p>
                          {d !== null && <DaysChip d={d} />}
                        </div>
                      </div>
                      <div className="flex w-full items-center gap-5 sm:w-auto">
                        <div className="grid flex-1 grid-cols-2 gap-4 sm:w-64 sm:flex-none">
                          {student ? (
                            <>
                              <Progress label="Илгээсэн" n={Math.min(m.submissions ?? 0, 1)} of={1} />
                              <Progress label="Үнэлсэн багш" n={m.evaluator_count ?? 0} of={Math.max(m.evaluator_count ?? 0, 1)} tone="bg-emerald-600" />
                            </>
                          ) : (
                            <>
                              <Progress label="Илгээсэн" n={m.submitted ?? 0} of={m.projects ?? 0} />
                              <Progress label="Миний үнэлсэн" n={m.my_done ?? 0} of={m.my_total ?? 0} tone="bg-emerald-600" />
                            </>
                          )}
                        </div>
                        <div className="w-14 text-right leading-tight" title={`Дээд оноо ${formatScore(m.max_score)}`}>
                          <p className="text-base font-bold text-navy-900 tabular">
                            {student && m.points != null ? formatScore(m.points) : '—'}
                            <span className="text-xs font-normal text-slate-400">/{formatScore(m.max_score)}</span>
                          </p>
                          <p className="text-[10px] text-slate-500">оноо</p>
                        </div>
                      </div>
                      <ChevronDown className={cn('size-5 text-slate-400 transition-transform', expanded && 'rotate-180')} aria-hidden="true" />
                    </button>
                    {expanded && (
                      <div className="border-t border-line px-5 pt-4 pb-5">
                        {student ? (
                          project_id ? (
                            <SubmissionsCard projectId={project_id} canUpload milestone={m.id} />
                          ) : (
                            <Notice tone="amber">Танд энэ улиралд батлагдсан төсөл алга. Сэдвийн сангаас сонгоно уу.</Notice>
                          )
                        ) : (
                          <BoardPanel milestoneId={m.id} secretary={user.role === 'secretary'} onChange={s.reload} />
                        )}
                      </div>
                    )}
                  </section>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </>
  )
}

function DaysChip({ d }: { d: number }) {
  const cls = d < 0 ? 'bg-red-50 text-red-600' : d <= 3 ? 'bg-accent-50 text-accent-600' : 'bg-muted text-slate-500'
  const title = d < 0 ? `${-d} хоног хэтэрсэн` : `${d} хоног үлдсэн`
  return <span className={cn('rounded px-1.5 py-0.5 text-[11px] font-semibold tabular', cls)} title={title}>{d < 0 ? `+${-d} хоног` : `${d} хоног`}</span>
}

function Progress({ label, n, of, tone = 'bg-brand-600' }: { label: string; n: number; of: number; tone?: string }) {
  const pct = of > 0 ? Math.min(100, (n / of) * 100) : 0
  return (
    <div>
      <div className="mb-1 flex justify-between text-[11px] text-slate-500"><span>{label}</span><span className="font-semibold text-slate-700 tabular">{n}/{of}</span></div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900/[0.06]" role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div className={cn('h-full rounded-full transition-[width] duration-700', tone)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

type Tab = 'all' | 'todo' | 'missing' | 'done' | 'mine'
const TABS: { value: Tab; label: string; test: (r: BoardRow) => boolean }[] = [
  { value: 'all', label: 'Бүгд', test: () => true },
  { value: 'todo', label: 'Үнэлэх', test: (r) => r.can_evaluate && r.my_status !== 'submitted' && r.submission !== null },
  { value: 'missing', label: 'Илгээгээгүй', test: (r) => r.submission === null },
  { value: 'done', label: 'Үнэлсэн', test: (r) => r.my_status === 'submitted' },
  { value: 'mine', label: 'Миний оюутан', test: (r) => r.as_advisor },
]

function BoardPanel({ milestoneId, secretary, onChange }: { milestoneId: number; secretary: boolean; onChange: () => void }) {
  const b = useAsync(() => get<Board>(`/milestones/${milestoneId}/board`), [milestoneId])
  const [tab, setTab] = useState<Tab>('all')
  const [q, setQ] = useState('')
  const [row, setRow] = useState<BoardRow | null>(null)
  if (b.loading) return <LoadingState />
  if (b.error || !b.data) return <ErrorState error={b.error} onRetry={b.reload} />
  const { milestone, rows } = b.data
  const needle = q.trim().toLowerCase()
  const base = rows.filter((r) => !needle || `${r.title} ${r.members}`.toLowerCase().includes(needle))
  const list = base.filter(TABS.find((t) => t.value === tab)!.test)
  const url = row ? `/projects/${row.project_id}/milestones/${milestoneId}/evaluation` : ''

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onChange={setTab} label="Төслийн шүүлтүүр" items={TABS.map((t) => ({ value: t.value, label: t.label, count: base.filter(t.test).length }))} />
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" aria-hidden="true" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Сэдэв, оюутнаар хайх" aria-label="Хайх" className="h-9 pl-9" />
        </div>
      </div>
      {list.length === 0 ? (
        <EmptyState title="Төсөл алга" description={rows.length ? 'Шүүлтүүр, хайлтаа өөрчилнө үү.' : 'Та энэ үзлэгт удирдагч эсвэл комиссын гишүүнээр ороогүй байна.'} />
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
                    <span className="font-semibold text-navy-900 tabular">{r.points == null ? '—' : formatScore(r.points)}</span>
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
              <EvaluationFormView deps={[url]} load={() => get<EvaluationForm>(url)} save={(body) => put<EvaluationForm>(url, body)} />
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
