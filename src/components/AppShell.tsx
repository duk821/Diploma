'use client'

import Link from 'next/link'
import { NotificationBell } from '@/components/NotificationBell'
import { usePathname } from 'next/navigation'
import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import {
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  Contact,
  FilePenLine,
  FileText,
  FolderKanban,
  GraduationCap,
  HelpCircle,
  LayoutDashboard,
  Lightbulb,
  ListChecks,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  NotebookPen,
  ScrollText,
  Moon,
  MessageSquare,
  MessageSquareText,
  ShieldCheck,
  Settings2,
  Sun,
  UserCheck,
  Users,
  X,
} from 'lucide-react'
import { isSecretary, useAuth } from './auth'
import { TermSwitcher } from './TermSwitcher'
import { Avatar, LoadingState } from './ui'
import { get } from '@/lib/api'
import { ROLE_LABEL } from '@/lib/labels'
import type { Role } from '@/lib/types'
import { cn, shortName } from '@/lib/utils'

interface NavItem {
  href: string
  label: string
  icon: ComponentType<{ className?: string }>
  /** Дэд цэс: дарахад доош задарна */
  children?: { href: string; label: string }[]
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
  evaluations: { href: '/evaluations', label: 'Дипломын явц', icon: ClipboardList },
  notebook: { href: '/notebook', label: 'Үнэлгээний тэмдэглэл', icon: NotebookPen },
  protocol: { href: '/protocol', label: 'Хамгаалалтын протокол', icon: ScrollText },
  finalReport: { href: '/final-report', label: 'Тайлан', icon: FileText },
  reviews: { href: '/reviews', label: 'Шүүмж', icon: GraduationCap },
  committee: { href: '/committee', label: 'Комисс томилох', icon: UserCheck },
  settings: { href: '/settings', label: 'Үзлэгийн тохиргоо', icon: Settings2 },
  graduation: { href: '/graduation', label: 'Төгсөлтийн ажил', icon: ClipboardCheck },
  users: { href: '/users', label: 'Хэрэглэгчийн бүртгэл', icon: Users, children: [
    { href: '/users/teacher', label: 'Багш' },
    { href: '/users/student', label: 'Оюутан' },
    { href: '/users/other', label: 'Бусад' },
  ] },
  teachers: { href: '/teachers', label: 'Багш нар', icon: Contact },
  surveys: { href: '/surveys', label: 'Санал асуулга', icon: MessageSquareText },
  feedback: { href: '/feedback', label: 'Үнэлгээ, зөвлөмж', icon: MessageSquare },
  oversight: { href: '/oversight', label: 'Нарийн бичгийн ажил', icon: ShieldCheck },
  docs: { href: '/notebook', label: 'Баримт бичиг', icon: FileText },
} satisfies Record<string, NavItem>

const FLOW = 'Диплом'
const GRADES = 'Дүн ба тохиргоо'
// design.html зөвхөн эрхлэгчийн цэсийг харуулна; бусад эрх нь logic.docx 2-р хэсгийн эрхээр хасагдана
// Дүн, шүүмж нь «Үзлэг, даалгавар»-ын таб (FLOW_TABS) — хажуугийн цэсэнд гарахгүй
// Эрхлэгч: бүртгэл, тэмдэглэл, протокол, комисс, хэрэглэгч нь нарийн бичгийн ажил — цэснээс хасаж, «Хяналт»-аар хянана.
// Хуудсууд URL-аар нээгдэх эрх хэвээр (API-ийн эрх өөрчлөгдөөгүй).
// Ажлын самбар, шүүмж хасагдсан; нарийн бичгийн хяналт нүүр самбарт (тэнхимийн эрхлэгчийн шийдвэр, 2026-12).
const HEAD: NavGroup[] = [
  { items: [I.home] },
  // Төслүүд хасагдсан; санал асуулга буцааж цэсэнд (эрхлэгчийн шийдвэр, 2026-12)
  { title: FLOW, items: [I.topics, I.evaluations, I.finalReport, I.surveys] },
  { title: GRADES, items: [I.settings, I.teachers] },
]

// Багш: үзлэгийн тохиргоо зөвхөн эрхлэгч, нарийн бичигт; багш нар нүүрний доор (2026-12)
const ADVISOR: NavGroup[] = [
  { items: [I.home, I.teachers] },
  { title: FLOW, items: [I.topics, I.projects, I.evaluations, I.surveys] },
]

// Хэрэглэгчийн бүртгэл Нүүрийн доор (navFor), төгсөлтийн ажил комиссын доор (2026-12)
const SECRETARY_GROUP: NavGroup = { title: 'Нарийн бичиг', items: [I.settings, I.docs, I.committee, I.graduation] }

export const NAV: Record<Role, NavGroup[]> = {
  head: HEAD,
  // Нарийн бичиг нь мөн ментор багш: багшийн цэс + өөрийн ажлын бүлэг
  // Тэмдэглэл, протокол, тайлан нь «Баримт бичиг»-ийн дэд таб (DOC_TABS)
  secretary: [
    { items: [I.home, I.users, I.teachers] },
    { title: FLOW, items: [I.topics, I.projects, I.evaluations, I.reviews, I.surveys] },
    // «Дүн ба тохиргоо» бүлэггүй: тохиргоо энд, багш нар нүүрний доор
    SECRETARY_GROUP,
  ],
  advisor: ADVISOR,
  student: [
    { items: [I.home] },
    { title: FLOW, items: [I.topics, I.myProject, I.evaluations, I.teachers, I.surveys] }, // бүртгэл → /welcome, профайл
  ],
  reviewer: [{ items: [I.home, I.teachers] }, { title: FLOW, items: [I.evaluations, I.surveys] }],
  admin: [{ items: [I.home] }, { title: GRADES, items: [I.users] }],
  external: [], // нэвтрэхгүй
  // Тэнхимийн туслах: зөвхөн эцсийн хамгаалалтын протокол хөтөлнө
  dept_assistant: [{ items: [I.home, I.users] }, { title: FLOW, items: [I.protocol, I.graduation] }],
}


/** «Үзлэг, даалгавар» доторх табууд (дүнгийн нэгтгэл хасагдсан — дүн эцсийн тайланд; шүүмж тусдаа цэс). */
export const FLOW_TABS: (NavItem & { roles: Role[] })[] = [
  { ...I.evaluations, label: 'Үзлэгүүд', roles: ['head', 'secretary', 'advisor', 'reviewer', 'student'] },
]

/** Шүүмжийн цэс: нарийн бичигт үргэлж; багш, эрхлэгч, шүүмжлэгчид зөвхөн шүүмж оноогдсон үед.
 *  Нарийн бичиг оноох/болиулахад дахин нэвтрэхгүйгээр гарч/алга болно (focus болон минут тутам шалгана). */
function useHasReviews(role: Role) {
  const [has, setHas] = useState(false)
  useEffect(() => {
    if (role !== 'advisor' && role !== 'reviewer' && role !== 'head') return setHas(false)
    const check = () => {
      if (document.visibilityState !== 'visible') return
      get<{ reviews: { current: boolean }[] }>('/reviews/mine').then((r) => setHas(r.reviews.length > 0), () => {})
    }
    check()
    window.addEventListener('focus', check)
    const timer = window.setInterval(check, 60_000)
    return () => {
      window.removeEventListener('focus', check)
      window.clearInterval(timer)
    }
  }, [role])
  return has
}
function navFor(role: Role, hasReviews: boolean, actingSecretary: boolean): NavGroup[] {
  // Өөрийгөө нарийн бичгээр томилсон эрхлэгч: нарийн бичгийн бүлэг нэмэгдэнэ (тохиргоо давхардахгүй)
  // Хэрэглэгчийн бүртгэл нарийн бичигтэй адил Нүүрийн доор
  const base = actingSecretary
    ? [
        ...NAV[role].map((g, i) => {
          const items = g.items.filter((x) => !SECRETARY_GROUP.items.includes(x) && x !== I.users)
          return { ...g, items: i === 0 ? [items[0], I.users, ...items.slice(1)] : items }
        }),
        SECRETARY_GROUP,
      ]
    : NAV[role]
  // Шүүмжлэгчийг зөвхөн нарийн бичиг ононо: томилогдсон эрхлэгчид ч «Шүүмж» цэс хэрэгтэй
  if (!hasReviews && !actingSecretary) return base
  return base.map((g) => (g.title === FLOW ? { ...g, items: [...g.items.slice(0, 1), I.reviews, ...g.items.slice(1)] } : g))
}
const FLOW_HREFS = FLOW_TABS.map((t) => t.href)

/** «Баримт бичиг» доторх табууд — тус бүр өөрийн хуудастай. */
const DOC_TABS: (NavItem & { roles: Role[] })[] = [
  { ...I.notebook, roles: ['secretary'] }, // эрхлэгчид харагдахгүй (2026-12)
  { ...I.protocol, roles: ['dept_assistant'] }, // нарийн бичигт харагдахгүй (2026-12)
  { ...I.finalReport, roles: ['head', 'secretary'] },
]
const DOC_HREFS = DOC_TABS.map((t) => t.href)

/** Хуудасны дээд дэд цэс (сегмент товч) — 2-оос цөөн таб бол харуулахгүй. */
function SubTabs({ pathname, role }: { pathname: string; role: Role }) {
  const group = FLOW_HREFS.includes(pathname) ? { label: 'Явцын үзлэг', tabs: FLOW_TABS } : DOC_HREFS.includes(pathname) ? { label: 'Баримт бичиг', tabs: DOC_TABS } : null
  const tabs = group?.tabs.filter((t) => t.roles.includes(role)) ?? []
  if (!group || tabs.length < 2) return null
  return (
    <nav aria-label={group.label} className="mb-6 inline-flex max-w-full gap-1 overflow-x-auto rounded-full border border-line bg-surface p-1.5 shadow-[0_1px_3px_rgb(0_0_0/0.08)]">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={pathname === t.href ? 'page' : undefined}
          className={cn('inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-all', pathname === t.href ? 'btn-primary text-white' : 'text-slate-500 hover:text-navy-950')}>
          <t.icon className="size-4" />{t.label}
        </Link>
      ))}
    </nav>
  )
}

function isActive(pathname: string, href: string) {
  if (href === '/evaluations' && FLOW_HREFS.includes(pathname)) return true
  if (href === I.docs.href && DOC_HREFS.includes(pathname)) return true
  const path = href.split('?')[0]
  return pathname === path || pathname.startsWith(`${path}/`)
}

/** Хажуугийн цэс: хураахад зөвхөн дугуй дүрсүүд үлдэнэ (сонголт хөтчид хадгалагдана). */
function Sidebar({ role, actingSecretary = false, collapsed, onToggle, onNavigate }: { role: Role; actingSecretary?: boolean; collapsed: boolean; onToggle?: () => void; onNavigate?: () => void }) {
  const pathname = usePathname()
  const { logout } = useAuth()
  const hasReviews = useHasReviews(role)
  // Хураасан бүлгүүд (хөтчид хадгалагдана)
  const [closed, setClosed] = useState<string[]>([])
  useEffect(() => {
    try { setClosed(JSON.parse(localStorage.getItem('nav-closed') ?? '[]')) } catch {}
  }, [])
  const toggleGroup = (t: string) => {
    const next = closed.includes(t) ? closed.filter((x) => x !== t) : [...closed, t]
    setClosed(next)
    localStorage.setItem('nav-closed', JSON.stringify(next))
  }
  return (
    <div className="flex h-full flex-col">
      <div className={cn('flex items-center gap-2.5 pt-5 pb-4', collapsed ? 'flex-col px-2' : 'px-5')}>
        <Link href="/" onClick={onNavigate} className="flex min-w-0 items-center gap-2.5" title="Дипломын явц">
          <span className="sb-icon-active flex h-10 w-12 shrink-0 items-center justify-center rounded-2xl">
            {/* eslint-disable-next-line @next/next/no-img-element -- жижиг статик лого */}
            <img src="/ufe-logo.webp" alt="СЭЗИС" className="h-3 w-auto" />
          </span>
          {!collapsed && (
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-[15px] font-bold text-heading">СЭЗИС МСМТ</span>
            </span>
          )}
        </Link>
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            className={cn('flex size-8 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-muted hover:text-heading', !collapsed && 'ml-auto')}
            aria-label={collapsed ? 'Цэс дэлгэх' : 'Цэс хураах'}
            title={collapsed ? 'Цэс дэлгэх' : 'Цэс хураах'}
            aria-expanded={!collapsed}
          >
            {collapsed ? <PanelLeftOpen className="size-[18px]" aria-hidden /> : <PanelLeftClose className="size-[18px]" aria-hidden />}
          </button>
        )}
      </div>
      <nav className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto pb-2" aria-label="Үндсэн цэс">
        {navFor(role, hasReviews, actingSecretary).map((g, gi) => (
          <div key={g.title ?? gi} className={cn(gi > 0 && 'mt-3')}>
            {g.title && (collapsed ? <div className="mx-auto mb-2 h-px w-8 bg-line" aria-hidden /> : (
              <button type="button" onClick={() => toggleGroup(g.title!)} aria-expanded={!closed.includes(g.title)}
                className="flex w-full items-center justify-between px-6 pb-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase hover:text-heading">
                {g.title}
                <ChevronDown className={cn('size-3.5 transition-transform', closed.includes(g.title) && '-rotate-90')} aria-hidden />
              </button>
            ))}
            {!(g.title && !collapsed && closed.includes(g.title)) && g.items.map((item) => {
              const active = isActive(pathname, item.href)
              if (item.children && !collapsed) return <NavDropdown key={item.href} item={item} pathname={pathname} active={active} onNavigate={onNavigate} />
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? 'page' : undefined}
                  title={collapsed ? item.label : undefined}
                  aria-label={collapsed ? item.label : undefined}
                  className={cn(
                    'group mx-3 flex h-11 items-center gap-3 rounded-full pr-3 pl-1 text-[13.5px] transition-colors duration-200',
                    collapsed && 'justify-center px-0',
                    active ? 'sb-row-active font-semibold text-heading' : 'text-slate-600 hover:text-heading',
                  )}
                >
                  <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-full transition-all duration-200', active ? 'sb-icon-active text-white' : 'sb-icon text-slate-500 group-hover:text-brand-600')}>
                    <item.icon className="size-[17px]" />
                  </span>
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </Link>
              )
            })}
          </div>
        ))}
      </nav>
      <div className="px-0 pt-2 pb-4">
        <button
          type="button"
          onClick={() => void logout()}
          title={collapsed ? 'Гарах' : undefined}
          aria-label="Гарах"
          className={cn('group mx-3 flex h-11 w-[calc(100%-1.5rem)] items-center gap-3 rounded-full pr-3 pl-1 text-[13.5px] text-slate-600 transition-colors hover:text-red-700', collapsed && 'justify-center px-0')}
        >
          <span className="sb-icon flex size-9 shrink-0 items-center justify-center rounded-full text-slate-500 group-hover:text-red-700">
            <LogOut className="size-[17px]" aria-hidden />
          </span>
          {!collapsed && 'Гарах'}
        </button>
      </div>
    </div>
  )
}

/** Дэд цэстэй мөр: дарахад доош задарна; идэвхтэй хуудас дотор нь бол нээлттэй эхэлнэ. */
function NavDropdown({ item, pathname, active, onNavigate }: { item: NavItem; pathname: string; active: boolean; onNavigate?: () => void }) {
  const [open, setOpen] = useState(active)
  useEffect(() => { if (active) setOpen(true) }, [active])
  return (
    <div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className={cn('group mx-3 flex h-11 w-[calc(100%-1.5rem)] items-center gap-3 rounded-full pr-3 pl-1 text-[13.5px] transition-colors duration-200', active ? 'font-semibold text-heading' : 'text-slate-600 hover:text-heading')}>
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-full transition-all duration-200', active ? 'sb-icon-active text-white' : 'sb-icon text-slate-500 group-hover:text-brand-600')}>
          <item.icon className="size-[17px]" />
        </span>
        <span className="truncate">{item.label}</span>
        <ChevronDown className={cn('ml-auto size-4 shrink-0 transition-transform', !open && '-rotate-90')} aria-hidden />
      </button>
      {open && item.children!.map((c) => (
        <Link key={c.href} href={c.href} onClick={onNavigate} aria-current={pathname === c.href ? 'page' : undefined}
          className={cn('mx-3 ml-14 flex h-9 items-center rounded-full px-3 text-[13px] transition-colors', pathname === c.href ? 'sb-row-active font-semibold text-heading' : 'text-slate-600 hover:text-heading')}>
          {c.label}
        </Link>
      ))}
    </div>
  )
}

function ThemeToggle() {
  const [dark, setDark] = useState(false)
  useEffect(() => setDark(document.documentElement.dataset.theme !== 'light'), [])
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
    <button type="button" onClick={toggle} className="top-chip flex size-10 items-center justify-center rounded-full text-slate-500 hover:text-heading" aria-label={label} title={label}>
      {dark ? <Sun className="size-[18px]" aria-hidden /> : <Moon className="size-[18px]" aria-hidden />}
    </button>
  )
}

const SB_KEY = 'sidebar-collapsed'

export function AppShell({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(SB_KEY) === '1')
    } catch {} // хадгалах боломжгүй бол дэлгэсэн хэвээр
  }, [])
  const toggleSidebar = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(SB_KEY, c ? '0' : '1')
      } catch {}
      return !c
    })
  // Cookie байсан ч session хүчингүй (хугацаа дууссан, эрх өөрчлөгдсөн) → нэвтрэх хуудас.
  useEffect(() => {
    if (!loading && !user) window.location.href = '/login'
    // Оюутан идэвхтэй улиралд өөрийн үнэлгээ бөглөөгүй бол бусад хуудсыг нээхгүй
    else if (user?.needs_self_assessment) window.location.replace('/welcome')
  }, [loading, user])
  if (loading || !user || user.needs_self_assessment) return <LoadingState />
  const sb = collapsed ? 84 : 268
  return (
    <div className="min-h-screen" style={{ ['--sb' as string]: `${sb}px` }}>
      <aside className="panel fixed top-3 bottom-3 left-3 z-30 hidden overflow-hidden rounded-[28px] transition-[width] duration-300 ease-out lg:block" style={{ width: sb }}>
        <Sidebar role={user.role} actingSecretary={!!user.acting_secretary} collapsed={collapsed} onToggle={toggleSidebar} />
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Цэс">
          <div className="absolute inset-0 bg-[rgb(5_7_15/0.6)] backdrop-blur-sm" onClick={() => setOpen(false)} />
          <aside className="panel absolute top-3 bottom-3 left-3 w-[264px] overflow-hidden rounded-[28px] bg-surface">
            <button type="button" className="absolute top-5 right-4 z-10 rounded-full p-1.5 text-slate-500 hover:bg-muted" onClick={() => setOpen(false)} aria-label="Цэс хаах">
              <X className="size-5" />
            </button>
            <Sidebar role={user.role} actingSecretary={!!user.acting_secretary} collapsed={false} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}
      <div className="transition-[padding] duration-300 ease-out lg:pl-[calc(var(--sb)+12px)]">
        <header className="sticky top-0 z-30 px-3 pt-3 sm:px-6">
          <div className="flex h-14 items-center gap-3">
            <button type="button" className="top-chip flex size-10 items-center justify-center rounded-full text-slate-600 lg:hidden" onClick={() => setOpen(true)} aria-label="Цэс нээх">
              <Menu className="size-5" />
            </button>
            <TermSwitcher canSwitch={user.role === 'head' || isSecretary(user)} />
            <div className="ml-auto flex items-center gap-2">
              <a href="/garyn-avlaga.pdf" target="_blank" rel="noreferrer" className="top-chip flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] text-slate-500 hover:text-heading" title="Хэрэглэгчийн гарын авлага">
                <HelpCircle className="size-[18px]" aria-hidden />
                <span className="hidden sm:inline">Тусламж</span>
              </a>
              <ThemeToggle />
              <div className="top-chip flex size-10 items-center justify-center rounded-full">
                <NotificationBell />
              </div>
              <Link href="/profile" className="top-chip flex h-10 items-center gap-2.5 rounded-full py-1 pr-1 pl-1 hover:text-heading sm:pr-4" aria-current={isActive(pathname, '/profile') ? 'page' : undefined}>
                <Avatar name={user.full_name} className="size-8 text-[11px]" src={user.has_photo ? `/api/people/${user.id}/photo?v=${user.photo_version}` : null} />
                <span className="hidden leading-tight sm:block">
                  <span className="block text-[13px] font-semibold text-heading">{shortName(user.full_name)}</span>
                  <span className="block text-[11px] text-slate-500">{ROLE_LABEL[user.role]}{user.acting_secretary && ' (Нарийн бичиг)'}</span>
                </span>
              </Link>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-[1320px] px-3 pt-4 pb-10 sm:px-6 lg:pt-6">{user && <SubTabs pathname={pathname} role={user.acting_secretary ? 'secretary' : user.role} />}{children}</main>
      </div>
    </div>
  )
}
