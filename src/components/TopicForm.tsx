'use client'

import { useEffect, useState } from 'react'
import { get, qs } from '@/lib/api'
import type { ThesisType, Topic } from '@/lib/types'
import { useAsync } from '@/lib/useAsync'
import { useAuth } from './auth'
import { Field, Input, Notice, Select, Textarea } from './ui'

export const EMPTY_TOPIC = { thesis_type: '', title: '', title_en: '', problem: '', objective: '', expected_result: '', organization: '' }
export type TopicInput = typeof EMPTY_TOPIC

export const topicInput = (t: Topic): TopicInput => ({
  thesis_type: t.thesis_type,
  title: t.title,
  title_en: t.title_en ?? '',
  problem: t.problem,
  objective: t.objective,
  expected_result: t.expected_result,
  organization: t.organization ?? '',
})

/** Сэдвийн талбарууд (багш санал болгох, оюутан өөрийн сэдэв, засах). */
export function TopicFields({ form, setForm, fields, topicId }: { form: TopicInput; setForm: (f: TopicInput) => void; fields: Record<string, string>; topicId?: number }) {
  const types = useAsync(() => get<{ thesis_types: ThesisType[] }>('/thesis-types'))
  const set = (k: keyof TopicInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value })
  return (
    <div className="space-y-4">
      <Field label="Дипломын төрөл" required error={fields.thesis_type}>
        {(id) => (
          <Select id={id} value={form.thesis_type} onChange={set('thesis_type')}>
            <option value="">Сонгох…</option>
            {(types.data?.thesis_types ?? []).map((t) => (
              <option key={t.code} value={t.code}>{t.name} ({t.min_members === t.max_members ? t.max_members : `${t.min_members}–${t.max_members}`} гишүүн)</option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Сэдвийн нэр" required error={fields.title}>{(id) => <Input id={id} value={form.title} onChange={set('title')} />}</Field>
      <SimilarHint title={form.title} topicId={topicId} />
      <Field label="Англи нэр" error={fields.title_en}>{(id) => <Input id={id} value={form.title_en} onChange={set('title_en')} />}</Field>
      <Field label="Асуудал" error={fields.problem}>{(id) => <Textarea id={id} value={form.problem} onChange={set('problem')} />}</Field>
      <Field label="Зорилго" error={fields.objective}>{(id) => <Textarea id={id} value={form.objective} onChange={set('objective')} />}</Field>
      <Field label="Хүлээгдэж буй үр дүн" error={fields.expected_result}>{(id) => <Textarea id={id} value={form.expected_result} onChange={set('expected_result')} />}</Field>
      <Field label="Байгууллага" error={fields.organization}>{(id) => <Input id={id} value={form.organization} onChange={set('organization')} />}</Field>
    </div>
  )
}

/** ≤2 хамтрагчийн оюутны код (logic.docx 4.6). Хоосон мөрийг хасна. */
export function PartnerCodes({ codes, setCodes, max, error }: { codes: string[]; setCodes: (c: string[]) => void; max: number; error?: string }) {
  if (max <= 0) return null
  return (
    <Field label={`Хамтрагчийн оюутны код (хамгийн ихдээ ${max})`} error={error} hint="Ганцаараа бол хоосон үлдээнэ.">
      {(id) => (
        <div className="grid gap-2 sm:grid-cols-2">
          {Array.from({ length: max }, (_, i) => (
            <Input
              key={i}
              id={i === 0 ? id : undefined}
              aria-label={`Хамтрагч ${i + 1}`}
              value={codes[i] ?? ''}
              placeholder="B21FA0002"
              className="uppercase"
              onChange={(e) => {
                const next = [...codes]
                next[i] = e.target.value
                setCodes(next)
              }}
            />
          ))}
        </div>
      )}
    </Field>
  )
}

export const cleanCodes = (codes: string[]) => codes.map((c) => c.trim().toUpperCase()).filter(Boolean)

interface Similar {
  id: number
  title: string
  status: string
  year_name: string
  score: number
}

/** #13: бичиж буй нэртэй төстэй сэдэв (энэ болон өмнөх улирал). Зөвхөн багш нарт; оюутан бусдын сэдвийг харахгүй. */
function SimilarHint({ title, topicId }: { title: string; topicId?: number }) {
  const { user } = useAuth()
  const [list, setList] = useState<Similar[]>([])
  const teacher = user && ['advisor', 'head', 'secretary'].includes(user.role)
  const q = title.trim()
  useEffect(() => {
    if (!teacher || q.length < 5) return setList([])
    let live = true
    const t = setTimeout(() => {
      get<{ similar: Similar[] }>(`/topics/similar${qs({ title: q, exclude_id: topicId })}`).then(
        (r) => live && setList(r.similar),
        () => live && setList([]), // санал өгөх нь заавал биш
      )
    }, 400)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [q, teacher, topicId])
  if (!list.length) return null
  return (
    <Notice tone="amber" title="Төстэй сэдэв байна">
      <ul className="list-disc space-y-0.5 pl-5">
        {list.map((x) => (
          <li key={x.id}>
            {x.title} <span className="text-xs opacity-75">({x.year_name}, {Math.round(x.score * 100)}%)</span>
          </li>
        ))}
      </ul>
    </Notice>
  )
}
