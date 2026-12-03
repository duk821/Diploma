// Цэсэнд байгаа ч дараагийн үе шатанд хийгдэх хуудас: товч бүр тодорхой үр дүнтэй байх.
import { Construction } from 'lucide-react'
import { EmptyState, PageHeader } from '@/components/ui'

export function ComingSoon({ title, phase, children }: { title: string; phase: string; children?: React.ReactNode }) {
  return (
    <>
      <PageHeader title={title} />
      <section className="panel">
        <EmptyState icon={<Construction className="size-5" aria-hidden />} title="Энэ хэсэг хөгжүүлэлтийн шатанд байна" description={`${phase}-д хийгдэнэ.`} action={children} />
      </section>
    </>
  )
}
