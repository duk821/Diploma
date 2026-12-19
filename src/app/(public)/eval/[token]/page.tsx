'use client'

// Гадны комиссын гишүүний үнэлгээний маягт: нэвтрэлтгүй, холбоос/QR-ийн токеноор. Илгээсэн оноо комиссын дундажид орно.
import { use, useState } from 'react'
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, LoadingState, Notice, PageHeader, Textarea } from '@/components/ui'
import { get, put } from '@/lib/api'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { formatScore, toTen } from '@/lib/utils'
import { levelLabel, LevelPicker, MAX_LEVEL, rubricLevel, toLevel, toScore, weightedLevel } from '@/components/RubricLevel'

type Criterion = { id: number; name: string; description: string | null; max_score: number; rubric: { label: string; min_score: number; max_score: number; description: string | null }[] }
type Project = {
  id: number
  title: string
  members: string
  slot: { starts_at: string; ends_at: string; room: string | null } | null
  criteria: Criterion[]
  evaluation: { status: 'draft' | 'submitted'; feedback: string; scores: { criterion_id: number; score: number }[] } | null
}
type Form = { member: { full_name: string; organization: string | null }; milestone: string; projects: Project[] }

const time = (iso: string) => new Date(iso).toLocaleString('mn-MN', { timeZone: 'Asia/Ulaanbaatar', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

export default function ExternalEvalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const s = useAsync(() => get<Form>(`/public/eval/${encodeURIComponent(token)}`), [token])
  return (
    <main className="mx-auto min-h-screen max-w-4xl space-y-6 px-4 py-8">
      <PageHeader title="СЭЗИС · Дипломын хамгаалалтын үнэлгээ" />
      {s.loading ? <LoadingState /> : s.error ? <ErrorState error={s.error} onRetry={s.reload} /> : s.data && (
        <>
          <Notice title={`${s.data.member.full_name}${s.data.member.organization ? ` · ${s.data.member.organization}` : ''}`}>
            {s.data.milestone} — төсөл бүрийг шалгуурын дагуу үнэлж Илгээх дарна. Илгээсэн үнэлгээг засах бол нарийн бичигт хандана уу.
          </Notice>
          {s.data.projects.length
            ? s.data.projects.map((p) => <ProjectCard key={p.id} token={token} p={p} onSaved={s.setData} />)
            : <EmptyState title="Үнэлэх төсөл одоогоор алга" />}
        </>
      )}
    </main>
  )
}

function ProjectCard({ token, p, onSaved }: { token: string; p: Project; onSaved: (f: Form) => void }) {
  const submitted = p.evaluation?.status === 'submitted'
  const [scores, setScores] = useState<Record<number, string>>(() =>
    Object.fromEntries((p.evaluation?.scores ?? []).map((x) => [x.criterion_id, toLevel(x.score, p.criteria.find((c) => c.id === x.criterion_id)?.max_score ?? MAX_LEVEL)])),
  )
  const [feedback, setFeedback] = useState(p.evaluation?.feedback ?? '')
  const [open, setOpen] = useState(false)
  const { run, busy } = useAction()
  const avg = weightedLevel(p.criteria.map((c) => ({ level: scores[c.id] ?? '', max: c.max_score })))
  const complete = p.criteria.every((c) => scores[c.id] !== undefined && scores[c.id] !== '')
  async function save(submit: boolean) {
    const body = { feedback, submit, scores: p.criteria.filter((c) => scores[c.id] !== undefined && scores[c.id] !== '').map((c) => ({ criterion_id: c.id, score: toScore(Number(scores[c.id]), c.max_score) })) }
    const r = await run(submit ? 'submit' : 'draft', () => put<Form>(`/public/eval/${encodeURIComponent(token)}/projects/${p.id}`, body), submit ? 'Үнэлгээ илгээгдлээ.' : 'Ноорог хадгалагдлаа.')
    if (r) onSaved(r)
  }
  return (
    <Card>
      <CardHeader
        // Ижил нэртэй сэдвийг хоёр оюутан тус тусдаа хийж болно: нэр ил харагдаж байж ялгагдана. Баг нэг үнэлгээтэй.
        title={
          <>
            {p.title}
            <span className="mt-0.5 block text-sm font-semibold text-brand-700">{p.members.includes(', ') ? 'Баг' : 'Оюутан'}: {p.members}</span>
          </>
        }
        description={p.slot && `${time(p.slot.starts_at)}${p.slot.room ? ` · ${p.slot.room} өрөө` : ''}`}
        actions={submitted ? <Badge tone="green">Илгээсэн · {avg ?? '—'}/{MAX_LEVEL}</Badge> : <Button size="sm" variant={open ? 'ghost' : 'secondary'} onClick={() => setOpen(!open)}>{open ? 'Хураах' : p.evaluation ? 'Үргэлжлүүлэх' : 'Үнэлэх'}</Button>}
      />
      {open && !submitted && (
        <CardBody>
          <form onSubmit={(e) => { e.preventDefault(); save(true) }} className="space-y-4">
            <fieldset disabled={!!busy} className="space-y-4">
              {p.criteria.map((c) => (
                <div key={c.id} className="rounded-lg border border-line p-3">
                  <p className="mb-1.5 text-sm font-semibold text-heading">{c.name} <span className="font-normal text-slate-500">· 0–4</span></p>
                  <LevelPicker label={c.name} rubric={c.rubric} max={c.max_score} value={scores[c.id] ?? ''} onChange={(v) => setScores({ ...scores, [c.id]: v })} />
                  {scores[c.id] && <p className="mt-1 text-xs text-slate-500">{levelLabel(Number(scores[c.id]), c.rubric, c.max_score)}</p>}
                  {c.description && <p className="mt-2 text-[13px] text-slate-500">{c.description}</p>}
                  {c.rubric.length > 0 && (
                    <ul className="mt-2 space-y-1 text-[13px] text-slate-600">
                      {c.rubric.map((r) => <li key={r.label}><span className="font-semibold">{rubricLevel(r, c.max_score)} · {r.label}{r.description && ':'}</span> {r.description}</li>)}
                    </ul>
                  )}
                </div>
              ))}
              <Field label="Санал, зөвлөмж">{(id) => <Textarea id={id} maxLength={4000} value={feedback} onChange={(e) => setFeedback(e.target.value)} />}</Field>
            </fieldset>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-semibold">Жинлэсэн дундаж оноо: {avg ?? '—'} / {MAX_LEVEL} (10 онооноос {formatScore(toTen(avg, MAX_LEVEL))})</span>
              <Button type="button" variant="secondary" loading={busy === 'draft'} disabled={!!busy} onClick={() => save(false)}>Ноорог хадгалах</Button>
              <Button type="submit" loading={busy === 'submit'} disabled={!!busy || !complete}>Илгээх</Button>
            </div>
          </form>
        </CardBody>
      )}
    </Card>
  )
}
