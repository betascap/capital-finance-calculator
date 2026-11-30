/**
 * Cálculos da tabela de fluxo de caixa (sem React): converte períodos/datas
 * para a escala da taxa, aplica correção monetária e chama o motor.
 */
import {
  convertEffective,
  daysBetween,
  irr,
  isIsoDate,
  npvVariable,
  payback,
  periodsPerYear,
  profitabilityIndex,
  UNIT_MONTHS,
  xirr,
  xnpv,
  type IrrResult,
  type NpvResult,
  type PaybackResult,
  type PeriodUnit,
  type Result,
} from '../../lib/finance'

export type Freq = Exclude<PeriodUnit, 'day'>

export interface CfRow {
  id: string
  period: number | null
  date: string
  description: string
  inflow: number | null
  outflow: number | null
  /** Taxa em % na unidade `rateUnit`, para o intervalo anterior a este fluxo. */
  rate: number | null
}

export interface CfState {
  historyId: string | null
  mode: 'period' | 'date'
  periodUnit: Freq
  rateUnit: Freq
  baseRate: number | null
  /** Correção monetária em % a.a. (opcional). */
  correction: number | null
  rows: CfRow[]
}

export interface RowCalc {
  id: string
  /** Tempo na escala da taxa. */
  time: number
  /** Período da tabela (modo período) ou dias desde a data-base (modo datas). */
  tableTime: number
  months: number
  nominal: number
  amount: number
  rate: number | null
  factor: number | null
  pv: number | null
}

export interface CfCalc {
  sorted: RowCalc[]
  byId: Map<string, RowCalc>
  baseDate: string | null
  npv: Result<NpvResult> | null
  irr: Result<IrrResult> | null
  irrPerPeriod: number | null
  irrAnnual: number | null
  irrMonthly: number | null
  xnpv: number | null
  paybackSimple: PaybackResult
  paybackDiscounted: PaybackResult | null
  pi: number | null
  totalIn: number
  totalOut: number
  outOfOrder: boolean
  ignored: number
}

export const net = (r: CfRow) => (r.inflow ?? 0) - (r.outflow ?? 0)

export function computeCashflow(s: CfState): CfCalc {
  const unitMonths = UNIT_MONTHS[s.rateUnit]
  const corr = (s.correction ?? 0) / 100
  const valid = s.rows.filter((r) => (s.mode === 'period' ? r.period !== null && r.period >= 0 : isIsoDate(r.date)))
  const ignored = s.rows.filter((r) => !valid.includes(r) && net(r) !== 0).length
  const baseDate = s.mode === 'date' && valid.length ? valid.map((r) => r.date).sort()[0] : null

  const calc: RowCalc[] = valid.map((r) => {
    let months: number
    let tableTime: number
    let time: number
    if (s.mode === 'period') {
      tableTime = r.period!
      months = r.period! * UNIT_MONTHS[s.periodUnit]
      time = months / unitMonths
    } else {
      tableTime = daysBetween(baseDate!, r.date)
      months = (tableTime * 12) / 365
      time = (tableTime * periodsPerYear(s.rateUnit)) / 365
    }
    const nominal = net(r)
    const amount = corr ? nominal * Math.pow(1 + corr, months / 12) : nominal
    return { id: r.id, time, tableTime, months, nominal, amount, rate: r.rate === null ? null : r.rate / 100, factor: null, pv: null }
  })
  // Detecta linhas fora de ordem cronológica antes de ordenar.
  const outOfOrder = calc.some((c, i) => i > 0 && c.time < calc[i - 1].time)
  const sorted = calc
    .map((c, i) => ({ c, i }))
    .sort((a, b) => a.c.time - b.c.time || a.i - b.i)
    .map((x) => x.c)

  let npvRes: Result<NpvResult> | null = null
  if (sorted.length && s.baseRate !== null) {
    npvRes = npvVariable(
      sorted.map((c) => ({ time: c.time, amount: c.amount, rate: c.rate })),
      s.baseRate / 100,
    )
    if (npvRes.ok) {
      npvRes.value.flows.forEach((f, i) => {
        sorted[i].factor = f.factor
        sorted[i].pv = f.pv
        sorted[i].rate = f.rate
      })
    }
  }

  let irrRes: Result<IrrResult> | null = null
  let irrPerPeriod: number | null = null
  let irrAnnual: number | null = null
  let irrMonthly: number | null = null
  const hasBoth = sorted.some((c) => c.amount > 0) && sorted.some((c) => c.amount < 0)
  if (hasBoth) {
    if (s.mode === 'period') {
      irrRes = irr(sorted.map((c) => ({ time: c.tableTime, amount: c.amount })))
      if (irrRes.ok) {
        irrPerPeriod = irrRes.value.irr
        irrAnnual = convertEffective(irrPerPeriod, s.periodUnit, 'year')
        irrMonthly = convertEffective(irrPerPeriod, s.periodUnit, 'month')
      }
    } else {
      irrRes = xirr(valid.map((r, i) => ({ date: r.date, amount: calc[i].amount })))
      if (irrRes.ok) {
        irrAnnual = irrRes.value.irr
        irrMonthly = convertEffective(irrAnnual, 'year', 'month')
      }
    }
  }

  let xnpvValue: number | null = null
  if (s.mode === 'date' && s.baseRate !== null && valid.length) {
    const annual = convertEffective(s.baseRate / 100, s.rateUnit, 'year')
    const r = xnpv(annual, valid.map((row, i) => ({ date: row.date, amount: calc[i].amount })))
    xnpvValue = r.ok ? r.value : null
  }

  const paybackSimple = payback(sorted.map((c) => ({ time: c.tableTime, value: c.amount })))
  const paybackDiscounted =
    npvRes && npvRes.ok ? payback(sorted.map((c) => ({ time: c.tableTime, value: c.pv ?? 0 }))) : null

  return {
    sorted,
    byId: new Map(sorted.map((c) => [c.id, c])),
    baseDate,
    npv: npvRes,
    irr: irrRes,
    irrPerPeriod,
    irrAnnual,
    irrMonthly,
    xnpv: xnpvValue,
    paybackSimple,
    paybackDiscounted,
    pi: npvRes && npvRes.ok ? profitabilityIndex(npvRes.value.pvIn, npvRes.value.pvOut) : null,
    totalIn: s.rows.reduce((a, r) => a + (r.inflow ?? 0), 0),
    totalOut: s.rows.reduce((a, r) => a + (r.outflow ?? 0), 0),
    outOfOrder,
    ignored,
  }
}
