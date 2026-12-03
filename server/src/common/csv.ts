/** CSV нүд. CSV injection: = + - @ эхэлсэн утгыг Excel томьёо гэж уншихгүй болгоно. */
export function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v)
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s
  return /[",\n;]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

/** UTF-8 BOM-той CSV (Excel кирилл үсгийг зөв уншина). */
export const toCsv = (rows: unknown[][]) => '﻿' + rows.map((l) => l.map(csvCell).join(',')).join('\r\n')
