'use client'

import { useEffect, useState } from 'react'
import { Save, Send } from 'lucide-react'
import { Badge, Button, ConfirmDialog, ErrorState, Input, LoadingState, Notice } from '@/components/ui'
import { get, put } from '@/lib/api'
import { RECORD_STATUS } from '@/lib/labels'
import type { BoardRow, EvaluationForm } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { formatScore, scoreColor } from '@/lib/utils'

type Item = { row: BoardRow; url: string; form: EvaluationForm }
type Draft = { scores: Record<number, string>; comments: Record<number, string>; feedback: string }

const cell = 'border border-line px-2 py-1.5 align-middle'

/** Excel маягийн үнэлгээ: мөр = оюутан (төсөл), багана = шалгуур. Мөр бүр тусдаа хадгалагдана. */
export function EvaluationGrid({ rows, milestoneId, onSaved }: { rows: BoardRow[]; milestoneId: number; onSaved?: () => void }) {
  const evaluable = rows.filter((r) => r.can_evaluate)
  const ids = evaluable.map((r) => r.project_id).join()
  const s = useAsync(
    () =>
      Promise.all(
        evaluable.map((row) => {
          const url = `/projects/${row.project_id}/milestones/${milestoneId}/evaluation`
          return get<EvaluationForm>(url).then((form): Item => ({ row, url, form }))
        }),
      ),
    [milestoneId, ids],
  )
  const { run, busy } = useAction()
  const [drafts, setDrafts] = useState<Record<number, Draft>>({})
  const [confirm, setConfirm] = useState<Item | null>(null)

  useEffect(() => {
    if (!s.data) return
    const m: Record<number, Draft> = {}
    for (const { row, form } of s.data) {
      const scores: Record<number, string> = {}
      const comments: Record<number, string> = {}
      for (const c of form.criteria) {
        const e = form.evaluation?.scores.find((x) => x.criterion_id === c.id)
        scores[c.id] = e ? String(e.score) : ''
        comments[c.id] = e?.comment ?? ''
      }
      m[row.project_id] = { scores, comments, feedback: form.evaluation?.feedback ?? '' }
    }
    // Хадгалаагүй бусад мөрийн засварыг дарахгүй
    setDrafts((prev) => ({ ...m, ...prev }))
  }, [s.data])

  if (!evaluable.length) return null
  if (s.loading && !s.data) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />

  // Төслийн төрлөөс шалгуур өөр байж болно: ижил шалгууртай мөрүүдийг нэг хүснэгтэд
  const groups = new Map<string, Item[]>()
  for (const it of s.data) {
    const key = it.form.criteria.map((c) => c.id).join()
    groups.set(key, [...(groups.get(key) ?? []), it])
  }

  const invalid = (it: Item, d: Draft) =>
    it.form.criteria.some((c) => {
      const v = d.scores[c.id]
      return v !== '' && v !== undefined && (Number.isNaN(Number(v)) || Number(v) < 0 || Number(v) > Number(c.max_score))
    })

  async function save(it: Item, submit: boolean) {
    const d = drafts[it.row.project_id]
    const body = {
      feedback: d.feedback,
      submit,
      scores: it.form.criteria
        .filter((c) => d.scores[c.id] !== '' && d.scores[c.id] !== undefined)
        .map((c) => ({ criterion_id: c.id, score: Number(d.scores[c.id]), comment: d.comments[c.id] ?? '' })),
    }
    const r = await run(`${submit ? 'submit' : 'save'}-${it.row.project_id}`, () => put<EvaluationForm>(it.url, body), submit ? 'Үнэлгээ илгээгдлээ.' : 'Ноорог хадгалагдлаа.')
    setConfirm(null)
    if (r) {
      s.setData(s.data!.map((x) => (x.row.project_id === it.row.project_id ? { ...x, form: r } : x)))
      onSaved?.()
    }
  }

  return (
    <div className="space-y-6">
      {[...groups.values()].map((items) => {
        const criteria = items[0].form.criteria
        const max = criteria.reduce((sum, c) => sum + Number(c.max_score), 0)
        if (!criteria.length) return <Notice key="none" tone="amber">Зарим төслийн төрөлд энэ үзлэгийн шалгуур тохируулаагүй байна. Нарийн бичигт хандана уу.</Notice>
        return (
          <div key={criteria.map((c) => c.id).join()} className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead className="bg-muted text-xs font-bold text-navy-950">
                <tr>
                  <th rowSpan={2} className={`${cell} sticky left-0 z-10 min-w-48 bg-muted text-left`}>Оюутан</th>
                  {criteria.map((c, i) => (
                    <th
                      key={c.id}
                      colSpan={2}
                      className={`${cell} text-center`}
                      title={c.rubric.map((r) => `${r.label} (${formatScore(r.min_score)}–${formatScore(r.max_score)})${r.description ? `: ${r.description}` : ''}`).join('\n') || undefined}
                    >
                      {i + 1}. {c.name}
                    </th>
                  ))}
                  <th rowSpan={2} className={`${cell} text-center`}>Нийт<span className="block font-normal text-slate-500">/{formatScore(max)}</span></th>
                  <th rowSpan={2} className={`${cell} min-w-56 text-left`}>Санал, зөвлөмж</th>
                  <th rowSpan={2} className={`${cell} text-center`}>Төлөв</th>
                  <th rowSpan={2} className={cell} />
                </tr>
                <tr>
                  {criteria.map((c) => [
                    <th key={`s${c.id}`} className={`${cell} min-w-20 text-center font-semibold`}>Оноо <span className="font-normal text-slate-500">/{formatScore(c.max_score)}</span></th>,
                    <th key={`c${c.id}`} className={`${cell} min-w-44 text-left font-semibold`}>Тайлбар</th>,
                  ])}
                </tr>
              </thead>
              <tbody>
                {items.map((it) => {
                  const pid = it.row.project_id
                  const d = drafts[pid]
                  if (!d) return null
                  const status = it.form.evaluation?.status ?? 'none'
                  const locked = status === 'submitted' || !it.form.milestone.is_open
                  const filled = criteria.filter((c) => d.scores[c.id] !== '')
                  const total = filled.reduce((sum, c) => sum + Number(d.scores[c.id] || 0), 0)
                  const bad = invalid(it, d)
                  const set = (patch: Partial<Draft>) => setDrafts({ ...drafts, [pid]: { ...d, ...patch } })
                  return (
                    <tr key={pid} className="odd:bg-paper">
                      <td className={`${cell} sticky left-0 z-10 bg-inherit`}>
                        <p className="font-medium text-slate-900">{it.row.members}</p>
                        <p className="line-clamp-1 text-xs text-slate-500" title={it.row.title}>{it.row.title}</p>
                        {status === 'draft' && it.form.evaluation?.return_reason && <p className="text-xs text-amber-700">Буцаасан: {it.form.evaluation.return_reason}</p>}
                      </td>
                      {criteria.map((c) => {
                        const v = d.scores[c.id]
                        const wrong = v !== '' && (Number.isNaN(Number(v)) || Number(v) < 0 || Number(v) > Number(c.max_score))
                        return [
                          <td key={`s${c.id}`} className={cell}>
                            <Input
                              type="number"
                              inputMode="decimal"
                              min={0}
                              max={c.max_score}
                              step="0.5"
                              disabled={locked}
                              aria-label={`${it.row.members}: ${c.name}`}
                              aria-invalid={wrong}
                              className={`h-8 text-center tabular ${wrong ? 'border-red-500 ring-1 ring-red-500' : ''}`}
                              value={v}
                              onChange={(e) => set({ scores: { ...d.scores, [c.id]: e.target.value } })}
                            />
                          </td>,
                          <td key={`c${c.id}`} className={cell}>
                            <Input
                              disabled={locked}
                              aria-label={`${it.row.members}: ${c.name} тайлбар`}
                              className="h-8"
                              value={d.comments[c.id] ?? ''}
                              onChange={(e) => set({ comments: { ...d.comments, [c.id]: e.target.value } })}
                            />
                          </td>,
                        ]
                      })}
                      <td className={`${cell} text-center font-semibold tabular ${filled.length === criteria.length ? scoreColor(total, max) : ''}`}>{filled.length ? formatScore(total) : '—'}</td>
                      <td className={cell}>
                        <Input disabled={locked} aria-label={`${it.row.members}: санал`} className="h-8" value={d.feedback} onChange={(e) => set({ feedback: e.target.value })} />
                      </td>
                      <td className={`${cell} text-center`}><Badge tone={RECORD_STATUS[status].tone}>{RECORD_STATUS[status].label}</Badge></td>
                      <td className={cell}>
                        {!locked && (
                          <div className="flex gap-1">
                            <Button size="sm" variant="secondary" title="Ноорог хадгалах" aria-label="Ноорог хадгалах" icon={<Save className="size-3.5" />} loading={busy === `save-${pid}`} disabled={bad} onClick={() => save(it, false)} />
                            <Button size="sm" title="Илгээх" aria-label="Илгээх" icon={<Send className="size-3.5" />} disabled={bad || filled.length < criteria.length || !d.feedback.trim()} onClick={() => setConfirm(it)} />
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )
      })}
      <p className="text-xs text-slate-500">Шалгуурын нэр дээр хулганаа барьвал rubric-ийн түвшнүүд харагдана. Илгээхэд бүх оноо болон санал заавал.</p>
      <ConfirmDialog
        open={confirm !== null}
        title="Үнэлгээг илгээх үү?"
        description={confirm ? `${confirm.row.members}. Илгээсний дараа засахгүй (нарийн бичиг нээж өгнө).` : undefined}
        confirmLabel="Илгээх"
        loading={busy?.startsWith('submit-')}
        onConfirm={() => confirm && save(confirm, true)}
        onClose={() => setConfirm(null)}
      />
    </div>
  )
}
