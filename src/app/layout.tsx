import type { Metadata } from 'next'
import '@fontsource-variable/inter'
import './globals.css'
import { ToastProvider } from '@/components/toast'
import { AuthProvider } from '@/components/auth'

export const metadata: Metadata = {
  title: 'ДТЯУС — Дипломын төслийн явц',
  description: 'Тэнхимийн дипломын төслийн явцын удирдлагын систем',
  icons: { icon: '/favicon.svg' },
}

// Будахаас өмнө хадгалсан темийг тавина (шөнийн темд цагаан анивчихгүй).
const THEME_SCRIPT = `try{var t=localStorage.getItem('theme');if(t)document.documentElement.dataset.theme=t}catch(e){}`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="mn" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <ToastProvider>
          <AuthProvider>{children}</AuthProvider>
        </ToastProvider>
      </body>
    </html>
  )
}
