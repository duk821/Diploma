'use client'

import Link from 'next/link'
import { RoleGate } from '@/components/auth'
import { Badge, Card, CardBody, CardHeader, EmptyState, ErrorState, LoadingState, Notice, PageHeader, ProgressBar, Table, Td, Th, type Tone } from '@/components/ui'
import { get } from '@/lib/api'
import { useAsync } from '@/lib/useAsync'
import { formatDate } from '@/lib/utils'

type Milestone = { id: number; code: string; name: string; dated: boolean; quorum: number; committee: number; rubrics: boolean; eligible: number; scheduled: number; elapsed: number; protocols: number; evaluated: number; short: number }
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

type Task = { title: string; detail: string; href: string; status: Status; progress?: [number, number] }
const task = (title: string, detail: string, href: string, status: Status): Task => ({ title, detail, href, status })
function tracked(title: string, detail: string, href: string, done: number, total: number, automatic = false): Task {
  const status = automatic ? 'auto' : total === 0 ? 'waiting' : done >= total ? 'done' : done > 0 ? 'doing' : 'todo'
  return { ...task(title, detail, href, status), progress: total > 0 ? [done, total] : undefined }
}
const sum = (items: Milestone[], field: 'eligible' | 'scheduled' | 'elapsed' | 'protocols' | 'evaluated') => items.reduce((n, m) => n + m[field], 0)
const duration = (minutes: number) => `${Math.floor(minutes / 60)} цаг ${minutes % 60} мин`

function tasks(data: Board) {
  const { summary: s, milestones, projects } = data
  const stages = milestones.filter((m) => ['insp1', 'insp2', 'insp3', 'pre_defense'].includes(m.code))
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
  const protocol = sum(stages, 'protocols')
  const committees = stages.filter((m) => m.committee >= m.quorum).length
  const finalScheduled = final?.scheduled ?? 0
  const finalCommittee = !!final && final.committee >= final.quorum
  const approved = data.year.grade_status === 'approved'

  return [
    { title: 'Бэлтгэл', description: 'Сэдэв, баг, хуваарь', items: [
      task('Санал болгож буй сэдвийг удирдагчийн хамт цуглуулах', `${s.topics} сэдэв нийтлэгдсэн`, '/topics', s.topics ? 'done' : 'todo'),
      tracked('Сэдвийг оюутнуудад сонгуулах, баг бүрдүүлэх', `${s.selected} оюутан батлагдсан төсөлд · ${s.pending} хүсэлт шийдвэрлээгүй`, '/projects', s.selected, s.students),
      tracked('Хамгаалуулах хуваарь, төлөвлөгөө боловсруулах', `${dated}/6 үе шатны огноо тохирсон`, '/settings', dated, 6),
      tracked('Оюутны ажлын хуваарийг удирдагчаар батлуулах', `${plans}/${projects.length} төлөвлөгөө батлагдсан`, '/projects?status=approved', plans, projects.length),
    ] },
    { title: 'Явцын үзлэг', description: 'I–III үзлэг, урьдчилсан хамгаалалт', items: [
      tracked('Явцын үзлэгийн хуваарь товлох', stages.map((m) => `${m.name}: ${m.scheduled}/${m.eligible}`).join(' · ') || 'Үе шат тохируулаагүй', '/schedule', scheduled, sum(stages, 'eligible')),
      tracked('Үзлэгт суух багшийг товлож хуваарь хүргэх', stages.map((m) => `${m.name}: ${m.committee} багш (квор ${m.quorum})`).join(' · ') || 'Үе шат тохируулаагүй', '/settings', committees, 4),
      tracked('Үнэлгээний үнэлэмжийн хуудас (рубрик) бэлдэх', `${rubrics}/4 үе шатанд рубрик тохирсон`, '/settings', rubrics, 4),
      tracked('Үзлэгийн үеэр протокол хөтлөх', `${protocol}/${sum(stages, 'elapsed')} өнгөрсөн үзлэгийн протокол`, '/schedule', protocol, sum(stages, 'elapsed')),
      tracked('Үзлэгийн үнэлгээг нэгтгэх', `${sum(stages, 'evaluated')}/${sum(stages, 'eligible')} төслийн үзлэг үнэлэгдсэн`, '/gradebook', sum(stages, 'evaluated'), sum(stages, 'eligible'), true),
    ] },
    { title: 'Жинхэнэ хамгаалалт', description: 'Шүүмж, тодорхойлолт, комисс', items: [
      tracked('Жинхэнэ хамгаалалтын хуваарь, комиссыг томилох', final ? `Комисс ${final.committee} гишүүн (квор ${final.quorum}) · ${finalScheduled}/${passed.length} хуваарьтай` : 'Үе шат тохируулаагүй', '/schedule', Math.min(finalScheduled, passed.length) + Number(finalCommittee), passed.length ? passed.length + 1 : 0),
      tracked('Шүүмж бичих хүмүүсийг товлож ажлыг хүргүүлэх', `${assigned}/${passed.length} төсөлд шүүмжлэгч томилогдсон`, '#reviewer-suggestions', assigned, passed.length),
      tracked('Шүүмжийг хамгаалалтаас 3 өдрийн өмнө илгээх', reviewDetail, '#defense-readiness', onTime, passed.length),
      tracked('Удирдагчийн тодорхойлолт гаргуулах', `${references}/${passed.length} тодорхойлолт бүртгэгдсэн`, '#defense-readiness', references, passed.length),
      tracked('Өмнөх үзлэгийн дүнг нэгтгэж урьдчилсан шийдвэр гаргах', `${decisions}/${projects.length} төслийн шийдвэр бүртгэгдсэн`, '/projects?status=approved', decisions, projects.length),
      task('Жинхэнэ хамгаалалтын үнэлгээний хуудас бэлдэх', final?.rubrics ? 'Комиссын рубрик бэлэн' : 'Комиссын рубрик хараахан бэлэн болоогүй', '/settings', 'auto'),
      tracked('Жинхэнэ хамгаалалтын бэлтгэлийн жагсаалт', `${ready}/${passed.length} төсөл бэлэн`, '#defense-readiness', ready, passed.length),
      tracked('Жинхэнэ хамгаалалтын протокол бичих', final?.elapsed ? `${final.protocols}/${final.elapsed} протокол` : 'Хамгаалалт болоогүй байна', '/schedule', final?.protocols ?? 0, final?.elapsed ?? 0),
    ] },
    { title: 'Дүн ба тайлан', description: 'Батлах, сургалтын алба, цагийн тооцоо', items: [
      approved ? task('Дүн нэгтгэж танилцуулах (эрхлэгч батлах)', `${s.graded} оюутны эцсийн дүн батлагдсан`, '/gradebook', 'done')
        : task('Дүн нэгтгэж танилцуулах (эрхлэгч батлах)', `${s.graded}/${s.grades} оюутны эцсийн дүн бэлэн`, '/gradebook', s.graded ? 'doing' : 'waiting'),
      task('Дүнгийн тайланг сургалтын албанд өгөх', approved ? 'Сургалтын албаны файл татахад бэлэн' : 'Дүн батлагдсаны дараа файл гарна', '/gradebook', approved ? 'todo' : 'waiting'),
      task('Багш нарын цагийн тооцоо', `${duration(data.workload.reduce((total, row) => total + row.minutes, 0))} бүртгэгдсэн`, '#teacher-hours', 'auto'),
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

  return <>
    <PageHeader title="Ажлын самбар" description={`${board.year.name} · ${board.manager}`} />
    <div className="mb-5 grid gap-4 lg:grid-cols-2">
      <Card><CardHeader title="Гараар хийх ажлын явц" /><CardBody className="space-y-3">
        <p className="text-2xl font-semibold tabular">{done}<span className="text-base text-slate-500">/{manual.length}</span></p>
        <ProgressBar value={done} max={manual.length} tone="green" />
        <p className="text-xs text-slate-500">{items.length - manual.length} ажлыг систем автоматаар гүйцэтгэнэ.</p>
      </CardBody></Card>
      <Card><CardHeader title="Анхаарах зүйл" /><CardBody className="space-y-2">
        {warnings.length ? warnings.map((m) => <Notice key={m.id} tone="amber">
          <Link href="/gradebook" className="underline">{m.name}: хугацаа өнгөрсөн {m.short} төсөлд квор хүрээгүй</Link>
        </Notice>) : <p className="text-sm text-slate-500">Хугацаа өнгөрсөн үзлэгт квор хүрээгүй төсөл алга.</p>}
      </CardBody></Card>
    </div>
    <div className="grid gap-4 lg:grid-cols-2">
      {groups.map((g) => <Card key={g.title}><CardHeader title={g.title} description={g.description} />
        <ol className="divide-y divide-line">
          {g.items.map((item) => <li key={item.title} className="px-4 py-3">
            <div className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2 sm:grid-cols-[1.25rem_minmax(0,1fr)_auto]">
              <span className="text-xs text-slate-500" aria-hidden="true">{items.indexOf(item) + 1}</span>
              <div><Link href={item.href} className="text-sm font-semibold text-heading hover:underline">{item.title}</Link>
                <p className="mt-1 text-xs text-slate-600">{item.detail}</p>
                {item.progress && <ProgressBar value={item.progress[0]} max={item.progress[1]} className="mt-2 max-w-60" tone={item.status === 'done' ? 'green' : 'navy'} />}
              </div>
              <Badge tone={STATUS[item.status][1]} dot className="col-start-2 mt-2 self-start justify-self-start sm:col-start-3 sm:mt-0">{STATUS[item.status][0]}</Badge>
            </div>
          </li>)}
        </ol>
      </Card>)}
    </div>
    <div className="mt-5 space-y-5">
      <Card id="reviewer-suggestions"><CardHeader title="Шүүмжлэгч хуваарилах санал" description="Урьдчилсан хамгаалалтад тэнцсэн, шүүмжлэгчгүй төсөлд удирдагчаас өөр, ачаалал багатай багшийг санал болгоно. Төслийн хуудсаар баталгаажуулж томилно." />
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
