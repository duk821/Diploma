import { redirect } from 'next/navigation'

// «Миний сэдвүүд» нь Сэдэв хуудасны «Миний» tab болсон (design.html).
export default function TeacherTopicsPage() {
  redirect('/topics?tab=mine')
}
