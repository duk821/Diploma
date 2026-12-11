import { redirect } from 'next/navigation'

// «Дүнгийн нэгтгэл» хасагдсан: үнэлсэн оноо эцсийн тайланд автоматаар орж, Excel-ээр тэндээс татна.
export default function GradebookPage() {
  redirect('/final-report')
}
