'use client'

// Эрхлэгч: нарийн бичгийн ажлыг хянана — идэвхтэй улирлын хийгдэх ажлын явц (нүүр самбар, /oversight).
import Link from 'next/link'
import { CheckCircle2, Circle } from 'lucide-react'
import { Card, CardHeader, ErrorState, LoadingState } from '@/components/ui'
import { get } from '@/lib/api'
import { useAsync } from '@/lib/useAsync'
import { shortName } from '@/lib/utils'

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

const GRADE = { open: 'Тулгаагүй', checked: 'Тулгасан — таны батлалт хүлээж байна', approved: 'Батлагдсан' }

export function SecretaryOversight() {
  const s = useAsync(() => get<Oversight>('/reports/secretary'))
  if (s.loading && !s.data) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const d = s.data
  const checks: { ok: boolean; label: string; detail: string; href: string }[] = [
    { ok: !!d.secretary, label: 'Нарийн бичиг томилсон', detail: d.secretary ? shortName(d.secretary) : 'Томилоогүй', href: '/settings' },
    { ok: d.milestones.length > 0 && d.milestones.every((m) => m.due_date && m.criteria > 0), label: 'Үзлэгийн огноо, шалгуур', detail: `${d.milestones.filter((m) => m.due_date && m.criteria > 0).length}/${d.milestones.length} үе шат`, href: '/settings' },
    { ok: d.milestones.length > 0 && d.milestones.every((m) => m.committee > 0), label: 'Комисс томилсон', detail: `${d.milestones.filter((m) => m.committee > 0).length}/${d.milestones.length} үе шат`, href: '/committee' },
    { ok: d.projects > 0 && d.reviews >= d.projects, label: 'Шүүмжлэгч оноосон', detail: `${d.reviews}/${d.projects} төсөл · ${d.reviews_done} шүүмж ирсэн`, href: '/projects' },
    { ok: d.grade_status !== 'open', label: 'Дүн тулгасан', detail: GRADE[d.grade_status], href: '/final-report?tab=grades' },
    { ok: d.report, label: 'Эцсийн тайлан бэлтгэсэн', detail: d.report ? 'Бэлтгэсэн' : 'Бэлтгээгүй', href: '/final-report' },
  ]
  return (
    <>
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
      </div>
    </>
  )
}
