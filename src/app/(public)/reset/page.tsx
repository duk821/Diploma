'use client'

// Шинэ нууц үг (logic.docx 4.1): токен 30 минут, нэг удаа.
import Link from 'next/link'
import { use, useState } from 'react'
import { AuthCard } from '@/components/AuthCard'
import { Button, Field, Input, Notice } from '@/components/ui'
import { ApiError, post } from '@/lib/api'
import { errorMessage } from '@/lib/utils'

export default function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = use(searchParams).token ?? ''
  const [form, setForm] = useState({ password: '', confirm: '' })
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(token ? null : { ok: false, message: 'Холбоос буруу байна.' })
  const [fields, setFields] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const mismatch = form.confirm !== '' && form.confirm !== form.password
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setFields({})
    try {
      await post('/auth/reset', { token, password: form.password })
      setState({ ok: true, message: 'Нууц үг шинэчлэгдлээ. Одоо нэвтэрч болно.' })
    } catch (err) {
      if (err instanceof ApiError && err.fields) setFields(err.fields)
      setState({ ok: false, message: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }
  const done = state?.ok
  return (
    <AuthCard title="Шинэ нууц үг" footer={<Link href={done ? '/login' : '/forgot'} className="font-medium text-brand-700 hover:underline">{done ? 'Нэвтрэх' : 'Шинэ холбоос авах'}</Link>}>
      {state && <div className="mb-4"><Notice tone={state.ok ? 'green' : 'red'}>{state.message}</Notice></div>}
      {token && !done && (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Шинэ нууц үг" required hint="Хамгийн багадаа 8 тэмдэгт" error={fields.password}>{(id) => <Input id={id} type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />}</Field>
          <Field label="Шинэ нууц үг давтах" required error={mismatch ? 'Таарахгүй байна.' : undefined}>{(id) => <Input id={id} type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />}</Field>
          <Button type="submit" loading={busy} disabled={form.password.length < 8 || mismatch || !form.confirm} className="w-full">Хадгалах</Button>
        </form>
      )}
    </AuthCard>
  )
}
