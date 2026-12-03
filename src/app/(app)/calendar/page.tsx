'use client'

// Хуанли (logic.docx 4.3, дизайн pg-calendar): сар/жагсаалт, удахгүй болох (≤8, 60 хоног), сонгосон өдөр, төрлөөр шүүх.
// Үйл явдал нэмэх: багш (тэнхимийнхийг эрхлэгч/нарийн бичиг, уулзалтыг удирдагч). Оюутан зөвхөн харна.
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Clock, Plus } from 'lucide-react'
import { useUser } from '@/components/auth'
import { Button, Dialog, ErrorState, Field, Input, LoadingState, PageHeader, Select, Tabs, Textarea } from '@/components/ui'
import { del, get, post, put } from '@/lib/api'
import type { CalendarItem, CalendarKind, Project } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { cn, TIME_ZONE } from '@/lib/utils'

const KINDS: { kind: CalendarKind; label: string; hint: string; dot: string; chip: string }[] = [
  { kind: 'department', label: 'Тэнхимийн хугацаа', hint: 'Үзлэг эхлэх, дуусах өдөр; тэнхимийн хурал', dot: 'bg-brand-600', chip: 'bg-brand-50 text-brand-700 hover:bg-brand-100' },
  { kind: 'defense', label: 'Үзлэг, хамгаалалт', hint: 'Хуваарьт орсон ээлж', dot: 'bg-accent-500', chip: 'bg-accent-50 text-accent-600 hover:bg-accent-100' },
  { kind: 'review', label: 'Шүүмж', hint: 'Шүүмж бичих эцсийн хугацаа', dot: 'bg-ai-500', chip: 'bg-ai-50 text-ai-600 hover:bg-ai-100' },
  { kind: 'meeting', label: 'Төслийн уулзалт', hint: 'Удирдагчийн товлосон уулзалт', dot: 'bg-emerald-600', chip: 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100' },
  { kind: 'personal', label: 'Хувийн', hint: 'Зөвхөн танд харагдана', dot: 'bg-slate-500', chip: 'bg-slate-100 text-slate-700 hover:bg-slate-200' },
]
const META = Object.fromEntries(KINDS.map((k) => [k.kind, k])) as Record<CalendarKind, (typeof KINDS)[number]>
const WEEK = [['Даваа', 'Да'], ['Мягмар', 'Мя'], ['Лхагва', 'Лх'], ['Пүрэв', 'Пү'], ['Баасан', 'Ба'], ['Бямба', 'Бя'], ['Ням', 'Ня']]
const WEEKDAY = ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба']
const UPCOMING_DAYS = 60
const UPCOMING_MAX = 8

// Огноог 'YYYY-MM-DD' мөрөөр, UTC дээр тооцно (цагийн бүсийн шилжилтгүй)
const iso = (d: Date) => d.toISOString().slice(0, 10)
const parse = (s: string) => new Date(`${s}T00:00:00Z`)
const addDays = (s: string, n: number) => iso(new Date(parse(s).getTime() + n * 864e5))
const todayUb = () => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date())
const dayLabel = (s: string) => {
  const d = parse(s)
  return `${d.getUTCMonth() + 1}-р сарын ${d.getUTCDate()}, ${WEEKDAY[d.getUTCDay()]} гараг`
}
const relative = (s: string, today: string) => {
  const n = Math.round((parse(s).getTime() - parse(today).getTime()) / 864e5)
  return n === 0 ? 'Өнөөдөр' : n === 1 ? 'Маргааш' : `${n} хоногийн дараа`
}
const timeText = (e: CalendarItem) => (e.start_time ? `${e.start_time}${e.end_time ? `–${e.end_time}` : ''}` : 'Өдөржин')

interface Form {
  id: number | null
  kind: 'department' | 'meeting' | 'personal'
  title: string
  description: string
  starts_on: string
  start_time: string
  end_time: string
  project_id: string
}

export default function CalendarPage() {
  const user = useUser()
  const teacher = ['head', 'secretary', 'advisor'].includes(user.role)
  const manager = user.role === 'head' || user.role === 'secretary'
  const today = todayUb()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [view, setView] = useState<'month' | 'list'>('month')
  const [selected, setSelected] = useState(today)
  const [hidden, setHidden] = useState<Set<CalendarKind>>(new Set())
  const [open, setOpen] = useState<CalendarItem | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const { run, busy, fields } = useAction()

  // Сарын тор: тухайн сарын 1-ний долоо хоногийн Даваагаас 6 долоо хоног
  const first = `${month}-01`
  const gridStart = addDays(first, -((parse(first).getUTCDay() + 6) % 7))
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))
  const range = { from: days[0], to: days[41] }
  const cal = useAsync(() => get<{ items: CalendarItem[] }>(`/calendar?from=${range.from}&to=${range.to}`), [range.from])
  const upcoming = useAsync(() => get<{ items: CalendarItem[] }>(`/calendar?from=${today}&to=${addDays(today, UPCOMING_DAYS)}`), [today])
  const projects = useAsync(() => (teacher ? get<{ projects: Project[] }>('/projects?status=approved') : Promise.resolve({ projects: [] })), [teacher])

  const visible = useMemo(() => (cal.data?.items ?? []).filter((e) => !hidden.has(e.kind)), [cal.data, hidden])
  const byDay = useMemo(() => {
    const m = new Map<string, CalendarItem[]>()
    for (const e of visible) m.set(e.date, [...(m.get(e.date) ?? []), e])
    return m
  }, [visible])
  const mine = (projects.data?.projects ?? []).filter((p) => manager || p.advisor_id === user.id)

  function shiftMonth(n: number) {
    const d = parse(first)
    d.setUTCMonth(d.getUTCMonth() + n)
    setMonth(iso(d).slice(0, 7))
  }
  function newEvent(day: string) {
    setForm({ id: null, kind: 'personal', title: '', description: '', starts_on: day, start_time: '', end_time: '', project_id: '' })
  }
  function editEvent(e: CalendarItem) {
    setOpen(null)
    setForm({
      id: e.event_id,
      kind: e.kind as Form['kind'],
      title: e.title,
      description: e.subtitle,
      starts_on: e.date,
      start_time: e.start_time ?? '',
      end_time: e.end_time ?? '',
      project_id: e.link?.split('/').pop() ?? '',
    })
  }
  function reload() {
    cal.reload()
    upcoming.reload()
  }
  async function save() {
    if (!form) return
    const body = {
      kind: form.kind,
      title: form.title,
      description: form.description || undefined,
      starts_on: form.starts_on,
      start_time: form.start_time || undefined,
      end_time: form.end_time || undefined,
      project_id: form.kind === 'meeting' && form.project_id ? Number(form.project_id) : undefined,
    }
    const ok = await run('save', () => (form.id ? put(`/calendar/events/${form.id}`, body) : post('/calendar/events', body)), 'Хадгалагдлаа.')
    if (ok) {
      setForm(null)
      reload()
    }
  }
  async function remove(e: CalendarItem) {
    if (await run('del', () => del(`/calendar/events/${e.event_id}`), 'Устгагдлаа.')) {
      setOpen(null)
      reload()
    }
  }

  const ym = parse(first)
  const title = `${ym.getUTCFullYear()} оны ${ym.getUTCMonth() + 1}-р сар`
  const counts = (k: CalendarKind) => (cal.data?.items ?? []).filter((e) => e.kind === k).length
  const dayItems = byDay.get(selected) ?? []
  const soon = (upcoming.data?.items ?? []).filter((e) => !hidden.has(e.kind)).slice(0, UPCOMING_MAX)

  const chip = (e: CalendarItem) => (
    <button
      type="button"
      title={`${e.title}${e.subtitle ? ` — ${e.subtitle}` : ''}`}
      onClick={(ev) => {
        ev.stopPropagation()
        setOpen(e)
      }}
      className={cn('flex w-full items-center gap-1 overflow-hidden rounded px-1.5 py-[3px] text-left text-[11.5px] leading-tight transition-colors', META[e.kind].chip)}
    >
      {e.start_time && <span className="shrink-0 tabular">{e.start_time}</span>}
      <span className="truncate">{e.title}</span>
    </button>
  )
  const row = (e: CalendarItem) => (
    <button type="button" onClick={() => setOpen(e)} className="flex w-full gap-3 rounded-md p-2 text-left hover:bg-muted">
      <span className={cn('w-1 shrink-0 self-stretch rounded-full', META[e.kind].dot)} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-semibold text-navy-900">{e.title}</span>
        {e.subtitle && <span className="mt-0.5 block truncate text-[12px] text-slate-500">{e.subtitle}</span>}
        <span className="mt-1 inline-flex items-center gap-1 text-[11.5px] text-slate-500"><Clock className="size-3" aria-hidden="true" />{timeText(e)}</span>
      </span>
    </button>
  )
  const dateBox = (s: string) => (
    <div className="w-12 shrink-0 text-center">
      <p className="text-[11px] font-semibold text-slate-500">{parse(s).getUTCMonth() + 1}-р сар</p>
      <p className={cn('mx-auto flex size-8 items-center justify-center rounded-md text-base font-bold tabular', s === today ? 'bg-brand-600 text-white' : 'text-navy-900')}>{parse(s).getUTCDate()}</p>
    </div>
  )

  return (
    <>
      <PageHeader title="Хуанли" actions={teacher && <Button icon={<Plus className="size-4" />} onClick={() => newEvent(selected)}>Үйл явдал нэмэх</Button>} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-5">
          <section className="min-w-0 overflow-hidden panel">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-2.5">
              <div className="flex items-center gap-1">
                <Button size="sm" variant="secondary" aria-label="Өмнөх сар" icon={<ChevronLeft className="size-4" />} onClick={() => shiftMonth(-1)} />
                <Button size="sm" variant="secondary" onClick={() => (setMonth(today.slice(0, 7)), setSelected(today))}>Өнөөдөр</Button>
                <Button size="sm" variant="secondary" aria-label="Дараах сар" icon={<ChevronRight className="size-4" />} onClick={() => shiftMonth(1)} />
              </div>
              <h2 className="order-first w-full text-center text-base font-bold text-heading sm:order-none sm:w-auto" aria-live="polite">{title}</h2>
              <Tabs value={view} onChange={setView} label="Харагдац" items={[{ value: 'month', label: 'Сар' }, { value: 'list', label: 'Жагсаалт' }]} />
            </div>
            {cal.loading && !cal.data ? (
              <LoadingState />
            ) : cal.error ? (
              <ErrorState error={cal.error} onRetry={cal.reload} />
            ) : view === 'month' ? (
              <div aria-busy={cal.loading}>
                <div className="grid grid-cols-7 border-b border-line bg-paper">
                  {WEEK.map(([full, short], i) => (
                    <div key={full} className={cn('px-2 py-1.5 text-center text-xs font-semibold', i >= 5 ? 'text-slate-400' : 'text-slate-500')}>
                      <span className="hidden md:inline">{full}</span><span className="md:hidden">{short}</span>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7" role="grid" aria-label={title}>
                  {days.map((d, i) => {
                    const inMonth = d.startsWith(month)
                    const list = byDay.get(d) ?? []
                    return (
                      <div
                        key={d}
                        role="gridcell"
                        aria-selected={d === selected}
                        onClick={() => setSelected(d)}
                        className={cn(
                          'group relative min-h-[56px] cursor-pointer border-b border-line p-1 transition-colors sm:min-h-[84px]',
                          i % 7 !== 6 && 'border-r',
                          inMonth ? 'bg-surface hover:bg-paper' : 'bg-paper/70 hover:bg-muted',
                          d === selected && 'ring-2 ring-brand-600 ring-inset',
                        )}
                      >
                        <div className="flex items-center justify-between">
                          {teacher && (
                            <button
                              type="button"
                              className="hidden size-6 items-center justify-center rounded-md text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-surface hover:text-brand-700 focus-visible:opacity-100 sm:inline-flex"
                              aria-label={`Үйл явдал нэмэх: ${dayLabel(d)}`}
                              onClick={(ev) => (ev.stopPropagation(), newEvent(d))}
                            >
                              <Plus className="size-3.5" />
                            </button>
                          )}
                          <span className={cn('ml-auto inline-flex size-6 items-center justify-center rounded-md text-xs tabular', d === today ? 'bg-brand-600 font-semibold text-white' : inMonth ? 'font-medium text-navy-900' : 'text-slate-400')}>
                            {parse(d).getUTCDate()}
                          </span>
                        </div>
                        {list.length > 0 && (
                          <div className="mt-1 flex flex-wrap justify-center gap-1 sm:hidden" aria-label={`${list.length} үйл явдал`}>
                            {list.slice(0, 3).map((e) => <span key={e.id} className={cn('size-1.5 rounded-full', META[e.kind].dot)} />)}
                          </div>
                        )}
                        <ul className="mt-1 hidden space-y-1 sm:block">
                          {list.slice(0, 3).map((e) => <li key={e.id}>{chip(e)}</li>)}
                          {list.length > 3 && <li className="px-1.5 text-[11px] text-slate-500">+{list.length - 3}</li>}
                        </ul>
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : (
              <ol className="divide-y divide-line">
                {visible.filter((e) => e.date.startsWith(month)).length === 0 && <li className="px-5 py-6 text-sm text-slate-500">Энэ сард үйл явдал алга.</li>}
                {visible.filter((e) => e.date.startsWith(month)).map((e) => (
                  <li key={e.id} className="flex items-center gap-4 px-5 py-2">{dateBox(e.date)}<div className="min-w-0 flex-1">{row(e)}</div></li>
                ))}
              </ol>
            )}
          </section>
          <section className="panel">
            <div className="flex min-h-12 items-center border-b border-line px-5 py-3"><h2 className="text-base font-bold text-heading">Удахгүй болох</h2></div>
            <ol className="divide-y divide-line">
              {soon.length === 0 && <li className="px-5 py-4 text-sm text-slate-500">Ойрын {UPCOMING_DAYS} хоногт үйл явдал алга.</li>}
              {soon.map((e) => (
                <li key={e.id} className="flex items-center gap-4 px-5 py-2">
                  {dateBox(e.date)}
                  <div className="min-w-0 flex-1">{row(e)}</div>
                  <span className="hidden shrink-0 text-xs font-medium text-slate-500 sm:block">{relative(e.date, today)}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
        <aside className="space-y-5">
          <section className="panel">
            <div className="flex items-start justify-between gap-2 px-4 pt-4 pb-2">
              <div>
                <p className="text-xs font-semibold text-brand-700">{selected === today ? 'Өнөөдөр' : 'Сонгосон өдөр'}</p>
                <h2 className="text-sm font-bold text-navy-900">{dayLabel(selected)}</h2>
              </div>
              {teacher && <Button size="sm" variant="ghost" aria-label="Энэ өдөрт үйл явдал нэмэх" icon={<Plus className="size-4" />} onClick={() => newEvent(selected)} />}
            </div>
            <div className="px-2 pb-3">
              {dayItems.length === 0 ? <p className="px-2 py-3 text-sm text-slate-500">Энэ өдөр үйл явдал алга.</p> : dayItems.map((e) => <div key={e.id}>{row(e)}</div>)}
            </div>
          </section>
          <section className="panel">
            <div className="px-4 pt-4 pb-2">
              <h2 className="text-sm font-bold text-navy-900">Үйл явдлын төрөл</h2>
              <p className="text-xs text-slate-500">Дарж нууж, харуулна.</p>
            </div>
            <ul className="space-y-0.5 px-2 pb-3">
              {KINDS.map((k) => {
                const on = !hidden.has(k.kind)
                return (
                  <li key={k.kind}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => setHidden((h) => { const n = new Set(h); if (on) n.add(k.kind); else n.delete(k.kind); return n })}
                      className={cn('flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left hover:bg-muted', !on && 'opacity-50')}
                    >
                      <span className={cn('size-2.5 shrink-0 rounded-full', k.dot)} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-medium text-navy-900">{k.label}</span>
                        <span className="block truncate text-[11.5px] text-slate-500">{k.hint}</span>
                      </span>
                      <span className="text-[11px] text-slate-400 tabular">{counts(k.kind)}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        </aside>
      </div>

      <Dialog
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open?.title ?? ''}
        description={open ? `${META[open.kind].label} · ${dayLabel(open.date)} · ${timeText(open)}` : ''}
        footer={
          open?.editable && open.event_id ? (
            <>
              <Button variant="danger" loading={busy === 'del'} onClick={() => remove(open)}>Устгах</Button>
              <Button variant="secondary" onClick={() => editEvent(open)}>Засах</Button>
            </>
          ) : undefined
        }
      >
        {open?.subtitle && <p className="text-sm whitespace-pre-line text-slate-700">{open.subtitle}</p>}
        {open?.link && <Link href={open.link} className="mt-3 inline-block text-sm font-medium text-brand-700 hover:underline" onClick={() => setOpen(null)}>Дэлгэрэнгүй</Link>}
      </Dialog>

      <Dialog
        open={form !== null}
        onClose={() => setForm(null)}
        title={form?.id ? 'Үйл явдал засах' : 'Үйл явдал нэмэх'}
        description="Цаг Улаанбаатарын цагаар. Цаг оруулахгүй бол өдөржин."
        footer={<Button loading={busy === 'save'} disabled={!form?.title.trim() || !form.starts_on || (form.kind === 'meeting' && !form.project_id)} onClick={save}>Хадгалах</Button>}
      >
        {form && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Төрөл" required error={fields.kind}>
              {(id) => (
                <Select id={id} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Form['kind'] })}>
                  <option value="personal">Хувийн</option>
                  <option value="meeting">Төслийн уулзалт</option>
                  {manager && <option value="department">Тэнхимийн хугацаа, хурал</option>}
                </Select>
              )}
            </Field>
            <Field label="Огноо" required error={fields.starts_on}>{(id) => <Input id={id} type="date" value={form.starts_on} onChange={(e) => setForm({ ...form, starts_on: e.target.value })} />}</Field>
            <Field label="Гарчиг" required error={fields.title} className="sm:col-span-2">{(id) => <Input id={id} value={form.title} maxLength={200} onChange={(e) => setForm({ ...form, title: e.target.value })} />}</Field>
            {form.kind === 'meeting' && (
              <Field label="Төсөл" required error={fields.project_id} className="sm:col-span-2">
                {(id) => (
                  <Select id={id} value={form.project_id} onChange={(e) => setForm({ ...form, project_id: e.target.value })}>
                    <option value="">Сонгоно уу</option>
                    {mine.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                  </Select>
                )}
              </Field>
            )}
            <Field label="Эхлэх цаг" error={fields.start_time}>{(id) => <Input id={id} type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} />}</Field>
            <Field label="Дуусах цаг" error={fields.end_time}>{(id) => <Input id={id} type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} />}</Field>
            <Field label="Тайлбар" error={fields.description} className="sm:col-span-2">{(id) => <Textarea id={id} rows={3} maxLength={2000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />}</Field>
          </div>
        )}
      </Dialog>
    </>
  )
}
