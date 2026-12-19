'use client'

import { useEffect, useState } from 'react'
import { Save, Send } from 'lucide-react'
import { Badge, Button, Card, CardBody, CardHeader, ConfirmDialog, ErrorState, Field, Input, LoadingState, Notice, PageHeader, Textarea } from '@/components/ui'
import { RECORD_STATUS } from '@/lib/labels'
import type { EvaluationForm } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { levelLabel, LevelPicker, MAX_LEVEL, rubricLevel, toLevel, toScore, weightedLevel } from './RubricLevel'
import { formatScore, toTen } from '@/lib/utils'

/** Шалгуур бүрийн оноо + санал. load/save-ийг дамжуулснаар өөрийн үнэлгээ ба гадны гишүүний (НБ) үнэлгээнд хоёуланд нь ашиглана. */
export function EvaluationFormView({ load, save: saveFn, deps, onSaved, embedded = false, lockedNote = 'Илгээсэн үнэлгээ. Засах бол нарийн бичигт хандана уу.' }: {
  load: () => Promise<EvaluationForm>
  save: (body: { feedback: string; submit: boolean; scores: { criterion_id: number; score: number; comment: string }[] }) => Promise<EvaluationForm>
  deps: unknown[]
  onSaved?: () => void
  /** Цонх дотор: том гарчиггүй (гарчиг цонхонд бий). */
  embedded?: boolean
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
      m[c.id] = { score: toLevel(e?.score, c.max_score), comment: e?.comment ?? '' }
    }
    setScores(m)
    setFeedback(s.data.evaluation?.feedback ?? '')
  }, [s.data])

  if (s.loading) return <LoadingState />
  if (s.error) return <ErrorState error={s.error} />
  const f = s.data!
  const locked = f.evaluation?.status === 'submitted' || !f.milestone.is_open
  const filled = f.criteria.filter((c) => scores[c.id]?.score !== '' && scores[c.id]?.score !== undefined)
  const avg = weightedLevel(filled.map((c) => ({ level: scores[c.id].score, max: c.max_score })))

  async function save(submit: boolean) {
    const body = {
      feedback,
      submit,
      scores: filled.map((c) => ({ criterion_id: c.id, score: toScore(Number(scores[c.id].score), c.max_score), comment: scores[c.id].comment })),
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
      {embedded ? (
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="font-bold text-heading">Үнэлгээ (рубрикээр)</h3>
          <Badge tone={RECORD_STATUS[f.evaluation?.status ?? 'none'].tone}>{RECORD_STATUS[f.evaluation?.status ?? 'none'].label}</Badge>
        </div>
      ) : (
        <PageHeader
          title={`${f.milestone.name}: ${f.project_title}`}
          description={`Үе шатын дээд оноо ${formatScore(f.milestone.max_score)}. Таны оноо бусад үнэлэгчийн хувьтай дундажлагдана.`}
          actions={<Badge tone={RECORD_STATUS[f.evaluation?.status ?? 'none'].tone}>{RECORD_STATUS[f.evaluation?.status ?? 'none'].label}</Badge>}
        />
      )}
      {f.evaluation?.status === 'submitted' && <div className="mb-4"><Notice tone="green">{lockedNote}</Notice></div>}
      {f.evaluation?.status === 'draft' && f.evaluation.return_reason && <div className="mb-4"><Notice tone="amber" title="Нарийн бичиг буцаасан">{f.evaluation.return_reason}</Notice></div>}
      {!f.milestone.is_open && <div className="mb-4"><Notice tone="amber">Энэ үзлэг хаагдсан.</Notice></div>}
      {f.criteria.length === 0 ? (
        <Notice tone="amber">Энэ төслийн төрөлд энэ үзлэгийн шалгуур тохируулаагүй байна. Нарийн бичигт хандана уу.</Notice>
      ) : (
        <div className="space-y-4">
          {f.criteria.map((c, i) => (
            <Card key={c.id}>
              <CardHeader title={`${i + 1}. ${c.name}`} description="0–4 оноогоор үнэлнэ" />
              <CardBody className="grid gap-4 md:grid-cols-[220px_1fr]">
                <div>
                  <p className="mb-1.5 text-sm font-semibold text-heading">Оноо</p>
                  <LevelPicker label={c.name} rubric={c.rubric} max={c.max_score} disabled={locked} value={scores[c.id]?.score ?? ''} onChange={(v) => setScores({ ...scores, [c.id]: { ...scores[c.id], score: v } })} />
                  {scores[c.id]?.score && <p className="mt-1 text-xs text-slate-500">{levelLabel(Number(scores[c.id].score), c.rubric, c.max_score)}</p>}
                </div>
                <div className="space-y-3">
                  {c.rubric.length > 0 && (
                    <ul className="grid gap-2 text-xs sm:grid-cols-2">
                      {c.rubric.map((r) => (
                        <li key={r.id} className="rounded border border-slate-200 px-2 py-1.5">
                          <span className="font-medium">{rubricLevel(r, c.max_score)} · {r.label}</span>{r.description && `: ${r.description}`}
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
                  Жинлэсэн дундаж оноо <span className="font-semibold tabular">{avg ?? '—'}</span> / {MAX_LEVEL} (10 онооноос {formatScore(toTen(avg, MAX_LEVEL))}) · {filled.length}/{f.criteria.length} шалгуур
                </p>
                {!locked && (
                  <div className="flex gap-2">
                    <Button variant="secondary" icon={<Save className="size-4" />} loading={busy === 'save'} onClick={() => save(false)}>Ноорог хадгалах</Button>
                    <Button icon={<Send className="size-4" />} disabled={filled.length < f.criteria.length || !feedback.trim()} onClick={() => setConfirm(true)}>Илгээх</Button>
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
