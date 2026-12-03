'use client'

import Link from 'next/link'
import { use, useEffect, useRef, useState } from 'react'
import { AuthCard } from '@/components/AuthCard'
import { LoadingState, Notice } from '@/components/ui'
import { post } from '@/lib/api'
import { errorMessage } from '@/lib/utils'

export default function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = use(searchParams).token ?? ''
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(token ? null : { ok: false, message: 'Холбоос буруу байна.' })
  const sent = useRef(false)
  useEffect(() => {
    if (!token || sent.current) return
    sent.current = true // токен нэг удаагийнх: StrictMode-ийн давхар дуудлагаас сэргийлнэ
    post('/auth/verify-email', { token }).then(
      () => setState({ ok: true, message: 'Имэйл баталгаажлаа. Одоо нэвтэрч болно.' }),
      (e) => setState({ ok: false, message: errorMessage(e) }),
    )
  }, [token])
  return (
    <AuthCard title="Имэйл баталгаажуулах" footer={<Link href="/login" className="font-medium text-brand-700 hover:underline">Нэвтрэх</Link>}>
      {state ? <Notice tone={state.ok ? 'green' : 'red'}>{state.message}</Notice> : <LoadingState label="Шалгаж байна…" />}
      {state && !state.ok && <p className="mt-3 text-sm text-slate-500">Нэвтрэх хуудаснаас шинэ холбоос авч болно.</p>}
    </AuthCard>
  )
}
