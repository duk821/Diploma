'use client'

import { useEffect } from 'react'
import { Sparkles } from 'lucide-react'
import { post } from '@/lib/api'
import type { AiCheck, AiEngine, AiVerdict } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { formatDateTime } from '@/lib/utils'
import { Badge, Button, Notice, ProgressBar } from './ui'

const VERDICT: Record<AiVerdict, { label: string; tone: 'green' | 'amber' | 'red' }> = {
  ok: { label: 'Хангасан', tone: 'green' },
  partial: { label: 'Хэсэгчлэн', tone: 'amber' },
  missing: { label: 'Дутуу', tone: 'red' },
}
const BAR = { ok: 'green', partial: 'accent', missing: 'red' } as const

/** Материал ↔ үзлэгийн шалгуурын AI шалгалт. Зөвхөн зөвлөмж — оноонд нөлөөлөхгүй. */
export function AiReport({ submissionId, ai, aiDeep, engine, onChange }: { submissionId: number; ai: AiCheck | null; aiDeep: AiCheck | null; engine: AiEngine; onChange: () => void }) {
  const { run, busy } = useAction()
  const pending = aiDeep?.status === 'pending'
  // Гүнзгий шалгалт дараалалд байх үед 5 сек тутам шинэчилнэ
  useEffect(() => {
    if (!pending) return
    const t = setInterval(onChange, 5000)
    return () => clearInterval(t)
  }, [pending, onChange])

  async function check(deep: boolean) {
    if (await run(deep ? 'deep' : 'quick', () => post(`/submissions/${submissionId}/ai-check`, { deep }))) onChange()
  }
  const best = aiDeep?.status === 'done' ? aiDeep : ai

  return (
    <div className="w-full space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-medium"><Sparkles className="size-4 text-brand-600" aria-hidden="true" /> AI нийцлийн шалгалт</p>
        <span className="flex gap-1">
          <Button size="sm" variant="secondary" loading={busy === 'quick'} onClick={() => check(false)}>{ai ? 'Дахин шалгах' : 'Хурдан шалгах'}</Button>
          {engine === 'claude' && (
            <Button size="sm" loading={busy === 'deep'} disabled={pending} onClick={() => check(true)}>
              {pending ? 'Шалгаж байна…' : 'Гүнзгий шалгах'}
            </Button>
          )}
        </span>
      </div>
      <p className="text-xs text-slate-500">
        Зөвхөн зөвлөмж — оноо автоматаар тавигдахгүй.{engine === 'claude' && ' Гүнзгий шалгалтад материалын текст Anthropic (Claude) руу илгээгдэнэ; оюутан нэг үзлэгт 2 удаа хийнэ.'}
      </p>
      {aiDeep?.status === 'failed' && <Notice tone="red" title="Гүнзгий шалгалт амжилтгүй">{aiDeep.error}</Notice>}
      {pending && <Notice tone="blue">Гүнзгий шалгалт дараалалд байна. Хэдэн минут болж магадгүй.</Notice>}
      {best?.result && best.verdict && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={VERDICT[best.verdict].tone}>{VERDICT[best.verdict].label}</Badge>
            <span className="font-semibold">{Math.round(best.overall_percent ?? 0)}%</span>
            <span className="text-slate-500">· {best.kind === 'deep' ? 'Гүнзгий (Claude)' : 'Хурдан (түлхүүр үг)'} · {formatDateTime(best.updated_at)}</span>
          </div>
          {best.result.summary && <p className="text-sm text-slate-700">{best.result.summary}</p>}
          {best.result.truncated && <Notice tone="amber">Материал хэт урт тул зөвхөн шалгуурт хамаатай хэсгийг шалгасан.</Notice>}
          <ul className="space-y-2">
            {best.result.criteria.map((c) => (
              <li key={c.criterion_id} className="rounded-md bg-white p-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{c.name}</span>
                  <span className="flex items-center gap-2"><Badge tone={VERDICT[c.verdict].tone}>{VERDICT[c.verdict].label}</Badge>{c.percent}%</span>
                </div>
                <ProgressBar value={c.percent} max={100} tone={BAR[c.verdict]} className="mt-1.5" />
                {c.evidence && <p className="mt-1.5 text-slate-600">{c.evidence}</p>}
                {c.suggestion && <p className="mt-1 text-slate-800"><span className="font-medium">Зөвлөмж:</span> {c.suggestion}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
