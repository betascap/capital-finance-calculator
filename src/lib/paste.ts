/**
 * Interpreta dados colados do Excel/Planilhas (colunas separadas por tabulação
 * ou ponto e vírgula). Heurística:
 * - 1ª coluna com data → data do fluxo; inteiro seguido de outros números → período.
 * - Primeiro texto → descrição.
 * - Um número → fluxo líquido (positivo = entrada, negativo = saída).
 * - Dois ou mais números → entrada e saída (nessa ordem).
 * Linhas sem números (como cabeçalhos) são ignoradas.
 */
import { parseDate, parseLocaleNumber } from './format'

export interface PastedRow {
  period: number | null
  date: string | null
  description: string
  inflow: number | null
  outflow: number | null
}

export interface PasteResult {
  rows: PastedRow[]
  skipped: number
  hasDates: boolean
}

export function parsePasted(text: string): PasteResult {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim() !== '')
  const rows: PastedRow[] = []
  let skipped = 0
  for (const line of lines) {
    const cells = (line.includes('\t') ? line.split('\t') : line.split(';')).map((c) => c.trim())
    const kinds = cells.map((c) => {
      if (c === '') return { t: 'empty' as const }
      const d = parseDate(c)
      if (d) return { t: 'date' as const, d }
      const n = parseLocaleNumber(c)
      if (n !== null) return { t: 'num' as const, n }
      return { t: 'text' as const, s: c }
    })
    let date: string | null = null
    let period: number | null = null
    let start = 0
    const nums = kinds.filter((k) => k.t === 'num').length
    const first = kinds[0]
    if (first?.t === 'date') {
      date = first.d
      start = 1
    } else if (first?.t === 'num' && Number.isInteger(first.n) && first.n >= 0 && nums >= 2) {
      period = first.n
      start = 1
    }
    const rest = kinds.slice(start)
    // Colunas de valor são posicionais: células vazias contam como zero.
    const slots = rest.filter((k) => k.t !== 'text').map((k) => (k.t === 'num' ? k.n : null))
    const description = (rest.find((k) => k.t === 'text') as { s: string } | undefined)?.s ?? ''
    const numeric = slots.filter((x): x is number => x !== null)
    if (numeric.length === 0) {
      skipped++
      continue
    }
    let inflow: number | null = null
    let outflow: number | null = null
    const [a, b] = slots
    if (numeric.length === 1 && (slots.length === 1 || !a || !b)) {
      const v = numeric[0]
      if (slots.length >= 2 && b && v > 0) outflow = v
      else if (v >= 0) inflow = v
      else outflow = -v
    } else {
      inflow = a ? Math.abs(a) : null
      outflow = b ? Math.abs(b) : null
    }
    rows.push({ period, date, description, inflow, outflow })
  }
  return { rows, skipped, hasDates: rows.some((r) => r.date !== null) }
}
