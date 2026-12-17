'use client'

import { use, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, FileText, RotateCcw, Save, Send } from 'lucide-react'
import { isSecretary, useUser } from '@/components/auth'
import { SubmissionsCard } from '@/components/ProjectView'
import { Badge, Button, buttonClass, Card, CardBody, ConfirmDialog, Dialog, ErrorState, Field, Input, LoadingState, Notice, PageHeader, Textarea } from '@/components/ui'
import { get, post, put } from '@/lib/api'
import { RECORD_STATUS } from '@/lib/labels'
import type { Review, ReviewSheet } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { formatDate, formatDateTime, formatScore } from '@/lib/utils'

type SectionKey = ReviewSheet['sections'][number]['key']
type Form = Record<SectionKey, string> & { criteria: string[] }
const toNum = (v: string) => (v.trim() === '' ? null : Number(v))
/** Ерөнхий дүн = шалгууруудын дундаж (бүгд бөглөгдсөн үед) — сервертэй ижил. */
function average(xs: string[]) {
  const n = xs.map(toNum)
  if (!n.length || n.some((v) => v == null || Number.isNaN(v))) return null
  return Math.round(((n as number[]).reduce((a, b) => a + b, 0) / n.length) * 10) / 10
}

export default function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const user = useUser()
  const router = useRouter()
  const s = useAsync(() => get<{ review: Review; sheet: ReviewSheet }>(`/reviews/${id}`), [id])
  const { run, busy, fields } = useAction()
  const [form, setForm] = useState<Form>({ significance: '', ideas: '', analysis: '', weaknesses: '', conclusion: '', criteria: [] })
  const [confirm, setConfirm] = useState(false)
  const [ret, setRet] = useState<string | null>(null)
  useEffect(() => {
    const r = s.data?.review
    const n = s.data?.sheet.criteria.length ?? 0
    if (r) setForm({ significance: r.significance, ideas: r.ideas ?? '', analysis: r.analysis, weaknesses: r.weaknesses, conclusion: r.conclusion, criteria: Array.from({ length: n }, (_, i) => (r.criteria?.[i] == null ? '' : String(r.criteria[i]))) })
  }, [s.data])

  if (s.loading) return <LoadingState />
  if (s.error) return <ErrorState error={s.error} />
  const r = s.data!.review
  const sheet = s.data!.sheet
  const total = average(form.criteria)
  const mine = r.reviewer_id === user.id
  const editable = mine && r.status === 'draft'

  async function save(submit: boolean) {
    const body = { ...form, criteria: form.criteria.map(toNum), submit }
    const res = await run(submit ? 'submit' : 'save', () => put<{ review: Review; sheet: ReviewSheet }>(`/reviews/${id}`, body), submit ? 'Шүүмж илгээгдлээ.' : 'Ноорог хадгалагдлаа.')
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
        description={`${r.thesis_type_name} · ${r.members} · шүүмжлэгч ${r.reviewer_name}${r.due_date ? ` · хугацаа ${formatDate(r.due_date)}` : ''}${r.submitted_at ? ` · илгээсэн ${formatDateTime(r.submitted_at)}` : ''}`}
        actions={
          <>
            <Badge tone={RECORD_STATUS[r.status].tone}>{RECORD_STATUS[r.status].label}</Badge>
            <a href={`/api/reviews/${id}/review.docx`} className={buttonClass('secondary', 'sm')}><FileText className="size-4" aria-hidden />Шүүмжийн хуудас (.docx)</a>
            {isSecretary(user) && r.status === 'submitted' && <Button size="sm" variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => setRet('')}>Буцаах</Button>}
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
      {/* Оюутны илгээсэн материал (зөвхөн оноогдсон шүүмжлэгч, тэнхим харна — API-ийн projectAccess) */}
      <div className="mb-4">
        <SubmissionsCard projectId={r.project_id} canUpload={false} />
      </div>
      <Card className="mb-4">
        <CardBody>
          <h2 className="mb-1 text-sm font-semibold text-navy-900">Шүүмжийн үнэлгээ</h2>
          <p className="mb-3 text-xs text-slate-500">«{r.thesis_type_name}» төрлийн загвар. Шалгуур бүрт 0–100%; ерөнхий дүн = дундаж, автоматаар.</p>
          {fields.criteria && <p className="mb-2 text-sm text-red-700">{fields.criteria}</p>}
          <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-xs text-slate-500"><th className="w-8 py-2">№</th><th className="py-2">Шүүмжийн үнэлгээ</th><th className="w-28 py-2 text-right">Үнэлгээ</th></tr></thead>
            <tbody>
              {sheet.criteria.map((c, i) => (
                <tr key={c} className="border-b border-line">
                  <td className="py-2 text-slate-500">{i + 1}</td>
                  <td className="py-2">{c} <span className="text-xs text-slate-400">/0–100%/</span></td>
                  <td className="py-1.5 text-right">
                    {editable ? (
                      <Input aria-label={`${i + 1}. ${c}`} type="number" min={0} max={100} step="1" className="ml-auto h-8 w-24 text-right" value={form.criteria[i] ?? ''} onChange={(e) => setForm({ ...form, criteria: form.criteria.map((v, j) => (j === i ? e.target.value : v)) })} />
                    ) : <span className="tabular">{form.criteria[i] ? `${form.criteria[i]}%` : '—'}</span>}
                  </td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="py-2 text-slate-500">{sheet.criteria.length + 1}</td>
                <td className="py-2">Шүүмжийн ерөнхий дүн</td>
                <td className="py-2 text-right tabular" data-testid="review-total">{total != null ? `${formatScore(total)}%` : '—'}</td>
              </tr>
            </tbody>
          </table>
        </CardBody>
      </Card>
      <Card>
        <CardBody className="space-y-4">
          {sheet.sections.map((f) => (
            <Field key={f.key} label={f.label} required={f.key === 'conclusion'} error={fields[f.key]}>
              {(fid) => editable ? <Textarea id={fid} rows={5} value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} /> : <p id={fid} className="whitespace-pre-line text-sm">{form[f.key] || '—'}</p>}
            </Field>
          ))}
          {editable && (
            <div className="flex justify-end gap-2">
              <Button variant="secondary" icon={<Save className="size-4" />} loading={busy === 'save'} onClick={() => save(false)}>Ноорог хадгалах</Button>
              <Button icon={<Send className="size-4" />} disabled={!form.conclusion.trim() || total == null} onClick={() => setConfirm(true)}>Илгээх</Button>
            </div>
          )}
        </CardBody>
      </Card>
      <ConfirmDialog open={confirm} title="Шүүмжийг илгээх үү?" description="Илгээсний дараа засахгүй." confirmLabel="Илгээх" loading={busy === 'submit'} onConfirm={() => save(true)} onClose={() => setConfirm(false)} />
    </>
  )
}
