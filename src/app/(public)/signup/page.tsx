'use client'

import Link from 'next/link'
import { useState } from 'react'
import { MailCheck } from 'lucide-react'
import { AuthCard } from '@/components/AuthCard'
import { Button, Field, Input, Notice } from '@/components/ui'
import { ApiError, post } from '@/lib/api'
import { errorMessage } from '@/lib/utils'

export default function SignupPage() {
  const [form, setForm] = useState({ email: '', last_name: '', first_name: '', password: '', confirm: '' })
  // Оюутны код = сургуулийн имэйлийн @-ийн өмнөх хэсэг (сервер ч ингэж гаргана)
  const local = form.email.trim().split('@')[0]
  const code = /^[a-z0-9]{6,12}$/i.test(local) ? local.toUpperCase() : null
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setFields({})
    setError(null)
    if (form.password !== form.confirm) return setFields({ confirm: 'Нууц үг таарахгүй байна.' })
    setBusy(true)
    try {
      if (!form.last_name.trim() || !form.first_name.trim()) return setFields({ ...(form.last_name.trim() ? {} : { last_name: 'Овгоо оруулна уу.' }), ...(form.first_name.trim() ? {} : { first_name: 'Нэрээ оруулна уу.' }) })
      const { confirm: _, last_name, first_name, ...rest } = form
      // Сервер full_name-ийг овог/нэр болгон хуваана (нэг үсэгтэй овог → «Б.Бат»)
      const r = await post<{ message?: string; user?: unknown }>('/auth/signup', { ...rest, full_name: `${last_name.trim()} ${first_name.trim()}` })
      // Сервер шууд нэвтрүүлсэн бол (имэйл баталгаажуулалт түр унтраалттай) өөрийн үнэлгээ рүү
      if (r.user) return window.location.replace('/welcome')
      setDone(r.message ?? '')
    } catch (err) {
      if (err instanceof ApiError && err.fields) setFields(err.fields)
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <AuthCard title="Имэйлээ шалгана уу" footer={<Link href="/login" className="font-medium text-brand-700 hover:underline">Нэвтрэх хуудас руу</Link>}>
        <Notice tone="green" title={done}>
          <span className="inline-flex items-center gap-1"><MailCheck className="size-4" /> Холбоос 24 цаг хүчинтэй. Баталгаажуулсны дараа нэвтэрнэ.</span>
        </Notice>
      </AuthCard>
    )
  }

  return (
    <AuthCard
      title="Оюутны бүртгэл"
      description="Зөвхөн @ufe.edu.mn хаягаар бүртгүүлнэ. Имэйлээр баталгаажуулах холбоос очно."
      footer={<>Бүртгэлтэй юу? <Link href="/login" className="font-medium text-brand-700 hover:underline">Нэвтрэх</Link></>}
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Notice tone="red">{error}</Notice>}
        <Field label="Сургуулийн имэйл" required error={fields.email} hint={code ? `Оюутны код: ${code}` : 'жишээ: b21fa0001@ufe.edu.mn'}>
          {(id) => <Input id={id} type="email" autoComplete="email" value={form.email} onChange={set('email')} />}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Овог" required error={fields.last_name ?? fields.full_name}>
            {(id) => <Input id={id} autoComplete="family-name" value={form.last_name} onChange={set('last_name')} />}
          </Field>
          <Field label="Нэр" required error={fields.first_name}>
            {(id) => <Input id={id} autoComplete="given-name" value={form.first_name} onChange={set('first_name')} />}
          </Field>
        </div>
        <Field label="Нууц үг" required error={fields.password} hint="Хамгийн багадаа 8 тэмдэгт">
          {(id) => <Input id={id} type="password" autoComplete="new-password" value={form.password} onChange={set('password')} />}
        </Field>
        <Field label="Нууц үг давтах" required error={fields.confirm}>
          {(id) => <Input id={id} type="password" autoComplete="new-password" value={form.confirm} onChange={set('confirm')} />}
        </Field>
        <Button type="submit" loading={busy} className="w-full">Бүртгүүлэх</Button>
      </form>
    </AuthCard>
  )
}
