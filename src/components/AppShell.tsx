'use client'

import Link from 'next/link'
import { NotificationBell } from '@/components/NotificationBell'
import { usePathname } from 'next/navigation'
import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import {
  CalendarRange,
  ClipboardList,
  Contact,
  FilePenLine,
  FileText,
  FolderKanban,
  GraduationCap,
  LayoutDashboard,
  Lightbulb,
  ListChecks,
  LogOut,
  Menu,
  NotebookPen,
  ScrollText,
  Moon,
  MessageSquareText,
  ShieldCheck,
  Settings2,
  Sun,
  UserCheck,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from './auth'
import { Avatar, LoadingState } from './ui'
import { get } from '@/lib/api'
import { ROLE_LABEL } from '@/lib/labels'
import type { AcademicYear, Role } from '@/lib/types'
import { cn, shortName } from '@/lib/utils'

interface NavItem {
  href: string
  label: string
  icon: ComponentType<{ className?: string }>
}
interface NavGroup {
  title?: string
  items: NavItem[]
}

// Нэршил ба бүлэг нь DTPMS-design.html-ийн цэстэй ижил. Одоо байгаа route-ууд л орно.
const I = {
  home: { href: '/', label: 'Нүүр', icon: LayoutDashboard },
  tasks: { href: '/tasks', label: 'Ажлын самбар', icon: ListChecks },
  registry: { href: '/registry', label: 'Төгсөгчдийн бүртгэл', icon: FilePenLine },
  myProject: { href: '/my-project', label: 'Миний төсөл', icon: FolderKanban },
  topics: { href: '/topics', label: 'Сэдвийн сан', icon: Lightbulb },
  projects: { href: '/projects', label: 'Төслүүд', icon: FolderKanban },
  evaluations: { href: '/evaluations', label: 'Үзлэг, даалгавар', icon: ClipboardList },
  notebook: { href: '/notebook', label: 'Үнэлгээний тэмдэглэл', icon: NotebookPen },
  protocol: { href: '/protocol', label: 'Хамгаалалтын протокол', icon: ScrollText },
  finalReport: { href: '/final-report', label: 'Тайлан', icon: FileText },
  reviews: { href: '/reviews', label: 'Шүүмж', icon: GraduationCap },
  committee: { href: '/committee', label: 'Комисс томилох', icon: UserCheck },
  settings: { href: '/settings', label: 'Үзлэгийн тохиргоо', icon: Settings2 },
  users: { href: '/users', label: 'Хэрэглэгчид', icon: Users },
  teachers: { href: '/teachers', label: 'Багш нар', icon: Contact },
  surveys: { href: '/surveys', label: 'Санал асуулга', icon: MessageSquareText },
  oversight: { href: '/oversight', label: 'Нарийн бичгийн ажил', icon: ShieldCheck },
} satisfies Record<string, NavItem>

const FLOW = 'Урсгал'
const GRADES = 'Дүн ба тохиргоо'
// design.html зөвхөн эрхлэгчийн цэсийг харуулна; бусад эрх нь logic.docx 2-р хэсгийн эрхээр хасагдана
// Дүн, шүүмж нь «Үзлэг, даалгавар»-ын таб (FLOW_TABS) — хажуугийн цэсэнд гарахгүй
const MANAGER: NavGroup[] = [
  { items: [I.home, I.tasks] },
  { title: FLOW, items: [I.registry, I.topics, I.projects, I.evaluations, I.reviews, I.notebook, I.protocol, I.finalReport] },
  { title: GRADES, items: [I.committee, I.settings, I.users, I.teachers] },
]
// Эрхлэгч: бүртгэл, тэмдэглэл, протокол, комисс, хэрэглэгч нь нарийн бичгийн ажил — цэснээс хасаж, «Хяналт»-аар хянана.
// Хуудсууд URL-аар нээгдэх эрх хэвээр (API-ийн эрх өөрчлөгдөөгүй).
const HEAD: NavGroup[] = [
  { items: [I.home, I.tasks] },
  { title: FLOW, items: [I.topics, I.projects, I.evaluations, I.reviews, I.finalReport] },
  { title: 'Хяналт', items: [I.surveys, I.oversight] },
  { title: GRADES, items: [I.settings, I.teachers] },
]

export const NAV: Record<Role, NavGroup[]> = {
  head: HEAD,
  secretary: [...MANAGER.slice(0, 2), { title: GRADES, items: [...MANAGER[2].items, I.surveys] }],
  advisor: [
    { items: [I.home] },
    { title: FLOW, items: [I.topics, I.projects, I.evaluations, I.surveys] },
    { title: GRADES, items: [I.settings, I.teachers] },
  ],
  student: [
    { items: [I.home] },
    { title: FLOW, items: [I.registry, I.topics, I.myProject, I.evaluations, I.teachers, I.surveys] },
  ],
  reviewer: [{ items: [I.home] }, { title: FLOW, items: [I.evaluations, I.settings, I.teachers, I.surveys] }],
  admin: [{ items: [I.home] }, { title: GRADES, items: [I.users] }],
  external: [], // нэвтрэхгүй
  // Тэнхимийн зохицуулагч: зөвхөн жинхэнэ хамгаалалтын протокол хөтөлнө
  dept_assistant: [{ items: [I.home] }, { title: FLOW, items: [I.protocol] }],
}


/** «Үзлэг, даалгавар» доторх табууд (дүнгийн нэгтгэл хасагдсан — дүн эцсийн тайланд; шүүмж тусдаа цэс). */
export const FLOW_TABS: (NavItem & { roles: Role[] })[] = [
  { ...I.evaluations, label: 'Үзлэгүүд', roles: ['head', 'secretary', 'advisor', 'reviewer', 'student'] },
]

/** Шүүмжийн цэс: тэнхимд үргэлж; багш, шүүмжлэгчид зөвхөн шүүмж оноогдсон үед. */
function useHasReviews(role: Role) {
  const [has, setHas] = useState(false)
  useEffect(() => {
    if (role !== 'advisor' && role !== 'reviewer') return
    get<{ reviews: unknown[] }>('/reviews/mine').then((r) => setHas(r.reviews.length > 0), () => setHas(false))
  }, [role])
  return has
}
function navFor(role: Role, hasReviews: boolean): NavGroup[] {
  if (!hasReviews) return NAV[role]
  return NAV[role].map((g) => (g.title === FLOW ? { ...g, items: [...g.items.slice(0, 1), I.reviews, ...g.items.slice(1)] } : g))
}
const FLOW_HREFS = FLOW_TABS.map((t) => t.href)

function FlowTabs({ pathname, role }: { pathname: string; role: Role }) {
  const tabs = FLOW_TABS.filter((t) => t.roles.includes(role))
  if (tabs.length < 2 || !FLOW_HREFS.includes(pathname)) return null
  return (
    <nav aria-label="Үзлэг, даалгавар" className="mb-6 flex gap-1 overflow-x-auto rounded-lg bg-muted p-1">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={pathname === t.href ? 'page' : undefined}
          className={cn('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-all', pathname === t.href ? 'bg-surface text-navy-950 shadow-[0_1px_3px_rgb(0_0_0/0.1)]' : 'text-slate-600 hover:text-navy-950')}>
          <t.icon className="size-4" />{t.label}
        </Link>
      ))}
    </nav>
  )
}

function isActive(pathname: string, href: string) {
  if (href === '/evaluations' && FLOW_HREFS.includes(pathname)) return true
  const path = href.split('?')[0]
  return pathname === path || pathname.startsWith(`${path}/`)
}

function Sidebar({ role, name, year, onNavigate }: { role: Role; name: string; year: string | null; onNavigate?: () => void }) {
  const pathname = usePathname()
  const { logout } = useAuth()
  const hasReviews = useHasReviews(role)
  return (
    <div className="flex h-full flex-col">
      {year && (
        <div className="mx-3 mt-2.5 flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-brand-600">
          <CalendarRange className="size-4" aria-hidden />
          {year}
        </div>
      )}
      <nav className="min-h-0 flex-1 overflow-y-auto py-1.5" aria-label="Үндсэн цэс">
        {navFor(role, hasReviews).map((g, gi) => (
          <div key={g.title ?? gi} className={cn(gi > 0 && 'mt-1.5 border-t border-line pt-1.5')}>
            {g.title && <p className="px-5 pb-0.5 text-[11px] font-semibold text-slate-500">{g.title}</p>}
            {g.items.map((item) => {
              const active = isActive(pathname, item.href)
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? 'page' : undefined}
                  // design: идэвхтэй цэсийн «pill» (шөнийн темд градиент + гэрэлтэлт)
                  style={active ? { background: 'var(--pill)', boxShadow: '0 6px 16px var(--pill-glow)' } : undefined}
                  className={cn(
                    'relative mx-2 flex h-7 items-center gap-3 rounded-lg px-3 text-sm transition-colors duration-200',
                    active ? 'font-medium text-white' : 'text-navy-800 hover:bg-muted hover:text-brand-600',
                  )}
                >
                  <item.icon className="size-4" />
                  {item.label}
                </Link>
              )
            })}
          </div>
        ))}
      </nav>
      <div className="border-t border-line px-3 py-2">
        <div className="flex items-center gap-1">
          <Link
            href="/profile"
            onClick={onNavigate}
            aria-current={isActive(pathname, '/profile') ? 'page' : undefined}
            className={cn('flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1.5', isActive(pathname, '/profile') ? 'bg-brand-100' : 'hover:bg-muted')}
          >
            <Avatar name={name} />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-sm font-semibold text-navy-900">{shortName(name)}</p>
              <p className="truncate text-xs text-slate-500">{ROLE_LABEL[role]}</p>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => void logout()}
            className="flex size-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700"
            aria-label="Гарах"
            title="Гарах"
          >
            <LogOut className="size-4" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  )
}

function ThemeToggle() {
  const [dark, setDark] = useState(false)
  useEffect(() => setDark(document.documentElement.dataset.theme === 'dark'), [])
  const toggle = () => {
    const next = dark ? 'light' : 'dark'
    const html = document.documentElement
    html.classList.add('theme-anim')
    html.dataset.theme = next
    setTimeout(() => html.classList.remove('theme-anim'), 350)
    try {
      localStorage.setItem('theme', next)
    } catch {} // хувийн горимд хадгалахгүй байж болно
    setDark(!dark)
  }
  const label = dark ? 'Өдрийн тем' : 'Шөнийн тем'
  return (
    <button type="button" onClick={toggle} className="flex size-9 items-center justify-center rounded-lg text-slate-500 hover:bg-muted hover:text-navy-900" aria-label={label} title={label}>
      {dark ? <Sun className="size-[19px]" aria-hidden /> : <Moon className="size-[19px]" aria-hidden />}
    </button>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState<string | null>(null)
  // Cookie байсан ч session хүчингүй (хугацаа дууссан, эрх өөрчлөгдсөн) → нэвтрэх хуудас.
  useEffect(() => {
    if (!loading && !user) window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`
    // Оюутан идэвхтэй улиралд өөрийн үнэлгээ бөглөөгүй бол бусад хуудсыг нээхгүй
    else if (user?.needs_self_assessment) window.location.replace('/welcome')
  }, [loading, user])
  useEffect(() => {
    if (!user) return
    get<{ academic_years: AcademicYear[] }>('/academic-years').then(
      (r) => {
        const y = r.academic_years.find((a) => a.is_active)
        setYear(y ? `${y.name} · ${y.semester === 1 ? 'Өвлийн' : 'Зуны'} төгсөлт` : null)
      },
      () => setYear(null), // улирал харуулахгүй байх нь ажиллахад саад биш
    )
  }, [user])
  if (loading || !user || user.needs_self_assessment) return <LoadingState />
  return (
    <div className="min-h-screen">
      <header className="glass-bar fixed inset-x-0 top-0 z-30 flex h-[60px] items-center gap-3 border-b border-line px-4">
        <button type="button" className="rounded-lg p-2 text-slate-600 hover:bg-paper lg:hidden" onClick={() => setOpen(true)} aria-label="Цэс нээх">
          <Menu className="size-5" />
        </button>
        <Link href="/" className="flex items-center gap-2.5">
          <span className="flex h-9 shrink-0 items-center justify-center rounded-lg bg-brand-600 px-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element -- жижиг статик лого */}
            <img src="/ufe-logo.webp" alt="СЭЗИС" className="h-4 w-auto" />
          </span>
          <span className="leading-tight">
            <span className="block text-base font-bold text-heading">Дипломын явц</span>
            <span className="hidden text-xs text-slate-500 sm:block">СЭЗИС · МСМТ</span>
          </span>
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <NotificationBell />
          <Link href="/profile" className="hidden items-center gap-2 rounded-lg py-1 pr-3 pl-1 hover:bg-paper sm:flex">
            <Avatar name={user.full_name} src={user.has_photo ? `/api/people/${user.id}/photo?v=${user.photo_version}` : null} />
            <span className="text-sm font-medium text-navy-900">{shortName(user.full_name)}{user.role === 'secretary' && <span className="font-normal text-brand-700"> (Нарийн бичиг)</span>}</span>
          </Link>
        </div>
      </header>
      <aside className="glass-bar fixed top-[60px] bottom-0 left-0 z-20 hidden w-[240px] border-r border-line lg:block">
        <Sidebar role={user.role} name={user.full_name} year={year} />
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Цэс">
          <div className="absolute inset-0 bg-[rgb(5_7_15/0.5)]" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[260px] bg-surface">
            <button type="button" className="absolute top-3 right-3 rounded-lg p-1 text-slate-500 hover:bg-paper" onClick={() => setOpen(false)} aria-label="Цэс хаах">
              <X className="size-5" />
            </button>
            <div className="h-full pt-10">
              <Sidebar role={user.role} name={user.full_name} year={year} onNavigate={() => setOpen(false)} />
            </div>
          </aside>
        </div>
      )}
      <main className="pt-[60px] lg:pl-[240px]">
        <div className="mx-auto max-w-[1280px] px-4 py-6 sm:px-6 lg:py-8">{user && <FlowTabs pathname={pathname} role={user.role} />}{children}</div>
      </main>
    </div>
  )
}
