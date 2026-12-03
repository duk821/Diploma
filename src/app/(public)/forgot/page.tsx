'use client'

// Нууц үг мартсан (logic.docx 4.1): имэйл бүртгэлтэй эсэхийг ил гаргахгүй — хариу үргэлж ижил.
import Link from 'next/link'
import { useState } from 'react'
import { AuthCard } from '@/components/AuthCard'
import { Button, Field, Input, Notice } from '@/components/ui'
import { post } from '@/lib/api'
import { errorMessage } from '@/lib/utils'

export default function ForgotPage() {
  const [email, setEmail] = useState('')
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await post('/auth/forgot', { email })
      setState({ ok: true, message: 'Хэрэв энэ имэйл бүртгэлтэй бол нууц үг сэргээх холбоос очлоо. Холбоос 30 минут хүчинтэй.' })
    } catch (err) {
      setState({ ok: false, message: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <AuthCard title="Нууц үг сэргээх" description="Бүртгэлтэй имэйлээ оруулна уу." footer={<Link href="/login" className="font-medium text-brand-700 hover:underline">Нэвтрэх</Link>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {state && <Notice tone={state.ok ? 'green' : 'red'}>{state.message}</Notice>}
        <Field label="Имэйл" required>{(id) => <Input id={id} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Button type="submit" loading={busy} disabled={!email.includes('@')} className="w-full">Холбоос илгээх</Button>
      </form>
    </AuthCard>
  )
}
