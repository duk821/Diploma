'use client'

// Сэдэв боловсруулах, хэлэлцэх (design.html pg-topics; logic.docx 4.6, 5.1).
// Багш нар: бүх төлөв, хэлэлцүүлэг, хүсэлт гаргасан оюутнууд. Оюутан: нээлттэй + өөрийн сэдэв.
import { useRouter } from 'next/navigation'
import { use, useEffect, useState } from 'react'
import { AlertTriangle, ChevronDown, LayoutGrid, List, MessageSquare, Plus, Search, Users } from 'lucide-react'
import { useUser } from '@/components/auth'
import { TopicDialog } from '@/components/TopicDialog'
import { OrgLinksDialog } from '@/components/OrgLinksDialog'
import { EMPTY_TOPIC, TopicFields } from '@/components/TopicForm'
import { Avatar, Badge, Button, Dialog, EmptyState, ErrorState, Input, LoadingState, PageHeader, Select, Tabs } from '@/components/ui'
import { get, post } from '@/lib/api'
import { approvePct, THESIS_TYPE_INFO, TOPIC_STATUS, VOTE_PASS_PCT } from '@/lib/labels'
import type { Project, ProjectDetail, ThesisType, Topic } from '@/lib/types'
import { ProjectView } from '@/components/ProjectView'
import { PROJECT_STATUS } from '@/lib/labels'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { cn, shortName } from '@/lib/utils'

type Tab = 'all' | 'proposed' | 'open' | 'taken' | 'mine'
type View = 'list' | 'card'
const VIEW_KEY = 'dtpms.topics.view'
const TABS: Tab[] = ['all', 'proposed', 'open', 'taken', 'mine']

export default function TopicsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const raw = use(searchParams).tab as Tab | undefined
  return <Topics initialTab={raw && TABS.includes(raw) ? raw : 'all'} />
}

function Topics({ initialTab }: { initialTab: Tab }) {
  const user = useUser()
  const router = useRouter()
  const student = user.role === 'student'
  const staff = ['advisor', 'head', 'secretary'].includes(user.role)
  const topics = useAsync(() => get<{ topics: Topic[] }>('/topics'))
  const types = useAsync(() => get<{ thesis_types: ThesisType[] }>('/thesis-types'))
  const mine = useAsync(() => (student ? get<ProjectDetail | { project: null }>('/projects/mine') : Promise.resolve({ project: null })))
  const hasProject = !!mine.data?.project

  const [tab, setTab] = useState<Tab>(initialTab)
  const [type, setType] = useState('')
  const [q, setQ] = useState('')
  const [view, setView] = useState<View>('list')
  const [rev, setRev] = useState(0) // сэдвийн цонхноос өөрчлөгдвөл хүсэлтийн самбарыг шинэчилнэ
  const [openId, setOpenId] = useState<number | null>(null)
  const [proposing, setProposing] = useState(false)
  const [orgLinks, setOrgLinks] = useState(false)
  useEffect(() => {
    if (localStorage.getItem(VIEW_KEY) === 'card') setView('card')
  }, [])
  const changeView = (v: View) => {
    setView(v)
    localStorage.setItem(VIEW_KEY, v)
  }

  const all = topics.data?.topics ?? []
  const isMine = (t: Topic) => (student ? !!t.is_mine || !!t.is_own : t.proposed_by === user.id)
  const inTab = (t: Topic, k: Tab) => (k === 'all' ? true : k === 'mine' ? isMine(t) : t.status === k)
  const needle = q.trim().toLowerCase()
  const base = all.filter(
    (t) => (!type || t.thesis_type === type) && (!needle || `${t.title} ${t.title_en ?? ''} ${t.proposed_by_name} ${t.thesis_type_name} ${t.organization ?? ''}`.toLowerCase().includes(needle)),
  )
  const list = base.filter((t) => inTab(t, tab))
  const tabItems = (student ? (['all', 'open', 'mine'] as Tab[]) : TABS).map((k) => ({
    value: k,
    label: { all: 'Бүгд', proposed: 'Хэлэлцүүлэгт', open: 'Нээлттэй', taken: 'Сонгогдсон', mine: 'Миний' }[k],
    count: k === 'mine' ? undefined : base.filter((t) => inTab(t, k)).length,
  }))

  return (
    <>
      <PageHeader
        title="Сэдэв боловсруулах, хэлэлцэх"
        actions={
          <>
          {['head', 'secretary'].includes(user.role) && <Button variant="secondary" onClick={() => setOrgLinks(true)}>Байгууллагад холбоос</Button>}
          {(staff || student) && (
            <Button
              icon={<Plus className="size-4" />}
              onClick={() => setProposing(true)}
            >
              Сэдэв санал болгох
            </Button>
          )}
          </>
        }
      />
      <div className="relative mb-3">
        <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" aria-hidden="true" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Сэдэв, багш, чиглэлээр хайх" aria-label="Сэдэв хайх" className="pl-9" />
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Төрлөөр шүүх" className="w-full sm:w-56">
          <option value="">Бүх төрөл</option>
          {(types.data?.thesis_types ?? []).map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}
        </Select>
        <Tabs value={tab} onChange={setTab} items={tabItems} label="Сэдвийн төлөв" />
        {/* Нэг товч: дарах бүрт жагсаалт ⇄ карт; дүрс нь дараагийн харагдацыг заана */}
        <button
          type="button"
          onClick={() => changeView(view === 'list' ? 'card' : 'list')}
          aria-label={view === 'list' ? 'Карт хэлбэрээр харах' : 'Жагсаалтаар харах'}
          title={view === 'list' ? 'Карт хэлбэрээр харах' : 'Жагсаалтаар харах'}
          className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg bg-muted px-3 text-sm font-medium text-slate-700 transition-colors hover:text-navy-950"
        >
          {view === 'list' ? <LayoutGrid className="size-4" aria-hidden="true" /> : <List className="size-4" aria-hidden="true" />}
          {view === 'list' ? 'Карт' : 'Жагсаалт'}
        </button>
      </div>

      {student && !!types.data?.thesis_types.length && (
        <details open={!hasProject} className="mb-5 rounded-lg border border-line bg-surface">
          <summary className="cursor-pointer px-4 py-3 text-sm font-bold text-navy-950">Сэдвийн ангиллууд юу хийдэг вэ?</summary>
          {/* Ангилал бүрийн тайлбар гарчиг дээр дарахад л нээгдэнэ */}
          <div className="grid items-start gap-3 px-4 pb-4 sm:grid-cols-2">
            {types.data.thesis_types.map((t) => (
              <details key={t.code} className="group rounded-lg bg-paper">
                <summary className="flex cursor-pointer list-none items-center gap-2 p-3 [&::-webkit-details-marker]:hidden">
                  <ChevronDown className="size-4 shrink-0 -rotate-90 text-slate-400 transition-transform group-open:rotate-0" aria-hidden="true" />
                  <span className="flex-1 text-sm font-semibold text-navy-950">{t.name}</span>
                  <span className="text-xs text-slate-500">{t.min_members === t.max_members ? `${t.max_members} оюутан` : `${t.min_members}–${t.max_members} оюутан`}</span>
                </summary>
                <p className="px-3 pb-3 pl-9 text-sm text-slate-600">{THESIS_TYPE_INFO[t.code]}</p>
              </details>
            ))}
          </div>
        </details>
      )}
      {['head', 'secretary'].includes(user.role) && <RequestsPanel key={rev} onChanged={topics.reload} />}
      {topics.loading ? (
        <LoadingState />
      ) : topics.error ? (
        <ErrorState error={topics.error} onRetry={topics.reload} />
      ) : list.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface">
          <EmptyState
            title="Сэдэв олдсонгүй"
            description={student && !all.length ? 'Тэнхим нийтэлсэн нээлттэй сэдэв одоогоор алга. Өөрийн сэдвээ санал болгож болно.' : 'Шүүлтүүрээ өөрчилж үзнэ үү.'}
          />
        </div>
      ) : view === 'list' ? (
        <div className="rounded-lg border border-line">
          <div className="overflow-x-auto rounded-lg">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm [&_tbody_tr:hover]:bg-muted [&_tbody_tr:nth-child(odd)]:bg-paper">
              <thead>
                <tr>
                  <th className="border-b border-line bg-surface px-3 py-4 text-sm font-bold text-navy-950">Сэдэв</th>
                  <th className="w-[180px] border-b border-line bg-surface px-3 py-4 text-sm font-bold text-navy-950">Төрөл</th>
                  <th className="w-[200px] border-b border-line bg-surface px-3 py-4 text-sm font-bold text-navy-950">Санал болгосон хүн</th>
                  <th className="w-[120px] border-b border-line bg-surface px-3 py-4 text-right text-sm font-bold text-navy-950">Үйлдэл</th>
                </tr>
              </thead>
              <tbody>
                {list.map((t) => (
                  <tr key={t.id} className={cn(passed(t) && '!bg-emerald-500/10')}>
                    <td className="border-b border-line px-3 py-4 align-middle">
                      <button type="button" onClick={() => setOpenId(t.id)} className="text-left font-semibold text-navy-900 hover:text-brand-700 hover:underline">
                        {t.title}
                      </button>
                      <TopicBadges t={t} mine={isMine(t)} />
                    </td>
                    <td className="border-b border-line px-3 py-4 align-middle text-slate-700">{t.thesis_type_name}</td>
                    <td className="border-b border-line px-3 py-4 align-middle">
                      <Proposer t={t} />
                    </td>
                    <td className="border-b border-line px-3 py-4 text-right align-middle">
                      <ViewButton onClick={() => setOpenId(t.id)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((t) => (
            <article key={t.id} className={cn('flex flex-col rounded-lg border bg-surface p-4 transition-shadow hover:shadow-lift', passed(t) ? 'border-emerald-500/60' : 'border-line')}>
              <button type="button" onClick={() => setOpenId(t.id)} className="text-left font-semibold text-navy-900 hover:text-brand-700 hover:underline">
                {t.title}
              </button>
              <p className="mt-1 text-xs text-slate-500">{t.thesis_type_name}</p>
              <TopicBadges t={t} mine={isMine(t)} />
              {t.objective && <p className="mt-3 line-clamp-3 text-sm text-slate-600">{t.objective}</p>}
              <div className="mt-auto flex items-center justify-between gap-3 pt-4">
                <Proposer t={t} />
                <ViewButton onClick={() => setOpenId(t.id)} />
              </div>
            </article>
          ))}
        </div>
      )}

      {orgLinks && <OrgLinksDialog onClose={() => setOrgLinks(false)} />}
      <TopicDialog
        id={openId}
        hasProject={hasProject}
        onClose={() => setOpenId(null)}
        onChanged={() => {
          topics.reload()
          setRev((n) => n + 1)
        }}
        onChosen={() => router.push('/my-project')}
      />
      <ProposeDialog open={proposing} student={student} onClose={() => setProposing(false)} onDone={topics.reload} />
    </>
  )
}

function TopicBadges({ t, mine }: { t: Topic; mine: boolean }) {
  const s = TOPIC_STATUS[t.status]
  const requested = t.status === 'open' && t.request_status && t.request_status !== 'approved'
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      <Badge tone={s.tone} dot>{s.label}</Badge>
      {requested && <Badge tone="amber">Хүсэлт ирсэн</Badge>}
      {t.status === 'proposed' && t.votes && <VoteBadge t={t} />}
      {t.students && (
        <span className="inline-flex items-center gap-1 text-xs text-slate-500" title={t.students}>
          <Users className="size-3.5" aria-hidden="true" /> {t.students.split(', ').length}
        </span>
      )}
      {!!t.comment_count && (
        <span className="inline-flex items-center gap-1 text-xs text-slate-500" title="Хэлэлцүүлгийн сэтгэгдэл">
          <MessageSquare className="size-3.5" aria-hidden="true" /> {t.comment_count}
        </span>
      )}
      {!!t.similar?.length && (
        <span className="inline-flex items-center gap-1 text-xs text-accent-600" title={t.similar.map((x) => x.title).join('\n')}>
          <AlertTriangle className="size-3.5" aria-hidden="true" /> Давхцаж магадгүй
        </span>
      )}
      {mine && <Badge tone="blue">Миний</Badge>}
    </div>
  )
}

/** Багш нарын саналын дүн: зөвшөөрсөн ≥70% бол ногооноор ялгарна. */
const passed = (t: Topic) => t.status === 'proposed' && (approvePct(t.votes) ?? 0) >= VOTE_PASS_PCT

function VoteBadge({ t }: { t: Topic }) {
  const v = t.votes!
  const pct = approvePct(v)
  const n = v.approve + v.revise + v.reject
  if (pct === null) return <Badge tone="slate">Санал алга</Badge>
  return (
    <span title={`Зөвшөөрөх ${v.approve} · Сайжруулах ${v.revise} · Татгалзах ${v.reject}`}>
      <Badge tone={pct >= VOTE_PASS_PCT ? 'green' : pct >= 40 ? 'amber' : 'red'}>Санал {v.approve}/{n} · {pct}%</Badge>
    </span>
  )
}

function Proposer({ t }: { t: Topic }) {
  return (
    <div className="flex items-center gap-2">
      <Avatar name={t.proposed_by_name} />
      <span className="leading-tight">
        <span className="block text-slate-700">{shortName(t.proposed_by_name)}</span>
        {/* Оюутанд proposed_by_role ирэхгүй */}
        {t.proposed_by_role && (
          <span className={cn('text-xs', t.proposed_by_role === 'student' ? 'text-accent-600' : 'text-slate-500')}>
            {t.proposed_by_role === 'student' ? 'Оюутан' : t.proposed_by_role === 'organization' ? 'Байгууллага' : 'Багш'}
          </span>
        )}
      </span>
    </div>
  )
}

function ViewButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex h-[30px] items-center rounded-lg bg-brand-50 px-3.5 text-xs font-semibold text-brand-700 hover:bg-brand-100">
      Харах
    </button>
  )
}

/** Багш: POST /topics (хэлэлцүүлэгт). Оюутан: POST /projects { topic, member_codes } (шууд тэнхимд). */
/** Оюутны төслийн хүсэлтүүд: сэдвийн сан дээрээс шийдвэрлэнэ; батлагдвал «Төслүүд» хэсэгт орно. */
function RequestsPanel({ onChanged }: { onChanged: () => void }) {
  const s = useAsync(() => get<{ projects: Project[] }>('/projects'))
  const [detail, setDetail] = useState<ProjectDetail | null>(null)
  const { run } = useAction()
  const pending = (s.data?.projects ?? []).filter((p) => p.status === 'submitted' || p.status === 'revision_requested')
  if (!pending.length) return null
  const open = async (id: number) => { const d = await run(`p${id}`, () => get<ProjectDetail>(`/projects/${id}`)); if (d) setDetail(d) }
  const changed = (d: ProjectDetail) => { setDetail(d); s.reload(); onChanged() }
  return (
    <section className="panel mb-5">
      <div className="border-b border-line px-5 py-3"><h2 className="text-base font-bold text-heading">Төслийн хүсэлтүүд <Badge tone="amber">{pending.length}</Badge></h2>
        <p className="text-[13px] text-slate-500">Оюутны сонгосон эсвэл санал болгосон сэдэв. Батлагдсан хүсэлт «Төслүүд» хэсэгт орно.</p></div>
      <ul className="divide-y divide-line">
        {pending.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-heading">{p.title}</p>
              <p className="text-xs text-slate-500">{p.members.map((m) => `${m.full_name} ${m.student_code}`).join(', ')}</p>
            </div>
            <Badge tone={PROJECT_STATUS[p.status].tone}>{PROJECT_STATUS[p.status].label}</Badge>
            <Button size="sm" onClick={() => open(p.id)}>Шийдвэрлэх</Button>
          </li>
        ))}
      </ul>
      <Dialog open={detail !== null} onClose={() => setDetail(null)} size="xl" title={detail?.project.title ?? ''}>
        {detail && <ProjectView detail={detail} onChange={changed} />}
      </Dialog>
    </section>
  )
}

function ProposeDialog({ open, student, onClose, onDone }: { open: boolean; student: boolean; onClose: () => void; onDone: () => void }) {
  const { run, busy, fields } = useAction()
  const [form, setForm] = useState(EMPTY_TOPIC)
  const topicFields = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k.replace(/^topic\./, ''), v]))

  async function save() {
    const r = await run('save', () => post('/topics', form), student ? 'Сэдэв таны сэдвийн санд нэмэгдлээ.' : 'Сэдэв хэлэлцүүлэгт нэмэгдлээ.')
    if (!r) return
    setForm(EMPTY_TOPIC)
    onClose()
    onDone()
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Сэдэв санал болгох"
      description={
        student
          ? 'Хэдэн ч сэдэв нэмж болно; зөвхөн танд харагдана. Аль нэгийг нь нээж «Хүсэлт илгээх» дарахад тэнхимд очно; батлагдвал төсөл болно.'
          : 'Сэдэв эхлээд «Хэлэлцүүлэгт» орно (зөвхөн багш нарт). Тэнхим нийтэлсний дараа оюутанд харагдана.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy === 'save'}>Болих</Button>
          <Button loading={busy === 'save'} onClick={save}>Хадгалах</Button>
        </>
      }
    >
      <div className="space-y-4">
        <TopicFields form={form} setForm={setForm} fields={topicFields} />
      </div>
    </Dialog>
  )
}
