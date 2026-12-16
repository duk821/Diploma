'use client'

// Дипломын төслүүд: зөвхөн батлагдсан. Хүсэлтийг «Сэдвийн сан» дээр шийдвэрлэнэ.
import Link from 'next/link'
import { useState } from 'react'
import { Search } from 'lucide-react'
import { RoleGate, useUser } from '@/components/auth'
import { Badge, EmptyState, ErrorState, Input, LoadingState, PageHeader, Tabs } from '@/components/ui'
import { get } from '@/lib/api'
import { PROJECT_STATUS } from '@/lib/labels'
import type { Project, ProjectStatus } from '@/lib/types'
import { useAsync } from '@/lib/useAsync'
import { formatScore, shortName } from '@/lib/utils'

export default function ProjectsPage() {
  return (
    <RoleGate roles={['head', 'secretary', 'advisor', 'reviewer']}>
      <Projects />
    </RoleGate>
  )
}

function Projects() {
  const user = useUser()
  const s = useAsync(() => get<{ projects: Project[] }>('/projects?status=approved'))
  const [q, setQ] = useState('')
  // Ментор багш эхлээд өөрийн оюутнуудаа харна; «Бүх оюутан» руу шилжиж болно.
  const isAdvisor = user.role === 'advisor' || user.role === 'secretary'
  const [scope, setScope] = useState<'mine' | 'all'>(isAdvisor ? 'mine' : 'all')
  const needle = q.trim().toLowerCase()
  const base = (s.data?.projects ?? []).filter(
    (p) => !needle || `${p.title} ${p.members.map((m) => `${m.full_name} ${m.student_code}`).join(' ')}`.toLowerCase().includes(needle),
  )
  const mine = base.filter((p) => p.advisor_id === user.id)
  const list = scope === 'mine' ? mine : base

  return (
    <>
      <PageHeader title="Дипломын төслүүд" />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">{list.length} батлагдсан төсөл</p>
        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          {isAdvisor && (
            <Tabs
              label="Харах хүрээ"
              value={scope}
              onChange={setScope}
              items={[
                { value: 'mine', label: 'Миний оюутнууд', count: mine.length },
                { value: 'all', label: 'Бүх оюутнууд', count: base.length },
              ]}
            />
          )}
          <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-3 left-3 size-4 text-slate-400" aria-hidden="true" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Сэдэв, оюутан, кодоор хайх" aria-label="Хайх" className="h-10 pl-9" />
          </div>
        </div>
      </div>
      <section className="panel">
        {s.loading ? (
          <LoadingState />
        ) : s.error ? (
          <ErrorState error={s.error} onRetry={s.reload} />
        ) : list.length === 0 ? (
          <EmptyState title="Төсөл алга" description={needle ? 'Хайлтаа өөрчилж үзнэ үү.' : undefined} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm [&_tbody_tr:hover]:bg-muted [&_tbody_tr:nth-child(odd)]:bg-paper">
              <thead>
                <tr>
                  {['Сэдэв', 'Оюутан', 'Ментор багш', 'Төлөв'].map((h) => (
                    <th key={h} className="border-b border-line bg-surface px-3 py-4 text-sm font-bold text-navy-950">{h}</th>
                  ))}
                  <th className="w-40 border-b border-line bg-surface px-3 py-4 text-sm font-bold text-navy-950">Нийт оноо</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.id} className="group hover:bg-paper">
                    <td className="max-w-[380px] border-b border-line px-3 py-4 align-middle">
                      <Link href={`/projects/${p.id}`} className="line-clamp-2 font-medium text-slate-900 group-hover:text-brand-700">{p.title}</Link>
                      <p className="mt-0.5 text-xs text-slate-500">{p.thesis_type_name}</p>
                    </td>
                    <td className="border-b border-line px-3 py-4 align-middle">
                      {p.members.map((m) => (
                        <p key={m.student_id} className="text-[13px] text-slate-700">
                          {m.full_name} <span className="text-xs text-slate-400">{m.student_code}</span>
                        </p>
                      ))}
                    </td>
                    <td className="border-b border-line px-3 py-4 align-middle text-[13px] text-slate-700">
                      {p.advisor_name ? shortName(p.advisor_name) : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="border-b border-line px-3 py-4 align-middle">
                      <StatusBadge status={p.status} />
                    </td>
                    <td className="border-b border-line px-3 py-4 align-middle">
                      <Score value={p.total_points ?? 0} max={p.max_points ?? 100} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}

function StatusBadge({ status }: { status: ProjectStatus }) {
  const s = PROJECT_STATUS[status]
  return <Badge tone={s.tone} dot>{s.label}</Badge>
}

function Score({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-full flex-1 overflow-hidden rounded-full bg-slate-900/[0.06]" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-brand-600 transition-[width] duration-700" style={{ width: `${pct}%` }} />
      </div>
      <span className="w-10 text-right text-xs font-semibold text-navy-900 tabular">{formatScore(value)}</span>
    </div>
  )
}
