'use client'

// Хамгаалалтын бэлэн байдал (#11) ба урьдчилсан хамгаалалтын санал (#9): нарийн бичиг, эрхлэгч.
import Link from 'next/link'
import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { RoleGate } from '@/components/auth'
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader, StatCard, Table, Tabs, Td, Th } from '@/components/ui'
import { get } from '@/lib/api'
import { useAsync } from '@/lib/useAsync'
import { cn, formatDateTime, formatScore } from '@/lib/utils'

interface Item {
  key: string
  label: string
  ok: boolean
}
interface Row {
  project_id: number
  title: string
  members: string
  advisor_name: string | null
  final_slot: string | null
  postponed: boolean
  suggestion: { points: number | null; max_score: number | null; pass_pct: number | null; result: 'passed' | 'failed' | null }
  decision: 'passed' | 'failed' | null
  readiness: { ready: boolean; items: Item[] }
}
interface Board {
  projects: Row[]
  summary: { total: number; ready: number; postponed: number }
}
type Filter = 'all' | 'ready' | 'missing'
const RESULT = { passed: { label: 'Тэнцсэн', tone: 'green' }, failed: { label: 'Тэнцээгүй', tone: 'red' } } as const

export default function ReadinessPage() {
  return (
    <RoleGate roles={['head', 'secretary']}>
      <Readiness />
    </RoleGate>
  )
}

function Readiness() {
  const s = useAsync(() => get<Board>('/secretary/readiness'))
  const [filter, setFilter] = useState<Filter>('all')
  if (s.loading) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const { projects, summary } = s.data
  const rows = projects.filter((p) => filter === 'all' || (filter === 'ready' ? p.readiness.ready : !p.readiness.ready && !p.postponed))
  const keys = projects[0]?.readiness.items ?? []
  return (
    <>
      <PageHeader title="Хамгаалалтын бэлэн байдал" description="Урьдчилсан хамгаалалтын санал, шийдвэр болон жинхэнэ хамгаалалтад орох шаардлагууд." />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Батлагдсан төсөл" value={summary.total} />
        <StatCard label="Бэлэн" value={summary.ready} tone="green" />
        <StatCard label="Хойшилсон" value={summary.postponed} tone={summary.postponed ? 'red' : 'slate'} />
      </div>
      <div className="mb-4">
        <Tabs
          value={filter}
          onChange={setFilter}
          label="Шүүлтүүр"
          items={[
            { value: 'all', label: 'Бүгд', count: projects.length },
            { value: 'ready', label: 'Бэлэн', count: summary.ready },
            { value: 'missing', label: 'Дутуу', count: projects.filter((p) => !p.readiness.ready && !p.postponed).length },
          ]}
        />
      </div>
      <Card className="overflow-hidden">
        {!rows.length ? (
          <EmptyState title="Төсөл алга" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Төсөл</Th>
                <Th className="whitespace-nowrap">Урьдчилсан хамгаалалт</Th>
                {keys.map((k) => (
                  <Th key={k.key} className="text-center text-xs font-semibold">
                    {k.label}
                  </Th>
                ))}
                <Th className="whitespace-nowrap">Хамгаалалт</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const sg = p.suggestion
                const differs = p.decision && sg.result && p.decision !== sg.result
                return (
                  <tr key={p.project_id}>
                    <Td>
                      <Link href={`/projects/${p.project_id}`} className="font-semibold text-brand-700 hover:underline">
                        {p.members || p.title}
                      </Link>
                      <p className="text-xs text-slate-500">{p.title}</p>
                      {p.advisor_name && <p className="text-xs text-slate-500">Удирдагч: {p.advisor_name}</p>}
                    </Td>
                    <Td className="whitespace-nowrap">
                      <p className="text-sm tabular">
                        {sg.points != null ? `${formatScore(sg.points)}/${formatScore(sg.max_score)}` : 'Оноогүй'}
                        {sg.pass_pct != null && <span className="text-xs text-slate-500"> · босго {formatScore(sg.pass_pct)}%</span>}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {sg.result && <Badge tone="blue">Санал: {RESULT[sg.result].label}</Badge>}
                        {p.decision ? <Badge tone={RESULT[p.decision].tone}>Шийдвэр: {RESULT[p.decision].label}</Badge> : <Badge>Шийдээгүй</Badge>}
                        {differs && <Badge tone="amber">Саналаас өөр</Badge>}
                      </div>
                    </Td>
                    {p.readiness.items.map((i) => (
                      <Td key={i.key} className="text-center">
                        <span
                          className={cn('inline-flex size-6 items-center justify-center rounded-full', i.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700')}
                          title={`${i.label}: ${i.ok ? 'тийм' : 'үгүй'}`}
                        >
                          {i.ok ? <Check className="size-3.5" aria-label="Тийм" /> : <X className="size-3.5" aria-label="Үгүй" />}
                        </span>
                      </Td>
                    ))}
                    <Td className="whitespace-nowrap">
                      {p.postponed ? (
                        <Badge tone="red">Хойшилсон</Badge>
                      ) : (
                        <>
                          <Badge tone={p.readiness.ready ? 'green' : 'amber'}>{p.readiness.ready ? 'Бэлэн' : 'Дутуу'}</Badge>
                          <p className="mt-1 text-xs text-slate-500">{p.final_slot ? formatDateTime(p.final_slot) : 'Цаг товлоогүй'}</p>
                        </>
                      )}
                    </Td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  )
}
