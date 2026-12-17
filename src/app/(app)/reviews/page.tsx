'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Download, Sparkles, UserMinus } from 'lucide-react'
import { RoleGate, useUser } from '@/components/auth'
import { Badge, Button, buttonClass, Card, CardHeader, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader, Select, Table, Td, Th } from '@/components/ui'
import { del, get, post } from '@/lib/api'
import { useAction } from '@/lib/useAction'
import { RECORD_STATUS } from '@/lib/labels'
import type { ReviewListItem } from '@/lib/types'
import { useAsync } from '@/lib/useAsync'
import { formatDate, formatScore } from '@/lib/utils'

export default function ReviewsPage() {
  return (
    <RoleGate roles={['reviewer', 'advisor', 'head', 'secretary']}>
      <Reviews />
    </RoleGate>
  )
}

function Reviews() {
  const user = useUser()
  const manager = user.role === 'head' || user.role === 'secretary'
  return (
    <>
      <PageHeader
        title="Шүүмж"
        description={manager ? 'Шүүмжлэгч хуваарилах, танд оноогдсон шүүмж.' : 'Танд оноогдсон дипломын шүүмж.'}
        actions={manager && <a href="/api/reviews/export.csv" className={buttonClass('secondary')}><Download className="size-4" aria-hidden="true" />Бүх шүүмж (CSV)</a>}
      />
      {manager && <Assign />}
      {user.role !== 'secretary' && <Mine />}
    </>
  )
}

interface Suggestion {
  user_id: number
  full_name: string
  role: string
  organization: string | null
  match: number
  load: number
}
interface SugProject {
  project_id: number
  title: string
  advisor_name: string | null
  current: { id: number; reviewer_id: number; full_name: string; status: 'draft' | 'submitted'; due_date: string | null; score_percent: number | null } | null
  suggestions: Suggestion[]
}

/** #8: систем санал болгоно, хүн сонгож бөөнөөр ононо. Илгээсэн шүүмжийн шүүмжлэгчийг солихгүй. */
function Assign() {
  const s = useAsync(() => get<{ projects: SugProject[] }>('/reviews/suggestions'))
  const { run, busy } = useAction()
  const [pick, setPick] = useState<Record<number, string>>({})
  const [due, setDue] = useState('')
  useEffect(() => {
    if (s.data) setPick(Object.fromEntries(s.data.projects.filter((p) => !p.current && p.suggestions[0]).map((p) => [p.project_id, String(p.suggestions[0].user_id)])))
  }, [s.data])
  if (s.loading) return <Card className="mb-6"><LoadingState /></Card>
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const chosen = Object.entries(pick).filter(([pid, uid]) => uid && s.data!.projects.find((p) => p.project_id === Number(pid))?.current?.reviewer_id !== Number(uid))
  async function unassign(p: SugProject) {
    if (await run(`u${p.project_id}`, () => del(`/projects/${p.project_id}/review`), 'Шүүмжлэгчийг болиуллаа.')) {
      setPick((x) => ({ ...x, [p.project_id]: '' }))
      s.reload()
    }
  }
  async function assign() {
    const r = await run('assign', () => post<{ assigned: number }>('/reviews/assign', { assignments: chosen.map(([pid, uid]) => ({ project_id: Number(pid), reviewer_id: Number(uid), due_date: due || null })) }), 'Шүүмжлэгч оноогдлоо.')
    if (r) s.reload()
  }
  return (
    <Card className="mb-6">
      <CardHeader
        title="Шүүмжлэгч хуваарилах"
        description="Урьдчилсан хамгаалалтын дараа оюутан бүрт 1 шүүмжлэгч багш томилно. Эхний 3 нь сэдэв ба судалгааны чиглэлийн нийцэл, ачааллаар санал болгосон багш; бусад багшийг ч сонгож болно. Томилогдсон багшид «Шүүмж» цэс гарч, зөвхөн оноогдсон оюутны материал харагдана."
        actions={
          <>
            <Field label="Хугацаа" className="flex items-center gap-2 space-y-0">
              {(id) => <Input id={id} type="date" className="h-8 w-40" value={due} onChange={(e) => setDue(e.target.value)} />}
            </Field>
            <Button icon={<Sparkles className="size-4" />} disabled={!chosen.length} loading={busy === 'assign'} onClick={assign}>
              {chosen.length ? `${chosen.length} төсөлд оноох` : 'Оноох'}
            </Button>
          </>
        }
      />
      {!s.data.projects.length ? (
        <EmptyState title="Батлагдсан төсөл алга" />
      ) : (
        <Table>
          <thead><tr><Th>Төсөл</Th><Th>Одоогийн</Th><Th>Шүүмжлэгч</Th></tr></thead>
          <tbody>
            {s.data.projects.map((p) => {
              const locked = p.current?.status === 'submitted'
              const options = [...p.suggestions]
              if (p.current && !options.some((o) => o.user_id === p.current!.reviewer_id)) options.unshift({ user_id: p.current.reviewer_id, full_name: p.current.full_name, role: '', organization: null, match: 0, load: 0 })
              return (
                <tr key={p.project_id}>
                  <Td><p className="font-medium text-navy-900">{p.title}</p>{p.advisor_name && <p className="text-xs text-slate-500">Ментор багш: {p.advisor_name}</p>}</Td>
                  <Td className="text-sm">
                    {p.current ? (
                      <>
                        {p.current.full_name} <Badge tone={RECORD_STATUS[p.current.status].tone}>{RECORD_STATUS[p.current.status].label}</Badge>
                        {p.current.score_percent != null && <span className="ml-1 tabular text-slate-600">{formatScore(p.current.score_percent)}%</span>}
                        {/* Хадгалсан шүүмжийг эргэж харах, загвараар татах */}
                        <span className="mt-1 flex gap-3 text-xs">
                          <Link href={`/reviews/${p.current.id}`} className="text-brand-700 hover:underline">Харах</Link>
                          <a href={`/api/reviews/${p.current.id}/review.docx`} className="text-brand-700 hover:underline">Шүүмжийн хуудас (.docx)</a>
                          {!locked && (
                            <button type="button" disabled={busy === `u${p.project_id}`} onClick={() => unassign(p)} className="inline-flex items-center gap-1 text-red-700 hover:underline disabled:opacity-50">
                              <UserMinus className="size-3.5" aria-hidden="true" />Болиулах
                            </button>
                          )}
                        </span>
                      </>
                    ) : <span className="text-slate-500">Оноогоогүй</span>}
                  </Td>
                  <Td>
                    <Select
                      aria-label={`${p.title}: шүүмжлэгч`}
                      className="h-8 w-full min-w-72 max-w-md"
                      disabled={locked}
                      value={pick[p.project_id] ?? (p.current ? String(p.current.reviewer_id) : '')}
                      onChange={(e) => setPick({ ...pick, [p.project_id]: e.target.value })}
                    >
                      <option value="">— Сонгох —</option>
                      {[{ label: 'Санал болгосон', list: options.slice(0, 3) }, { label: 'Бусад багш', list: options.slice(3) }].filter((g) => g.list.length).map((g) => (
                        <optgroup key={g.label} label={g.label}>
                          {g.list.map((o) => (
                            <option key={o.user_id} value={o.user_id}>
                              {o.full_name}{o.role ? ` · нийцэл ${Math.round(o.match * 100)}% · ${o.load} шүүмж` : ''}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </Select>
                  </Td>
                </tr>
              )
            })}
          </tbody>
        </Table>
      )}
    </Card>
  )
}

function Mine() {
  const s = useAsync(() => get<{ reviews: ReviewListItem[] }>('/reviews/mine'))
  return (
    <>
      <Card>
        {s.loading ? (
          <LoadingState />
        ) : s.error ? (
          <ErrorState error={s.error} onRetry={s.reload} />
        ) : !s.data?.reviews.length ? (
          <EmptyState title="Танд оноогдсон шүүмж алга" />
        ) : (
          <Table>
            <thead><tr><Th>Сэдэв</Th><Th>Оюутан</Th><Th>Хичээлийн жил</Th><Th>Хугацаа</Th><Th>Оноо</Th><Th>Төлөв</Th><Th /></tr></thead>
            <tbody>
              {s.data.reviews.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <Td><Link href={`/reviews/${r.id}`} className="font-medium text-brand-700 hover:underline">{r.title}</Link><p className="text-xs text-slate-500">{r.thesis_type_name}</p></Td>
                  <Td className="text-sm">{r.members}</Td>
                  <Td className="text-sm">{r.year_name}{r.current === false && <span className="ml-1 text-xs text-slate-500">(архив)</span>}</Td>
                  <Td>{formatDate(r.due_date)}</Td>
                  <Td className="tabular">{r.score_percent != null ? `${formatScore(r.score_percent)}%` : '—'}</Td>
                  <Td><Badge tone={RECORD_STATUS[r.status].tone}>{RECORD_STATUS[r.status].label}</Badge></Td>
                  <Td><a href={`/api/reviews/${r.id}/review.docx`} className="text-sm text-brand-700 hover:underline">Шүүмжийн хуудас</a></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  )
}
