import { redirect } from 'next/navigation'

// Онооны тайлан → «Эцсийн тайлан» (/final-report): дүн, Excel, .docx нэг дор.
export default function ReportsPage() {
  redirect('/final-report')
}
