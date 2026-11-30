/**
 * Gerador de sequências de fluxos: parcelas iguais ou crescentes, reajustes
 * periódicos, carência, entrada e reforços (balões) recorrentes.
 */

export interface SequenceSpec {
  /** Período da primeira parcela (inclui carência; ex.: 1 = um período após a data-base). */
  start: number
  count: number
  /** Intervalo entre parcelas, em períodos da tabela (1 = toda linha; 12 = anual em tabela mensal). */
  step: number
  /** Valor da parcela com sinal: positivo = entrada; negativo = saída. */
  amount: number
  /** Reajuste aplicado a cada `adjustEvery` períodos (ex.: 0,05 a cada 12 meses). */
  adjustRate?: number
  adjustEvery?: number
  /** Crescimento composto por parcela (ex.: 0,005 = +0,5% a cada parcela). */
  growthRate?: number
  /** Entrada na data-base (t = 0), mesmo sinal das parcelas. */
  down?: number
  /** Reforços recorrentes. */
  balloon?: {
    amount: number
    every: number
    /** Período do primeiro reforço. */
    start: number
    /** Quantidade de reforços (0 = até o fim das parcelas). */
    count?: number
    /** Se verdadeiro, os reforços recebem o mesmo reajuste das parcelas. */
    adjust?: boolean
  }
  description?: string
}

export interface GeneratedFlow {
  period: number
  amount: number
  description: string
}

const MAX_ROWS = 2000

export function generateSequence(spec: SequenceSpec): GeneratedFlow[] {
  const out: GeneratedFlow[] = []
  const step = Math.max(1, Math.round(spec.step || 1))
  const count = Math.max(0, Math.min(MAX_ROWS, Math.round(spec.count || 0)))
  const adjEvery = spec.adjustEvery && spec.adjustEvery > 0 ? spec.adjustEvery : 0
  const adj = spec.adjustRate ?? 0
  const g = spec.growthRate ?? 0
  const label = spec.description?.trim() || 'Parcela'
  const adjFactor = (period: number) => (adjEvery && adj ? Math.pow(1 + adj, Math.floor((period - spec.start) / adjEvery)) : 1)

  if (spec.down) out.push({ period: 0, amount: spec.down, description: 'Entrada' })

  let last = spec.start
  for (let k = 0; k < count; k++) {
    const period = spec.start + k * step
    last = period
    const value = spec.amount * adjFactor(period) * Math.pow(1 + g, k)
    out.push({ period, amount: value, description: `${label} ${k + 1}/${count}` })
  }

  const b = spec.balloon
  if (b && b.amount && b.every > 0) {
    const maxCount = b.count && b.count > 0 ? b.count : MAX_ROWS
    let j = 0
    for (let p = b.start; j < maxCount && (b.count ? true : p <= last) && out.length < MAX_ROWS; p += b.every) {
      const value = b.amount * (b.adjust ? adjFactor(Math.max(p, spec.start)) : 1)
      out.push({ period: p, amount: value, description: `Reforço ${j + 1}` })
      j++
    }
  }
  return out.sort((a, b2) => a.period - b2.period)
}

/* ------------------------------------------------------------------- Datas */

const MS_DAY = 86_400_000

export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number)
  const [y2, m2, d2] = b.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / MS_DAY)
}

/** Soma meses preservando o dia (ajusta para o último dia do mês quando necessário). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const total = y * 12 + (m - 1) + months
  const ny = Math.floor(total / 12)
  const nm = total - ny * 12
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate()
  const nd = Math.min(d, last)
  return `${String(ny).padStart(4, '0')}-${String(nm + 1).padStart(2, '0')}-${String(nd).padStart(2, '0')}`
}

export function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
