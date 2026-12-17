'use client'

// Үнэлгээний тэмдэглэл (#3): үзлэг бүрийн төсөл × үнэлэгчийн явц (#6), сануулга, буцаалт (#7),
// протокол .docx (#4, зөвхөн жинхэнэ хамгаалалт), тэнхимийн Excel тайлан (#5).
import { useState } from 'react'
import { BellRing, FileSpreadsheet, FileText, Undo2 } from 'lucide-react'
import { isSecretary, RoleGate, useUser } from '@/components/auth'
import { useToast } from '@/components/toast'
import { Badge, Button, buttonClass, Card, ConfirmDialog, Dialog, EmptyState, ErrorState, Field, LoadingState, PageHeader, ProgressBar, Table, Tabs, Td, Textarea, Th } from '@/components/ui'
import { get, post } from '@/lib/api'
import { RECORD_STATUS } from '@/lib/labels'
import type { Milestone } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { formatScore, TIME_ZONE } from '@/lib/utils'

type EvaluatorRole = 'advisor' | 'committee' | 'head'
interface StatusEvaluator {
  user_id: number
  full_name: string
  role: EvaluatorRole
  status: 'none' | 'draft' | 'submitted'
  evaluation_id: number | null
  total: number | null
  max_total: number | null
}
interface StatusProject {
  project_id: number
  title: string
  members: { full_name: string; student_code: string }[]
  slot: { starts_at: string; ends_at: string; room: string | null } | null
  points: number | null
  submitted: number
  postponed: boolean
  complete: boolean
  evaluators: StatusEvaluator[]
}
interface Status {
  milestone: { id: number; name: string; max_score: number }
  projects: StatusProject[]
  summary: { projects: number; complete: number; missing: number }
}

const ROLE: Record<EvaluatorRole, string> = { advisor: 'ментор багш', committee: 'комисс', head: 'эрхлэгч' }
const ubTime = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso))

export default function NotebookPage() {
  return (
    <RoleGate roles={['head', 'secretary']}>
      <Notebook />
    </RoleGate>
  )
}

function Notebook() {
  const ms = useAsync(() => get<{ milestones: Milestone[] }>('/milestones'))
  const [sel, setSel] = useState<number | null>(null)
  if (ms.loading) return <LoadingState />
  if (ms.error || !ms.data) return <ErrorState error={ms.error} onRetry={ms.reload} />
  const list = ms.data.milestones.filter((m) => m.code !== 'review')
  const current = sel ?? list[0]?.id ?? null
  // Протокол зөвхөн жинхэнэ хамгаалалтад (тэнхимийн зохицуулагч /protocol хуудсанд хөтөлнө)
  const final = list.find((m) => m.id === current)?.code === 'final_defense'
  return (
    <>
      <PageHeader
        title="Үнэлгээний тэмдэглэл"
        actions={
          current !== null && (
            <>
              {final && (
                <a href={`/api/milestones/${current}/protocol.docx`} className={buttonClass('secondary')}>
                  <FileText className="size-4" aria-hidden />
                  Протокол (.docx)
                </a>
              )}
              <a href={`/api/milestones/${current}/report.xlsx`} className={buttonClass('secondary')}>
                <FileSpreadsheet className="size-4" aria-hidden />
                Тайлан (.xlsx)
              </a>
            </>
          )
        }
      />
      {current === null ? (
        <EmptyState title="Үзлэг тохируулаагүй байна" />
      ) : (
        <>
          <div className="mb-5">
            <Tabs value={String(current)} onChange={(v) => setSel(Number(v))} label="Үзлэг" items={list.map((m) => ({ value: String(m.id), label: m.name }))} />
          </div>
          <MilestoneNotebook key={current} id={current} final={final} />
        </>
      )}
    </>
  )
}

function MilestoneNotebook({ id, final }: { id: number; final: boolean }) {
  const user = useUser()
  const s = useAsync(() => get<Status>(`/milestones/${id}/evaluation-status`), [id])
  const act = useAction()
  const toast = useToast()
  const [remind, setRemind] = useState(false)
  const [ret, setRet] = useState<{ ev: StatusEvaluator; title: string } | null>(null)
  const [reason, setReason] = useState('')
  if (s.loading) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const { milestone, projects, summary } = s.data

  async function sendRemind() {
    const r = await act.run('remind', () => post<{ reminded: number; evaluations: number }>(`/milestones/${id}/remind`))
    setRemind(false)
    if (r) toast.success(r.reminded ? `${r.reminded} үнэлэгчид сануулга илгээлээ (${r.evaluations} үнэлгээ).` : 'Дутуу үнэлгээ алга.')
  }
  async function sendReturn() {
    if (!ret?.ev.evaluation_id) return
    const r = await act.run('return', () => post(`/evaluations/${ret.ev.evaluation_id}/return`, { reason }), 'Үнэлгээг буцаалаа. Үнэлэгчид мэдэгдэл очлоо.')
    if (r) {
      setRet(null)
      s.reload()
    }
  }

  return (
    <>
      <Card className="mb-6 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-heading">Үнэлгээний явц</p>
            <p className="mt-1 text-sm text-slate-500">
              {summary.complete}/{summary.projects} төсөл бүрэн · {summary.missing} үнэлгээ дутуу
            </p>
            <ProgressBar className="mt-3 max-w-[360px]" value={summary.complete} max={summary.projects} tone={summary.complete === summary.projects ? 'green' : 'navy'} />
          </div>
          <Button variant="secondary" icon={<BellRing className="size-4" />} disabled={!summary.missing} onClick={() => setRemind(true)}>
            Сануулга илгээх
          </Button>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {!projects.length ? (
          <EmptyState title="Батлагдсан төсөл алга" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th className="w-28">Цаг</Th>
                <Th>Оюутан, сэдэв</Th>
                <Th>Үнэлэгчид</Th>
                <Th className="text-right whitespace-nowrap">Оноо /{formatScore(milestone.max_score)}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.project_id}>
                  <Td className="text-sm whitespace-nowrap text-slate-600">
                    {p.slot ? (
                      <>
                        {ubTime(p.slot.starts_at)}
                        {p.slot.room && <p className="text-xs text-slate-500">{p.slot.room}</p>}
                      </>
                    ) : (
                      '—'
                    )}
                  </Td>
                  <Td>
                    <p className="font-semibold text-navy-900">{p.members.map((m) => m.full_name).join(', ')}</p>
                    <p className="text-xs text-slate-500">{p.title}</p>
                    {p.postponed && <Badge tone="red" className="mt-1">Хойшилсон</Badge>}
                  </Td>
                  <Td>
                    <ul className="space-y-1">
                      {p.evaluators.map((e) => (
                        <li key={e.user_id} className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="text-navy-900">{e.full_name}</span>
                          <span className="text-xs text-slate-500">{ROLE[e.role]}</span>
                          <Badge tone={RECORD_STATUS[e.status].tone}>{RECORD_STATUS[e.status].label}</Badge>
                          {e.status === 'submitted' && e.total != null && e.max_total ? <span className="text-xs text-slate-600 tabular">{formatScore(e.total)}/{formatScore(e.max_total)}</span> : null}
                          {isSecretary(user) && e.status === 'submitted' && (
                            <button
                              type="button"
                              className="rounded p-0.5 text-slate-400 hover:bg-muted hover:text-red-700"
                              title="Буцаах"
                              aria-label={`${e.full_name}-ийн үнэлгээг буцаах`}
                              onClick={() => {
                                setRet({ ev: e, title: p.title })
                                setReason('')
                              }}
                            >
                              <Undo2 className="size-3.5" aria-hidden />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </Td>
                  <Td className="text-right whitespace-nowrap">
                    <p className="text-base font-semibold text-navy-900 tabular">{p.points != null ? formatScore(p.points) : '—'}</p>
                    <p className={p.complete ? 'text-xs text-emerald-700' : 'text-xs text-slate-500'}>
                      {p.submitted} багш
                    </p>
                  </Td>
                  <Td className="text-right">
                    {final && !p.postponed && (
                      <a href={`/api/milestones/${id}/protocol.docx?project_id=${p.project_id}`} className={buttonClass('ghost', 'sm')} title="Энэ төслийн протокол">
                        <FileText className="size-3.5" aria-hidden />
                        Протокол
                      </a>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <ConfirmDialog
        open={remind}
        title="Сануулга илгээх"
        description={`Илгээгээгүй ${summary.missing} үнэлгээтэй үнэлэгч бүрт мэдэгдэл ба имэйл очно.`}
        confirmLabel="Илгээх"
        loading={act.busy === 'remind'}
        onConfirm={sendRemind}
        onClose={() => setRemind(false)}
      />
      <Dialog
        open={!!ret}
        onClose={() => setRet(null)}
        title="Үнэлгээг буцаах"
        description={ret ? `${ret.ev.full_name} · ${ret.title}` : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRet(null)}>
              Болих
            </Button>
            <Button variant="danger" loading={act.busy === 'return'} onClick={sendReturn}>
              Буцаах
            </Button>
          </>
        }
      >
        <Field label="Шалтгаан" hint="Үнэлэгч мэдэгдэл болон үнэлгээний хуудсан дээрээ харна." error={act.fields.reason}>
          {(fid) => <Textarea id={fid} rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Жишээ: 2-р шалгуурын оноог шалгана уу" />}
        </Field>
      </Dialog>
    </>
  )
}
