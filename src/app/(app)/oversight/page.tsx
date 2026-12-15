'use client'

// Эрхлэгч: нарийн бичгийн ажлыг хянана — идэвхтэй улирлын хийгдэх ажлын явц ба сүүлийн үйлдлүүд.
import Link from 'next/link'
import { CheckCircle2, Circle } from 'lucide-react'
import { RoleGate } from '@/components/auth'
import { Badge, Card, CardHeader, EmptyState, ErrorState, LoadingState, PageHeader, Table, Td, Th } from '@/components/ui'
import { get } from '@/lib/api'
import { useAsync } from '@/lib/useAsync'
import { formatDate, formatDateTime, shortName } from '@/lib/utils'

interface Milestone { id: number; name: string; due_date: string | null; room: string | null; is_open: boolean; committee: number; scheduled: number; criteria: number }
interface Oversight {
  secretary: string | null
  grade_status: 'open' | 'checked' | 'approved'
  projects: number
  reviews: number
  reviews_done: number
  report: boolean
  milestones: Milestone[]
  activity: { id: number; actor: string; table_name: string; action: string; created_at: string }[]
}

const TABLE: Record<string, string> = {
  milestones: 'Үзлэгийн тохиргоо', committee_members: 'Комисс', schedule_slots: 'Хуваарь', final_reports: 'Эцсийн тайлан',
  reviews: 'Шүүмж', projects: 'Төсөл', evaluations: 'Үнэлгээ', evaluation_scores: 'Үнэлгээний оноо', users: 'Хэрэглэгч',
  registrations: 'Бүртгэл', grade_adjustments: 'Дүнгийн тохируулга', project_defense: 'Хамгаалалт', project_plans: 'Төлөвлөгөө', posts: 'Сувгийн мэдээлэл', topics: 'Сэдэв',
}
const ACTION: Record<string, string> = { INSERT: 'нэмсэн', UPDATE: 'зассан', DELETE: 'устгасан' }
const GRADE = { open: 'Тулгаагүй', checked: 'Тулгасан — таны батлалт хүлээж байна', approved: 'Батлагдсан' }

export default function OversightPage() {
  return (
    <RoleGate roles={['head']}>
      <View />
    </RoleGate>
  )
}

function View() {
  const s = useAsync(() => get<Oversight>('/reports/secretary'))
  if (s.loading && !s.data) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const d = s.data
  const checks: { ok: boolean; label: string; detail: string; href: string }[] = [
    { ok: !!d.secretary, label: 'Нарийн бичиг томилсон', detail: d.secretary ? shortName(d.secretary) : 'Томилоогүй', href: '/settings' },
    { ok: d.milestones.length > 0 && d.milestones.every((m) => m.due_date && m.criteria > 0), label: 'Үзлэгийн огноо, шалгуур', detail: `${d.milestones.filter((m) => m.due_date && m.criteria > 0).length}/${d.milestones.length} үе шат`, href: '/settings' },
    { ok: d.milestones.length > 0 && d.milestones.every((m) => m.committee > 0), label: 'Комисс томилсон', detail: `${d.milestones.filter((m) => m.committee > 0).length}/${d.milestones.length} үе шат`, href: '/committee' },
    { ok: d.projects > 0 && d.reviews >= d.projects, label: 'Шүүмжлэгч оноосон', detail: `${d.reviews}/${d.projects} төсөл · ${d.reviews_done} шүүмж ирсэн`, href: '/reviews' },
    { ok: d.grade_status !== 'open', label: 'Дүн тулгасан', detail: GRADE[d.grade_status], href: '/final-report?tab=grades' },
    { ok: d.report, label: 'Эцсийн тайлан бэлтгэсэн', detail: d.report ? 'Бэлтгэсэн' : 'Бэлтгээгүй', href: '/final-report' },
  ]
  return (
    <>
      <PageHeader title="Нарийн бичгийн ажил" description="Идэвхтэй улирлын нарийн бичгийн хийх ажлын явц ба сүүлийн үйлдлүүд." />
      <div className="space-y-6">
        <Card className="overflow-hidden">
          <CardHeader title="Хийгдэх ажил" description={`${checks.filter((c) => c.ok).length}/${checks.length} гүйцсэн`} />
          <ul className="divide-y divide-line">
            {checks.map((c) => (
              <li key={c.label}>
                <Link href={c.href} className="flex items-center gap-3 px-5 py-3 hover:bg-muted">
                  {c.ok ? <CheckCircle2 className="size-5 text-emerald-600" aria-label="Гүйцсэн" /> : <Circle className="size-5 text-amber-600" aria-label="Дутуу" />}
                  <span className="flex-1 font-medium text-navy-900">{c.label}</span>
                  <span className="text-sm text-slate-500">{c.detail}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="overflow-hidden">
          <CardHeader title="Үе шат бүрийн бэлтгэл" />
          {!d.milestones.length ? <EmptyState title="Үе шат тохируулаагүй" /> : (
            <Table>
              <thead><tr><Th>Үе шат</Th><Th>Огноо</Th><Th>Өрөө</Th><Th>Шалгуур</Th><Th>Комисс</Th><Th>Хуваарьтай төсөл</Th><Th>Төлөв</Th></tr></thead>
              <tbody>
                {d.milestones.map((m) => (
                  <tr key={m.id}>
                    <Td className="font-medium">{m.name}</Td>
                    <Td className={m.due_date ? '' : 'text-amber-700'}>{m.due_date ? formatDate(m.due_date) : 'Тогтоогоогүй'}</Td>
                    <Td>{m.room || '—'}</Td>
                    <Td className={m.criteria ? 'tabular' : 'text-amber-700'}>{m.criteria}</Td>
                    <Td className={m.committee ? 'tabular' : 'text-amber-700'}>{m.committee}</Td>
                    <Td className="tabular">{m.scheduled}/{d.projects}</Td>
                    <Td><Badge tone={m.is_open ? 'green' : 'slate'}>{m.is_open ? 'Нээлттэй' : 'Хаагдсан'}</Badge></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
        <Card className="overflow-hidden">
          <CardHeader title="Сүүлийн үйлдлүүд" description="Нарийн бичгийн системд хийсэн өөрчлөлт (сүүлийн 40)." />
          {!d.activity.length ? <EmptyState title="Үйлдэл бүртгэгдээгүй" /> : (
            <Table>
              <thead><tr><Th>Хэзээ</Th><Th>Хэн</Th><Th>Юу</Th></tr></thead>
              <tbody>
                {d.activity.map((a) => (
                  <tr key={a.id}>
                    <Td className="tabular text-sm text-slate-500">{formatDateTime(a.created_at)}</Td>
                    <Td>{shortName(a.actor)}</Td>
                    <Td>{TABLE[a.table_name] ?? a.table_name} {ACTION[a.action] ?? a.action}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
    </>
  )
}
