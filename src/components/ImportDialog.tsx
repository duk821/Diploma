'use client'

// Тэнхимийн Excel импорт: файл сонгох → урьдчилан харах → (алдаагүй бол) оруулах.
import { useState } from 'react'
import { FileUp } from 'lucide-react'
import { Button, Dialog, Field, Input, Notice } from '@/components/ui'
import { post } from '@/lib/api'
import type { ImportIssue, ImportResult } from '@/lib/types'
import { useAction } from '@/lib/useAction'

export function ImportButton({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const { run, busy } = useAction()

  async function send(commit: boolean) {
    if (!file) return
    const form = new FormData()
    form.append('file', file)
    const r = await run(commit ? 'commit' : 'preview', () => post<ImportResult>(`/imports${commit ? '?commit=1' : ''}`, form))
    if (!r) return
    setResult(r)
    if (r.committed) onDone()
  }
  function close() {
    setOpen(false)
    setFile(null)
    setResult(null)
  }

  const canCommit = result && !result.committed && result.errors.length === 0
  return (
    <>
      <Button variant="secondary" icon={<FileUp className="size-4" />} onClick={() => setOpen(true)}>Excel импорт</Button>
      <Dialog
        open={open}
        onClose={close}
        size="lg"
        title="Тэнхимийн Excel импорт"
        description="«Багш нар», «Дипломын сэдвүүд» хуудастай .xlsx, эсвэл xlsx + зургийн хавтастай .zip (10 MB хүртэл). Эхлээд урьдчилан харж шалгана; алдаатай мөр байвал юу ч хадгалахгүй."
        footer={
          result?.committed ? (
            <Button onClick={close}>Хаах</Button>
          ) : (
            <>
              <Button variant="secondary" disabled={!file} loading={busy === 'preview'} onClick={() => send(false)}>Урьдчилан харах</Button>
              <Button disabled={!canCommit} loading={busy === 'commit'} onClick={() => send(true)}>Оруулах</Button>
            </>
          )
        }
      >
        <div className="space-y-4">
          <Field label="Файл" required hint="Шинэ багш нууц үггүй орно: Хэрэглэгчид хуудаснаас «нууц үг шинэчлэх»-ээр олгоно. Ижил имэйлтэй багшийн мэдээллийг шинэчилнэ, ижил нэртэй сэдвийг алгасна.">
            {(id) => (
              <Input
                id={id}
                type="file"
                accept=".xlsx,.zip,application/zip,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null)
                  setResult(null)
                }}
                className="h-auto py-2"
              />
            )}
          </Field>
          {result && <Summary r={result} />}
        </div>
      </Dialog>
    </>
  )
}

function Summary({ r }: { r: ImportResult }) {
  const counts = `Багш: ${r.teachers.created} шинэ, ${r.teachers.updated} шинэчлэх, ${r.teachers.photos} зураг. Сэдэв: ${r.topics.created} шинэ, ${r.topics.skipped} алгасах.`
  return (
    <div className="space-y-3">
      {r.committed ? (
        <Notice tone="green" title="Импорт хийгдлээ">{counts.replace('шинэчлэх', 'шинэчилсэн').replace('алгасах', 'алгассан')}</Notice>
      ) : r.errors.length ? (
        <Notice tone="red" title={`${r.errors.length} алдаатай мөр — засаад дахин оруулна уу`}>{counts}</Notice>
      ) : (
        <Notice tone="blue" title="Урьдчилан харах: алдаагүй">{counts} «Оруулах» дарж хадгална.</Notice>
      )}
      <Issues title="Алдаа" list={r.errors} className="text-red-700" />
      <Issues title="Анхааруулга" list={r.warnings} className="text-amber-800" />
    </div>
  )
}

function Issues({ title, list, className }: { title: string; list: ImportIssue[]; className: string }) {
  if (!list.length) return null
  return (
    <div>
      <p className="mb-1 text-sm font-semibold text-slate-900">{title} ({list.length})</p>
      <ul className={`max-h-48 space-y-1 overflow-y-auto rounded-md border border-line bg-paper p-3 text-[13px] ${className}`}>
        {list.map((e, i) => (
          <li key={i}>
            <span className="text-slate-500">{e.sheet}, {e.row}-р мөр:</span> {e.message}
          </li>
        ))}
      </ul>
    </div>
  )
}
