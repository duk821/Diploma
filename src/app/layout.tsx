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

// Будахаас өмнө темийг тавина: анхдагч нь шөнийн (гүн хөх) тем, хэрэглэгч сонгосон бол түүнийг (цагаан анивчихгүй).
const THEME_SCRIPT = `try{document.documentElement.dataset.theme=localStorage.getItem('theme')||'light'}catch(e){document.documentElement.dataset.theme='light'}`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="mn" data-theme="light" suppressHydrationWarning>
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
