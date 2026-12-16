'use client'

// Санал асуулга: эрхлэгч асуулга үүсгэж, үр дүнгийн самбар харна; төгсөгч оюутан, багш нар хариулна.
import { useState } from 'react'
import { MessageSquareText, Plus, Trash2 } from 'lucide-react'
import { useUser } from '@/components/auth'
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader, ProgressBar, Select, Textarea } from '@/components/ui'
import { get, patch, post, put } from '@/lib/api'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { cn } from '@/lib/utils'

type Kind = 'rating' | 'text'
interface Question { text: string; kind: Kind }
interface Survey { id: number; title: string; audience: 'student' | 'teacher'; questions: Question[]; is_open: boolean; responses?: number; eligible?: number; answered?: boolean }
type ResultQ = Question & { avg?: number | null; dist?: number[]; texts?: string[] }
interface Results { title: string; responses: number; questions: ResultQ[] }

const AUDIENCE = { student: 'Төгсөгч оюутан', teacher: 'Багш нар' }
const TEMPLATES: Record<'student' | 'teacher', Question[]> = {
  student: [
    { text: 'Дипломын ажлаа бичихэд ментор багшаас хангалттай зөвлөгөө авсан уу?', kind: 'rating' },
    { text: 'Сэдэв сонголт, батлах үйл явц ойлгомжтой байсан уу?', kind: 'rating' },
    { text: 'Үзлэг, хамгаалалтын хуваарь, шаардлага тодорхой байсан уу?', kind: 'rating' },
    { text: 'Үнэлгээний рубрик шударга, ойлгомжтой байсан уу?', kind: 'rating' },
    { text: 'Дипломын ажлын явцад тулгарсан хамгийн том бэрхшээл юу байсан бэ?', kind: 'text' },
    { text: 'Сайжруулах санал', kind: 'text' },
  ],
  teacher: [
    { text: 'Хариуцсан ажлын (ментор багш, шүүмж, комисс) ачаалал тохиромжтой байсан уу?', kind: 'rating' },
    { text: 'Оюутнуудын дипломын ажлын чанарт хэр сэтгэл хангалуун байна вэ?', kind: 'rating' },
    { text: 'Тэнхимийн зохион байгуулалт, мэдээлэл хангалттай байсан уу?', kind: 'rating' },
    { text: 'Систем ашиглахад хялбар байсан уу?', kind: 'rating' },
    { text: 'Оюутнууд аль хэсэгт сул байна вэ?', kind: 'text' },
    { text: 'Сайжруулах санал', kind: 'text' },
  ],
}

export default function SurveysPage() {
  const user = useUser()
  return user.role === 'head' ? <HeadView /> : <RespondView />
}

// ---------------------------------------------------------------- Эрхлэгч: үүсгэх + үр дүнгийн самбар
function HeadView() {
  const s = useAsync(() => get<{ surveys: Survey[] }>('/surveys'))
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState<number | null>(null)
  const { run, busy } = useAction()
  if (s.loading && !s.data) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const list = s.data.surveys
  const current = selected ?? list[0]?.id ?? null
  return (
    <>
      <PageHeader
        title="Санал асуулга"
        description="Улирал бүр төгсөгч оюутан, багш нараас дипломын ажил, хариуцсан ажлын талаар асуулга авч, үр дүнг харна."
        actions={!creating && <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>Шинэ асуулга</Button>}
      />
      {creating && <CreateCard onDone={(id) => { setCreating(false); if (id) { setSelected(id); s.reload() } }} />}
      {!list.length && !creating ? (
        <EmptyState icon={<MessageSquareText className="size-5" />} title="Энэ улиралд асуулга алга" description="«Шинэ асуулга» дарж загвараас эхлүүлнэ үү." />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
          <div className="space-y-2">
            {list.map((v) => (
              <button key={v.id} type="button" onClick={() => setSelected(v.id)} aria-current={current === v.id ? 'true' : undefined}
                className={cn('panel w-full p-4 text-left', current === v.id && 'ring-2 ring-brand-600')}>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium text-navy-900">{v.title}</p>
                  <Badge tone={v.is_open ? 'green' : 'slate'}>{v.is_open ? 'Нээлттэй' : 'Хаагдсан'}</Badge>
                </div>
                <p className="mt-1 text-xs text-slate-500">{AUDIENCE[v.audience]} · {v.responses}/{v.eligible} хариулсан</p>
                <ProgressBar className="mt-2" value={v.responses ?? 0} max={v.eligible ?? 0} />
              </button>
            ))}
          </div>
          {current && (() => {
            const v = list.find((x) => x.id === current)!
            return (
              <div className="space-y-4">
                <div className="flex justify-end">
                  <Button variant="secondary" loading={busy === 'open'} onClick={async () => { if (await run('open', () => patch(`/surveys/${v.id}`, { is_open: !v.is_open }))) s.reload() }}>
                    {v.is_open ? 'Асуулга хаах' : 'Дахин нээх'}
                  </Button>
                </div>
                <ResultsView key={`${v.id}:${v.responses}`} id={v.id} />
              </div>
            )
          })()}
        </div>
      )}
    </>
  )
}

function CreateCard({ onDone }: { onDone: (id?: number) => void }) {
  const [audience, setAudience] = useState<'student' | 'teacher'>('student')
  const [title, setTitle] = useState('Төгсөгч оюутны санал асуулга')
  const [questions, setQuestions] = useState<Question[]>(TEMPLATES.student)
  const { run, busy, fields } = useAction()
  const setQ = (i: number, q: Partial<Question>) => setQuestions(questions.map((x, j) => (j === i ? { ...x, ...q } : x)))
  return (
    <Card className="mb-6">
      <CardHeader title="Шинэ асуулга" description="Загвар асуултуудыг засаж, нэмж хасаж болно. Идэвхтэй улиралд хамаарна." />
      <CardBody className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Гарчиг" error={fields.title}>{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />}</Field>
          <Field label="Хэнээс авах">
            {(id) => (
              <Select id={id} value={audience} onChange={(e) => {
                const a = e.target.value as 'student' | 'teacher'
                setAudience(a)
                setQuestions(TEMPLATES[a])
                setTitle(a === 'student' ? 'Төгсөгч оюутны санал асуулга' : 'Багш нарын санал асуулга')
              }}>
                <option value="student">{AUDIENCE.student}</option>
                <option value="teacher">{AUDIENCE.teacher}</option>
              </Select>
            )}
          </Field>
        </div>
        <ol className="space-y-2">
          {questions.map((q, i) => (
            <li key={i} className="flex gap-2">
              <span className="w-6 pt-2 text-sm text-slate-500 tabular">{i + 1}.</span>
              <Input aria-label={`${i + 1}-р асуулт`} value={q.text} onChange={(e) => setQ(i, { text: e.target.value })} maxLength={500} />
              <Select aria-label="Төрөл" className="w-40" value={q.kind} onChange={(e) => setQ(i, { kind: e.target.value as Kind })}>
                <option value="rating">Үнэлгээ 1–5</option>
                <option value="text">Текст</option>
              </Select>
              <Button variant="ghost" aria-label="Асуулт хасах" onClick={() => setQuestions(questions.filter((_, j) => j !== i))}><Trash2 className="size-4" /></Button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap justify-between gap-2">
          <Button variant="secondary" icon={<Plus className="size-4" />} disabled={questions.length >= 30} onClick={() => setQuestions([...questions, { text: '', kind: 'rating' }])}>Асуулт нэмэх</Button>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onDone()}>Болих</Button>
            <Button loading={busy === 'create'} onClick={async () => {
              const r = await run('create', () => post<{ id: number }>('/surveys', { title, audience, questions }), 'Асуулга нээгдлээ.')
              if (r) onDone(r.id)
            }}>Нээх</Button>
          </div>
        </div>
      </CardBody>
    </Card>
  )
}

function ResultsView({ id }: { id: number }) {
  const s = useAsync(() => get<Results>(`/surveys/${id}/results`), [id])
  if (s.loading && !s.data) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const d = s.data
  const ratings = d.questions.filter((q) => q.kind === 'rating' && q.avg != null)
  const overall = ratings.length ? ratings.reduce((a, q) => a + (q.avg ?? 0), 0) / ratings.length : null
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="panel p-5"><p className="text-sm text-slate-500">Хариулсан</p><p className="mt-2 font-display text-2xl font-semibold tabular">{d.responses}</p></div>
        <div className="panel p-5"><p className="text-sm text-slate-500">Нийт дундаж (1–5)</p><p className="mt-2 font-display text-2xl font-semibold tabular">{overall == null ? '—' : overall.toFixed(2)}</p></div>
      </div>
      {d.questions.map((q, i) => (
        <Card key={i}>
          <CardHeader title={`${i + 1}. ${q.text}`} description={q.kind === 'rating' ? (q.avg == null ? 'Хариулт алга' : `Дундаж ${q.avg} / 5`) : `${q.texts?.length ?? 0} хариулт`} />
          <CardBody>
            {q.kind === 'rating' ? (
              <div className="space-y-1.5">
                {[5, 4, 3, 2, 1].map((n) => {
                  const count = q.dist?.[n - 1] ?? 0
                  return (
                    <div key={n} className="flex items-center gap-3 text-sm">
                      <span className="w-4 tabular text-slate-500">{n}</span>
                      <ProgressBar className="h-2" value={count} max={d.responses} tone={n >= 4 ? 'green' : n <= 2 ? 'red' : 'navy'} />
                      <span className="w-8 text-right tabular">{count}</span>
                    </div>
                  )
                })}
              </div>
            ) : q.texts?.length ? (
              <ul className="max-h-64 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-slate-700">{q.texts.map((t, j) => <li key={j}>{t}</li>)}</ul>
            ) : <p className="text-sm text-slate-500">Хариулт алга.</p>}
          </CardBody>
        </Card>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- Оюутан, багш: хариулах
function RespondView() {
  const s = useAsync(() => get<{ surveys: Survey[] }>('/surveys'))
  if (s.loading && !s.data) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  return (
    <>
      <PageHeader title="Санал асуулга" description="Тэнхимээс авч буй асуулгад хариулна уу. Хариулт нэргүйгээр нэгтгэгдэнэ." />
      {!s.data.surveys.length ? (
        <EmptyState icon={<MessageSquareText className="size-5" />} title="Танд хариулах асуулга алга" />
      ) : (
        <div className="space-y-6">{s.data.surveys.map((v) => <AnswerCard key={v.id} survey={v} onDone={s.reload} />)}</div>
      )}
    </>
  )
}

function AnswerCard({ survey, onDone }: { survey: Survey; onDone: () => void }) {
  const [answers, setAnswers] = useState<(number | string)[]>(survey.questions.map((q) => (q.kind === 'rating' ? 0 : '')))
  const { run, busy } = useAction()
  const set = (i: number, v: number | string) => setAnswers(answers.map((a, j) => (j === i ? v : a)))
  const missing = survey.questions.some((q, i) => q.kind === 'rating' && !answers[i])
  return (
    <Card>
      <CardHeader title={survey.title} actions={survey.answered && <Badge tone="green" dot>Хариулсан</Badge>} />
      <CardBody className="space-y-5">
        {survey.questions.map((q, i) => (
          <fieldset key={i}>
            <legend className="mb-2 text-sm font-medium text-navy-900">{i + 1}. {q.text}</legend>
            {q.kind === 'rating' ? (
              <div className="flex gap-2" role="radiogroup">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={answers[i] === n} onClick={() => set(i, n)}
                    className={cn('size-10 rounded-lg border text-sm font-semibold tabular', answers[i] === n ? 'border-brand-600 bg-brand-600 text-white' : 'border-line hover:bg-muted')}>
                    {n}
                  </button>
                ))}
                <span className="self-center text-xs text-slate-500">1 — муу, 5 — маш сайн</span>
              </div>
            ) : (
              <Textarea aria-label={q.text} rows={3} maxLength={2000} value={answers[i] as string} onChange={(e) => set(i, e.target.value)} />
            )}
          </fieldset>
        ))}
        <div className="flex justify-end">
          <Button disabled={missing} loading={busy === 'send'} onClick={async () => {
            if (await run('send', () => put(`/surveys/${survey.id}/response`, { answers }), 'Хариулт илгээгдлээ. Баярлалаа!')) onDone()
          }}>{survey.answered ? 'Шинэчлэх' : 'Илгээх'}</Button>
        </div>
      </CardBody>
    </Card>
  )
}
