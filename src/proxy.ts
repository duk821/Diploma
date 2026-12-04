import { NextResponse, type NextRequest } from 'next/server'

// Зөвхөн UX: cookie-гүй бол нэвтрэх хуудас руу. Жинхэнэ эрхийн шалгалт API-д (cookie хуурамч ч API 401 өгнө).
const PUBLIC = ['/login', '/signup', '/verify-email', '/forgot', '/reset', '/org', '/eval']

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next()
  if (!req.cookies.get('dtpms_session')) {
    const url = new URL('/login', req.url)
    if (pathname !== '/') url.searchParams.set('next', pathname + search)
    return NextResponse.redirect(url)
  }
  return NextResponse.next()
}

export const config = {
  // API, Next-ийн дотоод файл, public доторх файлуудыг алгасна.
  matcher: ['/((?!api|_next/static|_next/image|favicon.svg|.*\.(?:svg|png|jpg|webp|ico)$).*)'],
}
