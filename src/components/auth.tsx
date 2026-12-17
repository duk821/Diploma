'use client'

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { ShieldAlert } from 'lucide-react'
import { ApiError, get, post } from '@/lib/api'
import type { Role, User } from '@/lib/types'
import { EmptyState, LoadingState } from './ui'

interface AuthCtx {
  user: User | null
  loading: boolean
  refresh: () => Promise<User | null>
  setUser: (u: User) => void
  logout: () => Promise<void>
}

const Ctx = createContext<AuthCtx | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const refresh = useCallback(async () => {
    try {
      const { user } = await get<{ user: User }>('/auth/me')
      setUser(user)
      return user
    } catch {
      setUser(null)
      return null
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])
  // Cookie нь бүх tab-д нэг: өөр tab-д өөр хэрэглэгчээр нэвтэрвэл энэ tab-ыг шинэчилнэ (хүсэлт бусдын нэрээр явахаас сэргийлнэ).
  // Эрх солигдвол (нарийн бичиг болгох/болиулах) цэс дахин нэвтрэхгүйгээр шинэчлэгдэнэ: focus болон минут тутам.
  useEffect(() => {
    if (!user) return
    const check = () => {
      if (document.visibilityState !== 'visible') return
      get<{ user: User }>('/auth/me').then(
        (r) => {
          if (r.user.id !== user.id) window.location.reload()
          else if (r.user.role !== user.role || !!r.user.acting_secretary !== !!user.acting_secretary) setUser(r.user)
        },
        // Сүлжээний түр алдаанд биш, зөвхөн гарсан (401) үед
        (e) => e instanceof ApiError && e.status === 401 && window.location.reload(),
      )
    }
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    const timer = window.setInterval(check, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
      window.clearInterval(timer)
    }
  }, [user])
  const logout = useCallback(async () => {
    await post('/auth/logout').catch(() => {})
    setUser(null)
    window.location.href = '/login'
  }, [])
  return <Ctx.Provider value={{ user, loading, refresh, setUser, logout }}>{children}</Ctx.Provider>
}

/** Нарийн бичгийн эрхтэй эсэх: нарийн бичиг, эсвэл өөрийгөө томилсон эрхлэгч. */
export const isSecretary = (u: { role: Role; acting_secretary?: boolean }) => u.role === 'secretary' || !!u.acting_secretary

export function useAuth() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useAuth must be used inside AuthProvider')
  return c
}

/** Нэвтэрсэн хэрэглэгч (AppShell дотор үргэлж байна). */
export function useUser(): User {
  const { user } = useAuth()
  if (!user) throw new Error('useUser: нэвтрээгүй')
  return user
}

/** Зөвхөн UX: эрхгүй бол тайлбар харуулна. Эцсийн хамгаалалт API-д. */
export function RoleGate({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <LoadingState />
  if (!user || !roles.includes(user.role)) {
    return <EmptyState icon={<ShieldAlert className="size-5" />} title="Энэ хуудсыг үзэх эрх танд байхгүй" description="Цэснээс өөрт хамаарах хэсгийг сонгоно уу." />
  }
  return <>{children}</>
}
