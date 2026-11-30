/**
 * CSV compatível com o Excel em português: separador ";", vírgula decimal
 * e BOM UTF-8 para acentuação correta.
 */

export type Cell = string | number | null | undefined

function cell(c: Cell): string {
  if (c === null || c === undefined) return ''
  if (typeof c === 'number') {
    if (!Number.isFinite(c)) return ''
    // Sem separador de milhar; precisão suficiente para conferência.
    return Number(c.toPrecision(15)).toString().replace('.', ',')
  }
  const s = String(c)
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(rows: Cell[][]): string {
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n')
}

export function downloadText(filename: string, content: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadCsv(name: string, rows: Cell[][]) {
  downloadText(`${name}.csv`, toCsv(rows))
}

export function stamp(): string {
  const d = new Date()
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
}
