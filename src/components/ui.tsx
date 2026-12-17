'use client'

import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { AlertTriangle, CircleHelp, Inbox, Loader2, RotateCcw, X } from 'lucide-react'
import { cn, errorMessage } from '@/lib/utils'

// ------------------------------------------------------------------ Button
type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success'
type ButtonSize = 'sm' | 'md'

const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'btn-primary text-white hover:brightness-110 disabled:bg-none disabled:bg-muted disabled:text-slate-400 disabled:shadow-none',
  secondary: 'bg-surface text-navy-900 ring-1 ring-inset ring-control hover:bg-paper disabled:text-slate-400',
  ghost: 'text-navy-800 hover:bg-muted disabled:text-slate-400',
  danger: 'bg-surface text-red-700 ring-1 ring-inset ring-red-300 hover:bg-red-50 disabled:text-red-300',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 disabled:bg-emerald-600/50',
}

/** Товчны classname (татах холбоос <a>-д товчийн хэлбэр өгөхөд). */
export const buttonClass = (variant: ButtonVariant = 'primary', size: ButtonSize = 'md') =>
  cn(
    'inline-flex items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap transition-all active:translate-y-px disabled:cursor-not-allowed disabled:active:translate-y-0',
    size === 'sm' ? 'h-8 px-4 text-xs' : 'h-10 px-5 text-sm',
    buttonVariants[variant],
  )

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: ReactNode
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading, icon, className, children, disabled, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(buttonClass(variant, size), className)}
      {...props}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  )
})

// ------------------------------------------------------------------ Form controls
const controlBase =
  'w-full rounded-xl border border-control bg-surface px-3.5 text-sm text-navy-900 placeholder:text-[#adb5bd] transition-colors focus:border-brand-600 focus:outline-none disabled:bg-muted disabled:text-slate-500 aria-[invalid=true]:border-red-500 aria-[invalid=true]:text-red-700'

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn(controlBase, 'h-10', className)} {...props} />
})

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, rows = 4, ...props },
  ref,
) {
  return <textarea ref={ref} rows={rows} className={cn(controlBase, 'py-2 leading-relaxed', className)} {...props} />
})

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...props }, ref) {
  return (
    <select ref={ref} className={cn(controlBase, 'h-10 pr-9', className)} {...props}>
      {children}
    </select>
  )
})

export function Field({
  label,
  hint,
  error,
  required,
  children,
  className,
}: {
  label: string
  hint?: string
  error?: string | null
  required?: boolean
  children: (id: string) => ReactNode
  className?: string
}) {
  const id = useId()
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-sm font-medium text-navy-900">
        {label}
        {required && <span className="ml-1 text-red-600">*</span>}
      </label>
      {children(id)}
      {error ? <p className="text-xs text-red-700">{error}</p> : hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
    </div>
  )
}

// ------------------------------------------------------------------ Card
export function Card({ className, children, id }: { className?: string; children: ReactNode; id?: string }) {
  return <section id={id} className={cn('panel scroll-mt-20', className)}>{children}</section>
}

export function CardHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-bold text-heading">{title}</h2>
          {description && <HelpTip label={typeof title === 'string' ? `${title}: тайлбар` : 'Тайлбар'}>{description}</HelpTip>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function CardBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('px-5 py-4', className)}>{children}</div>
}

// ------------------------------------------------------------------ Page header
/** help: тайлбарыг гарчгийн хажууд жижиг «?» товчоор нууж, дарахад харуулна. */
export function PageHeader({ title, description, help, actions }: { title: string; description?: ReactNode; help?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="relative z-20 mb-6 flex animate-rise flex-wrap items-center justify-between gap-4">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="title-gradient text-[26px] leading-tight font-bold tracking-tight sm:text-[30px]">{title}</h1>
          {/* Саарал тайлбар мөрийн оронд «?» тэмдэг (бүх хуудас, бүх эрх) */}
          {(help || description) && (
            <HelpTip label={`${title}: тайлбар`}>
              {description}
              {description && help && <br />}
              {help}
            </HelpTip>
          )}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

/** Жижиг бөөрөнхий «?» товч: дарахад тайлбар гарна, дахин дарах эсвэл гадна дарахад хаагдана. */
export function HelpTip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  return (
    <span ref={ref} className="relative inline-flex">
      <button type="button" aria-label={label} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="inline-flex size-5 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-muted hover:text-brand-700">
        <CircleHelp className="size-4" aria-hidden="true" />
      </button>
      {open && (
        <span id={id} role="tooltip" className="absolute top-full left-0 z-40 mt-2 w-72 rounded-lg border border-line bg-surface p-3 text-sm font-normal text-slate-600 shadow-lg">
          {children}
        </span>
      )}
    </span>
  )
}

// ------------------------------------------------------------------ Badge
export type Tone = 'slate' | 'blue' | 'green' | 'amber' | 'red' | 'navy'
const toneClasses: Record<Tone, string> = {
  slate: 'bg-muted text-slate-600',
  blue: 'bg-brand-50 text-brand-700',
  green: 'bg-emerald-50 text-emerald-800',
  amber: 'bg-accent-50 text-accent-600',
  red: 'bg-red-50 text-red-700',
  navy: 'bg-brand-600 text-white',
}

const dotClasses: Record<Tone, string> = {
  slate: 'bg-slate-400',
  blue: 'bg-brand-500',
  green: 'bg-emerald-500',
  amber: 'bg-accent-500',
  red: 'bg-red-500',
  navy: 'bg-surface',
}

export function Badge({ tone = 'slate', dot, children, className }: { tone?: Tone; dot?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap', toneClasses[tone], className)}>
      {dot && <span className={cn('size-1.5 rounded-full', dotClasses[tone])} aria-hidden="true" />}
      {children}
    </span>
  )
}

// ------------------------------------------------------------------ Tabs (design: сегмент товч)
export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { value: T; label: string; count?: number }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-full border border-line bg-surface p-1.5 shadow-[0_1px_3px_rgb(0_0_0/0.08)]">
      {items.map((it) => {
        const on = it.value === value
        return (
          <button
            key={it.value}
            role="tab"
            type="button"
            aria-selected={on}
            onClick={() => onChange(it.value)}
            className={cn('inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-all', on ? 'bg-navy-950 text-white shadow-sm' : 'text-slate-500 hover:text-navy-950')}
          >
            {it.label}
            {it.count !== undefined && <span className={cn('rounded-full px-1.5 text-[11px] tabular', on ? 'bg-brand-50 text-brand-700' : 'bg-slate-900/[0.06]')}>{it.count}</span>}
          </button>
        )
      })}
    </div>
  )
}

// ------------------------------------------------------------------ Avatar (нэрээс тогтмол өнгө)
const AVATAR = ['bg-brand-100 text-brand-700', 'bg-emerald-100 text-emerald-800', 'bg-rose-100 text-rose-700', 'bg-ai-100 text-ai-600']
export function Avatar({ name, className, src }: { name: string; className?: string; src?: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element -- API-гийн хувийн зураг (cookie-тэй), next/image шаардлагагүй
  if (src) return <img src={src} alt="" className={cn('inline-block size-7 shrink-0 rounded-full object-cover', className)} />
  const initials = name.split(/[\s.]+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return (
    <span className={cn('inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold', AVATAR[h % AVATAR.length], className)} aria-hidden="true">
      {initials || '?'}
    </span>
  )
}

// ------------------------------------------------------------------ Progress
export function ProgressBar({ value, max, className, tone = 'navy' }: { value: number; max: number; className?: string; tone?: 'navy' | 'accent' | 'green' | 'red' }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  const color = { navy: 'bg-brand-600', accent: 'bg-accent-500', green: 'bg-emerald-600', red: 'bg-red-600' }[tone]
  return (
    <div
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-slate-900/[0.06]', className)}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={cn('h-full rounded-full transition-all', color)} style={{ width: `${pct}%` }} />
    </div>
  )
}

// ------------------------------------------------------------------ Stat card
export function StatCard({ label, value, hint, icon, tone = 'slate' }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: 'slate' | 'amber' | 'red' | 'green' }) {
  const iconTone = { slate: 'bg-brand-50 text-brand-600', amber: 'bg-amber-50 text-amber-700', red: 'bg-red-50 text-red-700', green: 'bg-emerald-50 text-emerald-700' }[tone]
  return (
    <div className="panel hover-lift p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold text-heading">{label}</p>
        {icon && <span className={cn('rounded-md p-1.5', iconTone)}>{icon}</span>}
      </div>
      <p className="mt-4 font-display text-[28px] leading-none font-semibold text-navy-900 tabular">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

// ------------------------------------------------------------------ States
export function LoadingState({ label = 'Ачаалж байна…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500" role="status">
      <Loader2 className="size-4 animate-spin" aria-hidden />
      {label}
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-6 py-10 text-center" role="alert">
      <AlertTriangle className="size-6 text-red-700" aria-hidden />
      <div>
        <p className="font-medium text-red-900">Өгөгдөл ачаалахад алдаа гарлаа</p>
        <p className="mt-1 text-sm text-red-800">{errorMessage(error)}</p>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" icon={<RotateCcw className="size-4" />} onClick={onRetry}>
          Дахин оролдох
        </Button>
      )}
    </div>
  )
}

export function EmptyState({ title, description, action, icon }: { title: string; description?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
      <span className="mb-1 rounded-2xl bg-paper p-3.5 text-slate-400 ring-1 ring-line">{icon ?? <Inbox className="size-5" aria-hidden />}</span>
      <p className="font-medium text-slate-800">{title}</p>
      {description && <p className="max-w-md text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function Notice({ tone = 'blue', title, children }: { tone?: 'blue' | 'amber' | 'red' | 'green'; title?: string; children?: ReactNode }) {
  const cls = {
    blue: 'border-brand-200 bg-brand-50 text-brand-700',
    amber: 'border-amber-200 bg-amber-50 text-amber-900',
    red: 'border-red-200 bg-red-50 text-red-900',
    green: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  }[tone]
  return (
    <div className={cn('rounded-md border px-4 py-3 text-sm', cls)} role={tone === 'red' ? 'alert' : 'status'}>
      {title && <p className="font-medium">{title}</p>}
      {children && <div className={cn(title && 'mt-1', 'leading-relaxed')}>{children}</div>}
    </div>
  )
}

// ------------------------------------------------------------------ Dialog
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  size?: 'md' | 'lg' | 'xl'
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (open && !el.open) el.showModal()
    if (!open && el.open) el.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      className={cn('m-auto w-[calc(100%-2rem)] rounded-2xl border border-line bg-surface p-0 text-slate-800 shadow-2xl', size === 'xl' ? 'max-w-6xl' : size === 'lg' ? 'max-w-2xl' : 'max-w-lg')}
    >
      {open && (
        <div>
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div>
              <h2 className="text-base font-bold text-heading">{title}</h2>
              {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
            </div>
            <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-muted" aria-label="Хаах">
              <X className="size-4" />
            </button>
          </div>
          {children && <div className="max-h-[65vh] overflow-y-auto px-5 py-4">{children}</div>}
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-paper px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  )
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  confirmVariant = 'primary',
  loading,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  description: ReactNode
  confirmLabel: string
  confirmVariant?: ButtonVariant
  loading?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Болих
          </Button>
          <Button variant={confirmVariant} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm leading-relaxed text-slate-600">{description}</div>
    </Dialog>
  )
}

// ------------------------------------------------------------------ Table helpers
export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full min-w-[640px] border-collapse text-left text-sm [&_tbody_tr:nth-child(odd)]:bg-paper [&_tbody_tr:hover]:bg-muted">{children}</table>
    </div>
  )
}
export function Th({ children, className, ...props }: { children?: ReactNode; className?: string } & React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th className={cn('border-b border-line bg-surface px-3 py-4 text-sm font-bold text-navy-950', className)} {...props}>
      {children}
    </th>
  )
}
export function Td({ children, className, ...props }: { children?: ReactNode; className?: string } & React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={cn('border-b border-line px-3 py-4 align-middle', className)} {...props}>
      {children}
    </td>
  )
}

// ------------------------------------------------------------------ Definition list
export function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-2.5 sm:grid-cols-[180px_1fr] sm:gap-4">
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="min-w-0 text-sm text-slate-900 whitespace-pre-line wrap-anywhere">{children}</dd>
    </div>
  )
}
