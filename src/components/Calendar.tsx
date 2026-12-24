'use client'

// Нүүрний календар (бүх эрх): нарийн бичгийн «Үзлэгийн тохиргоо»-нд товлосон үзлэг бүрийн хугацаа, өрөө, заавар (хийх зүйлс).
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Circle, MapPin } from 'lucide-react'
import { Badge, Card, CardHeader, EmptyState, ErrorState, LoadingState, type Tone } from '@/components/ui'
import { get } from '@/lib/api'
import type { AssignmentMilestone, Assignments, Milestone } from '@/lib/types'
import { useAsync } from '@/lib/useAsync'
import { cn, formatDate, TIME_ZONE } from '@/lib/utils'

const MONTHS = ['1-р сар', '2-р сар', '3-р сар', '4-р сар', '5-р сар', '6-р сар', '7-р сар', '8-р сар', '9-р сар', '10-р сар', '11-р сар', '12-р сар']
const WEEK = ['Да', 'Мя', 'Лх', 'Пү', 'Ба', 'Бя', 'Ня']
// Үзлэг бүр өөр өнгөтэй (sort_order-оор)
const COLORS = ['bg-brand-500', 'bg-emerald-500', 'bg-amber-500', 'bg-violet-500', 'bg-rose-500', 'bg-sky-500']

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date()) // YYYY-MM-DD, УБ-ын цагаар
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

type Dated = Milestone & { from: string; to: string; color: string; tasks: Task[] }
type Task = { label: string; done: boolean }

/** Үзлэг бүрийн хийх ажил (Явц хуудасны мэдээллээр): оюутан илгээх, багш үнэлэх. */
function tasksOf(a: AssignmentMilestone | undefined, view: Assignments['view'] | undefined): Task[] {
  if (!a) return []
  if (view === 'student') {
    if (a.locked) return [{ label: 'Өмнөх үзлэгт тэнцээгүй тул энэ үзлэгт орохгүй', done: false }]
    const t = [{ label: a.submissions ? `Материал илгээсэн (${a.submissions} удаа)` : 'Материалаа илгээх', done: !!a.submissions }]
    if (a.points != null) t.push({ label: `Үнэлгээ: ${a.points} / ${a.max_score} оноо`, done: true })
    return t
  }
  const t: Task[] = []
  if (a.my_total) t.push({ label: `Төсөл үнэлэх: ${a.my_done ?? 0} / ${a.my_total}`, done: (a.my_done ?? 0) >= a.my_total })
  if (a.projects) t.push({ label: `Оюутнууд илгээсэн: ${a.submitted ?? 0} / ${a.projects} төсөл`, done: (a.submitted ?? 0) >= a.projects })
  return t
}

function status(m: Dated, now: string): { label: string; tone: Tone } {
  if (now > m.to) return { label: 'Дууссан', tone: 'slate' }
  if (now >= m.from) return { label: m.to === now ? 'Өнөөдөр дуусна' : `Явагдаж байна · ${daysBetween(now, m.to)} хоног үлдсэн`, tone: 'green' }
  const n = daysBetween(now, m.from)
  return { label: n === 1 ? 'Маргааш эхэлнэ' : `${n} хоногийн дараа`, tone: n <= 7 ? 'amber' : 'blue' }
}

/** Зааврыг мөр мөрөөр нь хийх зүйлс болгоно («-», «•», «1.» эхлэлийг хасна). */
const todos = (text: string) => text.split('\n').map((l) => l.trim().replace(/^([-•*]|\d+[.)])\s*/, '')).filter(Boolean)

export function Calendar() {
  // Явцын мэдээлэл (илгээсэн, үнэлсэн) байхгүй/эрхгүй бол календар зөвхөн огноогоор ажиллана
  const s = useAsync(() => Promise.all([get<{ milestones: Milestone[] }>('/milestones'), get<Assignments>('/assignments').catch(() => null)]))
  const now = today()
  const [ym, setYm] = useState(() => ({ y: Number(now.slice(0, 4)), m: Number(now.slice(5, 7)) - 1 }))
  const [picked, setPicked] = useState<string | null>(null)
  // Хийх зүйлс календарын өндөртэй тэнцүү; багтахгүй бол «Дэлгэрэнгүй» дарж бүгдийг харна
  const [more, setMore] = useState(false)
  const [overflow, setOverflow] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = body.current
    const o = !!el && el.scrollHeight > el.clientHeight + 1
    if (o !== overflow) setOverflow(o)
  })

  if (s.loading) return <LoadingState />
  if (s.error) return <ErrorState error={s.error} onRetry={s.reload} />

  // Эхлэх эсвэл дуусах огноотой үзлэгүүд (нэг нь л байвал нэг өдрийн үйл явдал)
  const [ms, asg] = s.data ?? [{ milestones: [] }, null]
  // API огноог «2026-12-25T00:00:00.000Z» гэж өгдөг: эхний 10 тэмдэгт нь өдөр
  const day10 = (v: string | null) => v?.slice(0, 10) ?? null
  const events: Dated[] = ms.milestones
    .filter((m) => m.start_date || m.due_date)
    .map((m, i) => ({
      ...m,
      from: (day10(m.start_date) ?? day10(m.due_date))!,
      to: (day10(m.due_date) ?? day10(m.start_date))!,
      color: COLORS[i % COLORS.length],
      tasks: tasksOf(asg?.milestones.find((a) => a.id === m.id), asg?.view),
    }))
    .sort((a, b) => a.from.localeCompare(b.from))
  const on = (day: string) => events.filter((e) => e.from <= day && day <= e.to)

  const first = new Date(Date.UTC(ym.y, ym.m, 1))
  const lead = (first.getUTCDay() + 6) % 7 // Даваа гарагаас эхэлнэ
  const days = new Date(Date.UTC(ym.y, ym.m + 1, 0)).getUTCDate()
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]
  const shift = (d: number) => setYm(({ y, m }) => ({ y: m + d < 0 ? y - 1 : m + d > 11 ? y + 1 : y, m: (m + d + 12) % 12 }))

  const list = picked ? on(picked) : events.filter((e) => e.to >= now).concat(events.filter((e) => e.to < now))

  return (
    <section className="mb-8" aria-labelledby="calendar-title">
      <h2 id="calendar-title" className="mb-3 flex items-center gap-2 text-lg font-bold text-heading"><CalendarDays className="size-5 text-brand-600" aria-hidden />Календар</h2>
      {events.length === 0 ? (
        <Card><EmptyState icon={<CalendarDays className="size-5" aria-hidden />} title="Товлогдсон үзлэг алга" description="Нарийн бичиг үзлэгийн хугацааг тохируулахад энд гарна." /></Card>
      ) : (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_400px] xl:items-stretch">
          <Card>
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
              <button type="button" onClick={() => shift(-1)} className="rounded-full p-2 text-slate-500 hover:bg-muted hover:text-heading" aria-label="Өмнөх сар"><ChevronLeft className="size-5" /></button>
              <div className="flex items-center gap-3">
                <h2 className="text-base font-bold text-heading">{ym.y} · {MONTHS[ym.m]}</h2>
                <button type="button" onClick={() => { setYm({ y: Number(now.slice(0, 4)), m: Number(now.slice(5, 7)) - 1 }); setPicked(null) }} className="rounded-full border border-line px-3 py-1 text-xs text-slate-600 hover:text-heading">Өнөөдөр</button>
              </div>
              <button type="button" onClick={() => shift(1)} className="rounded-full p-2 text-slate-500 hover:bg-muted hover:text-heading" aria-label="Дараах сар"><ChevronRight className="size-5" /></button>
            </div>
            <div className="grid grid-cols-7 gap-px bg-line p-px">
              {WEEK.map((w) => <div key={w} className="bg-surface py-2 text-center text-xs font-semibold text-slate-500">{w}</div>)}
              {cells.map((d, i) => {
                if (d === null) return <div key={`x${i}`} className="bg-paper" />
                const day = iso(ym.y, ym.m, d)
                const evs = on(day)
                return (
                  <button key={day} type="button" onClick={() => setPicked(picked === day ? null : day)} aria-pressed={picked === day}
                    className={cn('flex min-h-24 flex-col gap-1 bg-surface p-1.5 text-left transition-colors hover:bg-muted', picked === day && 'ring-2 ring-brand-500 ring-inset')}>
                    <span className={cn('flex size-6 items-center justify-center rounded-full text-xs', day === now ? 'bg-brand-600 font-bold text-white' : 'text-slate-600')}>{d}</span>
                    {evs.slice(0, 3).map((e) => (
                      <span key={e.id} className={cn('truncate rounded px-1.5 py-0.5 text-[11px] font-medium text-white', e.color)} title={e.name}>{e.name}</span>
                    ))}
                    {evs.length > 3 && <span className="text-[11px] text-slate-500">+{evs.length - 3}</span>}
                  </button>
                )
              })}
            </div>
          </Card>

          <Card className={cn('flex flex-col', !more && 'xl:h-0 xl:min-h-full overflow-hidden')}>
            <CardHeader title={picked ? `${formatDate(picked)} · хийх зүйлс` : 'Хийх зүйлс'} actions={picked && <button type="button" onClick={() => setPicked(null)} className="text-xs text-brand-600 hover:underline">Бүгдийг харах</button>} />
            <div ref={body} className={cn('space-y-4 px-5 py-4', !more && 'min-h-0 flex-1 overflow-hidden')}>
              {list.length === 0 && <p className="text-sm text-slate-500">Энэ өдөр үзлэг товлогдоогүй.</p>}
              {list.map((e) => {
                const st = status(e, now)
                const items = todos(e.instructions ?? '')
                return (
                  <article key={e.id} className={cn('rounded-xl border border-line p-4', now > e.to && 'opacity-60')}>
                    <div className="flex items-start gap-3">
                      <span className={cn('mt-1.5 size-2.5 shrink-0 rounded-full', e.color)} aria-hidden />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-bold text-heading">{e.name}</h3>
                          <Badge tone={st.tone}>{st.label}</Badge>
                        </div>
                        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1"><CalendarDays className="size-3.5" aria-hidden />{e.from === e.to ? formatDate(e.from) : `${formatDate(e.from)} – ${formatDate(e.to)}`}</span>
                          {e.room && <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" aria-hidden />{e.room}</span>}
                        </p>
                        {e.tasks.length > 0 && (
                          <ul className="mt-3 space-y-1.5">
                            {e.tasks.map((t) => (
                              <li key={t.label} className={cn('flex items-center gap-2 text-sm', t.done ? 'text-slate-500' : 'font-medium text-heading')}>
                                {t.done ? <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-label="Хийсэн" /> : <Circle className="size-4 shrink-0 text-amber-500" aria-label="Хийх" />}
                                {t.label}
                              </li>
                            ))}
                          </ul>
                        )}
                        {items.length > 0 ? (
                          <ul className="mt-3 space-y-1.5">
                            {items.map((t, j) => (
                              <li key={j} className="flex gap-2 text-sm text-slate-700">
                                <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-slate-400" aria-hidden />{t}
                              </li>
                            ))}
                          </ul>
                        ) : e.tasks.length === 0 && (
                          <p className="mt-3 text-sm text-slate-400">Заавар оруулаагүй.</p>
                        )}
                        {e.code !== 'review' && <Link href="/evaluations" className="mt-3 inline-block text-xs font-medium text-brand-600 hover:underline">Явц руу очих →</Link>}
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
            {(overflow || more) && (
              <button type="button" onClick={() => setMore(!more)} className="border-t border-line px-5 py-3 text-sm font-medium text-brand-600 hover:bg-muted">
                {more ? 'Хураах' : `Дэлгэрэнгүй (${list.length})`}
              </button>
            )}
          </Card>
        </div>
      )}
    </section>
  )
}
