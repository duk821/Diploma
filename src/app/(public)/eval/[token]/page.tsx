'use client'

// Гадны комиссын гишүүний үнэлгээний маягт: нэвтрэлтгүй, холбоос/QR-ийн токеноор. Илгээсэн оноо комиссын дундажид орно.
import { use, useState } from 'react'
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, ErrorState, Field, Input, LoadingState, Notice, PageHeader, Textarea } from '@/components/ui'
import { get, put } from '@/lib/api'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { formatScore } from '@/lib/utils'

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
            {s.data.milestone} — төсөл бүрийг шалгуурын дагуу үнэлж «Илгээх» дарна. Илгээсэн үнэлгээг засах бол нарийн бичигт хандана уу.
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
  const [scores, setScores] = useState<Record<number, string>>(() => Object.fromEntries((p.evaluation?.scores ?? []).map((x) => [x.criterion_id, String(x.score)])))
  const [feedback, setFeedback] = useState(p.evaluation?.feedback ?? '')
  const [open, setOpen] = useState(false)
  const { run, busy } = useAction()
  const total = p.criteria.reduce((a, c) => a + (Number(scores[c.id]) || 0), 0)
  const max = p.criteria.reduce((a, c) => a + c.max_score, 0)
  const complete = p.criteria.every((c) => scores[c.id] !== undefined && scores[c.id] !== '')
  async function save(submit: boolean) {
    const body = { feedback, submit, scores: p.criteria.filter((c) => scores[c.id] !== undefined && scores[c.id] !== '').map((c) => ({ criterion_id: c.id, score: Number(scores[c.id]) })) }
    const r = await run(submit ? 'submit' : 'draft', () => put<Form>(`/public/eval/${encodeURIComponent(token)}/projects/${p.id}`, body), submit ? 'Үнэлгээ илгээгдлээ.' : 'Ноорог хадгалагдлаа.')
    if (r) onSaved(r)
  }
  return (
    <Card>
      <CardHeader
        title={p.title}
        description={[p.members, p.slot && `${time(p.slot.starts_at)}${p.slot.room ? ` · ${p.slot.room} өрөө` : ''}`].filter(Boolean).join(' · ')}
        actions={submitted ? <Badge tone="green">Илгээсэн · {formatScore(total)}/{max}</Badge> : <Button size="sm" variant={open ? 'ghost' : 'secondary'} onClick={() => setOpen(!open)}>{open ? 'Хураах' : p.evaluation ? 'Үргэлжлүүлэх' : 'Үнэлэх'}</Button>}
      />
      {open && !submitted && (
        <CardBody>
          <form onSubmit={(e) => { e.preventDefault(); save(true) }} className="space-y-4">
            <fieldset disabled={!!busy} className="space-y-4">
              {p.criteria.map((c) => (
                <div key={c.id} className="rounded-lg border border-line p-3">
                  <Field label={`${c.name} (0–${c.max_score})`} required>
                    {(id) => <Input id={id} type="number" inputMode="decimal" required min={0} max={c.max_score} step="0.5" value={scores[c.id] ?? ''} onChange={(e) => setScores({ ...scores, [c.id]: e.target.value })} />}
                  </Field>
                  {c.description && <p className="mt-2 text-[13px] text-slate-500">{c.description}</p>}
                  {c.rubric.length > 0 && (
                    <ul className="mt-2 space-y-1 text-[13px] text-slate-600">
                      {c.rubric.map((r) => <li key={r.label}><span className="font-semibold">{r.label} ({formatScore(r.min_score)}–{formatScore(r.max_score)}):</span> {r.description}</li>)}
                    </ul>
                  )}
                </div>
              ))}
              <Field label="Санал, зөвлөмж">{(id) => <Textarea id={id} maxLength={4000} value={feedback} onChange={(e) => setFeedback(e.target.value)} />}</Field>
            </fieldset>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-semibold">Нийт: {formatScore(total)} / {max}</span>
              <Button type="button" variant="secondary" loading={busy === 'draft'} disabled={!!busy} onClick={() => save(false)}>Ноорог хадгалах</Button>
              <Button type="submit" loading={busy === 'submit'} disabled={!!busy || !complete}>Илгээх</Button>
            </div>
          </form>
        </CardBody>
      )}
    </Card>
  )
}
