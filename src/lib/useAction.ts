'use client'

import { useState } from 'react'
import { useToast } from '@/components/toast'
import { ApiError } from './api'
import { errorMessage } from './utils'

/** Товчны үйлдэл: ачаалал, талбарын алдаа (API fields), toast. Амжилттай бол fn-ийн утгыг буцаана. */
export function useAction() {
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  const [fields, setFields] = useState<Record<string, string>>({})
  async function run<T>(key: string, fn: () => Promise<T>, success?: string): Promise<T | undefined> {
    setBusy(key)
    setFields({})
    try {
      const r = await fn()
      if (success) toast.success(success)
      return r
    } catch (e) {
      if (e instanceof ApiError && e.fields) setFields(e.fields)
      toast.error(errorMessage(e))
      return undefined
    } finally {
      setBusy(null)
    }
  }
  return { run, busy, fields, setFields }
}
