'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export interface AsyncState<T> {
  data: T | undefined
  error: unknown
  loading: boolean
  reload: () => void
  /** Серверийн шинэ хариугаар шууд солих (дахин ачаалалгүй). */
  setData: (d: T) => void
}

/** deps өөрчлөгдөх бүрт fn-ийг ажиллуулна; хуучин хариу шинийг дарахгүй. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []): AsyncState<T> {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  const seq = useRef(0)
  useEffect(() => {
    const my = ++seq.current
    setLoading(true)
    setError(null)
    fn().then(
      (d) => my === seq.current && (setData(d), setLoading(false)),
      (e) => my === seq.current && (setError(e), setLoading(false)),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { data, error, loading, reload, setData }
}
