'use client'

import Link from 'next/link'
import { useState } from 'react'
import { AuthCard } from '@/components/AuthCard'
import { Button, Field, Input, Notice, Tabs } from '@/components/ui'
import { ApiError, post } from '@/lib/api'
import { errorMessage } from '@/lib/utils'

export default function SignupPage() {
  const [role, setRole] = useState<'student' | 'advisor'>('student')
  const [form, setForm] = useState({ email: '', last_name: '', first_name: '', password: '', confirm: '' })
  // Оюутны код = сургуулийн имэйлийн @-ийн өмнөх хэсэг (сервер ч ингэж гаргана)
  const local = form.email.trim().split('@')[0]
  const code = role === 'student' && /^[a-z0-9]{6,12}$/i.test(local) ? local.toUpperCase() : null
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
      const r = await post<{ message?: string; user?: unknown }>('/auth/signup', { ...rest, role, full_name: `${last_name.trim()} ${first_name.trim()}` })
      // Оюутан шууд нэвтэрч өөрийн үнэлгээ рүү; багш идэвхжүүлэлт хүлээнэ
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
      <AuthCard title="Бүртгэл хүлээгдэж байна" footer={<Link href="/login" className="font-medium text-brand-700 hover:underline">Нэвтрэх хуудас руу</Link>}>
        <Notice tone="green" title={done}>
          Тэнхимийн нарийн бичиг эсвэл эрхлэгч идэвхжүүлсний дараа имэйл, нууц үгээрээ нэвтэрнэ.
        </Notice>
      </AuthCard>
    )
  }

  return (
    <AuthCard
      title="Бүртгүүлэх"
      description="Зөвхөн @ufe.edu.mn хаягаар бүртгүүлнэ."
      footer={<>Бүртгэлтэй юу? <Link href="/login" className="font-medium text-brand-700 hover:underline">Нэвтрэх</Link></>}
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Tabs value={role} onChange={setRole} label="Бүртгүүлэх эрх" items={[{ value: 'student', label: 'Оюутан' }, { value: 'advisor', label: 'Багш' }]} />
        {role === 'advisor' && <Notice>Багшийн бүртгэлийг тэнхим идэвхжүүлсний дараа нэвтэрнэ.</Notice>}
        {error && <Notice tone="red">{error}</Notice>}
        <Field label="Сургуулийн имэйл" required error={fields.email} hint={code ? `Оюутны код: ${code}` : role === 'student' ? 'жишээ: b21fa0001@ufe.edu.mn' : 'жишээ: bat@ufe.edu.mn'}>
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
