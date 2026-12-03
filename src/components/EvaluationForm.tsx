'use client'

import { useEffect, useState } from 'react'
import { Save, Send } from 'lucide-react'
import { Badge, Button, Card, CardBody, CardHeader, ConfirmDialog, ErrorState, Field, Input, LoadingState, Notice, PageHeader, Textarea } from '@/components/ui'
import { RECORD_STATUS } from '@/lib/labels'
import type { EvaluationForm } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { formatScore } from '@/lib/utils'

/** Шалгуур бүрийн оноо + санал. load/save-ийг дамжуулснаар өөрийн үнэлгээ ба гадны гишүүний (НБ) үнэлгээнд хоёуланд нь ашиглана. */
export function EvaluationFormView({ load, save: saveFn, deps, onSaved, lockedNote = 'Илгээсэн үнэлгээ. Засах бол нарийн бичигт хандана уу.' }: {
  load: () => Promise<EvaluationForm>
  save: (body: { feedback: string; submit: boolean; scores: { criterion_id: number; score: number; comment: string }[] }) => Promise<EvaluationForm>
  deps: unknown[]
  onSaved?: () => void
  lockedNote?: string
}) {
  const s = useAsync(load, deps)
  const { run, busy, fields } = useAction()
  const [scores, setScores] = useState<Record<number, { score: string; comment: string }>>({})
  const [feedback, setFeedback] = useState('')
  const [confirm, setConfirm] = useState(false)

  useEffect(() => {
    if (!s.data) return
    const m: Record<number, { score: string; comment: string }> = {}
    for (const c of s.data.criteria) {
      const e = s.data.evaluation?.scores.find((x) => x.criterion_id === c.id)
      m[c.id] = { score: e ? String(e.score) : '', comment: e?.comment ?? '' }
    }
    setScores(m)
    setFeedback(s.data.evaluation?.feedback ?? '')
  }, [s.data])

  if (s.loading) return <LoadingState />
  if (s.error) return <ErrorState error={s.error} />
  const f = s.data!
  const locked = f.evaluation?.status === 'submitted' || !f.milestone.is_open
  const filled = f.criteria.filter((c) => scores[c.id]?.score !== '' && scores[c.id]?.score !== undefined)
  const total = filled.reduce((sum, c) => sum + Number(scores[c.id].score || 0), 0)
  const max = f.criteria.reduce((sum, c) => sum + Number(c.max_score), 0)
  const invalid = f.criteria.find((c) => {
    const v = scores[c.id]?.score
    return v !== '' && v !== undefined && (Number.isNaN(Number(v)) || Number(v) < 0 || Number(v) > Number(c.max_score))
  })

  async function save(submit: boolean) {
    const body = {
      feedback,
      submit,
      scores: filled.map((c) => ({ criterion_id: c.id, score: Number(scores[c.id].score), comment: scores[c.id].comment })),
    }
    const r = await run(submit ? 'submit' : 'save', () => saveFn(body), submit ? 'Үнэлгээ илгээгдлээ.' : 'Ноорог хадгалагдлаа.')
    setConfirm(false)
    if (r) {
      s.setData(r)
      onSaved?.()
    }
  }

  return (
    <>
      <PageHeader
        title={`${f.milestone.name}: ${f.project_title}`}
        description={`Үе шатын дээд оноо ${formatScore(f.milestone.max_score)}. Таны оноо бусад үнэлэгчийн хувьтай дундажлагдана.`}
        actions={<Badge tone={RECORD_STATUS[f.evaluation?.status ?? 'none'].tone}>{RECORD_STATUS[f.evaluation?.status ?? 'none'].label}</Badge>}
      />
      {f.evaluation?.status === 'submitted' && <div className="mb-4"><Notice tone="green">{lockedNote}</Notice></div>}
      {f.evaluation?.status === 'draft' && f.evaluation.return_reason && <div className="mb-4"><Notice tone="amber" title="Нарийн бичиг буцаасан">{f.evaluation.return_reason}</Notice></div>}
      {!f.milestone.is_open && <div className="mb-4"><Notice tone="amber">Энэ үзлэг хаагдсан.</Notice></div>}
      {f.criteria.length === 0 ? (
        <Notice tone="amber">Энэ төслийн төрөлд энэ үзлэгийн шалгуур тохируулаагүй байна. Нарийн бичигт хандана уу.</Notice>
      ) : (
        <div className="space-y-4">
          {f.criteria.map((c, i) => (
            <Card key={c.id}>
              <CardHeader title={`${i + 1}. ${c.name}`} description={`Дээд оноо ${formatScore(c.max_score)}`} />
              <CardBody className="grid gap-4 md:grid-cols-[160px_1fr]">
                <Field label="Оноо" error={invalid?.id === c.id ? `0–${formatScore(c.max_score)} хооронд` : undefined}>
                  {(id) => (
                    <Input
                      id={id}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={c.max_score}
                      step="0.5"
                      disabled={locked}
                      value={scores[c.id]?.score ?? ''}
                      onChange={(e) => setScores({ ...scores, [c.id]: { ...scores[c.id], score: e.target.value } })}
                    />
                  )}
                </Field>
                <div className="space-y-3">
                  {c.rubric.length > 0 && (
                    <ul className="grid gap-2 text-xs sm:grid-cols-2">
                      {c.rubric.map((r) => (
                        <li key={r.id} className="rounded border border-slate-200 px-2 py-1.5">
                          <span className="font-medium">{r.label}</span> ({formatScore(r.min_score)}–{formatScore(r.max_score)}){r.description && `: ${r.description}`}
                        </li>
                      ))}
                    </ul>
                  )}
                  <Field label="Тайлбар">
                    {(id) => <Input id={id} disabled={locked} value={scores[c.id]?.comment ?? ''} onChange={(e) => setScores({ ...scores, [c.id]: { ...scores[c.id], comment: e.target.value } })} />}
                  </Field>
                </div>
              </CardBody>
            </Card>
          ))}
          <Card>
            <CardBody className="space-y-4">
              <Field label="Санал, зөвлөмж" required error={fields.feedback} hint="Оюутанд харагдана. Илгээхэд заавал.">
                {(id) => <Textarea id={id} disabled={locked} value={feedback} onChange={(e) => setFeedback(e.target.value)} />}
              </Field>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm">
                  Нийт <span className="font-semibold tabular">{formatScore(total)}</span> / {formatScore(max)} · {filled.length}/{f.criteria.length} шалгуур
                </p>
                {!locked && (
                  <div className="flex gap-2">
                    <Button variant="secondary" icon={<Save className="size-4" />} loading={busy === 'save'} disabled={!!invalid} onClick={() => save(false)}>Ноорог хадгалах</Button>
                    <Button icon={<Send className="size-4" />} disabled={!!invalid || filled.length < f.criteria.length || !feedback.trim()} onClick={() => setConfirm(true)}>Илгээх</Button>
                  </div>
                )}
              </div>
            </CardBody>
          </Card>
        </div>
      )}
      <ConfirmDialog open={confirm} title="Үнэлгээг илгээх үү?" description="Илгээсний дараа засахгүй (нарийн бичиг нээж өгнө)." confirmLabel="Илгээх" loading={busy === 'submit'} onConfirm={() => save(true)} onClose={() => setConfirm(false)} />
    </>
  )
}
