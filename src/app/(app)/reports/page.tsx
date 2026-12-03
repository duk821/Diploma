import { redirect } from 'next/navigation'

// Онооны тайлан «Дүнгийн нэгтгэл» (/gradebook) болсон (design.html pg-gradebook).
export default function ReportsPage() {
  redirect('/gradebook')
}
