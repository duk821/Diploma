'use client'

import { use, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, FileText, RotateCcw, Save, Send } from 'lucide-react'
import { useUser } from '@/components/auth'
import { Badge, Button, buttonClass, Card, CardBody, ConfirmDialog, Dialog, ErrorState, Field, Input, LoadingState, Notice, PageHeader, Textarea } from '@/components/ui'
import { get, post, put } from '@/lib/api'
import { RECORD_STATUS } from '@/lib/labels'
import type { Review } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { formatDate, formatDateTime } from '@/lib/utils'

const FIELDS = [
  { key: 'significance', label: 'Сэдвийн ач холбогдол' },
  { key: 'analysis', label: 'Ажлын шинжилгээ' },
  { key: 'weaknesses', label: 'Дутагдал, зөвлөмж' },
  { key: 'conclusion', label: 'Дүгнэлт' },
] as const

export default function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const user = useUser()
  const router = useRouter()
  const s = useAsync(() => get<{ review: Review }>(`/reviews/${id}`), [id])
  const { run, busy, fields } = useAction()
  const [form, setForm] = useState({ significance: '', analysis: '', weaknesses: '', conclusion: '', score_percent: '' })
  const [confirm, setConfirm] = useState(false)
  const [ret, setRet] = useState<string | null>(null)
  useEffect(() => {
    const r = s.data?.review
    if (r) setForm({ significance: r.significance, analysis: r.analysis, weaknesses: r.weaknesses, conclusion: r.conclusion, score_percent: r.score_percent == null ? '' : String(r.score_percent) })
  }, [s.data])

  if (s.loading) return <LoadingState />
  if (s.error) return <ErrorState error={s.error} />
  const r = s.data!.review
  const mine = r.reviewer_id === user.id
  const editable = mine && r.status === 'draft'

  async function save(submit: boolean) {
    const body = { ...form, score_percent: form.score_percent === '' ? null : Number(form.score_percent), submit }
    const res = await run(submit ? 'submit' : 'save', () => put<{ review: Review }>(`/reviews/${id}`, body), submit ? 'Шүүмж илгээгдлээ.' : 'Ноорог хадгалагдлаа.')
    setConfirm(false)
    if (res) s.setData(res)
  }
  async function reopen() {
    const ok = await run('reopen', () => post(`/reviews/${id}/return`, { reason: ret ?? '' }), 'Шүүмжийг буцаалаа. Шүүмжлэгчид мэдэгдэл очлоо.')
    if (ok) {
      setRet(null)
      s.reload()
    }
  }

  return (
    <>
      <button type="button" onClick={() => router.back()} className="mb-4 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900"><ArrowLeft className="size-4" /> Буцах</button>
      <PageHeader
        title={`Шүүмж: ${r.title}`}
        description={`${r.reviewer_name}${r.due_date ? ` · хугацаа ${formatDate(r.due_date)}` : ''}${r.submitted_at ? ` · илгээсэн ${formatDateTime(r.submitted_at)}` : ''}`}
        actions={
          <>
            <Badge tone={RECORD_STATUS[r.status].tone}>{RECORD_STATUS[r.status].label}</Badge>
            <a href={`/api/reviews/${id}/review.docx`} className={buttonClass('secondary', 'sm')}><FileText className="size-4" aria-hidden />.docx</a>
            {user.role === 'secretary' && r.status === 'submitted' && <Button size="sm" variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => setRet('')}>Буцаах</Button>}
          </>
        }
      />
      {mine && r.status === 'submitted' && <div className="mb-4"><Notice tone="green">Илгээсэн шүүмж. Засах бол нарийн бичигт хандана уу.</Notice></div>}
      {r.status === 'draft' && r.return_reason && <div className="mb-4"><Notice tone="amber" title="Нарийн бичиг буцаасан">{r.return_reason}</Notice></div>}
      <Dialog
        open={ret !== null}
        onClose={() => setRet(null)}
        title="Шүүмжийг буцаах"
        footer={<><Button variant="secondary" onClick={() => setRet(null)}>Болих</Button><Button variant="danger" loading={busy === 'reopen'} onClick={reopen}>Буцаах</Button></>}
      >
        <Field label="Шалтгаан" hint="Шүүмжлэгч мэдэгдэл болон шүүмжийн хуудсан дээрээ харна.">
          {(fid) => <Textarea id={fid} rows={3} maxLength={1000} value={ret ?? ''} onChange={(e) => setRet(e.target.value)} />}
        </Field>
      </Dialog>
      <Card>
        <CardBody className="space-y-4">
          {FIELDS.map((f) => (
            <Field key={f.key} label={f.label} required={f.key === 'conclusion'} error={fields[f.key]}>
              {(fid) => editable ? <Textarea id={fid} rows={5} value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} /> : <p id={fid} className="whitespace-pre-line text-sm">{form[f.key] || '—'}</p>}
            </Field>
          ))}
          <Field label="Оноо (%)" required error={fields.score_percent} hint="Шүүмжийн үе шатын оноо = хувь × дээд оноо">
            {(fid) => editable ? <Input id={fid} type="number" min={0} max={100} step="1" value={form.score_percent} onChange={(e) => setForm({ ...form, score_percent: e.target.value })} className="w-32" /> : <p id={fid} className="text-sm">{form.score_percent ? `${form.score_percent}%` : '—'}</p>}
          </Field>
          {editable && (
            <div className="flex justify-end gap-2">
              <Button variant="secondary" icon={<Save className="size-4" />} loading={busy === 'save'} onClick={() => save(false)}>Ноорог хадгалах</Button>
              <Button icon={<Send className="size-4" />} disabled={!form.conclusion.trim() || form.score_percent === ''} onClick={() => setConfirm(true)}>Илгээх</Button>
            </div>
          )}
        </CardBody>
      </Card>
      <ConfirmDialog open={confirm} title="Шүүмжийг илгээх үү?" description="Илгээсний дараа засахгүй." confirmLabel="Илгээх" loading={busy === 'submit'} onConfirm={() => save(true)} onClose={() => setConfirm(false)} />
    </>
  )
}
