'use client'

import Link from 'next/link'
import { use, useState } from 'react'
import { AuthCard, authInputClass } from '@/components/AuthCard'
import { Eye, EyeOff } from 'lucide-react'

import { Button, Field, Input, Notice } from '@/components/ui'
import { useAuth } from '@/components/auth'
import { ApiError, post } from '@/lib/api'
import type { User } from '@/lib/types'
import { cn, errorMessage } from '@/lib/utils'

/** Зөвхөн дотоод зам руу буцаана (open redirect-ээс сэргийлнэ). */
const safeNext = (n: unknown) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/')

export default function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext(use(searchParams).next)
  const { setUser } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ message: string; code?: string; fields?: Record<string, string> } | null>(null)
  const [resent, setResent] = useState(false)
  const [showPw, setShowPw] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const { user } = await post<{ user: User }>('/auth/login', { email, password })
      setUser(user)
      window.location.href = next
    } catch (err) {
      setError(err instanceof ApiError ? { message: err.message, code: err.code, fields: err.fields } : { message: errorMessage(err) })
      setBusy(false)
    }
  }

  async function resend() {
    await post('/auth/resend-verification', { email }).catch(() => {})
    setResent(true)
  }

  return (
    <AuthCard
      title="Системд нэвтрэх"
      footer={
        <>
          Бүртгэлгүй юу? <Link href="/signup" className="font-semibold text-brand-700 hover:underline">Оюутнаар бүртгүүлэх</Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && (
          <Notice tone="red">
            {error.message}
            {error.code === 'not_verified' && (
              <div className="mt-2">
                {resent ? 'Шинэ холбоос илгээлээ (1 минутад нэг удаа).' : <button type="button" className="font-medium underline" onClick={resend}>Баталгаажуулах холбоосыг дахин илгээх</button>}
              </div>
            )}
          </Notice>
        )}
        <Field label="Имэйл" error={error?.fields?.email}>
          {(id) => <Input id={id} type="email" autoComplete="email" placeholder="name@ufe.edu.mn" className={authInputClass} value={email} onChange={(e) => setEmail(e.target.value)} required />}
        </Field>
        <Field label="Нууц үг" error={error?.fields?.password}>
          {(id) => (
            <div className="relative">
              <Input id={id} type={showPw ? 'text' : 'password'} autoComplete="current-password" placeholder="Нууц үг" className={cn(authInputClass, 'pr-11')} value={password} onChange={(e) => setPassword(e.target.value)} required />
              <button
                type="button"
                onClick={() => setShowPw(!showPw)}
                className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:text-navy-900"
                aria-label={showPw ? 'Нууц үгийг нуух' : 'Нууц үгийг харуулах'}
              >
                {showPw ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
              </button>
            </div>
          )}
        </Field>
        <Button type="submit" loading={busy} className="h-11 w-full px-[22px] text-[15px]">
          Нэвтрэх
        </Button>
        <p className="text-right text-sm"><Link href="/forgot" className="font-medium text-brand-700 hover:underline">Нууц үгээ мартсан уу?</Link></p>
      </form>
    </AuthCard>
  )
}
