'use client'

// Төслийн хуудасны P8 хэсгүүд (logic.docx 4.8): ажлын төлөвлөгөө, хамгаалалтын бэлтгэл ба бэлэн байдал.
import { useState } from 'react'
import { CheckCircle2, Circle, Save, Send, Undo2 } from 'lucide-react'
import { isSecretary, useUser } from '@/components/auth'
import { Badge, Button, Card, CardBody, CardHeader, Dialog, ErrorState, Field, Input, LoadingState, Notice, Textarea } from '@/components/ui'
import { get, post, put } from '@/lib/api'
import type { Tone } from '@/components/ui'
import type { Defense, PlanStatus } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { formatDateTime, formatScore } from '@/lib/utils'

const PLAN_STATUS: Record<PlanStatus | 'none', { label: string; tone: Tone }> = {
  none: { label: 'Бөглөөгүй', tone: 'slate' },
  draft: { label: 'Ноорог', tone: 'slate' },
  submitted: { label: 'Ментор багш хянаж байна', tone: 'amber' },
  approved: { label: 'Батлагдсан', tone: 'green' },
  returned: { label: 'Буцаагдсан', tone: 'red' },
}
const RESULT = { passed: 'Тэнцсэн', failed: 'Тэнцээгүй' } as const

export function DefenseCards({ projectId, isMember, isAdvisor }: { projectId: number; isMember: boolean; isAdvisor: boolean }) {
  const s = useAsync(() => get<Defense>(`/projects/${projectId}/defense`), [projectId])
  const user = useUser()
  // «Хамгаалалтын бэлтгэл» ментор багшид харагдахгүй — нарийн бичиг/эрхлэгч өөрийн оюутны төсөл дээр ч (ментор байдлаар) харахгүй (2026-12).
  // Бусад төсөлд нарийн бичиг, эрхлэгч харна: урьдчилсан хамгаалалтын шийдвэр, Turnitin, хавтас, түтгэлзүүлэлт энд бүртгэгдэнэ.
  const manager = (user.role === 'head' || isSecretary(user)) && !isAdvisor
  if (s.loading) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  return (
    <>
      <PlanCard projectId={projectId} d={s.data} onChange={s.setData} isMember={isMember} isAdvisor={isAdvisor} />
      {manager && <DefenseCard projectId={projectId} d={s.data} onChange={s.setData} />}
      {isAdvisor && <ReferenceCard projectId={projectId} d={s.data} onChange={s.setData} />}
    </>
  )
}

function PlanCard({ projectId, d, onChange, isMember, isAdvisor }: { projectId: number; d: Defense; onChange: (d: Defense) => void; isMember: boolean; isAdvisor: boolean }) {
  const { run, busy, fields } = useAction()
  const plan = d.plan
  const status = plan?.status ?? 'none'
  const [content, setContent] = useState(plan?.content ?? '')
  const [returning, setReturning] = useState(false)
  const [comment, setComment] = useState('')
  const editable = isMember && (status === 'none' || status === 'draft' || status === 'returned')

  async function save(submit: boolean) {
    const r = await run(submit ? 'submit' : 'save', () => put<Defense>(`/projects/${projectId}/plan`, { content, submit }), submit ? 'Ментор багшид илгээлээ.' : 'Хадгалагдлаа.')
    if (r) onChange(r)
  }
  async function decide(decision: 'approved' | 'returned') {
    const r = await run(decision, () => post<Defense>(`/projects/${projectId}/plan/decision`, { decision, comment }), decision === 'approved' ? 'Төлөвлөгөө батлагдлаа.' : 'Буцаалаа.')
    if (r) {
      setReturning(false)
      setComment('')
      onChange(r)
    }
  }
  if (!plan && !isMember) return null
  return (
    <Card>
      <CardHeader title="Ажлын төлөвлөгөө" actions={<Badge tone={PLAN_STATUS[status].tone} dot>{PLAN_STATUS[status].label}</Badge>} />
      <CardBody className="space-y-4">
        {plan?.comment && <Notice tone={status === 'returned' ? 'red' : 'blue'} title={`Ментор багш: ${plan.decided_by_name ?? ''}`}>{plan.comment}</Notice>}
        {editable ? (
          <>
            <Field label="Төлөвлөгөө" error={fields.content} hint="Хугацаа, гүйцэтгэх ажлаар. Илгээхэд хамгийн багадаа 20 тэмдэгт.">
              {(id) => <Textarea id={id} rows={6} value={content} onChange={(e) => setContent(e.target.value)} />}
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" icon={<Save className="size-4" />} loading={busy === 'save'} onClick={() => save(false)}>Ноорог хадгалах</Button>
              <Button icon={<Send className="size-4" />} loading={busy === 'submit'} disabled={content.trim().length < 20} onClick={() => save(true)}>Ментор багшид илгээх</Button>
            </div>
          </>
        ) : plan ? (
          <p className="text-sm whitespace-pre-line text-slate-700">{plan.content}</p>
        ) : null}
        {isAdvisor && status === 'submitted' && (
          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            <Button variant="success" icon={<CheckCircle2 className="size-4" />} loading={busy === 'approved'} onClick={() => decide('approved')}>Батлах</Button>
            <Button variant="secondary" icon={<Undo2 className="size-4" />} onClick={() => setReturning(true)}>Буцаах</Button>
          </div>
        )}
      </CardBody>
      <Dialog open={returning} onClose={() => setReturning(false)} title="Төлөвлөгөөг буцаах" footer={<Button loading={busy === 'returned'} disabled={!comment.trim()} onClick={() => decide('returned')}>Буцаах</Button>}>
        <Field label="Тайлбар" required error={fields.comment}>{(id) => <Textarea id={id} value={comment} onChange={(e) => setComment(e.target.value)} />}</Field>
      </Dialog>
    </Card>
  )
}

// Ментор багш оюутандаа тодорхойлолт бичих тусдаа карт («Хамгаалалтын бэлтгэл» ментор багшид харагдахгүй).
function ReferenceCard({ projectId, d, onChange }: { projectId: number; d: Defense; onChange: (d: Defense) => void }) {
  const { run, busy, fields } = useAction()
  const [reference, setReference] = useState(d.defense?.reference ?? '')
  async function save() {
    const r = await run('ref', () => put<Defense>(`/projects/${projectId}/reference`, { reference }), 'Тодорхойлолт хадгалагдлаа.')
    if (r) onChange(r)
  }
  return (
    <Card>
      <CardHeader title="Ментор багшийн тодорхойлолт" />
      <CardBody className="space-y-2 text-sm">
        <Field label="Тодорхойлолт" error={fields.reference} hint="Хамгийн багадаа 10 тэмдэгт.">
          {(id) => <Textarea id={id} rows={5} value={reference} onChange={(e) => setReference(e.target.value)} />}
        </Field>
        <Button size="sm" icon={<Save className="size-4" />} loading={busy === 'ref'} disabled={reference.trim().length < 10} onClick={save}>Хадгалах</Button>
      </CardBody>
    </Card>
  )
}

function DefenseCard({ projectId, d, onChange }: { projectId: number; d: Defense; onChange: (d: Defense) => void }) {
  const user = useUser()
  const manager = user.role === 'head' || user.role === 'secretary'
  const { run, busy, fields } = useAction()
  const def = d.defense
  const sg = d.suggestion
  const [decision, setDecision] = useState<'passed' | 'failed' | null>(null)
  const [reason, setReason] = useState('')
  const [pct, setPct] = useState(def?.plagiarism_pct == null ? '' : String(def.plagiarism_pct))
  const [suspending, setSuspending] = useState(false)
  const [suspendReason, setSuspendReason] = useState('')

  async function call(key: string, path: string, body: unknown, msg: string, method: 'post' | 'put' = 'post') {
    const r = await run(key, () => (method === 'put' ? put<Defense>(path, body) : post<Defense>(path, body)), msg)
    if (r) onChange(r)
    return r
  }
  async function decide() {
    if (decision && (await call('pre', `/projects/${projectId}/pre-defense`, { result: decision, reason }, 'Шийдвэр хадгалагдлаа.'))) {
      setDecision(null)
      setReason('')
    }
  }

  return (
    <Card>
      <CardHeader title="Хамгаалалтын бэлтгэл" actions={<Badge tone={d.readiness.ready ? 'green' : 'amber'} dot>{d.readiness.ready ? 'Хамгаалалтад бэлэн' : 'Бэлэн биш'}</Badge>} />
      <CardBody className="space-y-5 text-sm">
        {def?.suspended_at ? (
          <Notice tone="red" title="Төсөл түтгэлзсэн">
            {def.suspended_reason}
            <span className="block text-slate-500">{def.suspended_by_name} · {formatDateTime(def.suspended_at)}</span>
          </Notice>
        ) : (
          d.postponed && <Notice tone="red" title="Төгсөлт хойшилсон">Урьдчилсан хамгаалалтад тэнцээгүй тул эцсийн хамгаалалтад үнэлэх, товлох боломжгүй.</Notice>
        )}
        {manager && (
          <div>
            {def?.suspended_at ? (
              <Button size="sm" variant="secondary" loading={busy === 'sus'} onClick={() => call('sus', `/projects/${projectId}/suspend`, { suspended: false }, 'Түтгэлзүүлэлт цуцлагдлаа.')}>Түтгэлзүүлэлт цуцлах</Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setSuspending(true)}>Төслийг түтгэлзүүлэх</Button>
            )}
          </div>
        )}
        <ul className="grid gap-2 sm:grid-cols-2">
          {d.readiness.items.map((i) => (
            <li key={i.key} className="flex items-center gap-2">
              {i.ok ? <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" /> : <Circle className="size-4 text-slate-300" aria-hidden="true" />}
              <span className={i.ok ? 'text-slate-900' : 'text-slate-500'}>{i.label}</span>
              <span className="sr-only">{i.ok ? '(хангасан)' : '(хангаагүй)'}</span>
            </li>
          ))}
        </ul>

        <section className="space-y-2 border-t border-line pt-4">
          <h3 className="font-semibold text-heading">Урьдчилсан хамгаалалт</h3>
          <p className="text-slate-600">
            Системийн санал:{' '}
            {sg.result ? `${formatScore(sg.points)} / ${formatScore(sg.max_score)} оноо (θ ${sg.pass_pct}%) → ${RESULT[sg.result]}` : 'оноо гараагүй байна'}
          </p>
          {def?.pre_defense_result && (
            <p>
              Тэнхимийн шийдвэр: <Badge tone={def.pre_defense_result === 'passed' ? 'green' : 'red'}>{RESULT[def.pre_defense_result]}</Badge>
              <span className="text-slate-500"> · {def.pre_defense_by_name} · {formatDateTime(def.pre_defense_at)}</span>
              {def.pre_defense_reason && <span className="block text-slate-600">{def.pre_defense_reason}</span>}
            </p>
          )}
          {manager && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="success" onClick={() => setDecision('passed')}>Тэнцсэн</Button>
              <Button size="sm" variant="secondary" onClick={() => setDecision('failed')}>Тэнцээгүй</Button>
            </div>
          )}
        </section>

        <section className="space-y-2 border-t border-line pt-4">
          <h3 className="font-semibold text-heading">Хавтас, Turnitin</h3>
          <p className="text-slate-600">
            Хавтас: {def?.hardcopy_at ? `хүлээн авсан (${def.hardcopy_by_name}, ${formatDateTime(def.hardcopy_at)})` : 'хүлээн аваагүй'} · Turnitin: {def?.plagiarism_pct == null ? 'бүртгээгүй' : `${formatScore(def.plagiarism_pct)}%`}
          </p>
          {manager && (
            <div className="flex flex-wrap items-end gap-2">
              <Button size="sm" variant="secondary" loading={busy === 'hc'} onClick={() => call('hc', `/projects/${projectId}/hardcopy`, { received: !def?.hardcopy_at }, 'Хадгалагдлаа.')}>
                {def?.hardcopy_at ? 'Хавтасны бүртгэл цуцлах' : 'Хавтас хүлээн авсан'}
              </Button>
              <Field label="Turnitin %" error={fields.pct} className="w-32">
                {(id) => <Input id={id} type="number" min={0} max={100} step={0.1} value={pct} onChange={(e) => setPct(e.target.value)} />}
              </Field>
              <Button size="sm" loading={busy === 'pl'} onClick={() => call('pl', `/projects/${projectId}/plagiarism`, { pct: pct === '' ? null : Number(pct) }, 'Хадгалагдлаа.')}>Хадгалах</Button>
            </div>
          )}
        </section>

        <section className="space-y-2 border-t border-line pt-4">
          <h3 className="font-semibold text-heading">Ментор багшийн тодорхойлолт</h3>
          {def?.reference ? (
            <p className="whitespace-pre-line text-slate-700">{def.reference}</p>
          ) : (
            <p className="text-slate-500">Ментор багш оруулаагүй байна.</p>
          )}
        </section>
      </CardBody>
      <Dialog
        open={suspending}
        onClose={() => setSuspending(false)}
        title="Төслийг түтгэлзүүлэх"
        description="Үзлэгт багш нар шаардлага хангаагүй гэж үзсэн бол. Төсөл хойшилж, цаашдын үзлэгт материал илгээх, үнэлүүлэх боломжгүй болно; товууд цуцлагдана."
        footer={
          <Button
            loading={busy === 'sus'}
            disabled={!suspendReason.trim()}
            onClick={async () => {
              if (await call('sus', `/projects/${projectId}/suspend`, { suspended: true, reason: suspendReason }, 'Төсөл түтгэлзлээ.')) {
                setSuspending(false)
                setSuspendReason('')
              }
            }}
          >
            Түтгэлзүүлэх
          </Button>
        }
      >
        <Field label="Шалтгаан" required error={fields.reason}>{(id) => <Textarea id={id} value={suspendReason} onChange={(e) => setSuspendReason(e.target.value)} />}</Field>
      </Dialog>
      <Dialog
        open={decision !== null}
        onClose={() => setDecision(null)}
        title={`Урьдчилсан хамгаалалт: ${decision ? RESULT[decision] : ''}`}
        description={decision === 'failed' ? 'Төгсөлт хойшилно: эцсийн хамгаалалтын тов цуцлагдаж, үнэлгээ хаагдана.' : undefined}
        footer={<Button loading={busy === 'pre'} disabled={decision !== sg.result && !reason.trim()} onClick={decide}>Хадгалах</Button>}
      >
        <Field label="Тайлбар" required={decision !== sg.result} error={fields.reason} hint={decision !== sg.result ? 'Системийн саналаас өөр шийдвэрт тайлбар заавал.' : undefined}>
          {(id) => <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </Dialog>
    </Card>
  )
}
