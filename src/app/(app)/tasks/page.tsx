'use client'

import Link from 'next/link'
import type { ComponentType } from 'react'
import { Award, Calculator, CalendarClock, CalendarDays, ChartColumn, ClipboardCheck, ClipboardList, Clock, FileCheck, FileText, Flag, Gavel, GraduationCap, Lightbulb, ListChecks, ListTodo, PenLine, Scale, Send, Timer, UserCheck, Users } from 'lucide-react'
import { RoleGate } from '@/components/auth'
import { Badge, Card, CardBody, CardHeader, EmptyState, ErrorState, LoadingState, Notice, PageHeader, ProgressBar, Table, Td, Th, type Tone } from '@/components/ui'
import { get } from '@/lib/api'
import { useAsync } from '@/lib/useAsync'
import { formatDate } from '@/lib/utils'

type Milestone = { id: number; code: string; name: string; dated: boolean; committee: number; rubrics: boolean; eligible: number; scheduled: number; elapsed: number; protocols: number; evaluated: number; short: number }
type ReviewTiming = 'on_time' | 'late' | 'missing' | 'unscheduled'
const REVIEW_TIMING: Record<ReviewTiming, [string, Tone]> = {
  on_time: ['Хугацаандаа', 'green'], late: ['Хоцорсон', 'red'], missing: ['Илгээгээгүй', 'amber'], unscheduled: ['Товгүй', 'slate'],
}
type Project = { id: number; title: string; planned: boolean; decided: boolean; passed: boolean; reviewer_id: number | null; reviewed: boolean; reference: boolean; documents: boolean; review_deadline: string | null; review_timing: ReviewTiming }
type Board = {
  manager: string
  year: { name: string; grade_status: string }
  summary: { topics: number; students: number; selected: number; pending: number; grades: number; graded: number }
  milestones: Milestone[]
  projects: Project[]
  suggestions: { id: number; title: string; reviewer: { full_name: string } | null }[]
  workload: { id: number; full_name: string; minutes: number; scheduled: number; unscheduled: number }[]
}
type Status = 'done' | 'doing' | 'todo' | 'waiting' | 'auto'
const STATUS: Record<Status, [string, Tone]> = {
  done: ['Дууссан', 'green'], doing: ['Явагдаж буй', 'blue'], todo: ['Хийгдээгүй', 'amber'], waiting: ['Хүлээгдэж буй', 'slate'], auto: ['Автомат', 'navy'],
}

type Icon = ComponentType<{ className?: string }>
type Tile = [Icon, string]
type Task = { icon: Icon; short: string; title: string; detail: string; href: string; status: Status; progress?: [number, number] }
const task = ([icon, short]: Tile, title: string, detail: string, href: string, status: Status): Task => ({ icon, short, title, detail, href, status })
function tracked(tile: Tile, title: string, detail: string, href: string, done: number, total: number, automatic = false): Task {
  const status = automatic ? 'auto' : total === 0 ? 'waiting' : done >= total ? 'done' : done > 0 ? 'doing' : 'todo'
  return { ...task(tile, title, detail, href, status), progress: total > 0 ? [done, total] : undefined }
}
/** Хавтангийн өнгө төлөвөөр. */
const TILE: Record<Status, string> = {
  done: 'bg-emerald-50 text-emerald-700', doing: 'bg-brand-50 text-brand-700', todo: 'bg-accent-50 text-accent-600', waiting: 'bg-muted text-slate-500', auto: 'bg-ai-100 text-ai-600',
}
const sum = (items: Milestone[], field: 'eligible' | 'scheduled' | 'elapsed' | 'protocols' | 'evaluated') => items.reduce((n, m) => n + m[field], 0)
const duration = (minutes: number) => `${Math.floor(minutes / 60)} цаг ${minutes % 60} мин`

function tasks(data: Board) {
  const { summary: s, milestones, projects } = data
  const stages = milestones.filter((m) => ['insp1', 'insp2', 'insp3', 'insp4', 'pre_defense'].includes(m.code))
  const final = milestones.find((m) => m.code === 'final_defense')
  const dated = milestones.filter((m) => m.dated).length
  const rubrics = stages.filter((m) => m.rubrics).length
  const plans = projects.filter((p) => p.planned).length
  const decisions = projects.filter((p) => p.decided).length
  const passed = projects.filter((p) => p.passed)
  const assigned = passed.filter((p) => p.reviewer_id !== null).length
  const scheduledReviews = passed.filter((p) => p.review_deadline !== null)
  const onTime = scheduledReviews.filter((p) => p.review_timing === 'on_time').length
  const late = scheduledReviews.filter((p) => p.review_timing === 'late').length
  const reviewDetail = `${onTime} хугацаандаа · ${late} хоцорсон · ${scheduledReviews.length - onTime - late} илгээгээгүй · ${passed.length - scheduledReviews.length} товгүй`
  const references = passed.filter((p) => p.reference).length
  const ready = passed.filter((p) => p.reviewed && p.reference && p.documents).length
  const scheduled = sum(stages, 'scheduled')
  const committees = stages.filter((m) => m.committee > 0).length
  const finalScheduled = final?.scheduled ?? 0
  const finalCommittee = !!final && final.committee > 0

  return [
    { title: 'Бэлтгэл', icon: Flag, description: 'Сэдэв, баг, хуваарь', items: [
      task([Lightbulb, 'Сэдэв цуглуулах'], 'Санал болгож буй сэдвийг ментор багшийн хамт цуглуулах', `${s.topics} сэдэв нийтлэгдсэн`, '/topics', s.topics ? 'done' : 'todo'),
      tracked([Users, 'Баг бүрдүүлэх'], 'Сэдвийг оюутнуудад сонгуулах, баг бүрдүүлэх', `${s.selected} оюутан батлагдсан төсөлд · ${s.pending} хүсэлт шийдвэрлээгүй`, '/projects', s.selected, s.students),
      tracked([CalendarDays, 'Хуваарь'], 'Хамгаалуулах хуваарь, төлөвлөгөө боловсруулах', `${dated}/6 үе шатны огноо тохирсон`, '/settings', dated, 6),
      tracked([ClipboardCheck, 'Ажлын төлөвлөгөө'], 'Оюутны ажлын хуваарийг ментор багшаар батлуулах', `${plans}/${projects.length} төлөвлөгөө батлагдсан`, '/projects?status=approved', plans, projects.length),
    ] },
    { title: 'Явцын үзлэг', icon: ClipboardCheck, description: 'I–III үзлэг, урьдчилсан хамгаалалт', items: [
      tracked([CalendarClock, 'Үзлэгийн хуваарь'], 'Явцын үзлэгийн хуваарь товлох', stages.map((m) => `${m.name}: ${m.scheduled}/${m.eligible}`).join(' · ') || 'Үе шат тохируулаагүй', '/settings', scheduled, sum(stages, 'eligible')),
      tracked([UserCheck, 'Үзлэгийн комисс'], 'Үзлэгт суух багшийг товлож хуваарь хүргэх', stages.map((m) => `${m.name}: ${m.committee} багш`).join(' · ') || 'Үе шат тохируулаагүй', '/settings', committees, 4),
      tracked([ListChecks, 'Рубрик'], 'Үнэлгээний үнэлэмжийн хуудас (рубрик) бэлдэх', `${rubrics}/4 үе шатанд рубрик тохирсон`, '/settings', rubrics, 4),
      tracked([Calculator, 'Үнэлгээ нэгтгэх'], 'Үзлэгийн үнэлгээг нэгтгэх', `${sum(stages, 'evaluated')}/${sum(stages, 'eligible')} төслийн үзлэг үнэлэгдсэн`, '/notebook', sum(stages, 'evaluated'), sum(stages, 'eligible'), true),
    ] },
    { title: 'Жинхэнэ хамгаалалт', icon: GraduationCap, description: 'Шүүмж, тодорхойлолт, комисс', items: [
      tracked([Gavel, 'Хуваарь, комисс'], 'Жинхэнэ хамгаалалтын хуваарь, комиссыг томилох', final ? `Комисс ${final.committee} гишүүн · ${finalScheduled}/${passed.length} хуваарьтай` : 'Үе шат тохируулаагүй', '/settings', Math.min(finalScheduled, passed.length) + Number(finalCommittee), passed.length ? passed.length + 1 : 0),
      tracked([PenLine, 'Шүүмжлэгч'], 'Шүүмж бичих хүмүүсийг товлож ажлыг хүргүүлэх', `${assigned}/${passed.length} төсөлд шүүмжлэгч томилогдсон`, '#reviewer-suggestions', assigned, passed.length),
      tracked([Clock, 'Шүүмжийн хугацаа'], 'Шүүмжийг хамгаалалтаас 3 өдрийн өмнө илгээх', reviewDetail, '#defense-readiness', onTime, passed.length),
      tracked([FileCheck, 'Тодорхойлолт'], 'Ментор багшийн тодорхойлолт гаргуулах', `${references}/${passed.length} тодорхойлолт бүртгэгдсэн`, '#defense-readiness', references, passed.length),
      tracked([Scale, 'Урьдчилсан шийдвэр'], 'Өмнөх үзлэгийн дүнг нэгтгэж урьдчилсан шийдвэр гаргах', `${decisions}/${projects.length} төслийн шийдвэр бүртгэгдсэн`, '/projects?status=approved', decisions, projects.length),
      task([ClipboardList, 'Үнэлгээний хуудас'], 'Жинхэнэ хамгаалалтын үнэлгээний хуудас бэлдэх', final?.rubrics ? 'Комиссын рубрик бэлэн' : 'Комиссын рубрик хараахан бэлэн болоогүй', '/settings', 'auto'),
      tracked([ListTodo, 'Бэлэн байдал'], 'Жинхэнэ хамгаалалтын бэлтгэлийн жагсаалт', `${ready}/${passed.length} төсөл бэлэн`, '#defense-readiness', ready, passed.length),
      tracked([FileText, 'Протокол'], 'Жинхэнэ хамгаалалтын протокол хөтлөх (тэнхимийн зохицуулагч)', final?.elapsed ? `${final.protocols}/${final.elapsed} протокол` : 'Хамгаалалт болоогүй байна', '/protocol', final?.protocols ?? 0, final?.elapsed ?? 0),
    ] },
    { title: 'Дүн ба тайлан', icon: ChartColumn, description: 'Батлах, сургалтын алба, цагийн тооцоо', items: [
      tracked([Award, 'Эцсийн дүн'], 'Үнэлсэн оноо эцсийн дүн болж нэгтгэгдэнэ', `${s.graded}/${s.grades} оюутны эцсийн дүн бэлэн`, '/final-report', s.graded, s.grades),
      task([Send, 'Эцсийн тайлан'], 'Нарийн бичиг эцсийн тайлан бэлтгэж Word, Excel-ээр татна', s.graded ? 'Тайлан татахад бэлэн' : 'Дүн гарсны дараа бэлэн болно', '/final-report', s.graded ? 'todo' : 'waiting'),
      task([Timer, 'Цагийн тооцоо'], 'Багш нарын цагийн тооцоо', `${duration(data.workload.reduce((total, row) => total + row.minutes, 0))} бүртгэгдсэн`, '#teacher-hours', 'auto'),
    ] },
  ]
}

export default function TasksPage() {
  return (
    <RoleGate roles={['head', 'secretary']}>
      <TaskBoard />
    </RoleGate>
  )
}

function TaskBoard() {
  const s = useAsync(() => get<Board | null>('/task-board'))
  if (s.loading) return <LoadingState />
  if (s.error) return <ErrorState error={s.error} onRetry={s.reload} />
  if (!s.data) return <><PageHeader title="Ажлын самбар" /><EmptyState title="Идэвхтэй улирал тохируулаагүй" action={<Link href="/settings" className="text-brand-700 underline">Улирлын тохиргоо</Link>} /></>
  const board = s.data
  const groups = tasks(board)
  const items = groups.flatMap((g) => g.items)
  const manual = items.filter((item) => item.status !== 'auto')
  const done = manual.filter((item) => item.status === 'done').length
  const warnings = board.milestones.filter((m) => m.code !== 'review' && m.short > 0)
  const passed = board.projects.filter((p) => p.passed)

  const index = (item: Task) => items.indexOf(item) + 1

  return <>
    <PageHeader title="Ажлын самбар" description={`${board.year.name} · ${board.manager}`} />
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 text-sm text-slate-600">
          <span className="whitespace-nowrap">Гараар хийх ажил <b className="tabular text-heading">{done}/{manual.length}</b></span>
          <ProgressBar value={done} max={manual.length} tone="green" className="max-w-60 flex-1" />
        </div>
        {groups.map((g) => <section key={g.title} className="border-b border-line px-4 py-4">
          <h2 className="flex items-center gap-2 text-sm font-bold text-heading"><g.icon className="size-4 text-slate-500" aria-hidden="true" />{g.title}</h2>
          <ol className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
            {g.items.map((item) => <li key={item.title}>
              <Link href={item.href} title={`${index(item)}. ${item.title}\n${item.detail}`} className="group flex h-full flex-col items-center gap-1.5 rounded-xl p-2 text-center transition-colors hover:bg-muted">
                <span className={`grid size-14 place-items-center rounded-2xl ${TILE[item.status]} transition-transform group-hover:scale-105`}><item.icon className="size-7" aria-hidden="true" /></span>
                <span className="text-xs font-semibold leading-tight text-heading">{item.short}</span>
                <span className="text-[11px] text-slate-500 tabular">{item.progress ? `${item.progress[0]}/${item.progress[1]}` : STATUS[item.status][0]}</span>
                <span className="sr-only">{item.title}. {item.detail}. {STATUS[item.status][0]}</span>
              </Link>
            </li>)}
          </ol>
        </section>)}
        <p className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-3 text-xs text-slate-500">
          {(Object.keys(STATUS) as Status[]).map((k) => <span key={k} className="inline-flex items-center gap-1.5"><span className={`size-2.5 rounded-full ${TILE[k]} ring-1 ring-current`} aria-hidden="true" />{STATUS[k][0]}</span>)}
          <span className="ml-auto">Дэлгэрэнгүйг хулганаар заана</span>
        </p>
      </Card>
      {warnings.length > 0 && <Card><CardHeader title="Анхаарах зүйл" /><CardBody className="space-y-2">
        {warnings.map((m) => <Notice key={m.id} tone="amber">
          <Link href="/notebook" className="underline">{m.name}: хугацаа өнгөрсөн {m.short} төсөл үнэлгээгүй</Link>
        </Notice>)}
      </CardBody></Card>}
      <Card id="reviewer-suggestions"><CardHeader title="Шүүмжлэгч хуваарилах санал" description="Урьдчилсан хамгаалалтад тэнцсэн, шүүмжлэгчгүй төсөлд ментор багшаас өөр, ачаалал багатай багшийг санал болгоно. Төслийн хуудсаар баталгаажуулж томилно." />
        {board.suggestions.length ? <Table><thead><tr><Th>Төсөл</Th><Th>Санал болгосон багш</Th></tr></thead><tbody>
          {board.suggestions.map((p) => <tr key={p.id}><Td><Link href={`/projects/${p.id}#review`} className="text-brand-700 underline">{p.title}</Link></Td><Td>{p.reviewer?.full_name ?? 'Томилох боломжтой багш алга'}</Td></tr>)}
        </tbody></Table> : <EmptyState title="Хуваарилах төсөл алга" description="Тэнцсэн төслүүдэд шүүмжлэгч томилогдсон эсвэл тэнцсэн төсөл хараахан алга." />}
      </Card>
      <Card id="defense-readiness"><CardHeader title="Хамгаалалтын бэлтгэл" description="Урьдчилсан хамгаалалтад тэнцсэн төслүүдийн бэлтгэлийг харуулна." />
        {passed.length ? <Table><thead><tr><Th>Төсөл</Th><Th>Төлөв</Th><Th>Дутуу зүйл</Th><Th>Шүүмжийн хугацаа</Th></tr></thead><tbody>
          {passed.map((p) => {
            const missing = [!p.reviewed && 'Шүүмж', !p.reference && 'Тодорхойлолт', !p.documents && 'Хавтас эсвэл Turnitin %'].filter(Boolean)
            return <tr key={p.id}><Td><Link href={`/projects/${p.id}`} className="text-brand-700 underline">{p.title}</Link></Td>
              <Td><Badge tone={missing.length ? 'amber' : 'green'}>{missing.length ? 'Дутуу' : 'Бэлэн'}</Badge></Td><Td>{missing.join(', ') || '—'}</Td>
              <Td><Badge tone={REVIEW_TIMING[p.review_timing][1]}>{REVIEW_TIMING[p.review_timing][0]}</Badge>
                {p.review_deadline && <p className="mt-1 text-xs text-slate-500">{formatDate(p.review_deadline)} дуустал</p>}
              </Td></tr>
          })}
        </tbody></Table> : <EmptyState title="Урьдчилсан хамгаалалтад тэнцсэн төсөл алга" />}
      </Card>
      <Card id="teacher-hours"><CardHeader title="Багш нарын цагийн тооцоо" description="Дууссан хуваарьт илгээсэн үнэлгээ бүрийг оролцоо гэж үзэж, хуваарийн үргэлжлэх хугацааг сумлав. Хуваарьгүй үнэлгээнд цаг бодохгүй." />
        {board.workload.length ? <Table><thead><tr><Th>Үнэлэгч</Th><Th>Хуваарьтай оролцоо</Th><Th>Хуваарьгүй үнэлгээ</Th><Th>Нийт хугацаа</Th></tr></thead><tbody>
          {board.workload.map((row) => <tr key={row.id}><Td>{row.full_name}</Td><Td>{row.scheduled}</Td><Td>{row.unscheduled}</Td><Td>{duration(row.minutes)}</Td></tr>)}
        </tbody></Table> : <EmptyState title="Тооцоолох оролцоо хараахан бүртгэгдээгүй" />}
      </Card>
    </div>
  </>
}
