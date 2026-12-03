'use client'

// Гадны комиссын гишүүний оноог нарийн бичиг тухайн гишүүний нэрийн өмнөөс оруулна (logic.docx 4.10).
import { useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { EvaluationFormView } from '@/components/EvaluationForm'
import { Button, ErrorState, Field, LoadingState, Notice, Select } from '@/components/ui'
import { get, post, put } from '@/lib/api'
import type { EvaluationForm, ExternalForm } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'

const toForm = (x: ExternalForm, uid: number): EvaluationForm => ({
  project_title: x.project_title,
  milestone: { ...x.milestone, is_open: true },
  criteria: x.criteria.map((c) => ({ ...c, rubric: [] })),
  evaluation: x.members.find((m) => m.user_id === uid)?.evaluation ?? null,
})

export function ExternalScores({ projectId, milestoneId, onSaved }: { projectId: number; milestoneId: number; onSaved?: () => void }) {
  const url = `/projects/${projectId}/milestones/${milestoneId}/external`
  const s = useAsync(() => get<ExternalForm>(url), [url])
  const [uid, setUid] = useState<number | null>(null)
  const [version, setVersion] = useState(0)
  const { run, busy } = useAction()
  if (s.loading) return <LoadingState />
  if (s.error || !s.data) return <ErrorState error={s.error} onRetry={s.reload} />
  const members = s.data.members
  if (!members.length) return <Notice tone="amber">Энэ үзлэгийн комисст шүүмжлэгч эрхтэй гадны гишүүн алга. Үзлэгийн тохиргооноос комисст нэмнэ үү.</Notice>
  const current = uid ?? members[0].user_id
  const ev = members.find((m) => m.user_id === current)?.evaluation
  async function reopen() {
    if (!ev) return
    if (await run('reopen', () => post(`/evaluations/${ev.id}/reopen`), 'Үнэлгээг засварт нээлээ.')) {
      s.reload()
      setVersion(version + 1)
    }
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Гадны гишүүн" className="min-w-64">
          {(id) => (
            <Select id={id} value={current} onChange={(e) => setUid(Number(e.target.value))}>
              {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}{m.organization ? ` (${m.organization})` : ''}</option>)}
            </Select>
          )}
        </Field>
        {ev?.status === 'submitted' && <Button variant="secondary" icon={<RotateCcw className="size-4" />} loading={busy === 'reopen'} onClick={reopen}>Буцааж нээх</Button>}
      </div>
      <EvaluationFormView
        key={`${current}-${version}`}
        deps={[url, current, version]}
        load={() => get<ExternalForm>(url).then((x) => toForm(x, current))}
        save={(b) => put<ExternalForm>(url, { ...b, evaluator_id: current }).then((x) => toForm(x, current))}
        onSaved={() => {
          s.reload()
          onSaved?.()
        }}
        lockedNote="Илгээсэн. Засах бол «Буцааж нээх»."
      />
    </div>
  )
}
