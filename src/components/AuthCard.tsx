import type { ReactNode } from 'react'

/** design: нэвтрэх хуудасны том, саарал дэвсгэртэй талбар */
export const authInputClass = 'h-11 border-transparent bg-muted text-[15px] focus:bg-surface'

export function AuthCard({ title, description, children, footer }: { title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <main className="w-full max-w-[400px] animate-rise">
        <section className="panel px-6 pt-8 pb-6 sm:px-8">
          <div className="flex flex-col items-center text-center">
            <span className="flex h-14 shrink-0 items-center justify-center rounded-lg bg-brand-600 px-5">
              {/* eslint-disable-next-line @next/next/no-img-element -- жижиг статик лого */}
              <img src="/ufe-logo.webp" alt="СЭЗИС" className="h-6 w-auto" />
            </span>
            <h1 className="mt-4 text-[22px] leading-tight font-bold text-heading">{title}</h1>
            {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
          </div>
          <div className="mt-7">{children}</div>
          {footer && <div className="mt-6 text-center text-xs leading-relaxed text-slate-500">{footer}</div>}
        </section>
      </main>
    </div>
  )
}
