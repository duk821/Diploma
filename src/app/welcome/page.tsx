'use client'

// Өөрийн үнэлгээ + төгсөгчийн бүртгэлийн мэдээлэл (нэвтэрсний дараа, оюутан): идэвхтэй улиралд бөглөөгүй бол AppShell энд чиглүүлнэ.
// Босго хангаагүй ч хаахгүй — хадгалаад тэнхимд анхааруулга (flags) очно.
import { useEffect, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ArrowLeft, Check, CircleCheck, GraduationCap, LogOut, Save } from 'lucide-react'
import { useAuth } from '@/components/auth'
import { useToast } from '@/components/toast'
import { Button, ErrorState, Field, Input, LoadingState, ProgressBar, Select, Textarea } from '@/components/ui'
import type { Mine } from '@/components/StudentRegistration'
import { get, put } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { SelfAssessmentData } from '@/lib/types'
import { useAction } from '@/lib/useAction'
import { useAsync } from '@/lib/useAsync'

const num = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(',', '.')))

export default function WelcomePage() {
  const { user, loading } = useAuth()
  const router = useRouter()
  useEffect(() => {
    if (loading) return
    if (!user) window.location.href = '/login?next=/welcome'
    else if (user.role !== 'student') router.replace('/')
  }, [loading, user, router])
  if (loading || user?.role !== 'student') return <LoadingState />
  return <Welcome firstName={user.first_name ?? user.full_name} />
}

function Welcome({ firstName }: { firstName: string }) {
  const s = useAsync(async () => {
    const [sa, reg] = await Promise.all([get<SelfAssessmentData>('/self-assessment/me'), get<Mine>('/registrations/me')])
    return { sa, reg }
  })
  if (s.loading) return <LoadingState />
  if (s.error) return <div className="mx-auto max-w-2xl p-6"><ErrorState error={s.error} onRetry={s.reload} /></div>
  return s.data && <AssessmentWizard data={s.data.sa} reg={s.data.reg} firstName={firstName} />
}

function AssessmentWizard({ data, reg, firstName }: { data: SelfAssessmentData; reg: Mine; firstName: string }) {
  const { user, refresh, logout } = useAuth()
  const router = useRouter()
  const toast = useToast()
  const { run, busy, fields } = useAction()
  const saved = data.self_assessment
  const t = data.thresholds
  const [gpa, setGpa] = useState(saved ? String(saved.gpa) : '')
  const [credits, setCredits] = useState(saved ? String(saved.credits) : '')
  const [exam, setExam] = useState<'yes' | 'no' | null>(saved ? (saved.exam_score === null ? 'no' : 'yes') : null)
  const [score, setScore] = useState(saved?.exam_score != null ? String(saved.exam_score) : '')
  const [done, setDone] = useState<string[]>(saved?.courses_done ?? [])
  const r0 = reg.registration
  const regLocked = r0?.status === 'approved' // батлагдсан бүртгэлийг оюутан засахгүй
  const [rf, setRf] = useState({ phone: r0?.phone ?? user?.phone ?? '', thesis_type: r0?.thesis_type ?? '', organization: r0?.organization ?? '', interests: r0?.interests ?? '', skills: r0?.skills ?? '', team_note: r0?.team_note ?? '', preferred_advisor_id: String(r0?.preferred_advisor_id ?? '') })
  const setR = (k: keyof typeof rf) => (ev: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setRf({ ...rf, [k]: ev.target.value })

  const g = num(gpa), c = num(credits), e = num(score)
  const gpaOk = g >= 0 && g <= 4
  const creditsOk = Number.isInteger(c) && c >= 0 && c <= 250
  const scoreOk = Number.isInteger(e) && e >= 0 && e <= 100
  const sections = [gpaOk && creditsOk, exam === 'no' || (exam === 'yes' && scoreOk), t.courses.length === 0 || done.length > 0, regLocked || (/^[0-9+\-\s]{6,20}$/.test(rf.phone.trim()) && !!rf.thesis_type)] // жагсаалт хоосон бол автоматаар бөглөгдсөн
  const filled = sections.filter(Boolean).length
  const complete = filled === sections.length

  // Сервер дээрх saFlags-тай ижил дүрэм (урьдчилсан дүгнэлт)
  const warnings = [
    g < t.min_gpa && `ҮГД ${t.min_gpa}-оос бага`,
    c < t.min_credits && `Хуримтлуулсан кредит ${t.min_credits}-аас бага`,
    exam === 'no' && 'Нэгдсэн шалгалт өгөөгүй',
    exam === 'yes' && e < t.min_exam && `Нэгдсэн шалгалтын оноо ${t.min_exam}-аас бага`,
    ...t.courses.filter((x) => !done.includes(x.code)).map((x) => `Холбоос хичээл дутуу: ${x.code} ${x.name}`),
  ].filter((x): x is string => !!x)

  async function submit(ev: React.FormEvent) {
    ev.preventDefault()
    if (!complete) return toast.error('Бүх асуултад хариулна уу.')
    const r = await run('save', async () => {
      if (!regLocked) await put('/registrations/me', { ...rf, preferred_advisor_id: rf.preferred_advisor_id ? Number(rf.preferred_advisor_id) : null })
      return put<SelfAssessmentData>('/self-assessment/me', { gpa: g, credits: c, exam_score: exam === 'yes' ? e : null, courses_done: done })
    }, 'Баярлалаа! Хариулт тань хадгалагдлаа.')
    if (!r) return
    await refresh()
    router.replace(saved ? '/profile' : '/')
  }

  return (
    <div className="min-h-screen">
      <header className="glass-bar sticky top-0 z-30 border-b border-line">
        <div className="mx-auto flex h-14 max-w-2xl items-center gap-2.5 px-4">
          <span className="flex size-8 items-center justify-center rounded-full bg-brand-600 text-white"><GraduationCap className="size-4" aria-hidden /></span>
          <span className="font-bold text-heading">Дипломын явц</span>
          {saved ? (
            <button type="button" onClick={() => router.back()} className="ml-auto flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-slate-600 hover:bg-muted"><ArrowLeft className="size-4" aria-hidden />Буцах</button>
          ) : (
            <button type="button" onClick={() => void logout()} className="ml-auto flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-slate-600 hover:bg-muted"><LogOut className="size-4" aria-hidden />Гарах</button>
          )}
        </div>
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 pb-2">
          <ProgressBar value={filled} max={sections.length} tone={complete ? 'green' : 'navy'} />
          <span className="shrink-0 text-xs text-slate-500 tabular-nums">{filled}/{sections.length} хэсэг</span>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 py-8">
        <h1 className="text-2xl font-bold text-heading">Тавтай морил, {firstName}!</h1>
        <p className="mt-1 text-sm text-slate-500">Infosys дахь мэдээллээ шалгаад доорх асуултад хариулна уу. Шаардлага хангаагүй байсан ч системийг ашиглах боломжтой — тэнхим анхааруулга харна.</p>

        <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
          <Section n={1} done={sections[0]} title="Суралцалтын үзүүлэлт">
            <div className="grid gap-4 sm:grid-cols-2">
              <NumField label="Үнэлгээний голч дүн (ҮГД)" placeholder="Жишээ нь 3.20" inputMode="decimal" value={gpa} onChange={setGpa} error={fields.gpa ?? (gpa && !gpaOk ? 'ҮГД 0–4 хооронд байна.' : undefined)}
                req={`Шаардлага: ${t.min_gpa.toFixed(1)} ба түүнээс дээш`} met={gpaOk ? g >= t.min_gpa : null} />
              <NumField label="Хуримтлуулсан кредит" placeholder="Жишээ нь 120" inputMode="numeric" value={credits} onChange={setCredits} error={fields.credits ?? (credits && !creditsOk ? 'Кредит 0–250 хоорондох бүхэл тоо.' : undefined)}
                req={`Шаардлага: хамгийн багадаа ${t.min_credits} кредит`} met={creditsOk ? c >= t.min_credits : null} />
            </div>
          </Section>

          <Section n={2} done={sections[1]} title="Нэгдсэн шалгалт">
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-navy-900">Нэгдсэн шалгалтаа өгсөн үү?</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {([['yes', 'Өгсөн'], ['no', 'Хараахан өгөөгүй']] as const).map(([v, label]) => (
                  <label key={v} className={cn('flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium transition-colors', exam === v ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-line hover:bg-muted')}>
                    <input type="radio" name="exam" value={v} checked={exam === v} onChange={() => setExam(v)} className="size-4 accent-brand-600" />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
            {exam === 'yes' && (
              <div className="mt-4 sm:w-1/2">
                <NumField label="Шалгалтын оноо" placeholder="0–100" inputMode="numeric" value={score} onChange={setScore} error={fields.exam_score ?? (score && !scoreOk ? 'Оноо 0–100 хоорондох бүхэл тоо.' : undefined)}
                  req={`Шаардлага: ${t.min_exam} ба түүнээс дээш`} met={scoreOk ? e >= t.min_exam : null} />
              </div>
            )}
          </Section>

          <Section n={3} done={sections[2]} title="Үзсэн холбоос хичээлүүд">
            {t.courses.length === 0 ? (
              <p className="text-sm text-slate-500">Энэ улиралд холбоос хичээл тохируулаагүй байна.</p>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  {t.courses.map((x) => {
                    const on = done.includes(x.code)
                    return (
                      <label key={x.code} className={cn('flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition-colors', on ? 'border-brand-600 bg-brand-50' : 'border-line hover:bg-muted')}>
                        <input type="checkbox" checked={on} onChange={(ev) => setDone(ev.target.checked ? [...done, x.code] : done.filter((d) => d !== x.code))} className="mt-1 size-4 accent-brand-600" />
                        <span>
                          <span className="block text-xs font-semibold text-slate-500">{x.code}</span>
                          <span className="block text-sm text-navy-900">{x.name}</span>
                        </span>
                      </label>
                    )
                  })}
                </div>
                <div className="mt-3 flex items-center justify-between text-xs">
                  <span className="text-slate-500 tabular-nums">{done.length}/{t.courses.length} хичээл сонгосон</span>
                  {done.length === t.courses.length ? (
                    <button type="button" onClick={() => setDone([])} className="font-medium text-brand-600 hover:underline">Бүгдийг арилгах</button>
                  ) : (
                    <button type="button" onClick={() => setDone(t.courses.map((x) => x.code))} className="font-medium text-brand-600 hover:underline">Бүгдийг үзсэн</button>
                  )}
                </div>
              </>
            )}
          </Section>

          <Section n={4} done={sections[3]} title="Бүртгэлийн мэдээлэл">
            {regLocked ? (
              <p className="text-sm text-slate-500">Таны бүртгэл тэнхимээр батлагдсан. Засах шаардлагатай бол тэнхимд хандана уу.</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Утас" required error={fields.phone}>{(id) => <Input id={id} type="tel" maxLength={20} value={rf.phone} onChange={setR('phone')} />}</Field>
                <Field label="Дипломын төрөл" required error={fields.thesis_type}>{(id) => <Select id={id} value={rf.thesis_type} onChange={setR('thesis_type')}><option value="">Сонгоно уу</option>{reg.thesis_types.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</Select>}</Field>
                <Field label="Байгууллага" error={fields.organization}>{(id) => <Input id={id} maxLength={200} value={rf.organization} onChange={setR('organization')} />}</Field>
                <Field label="Хүссэн ментор багш" error={fields.preferred_advisor_id} hint="Эцсийн ментор багшийг тэнхим томилно.">{(id) => <Select id={id} value={rf.preferred_advisor_id} onChange={setR('preferred_advisor_id')}><option value="">Сонгоогүй</option>{reg.advisors.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}</Select>}</Field>
                {(['interests', 'skills', 'team_note'] as const).map((k) => (
                  <Field key={k} label={{ interests: 'Сонирхож буй чиглэл', skills: 'Ур чадвар', team_note: 'Багаар ажиллах тухай тэмдэглэл' }[k]} error={fields[k]} className="sm:col-span-2">{(id) => <Textarea id={id} maxLength={2000} value={rf[k]} onChange={setR(k)} />}</Field>
                ))}
              </div>
            )}
          </Section>

          {complete && (
            <div role="status" className={cn('rounded-xl border px-4 py-3 text-sm', warnings.length ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-emerald-300 bg-emerald-50 text-emerald-900')}>
              {warnings.length ? (
                <>
                  <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="size-4" aria-hidden />Анхаарах зүйл байна</p>
                  <ul className="mt-1.5 list-disc pl-6">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
                </>
              ) : (
                <p className="flex items-center gap-2 font-semibold"><CircleCheck className="size-4" aria-hidden />Дипломын шаардлагыг хангаж байна</p>
              )}
            </div>
          )}

          <div className="flex justify-end pt-2">
            <Button type="submit" loading={busy === 'save'} disabled={!complete}><Save className="size-4" aria-hidden />{saved ? 'Хадгалах' : 'Хадгалаад үргэлжлүүлэх'}</Button>
          </div>
        </form>
      </main>
    </div>
  )
}

function Section({ n, done, title, children }: { n: number; done: boolean; title: string; children: ReactNode }) {
  return (
    <section className="panel p-5 sm:p-6" aria-labelledby={`s${n}`}>
      <h2 id={`s${n}`} className="mb-4 flex items-center gap-3 font-semibold text-heading">
        <span className={cn('flex size-7 items-center justify-center rounded-full text-xs font-semibold', done ? 'bg-emerald-600 text-white' : 'bg-brand-50 text-brand-600')} aria-hidden>
          {done ? <Check className="size-4" /> : n}
        </span>
        {title}
        {done && <span className="sr-only">(бөглөсөн)</span>}
      </h2>
      {children}
    </section>
  )
}

/** met: null — хариулаагүй (саарал), true — хангасан (ногоон), false — хангаагүй (шар). */
function NumField({ label, req, met, error, value, onChange, ...rest }: { label: string; req: string; met: boolean | null; error?: string; value: string; onChange: (v: string) => void; placeholder: string; inputMode: 'decimal' | 'numeric' }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium text-navy-900">{label}</span>
      <Input {...rest} value={value} onChange={(ev) => onChange(ev.target.value)} aria-invalid={!!error || undefined} />
      {error ? (
        <span className="block text-xs text-red-700">{error}</span>
      ) : (
        <span className={cn('flex items-center gap-1 text-xs', met === null ? 'text-slate-500' : met ? 'text-emerald-700' : 'text-amber-700')}>
          {met === true && <Check className="size-3.5" aria-hidden />}
          {met === false && <AlertTriangle className="size-3.5" aria-hidden />}
          {req}
        </span>
      )}
    </label>
  )
}
