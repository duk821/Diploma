'use client'

// Төгсөгчдийн сэтгэгдэл, доод курсийнханд өгөх зөвлөмж: нүүрэнд (нийтлэгдсэн), оюутан бичнэ, тэнхим нийтэлнэ.
import { useEffect, useState } from 'react'
import { Lightbulb, Quote } from 'lucide-react'
import { get, patch, put } from '@/lib/api'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'
import { Badge, Button, Card, CardBody, CardHeader, Field, Textarea } from './ui'

interface PublicItem { name: string; body: string; advice: string; topic: string | null; year_name: string }
interface Item { student_id: number; full_name: string; body: string; advice: string; is_published: boolean; topic: string | null }

/** Нүүр: нийтлэгдсэн сэтгэгдлүүд. Байхгүй бол юу ч харуулахгүй. */
export function TestimonialWall() {
  const s = useAsync(() => get<{ testimonials: PublicItem[] }>('/testimonials/public'))
  const list = s.data?.testimonials ?? []
  if (!list.length) return null
  return (
    <section className="mt-8">
      <h2 className="mb-1 text-base font-bold text-heading">Төгсөгчдийн сэтгэгдэл</h2>
      <p className="mb-4 text-sm text-slate-500">Өмнөх төгсөгчдийн туршлага, доод курсийнханд өгөх зөвлөмж</p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {list.map((t, i) => (
          <figure key={i} className="flex flex-col rounded-2xl border border-line bg-surface p-5 shadow-card">
            <Quote className="size-5 text-brand-600" aria-hidden="true" />
            <blockquote className="mt-3 text-[14px] leading-relaxed whitespace-pre-line text-slate-800">{t.body}</blockquote>
            {t.advice && (
              <div className="mt-4 rounded-xl bg-paper p-3 ring-1 ring-line">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-brand-700"><Lightbulb className="size-3.5" aria-hidden="true" /> Доод курсийнхандаа</p>
                <p className="mt-1 text-[13px] leading-relaxed whitespace-pre-line text-slate-700">{t.advice}</p>
              </div>
            )}
            <figcaption className="mt-auto pt-4 text-sm">
              <span className="font-semibold text-heading">{t.name}</span>
              <span className="text-slate-500"> · {t.year_name}</span>
              {t.topic && <span className="mt-0.5 block line-clamp-1 text-xs text-slate-500" title={t.topic}>{t.topic}</span>}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  )
}

/** Оюутан: өөрийн сэтгэгдэл, зөвлөмж (засвал тэнхим дахин хянана). */
export function MyTestimonial() {
  const s = useAsync(() => get<{ testimonial: Item | null }>('/testimonials/mine'))
  const [form, setForm] = useState({ body: '', advice: '' })
  const { run, busy, fields } = useAction()
  const t = s.data?.testimonial
  useEffect(() => {
    if (t) setForm({ body: t.body, advice: t.advice })
  }, [t])
  async function save() {
    const r = await run('save', () => put<{ testimonial: Item }>('/testimonials/mine', form), 'Хадгалагдлаа. Тэнхим хянаад нүүр хуудсанд нийтэлнэ.')
    if (r) s.setData(r)
  }
  return (
    <Card>
      <CardHeader
        title="Сэтгэгдэл ба зөвлөмж"
        description="Дипломын ажлын туршлагаа хуваалцаж, доод курсийнхандаа зөвлөмж үлдээгээрэй. Тэнхим хянасны дараа нүүр хуудсанд нэрийн товчлолтойгоор харагдана."
        actions={t && <Badge tone={t.is_published ? 'green' : 'amber'}>{t.is_published ? 'Нийтлэгдсэн' : 'Хянагдаж байна'}</Badge>}
      />
      <CardBody className="space-y-4">
        <Field label="Сэтгэгдэл" required error={fields.body} hint={form.body.trim().length < 10 ? `Хамгийн багадаа 10 тэмдэгт (${form.body.trim().length}/10)` : undefined}>
          {(id) => <Textarea id={id} rows={3} maxLength={1500} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="Диплом бичих явц, юу сурсан, юу хамгийн их тус болсон бэ…" />}
        </Field>
        <Field label="Доод курсийнханд өгөх зөвлөмж" error={fields.advice}>
          {(id) => <Textarea id={id} rows={3} maxLength={1500} value={form.advice} onChange={(e) => setForm({ ...form, advice: e.target.value })} placeholder="Сэдэв сонгох, цагаа төлөвлөх, хамгаалалтад бэлдэх…" />}
        </Field>
        <div className="flex justify-end">
          <Button loading={busy === 'save'} disabled={!form.body.trim()} onClick={save}>Хадгалах</Button>
        </div>
      </CardBody>
    </Card>
  )
}

/** Эрхлэгч, нарийн бичиг: ирсэн сэтгэгдлийг нийтлэх / нуух. Хоосон бол харагдахгүй. */
export function TestimonialModeration() {
  const s = useAsync(() => get<{ testimonials: Item[] }>('/testimonials'))
  const { run, busy } = useAction()
  const list = s.data?.testimonials ?? []
  if (!list.length) return null
  const pending = list.filter((t) => !t.is_published).length
  async function toggle(t: Item) {
    const r = await run(`p${t.student_id}`, () => patch<{ testimonials: Item[] }>(`/testimonials/${t.student_id}`, { is_published: !t.is_published }), t.is_published ? 'Нуулаа.' : 'Нүүр хуудсанд нийтлэгдлээ.')
    if (r) s.setData(r)
  }
  return (
    <details className="panel mt-8" open={pending > 0}>
      <summary className="cursor-pointer px-5 py-4 text-base font-bold text-heading">
        Оюутны сэтгэгдэл хянах {pending > 0 && <Badge tone="amber">{pending} хүлээгдэж буй</Badge>}
      </summary>
      <ul className="divide-y divide-line px-5 pb-4">
        {list.map((t) => (
          <li key={t.student_id} className="flex flex-wrap items-start gap-3 py-3 text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-heading">{t.full_name}</p>
              <p className="mt-1 whitespace-pre-line text-slate-700">{t.body}</p>
              {t.advice && <p className="mt-1 whitespace-pre-line text-slate-500">Зөвлөмж: {t.advice}</p>}
            </div>
            <Button size="sm" variant={t.is_published ? 'secondary' : 'primary'} loading={busy === `p${t.student_id}`} onClick={() => toggle(t)}>
              {t.is_published ? 'Нуух' : 'Нийтлэх'}
            </Button>
          </li>
        ))}
      </ul>
    </details>
  )
}
