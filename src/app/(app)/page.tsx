'use client'

// Нүүр (logic.docx 4.2, дизайн pg-dashboard): мэндчилгээ + 3 тоо, явцын 4 карт (багш), шийдвэрлэх ажил, хурдан холбоос.
import Link from 'next/link'
import { CheckCircle2, FileUp, Send, Users } from 'lucide-react'
import { useUser } from '@/components/auth'
import { NAV } from '@/components/AppShell'
import { Channel } from '@/components/Channel'
import { HeadDashboard } from '@/components/HeadDashboard'
import { TeachersDirectory } from '@/components/TeachersDirectory'
import { TestimonialModeration, TestimonialWall } from '@/components/Testimonials'
import { ErrorState, LoadingState, ProgressBar } from '@/components/ui'
import { get } from '@/lib/api'
import { ROLE_LABEL } from '@/lib/labels'
import type { Dashboard } from '@/lib/types'
import { useAsync } from '@/lib/useAsync'
import { cn, formatScore, shortName, TIME_ZONE } from '@/lib/utils'

const QUICK = ['/evaluations', '/final-report', '/reviews', '/my-project', '/topics', '/projects', '/teachers', '/users']
const PROGRESS_ICON = [Users, CheckCircle2, FileUp, Send]
const DOT = { accent: 'bg-accent-500', red: 'bg-red-500', brand: 'bg-brand-600' }

function greeting() {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', hourCycle: 'h23' }).format(new Date()))
  return h < 12 ? 'Өглөөний мэнд' : h < 18 ? 'Өдрийн мэнд' : 'Оройн мэнд'
}
function today() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date()).map((x) => [x.type, x.value]))
  return `${p.year} оны ${p.month}-р сарын ${p.day}`
}

export default function Home() {
  const user = useUser()
  const d = useAsync(() => get<Dashboard>('/dashboard'))
  const items = NAV[user.role].slice(1).flatMap((g) => g.items)
  const quick = QUICK.map((h) => items.find((i) => i.href === h)).filter((i) => i !== undefined).slice(0, 4)
  if (d.loading) return <LoadingState />
  if (d.error || !d.data) return <ErrorState error={d.error} onRetry={d.reload} />
  const { year, stats, progress, todo } = d.data
  const head = [today(), ROLE_LABEL[user.role], year && `${year.name} · ${year.semester === 1 ? 'Өвлийн' : 'Зуны'} төгсөлт`].filter(Boolean).join(' · ')
  return (
    <>
      <section className="mb-6 animate-rise rounded-lg bg-muted px-5 py-6 sm:px-7">
        <p className="text-[13px] font-medium text-slate-500">{head}</p>
        <h1 className="mt-2 text-[22px] leading-tight font-bold text-navy-950 sm:text-[26px]">
          {greeting()}, <span className="text-brand-700">{shortName(user.full_name)}</span>
        </h1>
        {stats.length > 0 && (
          <div className="mt-5 grid max-w-xl grid-cols-3 gap-3">
            {stats.map((s) => (
              <div key={s.label} className="rounded-lg border border-line bg-surface px-4 py-3">
                <p className="text-sm font-semibold text-heading">{s.label}</p>
                <p className={cn('mt-1 font-bold text-navy-950 tabular', typeof s.value === 'number' ? 'text-2xl' : 'text-base leading-8')}>
                  {s.value}
                  {s.max != null && <span className="text-base font-medium text-slate-400"> / {formatScore(s.max)}</span>}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
      {progress.length > 0 && (
        <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {progress.map((p, i) => {
            const Icon = PROGRESS_ICON[i] ?? Users
            return (
              <Link key={p.label} href={p.href} className="group rounded-2xl border border-line bg-surface p-5 shadow-card transition hover:-translate-y-0.5 hover:shadow-lift">
                <div className="flex items-center gap-2.5">
                  <span className="rounded-lg bg-brand-50 p-1.5 text-brand-600"><Icon className="size-4" aria-hidden="true" /></span>
                  <p className="flex-1 text-sm font-semibold text-heading">{p.label}</p>
                </div>
                <p className="mt-4 font-display text-[28px] leading-none font-semibold text-navy-900 tabular">
                  {p.value}
                  {p.total !== null && <span className="text-base text-slate-400">/{p.total}</span>}
                </p>
                {p.total !== null && <ProgressBar value={p.value} max={p.total} className="mt-3" />}
              </Link>
            )
          })}
        </div>
      )}
      <div className={cn('grid gap-6', user.role !== 'head' && 'lg:grid-cols-2')}>
        <section className="panel">
          <div className="mb-4 flex min-h-12 items-center border-b border-line px-5 py-3">
            <h2 className="text-base font-bold text-heading">Шийдвэрлэх ажил</h2>
          </div>
          <div className="space-y-2 px-5 pb-5">
            {todo.length === 0 && <p className="py-2 text-sm text-slate-500">Одоогоор хүлээгдэж буй ажил алга.</p>}
            {todo.map((t) => (
              <Link key={t.text} href={t.href} className="flex items-center gap-3 rounded-xl border border-line px-4 py-3 text-[13.5px] transition hover:bg-paper">
                <span className={cn('size-2 rounded-full', DOT[t.tone])} aria-hidden="true" />
                <span className="flex-1 text-slate-800">{t.text}</span>
              </Link>
            ))}
          </div>
        </section>
        {quick.length > 0 && user.role !== 'head' && (
          <section className="panel">
            <div className="mb-4 flex min-h-12 items-center border-b border-line px-5 py-3">
              <h2 className="text-base font-bold text-heading">Хурдан холбоос</h2>
            </div>
            <div className="grid grid-cols-2 gap-3 px-5 pb-5">
              {quick.map((q) => (
                <Link key={q.href} href={q.href} className="rounded-xl bg-paper p-4 ring-1 ring-line transition hover:bg-surface hover:shadow-card">
                  <q.icon className="size-5 text-brand-600" />
                  <p className="mt-3 text-[13.5px] font-semibold text-slate-900">{q.label}</p>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
      {user.role === 'head' && <HeadDashboard />}
      {user.role === 'secretary' && <section className="mt-8"><TeachersDirectory section /></section>}
      {(user.role === 'head' || user.role === 'secretary') && <TestimonialModeration />}
      <TestimonialWall />
      {user.role !== 'admin' && user.role !== 'reviewer' && user.role !== 'dept_assistant' && <Channel />}
    </>
  )
}
