/**
 * Sistemas de amortização: Price (parcelas iguais), SAC (amortização constante)
 * e pagamento único no vencimento, com amortizações extraordinárias.
 */
import { irr } from './cashflow'
import { convertEffective } from './rates'
import { fail, ok, pvAnnuityFactor, round2, type Result } from './types'

export type AmortSystem = 'price' | 'sac' | 'bullet'

export interface ExtraPayment {
  /** Período em que a amortização extra é paga (junto com a parcela). */
  period: number
  amount: number
  /** 'term' = mantém a parcela e reduz o prazo; 'installment' = mantém o prazo e reduz a parcela. */
  mode: 'term' | 'installment'
}

export interface LoanInput {
  principal: number
  /** Taxa efetiva por período (decimal). */
  rate: number
  periods: number
  system: AmortSystem
  extras?: ExtraPayment[]
  /** Custo fixo por período (seguro, tarifa), pago junto com a parcela. */
  periodicFee?: number
  /** Arredonda juros, parcelas e saldo ao centavo a cada período (padrão bancário). */
  roundToCents?: boolean
}

export interface ScheduleRow {
  period: number
  payment: number
  interest: number
  amortization: number
  extra: number
  fee: number
  /** Desembolso total do período: parcela + extra + custos. */
  total: number
  balance: number
  cumulativeAmortization: number
  cumulativeInterest: number
}

export interface LoanResult {
  rows: ScheduleRow[]
  firstPayment: number
  lastPayment: number
  maxPayment: number
  totalPaid: number
  totalInterest: number
  totalAmortization: number
  totalExtras: number
  totalFees: number
  /** Número efetivo de períodos (pode ser menor com amortização extra). */
  periods: number
}

export function priceInstallment(principal: number, rate: number, n: number): number {
  return principal / pvAnnuityFactor(rate, n)
}

export function buildSchedule(input: LoanInput): Result<LoanResult> {
  const { principal, rate, system } = input
  const n = Math.round(input.periods)
  const fee = input.periodicFee ?? 0
  const rnd = input.roundToCents ?? true
  const R = (x: number) => (rnd ? round2(x) : x)

  if (!(principal > 0)) return fail('Informe um valor financiado maior que zero.')
  if (!(n >= 1)) return fail('O prazo precisa ser de pelo menos 1 período.')
  if (n > 1200) return fail('Prazo máximo suportado: 1.200 períodos.')
  if (!Number.isFinite(rate) || rate <= -1) return fail('Informe uma taxa válida (maior que −100%).')
  if (fee < 0) return fail('Os custos periódicos não podem ser negativos.')

  const extrasByPeriod = new Map<number, ExtraPayment[]>()
  for (const e of input.extras ?? []) {
    if (!(e.amount > 0) || !(e.period >= 1)) continue
    const p = Math.round(e.period)
    extrasByPeriod.set(p, [...(extrasByPeriod.get(p) ?? []), e])
  }

  let balance = principal
  let installment = R(priceInstallment(principal, rate, n))
  let sacAmort = principal / n
  let end = n // último período previsto
  const rows: ScheduleRow[] = []
  let cumA = 0
  let cumI = 0

  for (let k = 1; k <= end && balance > 0.004; k++) {
    const interest = R(balance * rate)
    let payment: number
    let amort: number
    if (system === 'price') {
      payment = installment
      amort = payment - interest
      if (k === end || amort >= balance) {
        amort = balance
        payment = R(interest + amort)
      }
    } else if (system === 'sac') {
      amort = k === end ? balance : Math.min(R(sacAmort), balance)
      payment = R(amort + interest)
    } else {
      // Pagamento único: juros capitalizam até o vencimento.
      if (k === end) {
        amort = balance
        payment = R(balance + interest)
      } else {
        amort = -interest
        payment = 0
      }
    }
    balance = R(balance - amort)
    if (Math.abs(balance) < 0.005) balance = 0

    let extra = 0
    for (const e of extrasByPeriod.get(k) ?? []) {
      if (balance <= 0) break
      const x = R(Math.min(e.amount, balance))
      extra += x
      balance = R(balance - x)
      const remaining = end - k
      if (balance > 0 && remaining > 0) {
        if (e.mode === 'installment') {
          if (system === 'price') installment = R(priceInstallment(balance, rate, remaining))
          if (system === 'sac') sacAmort = balance / remaining
        } else if (system === 'sac') {
          // Mantém a amortização; o prazo encurta naturalmente.
          end = k + Math.ceil(balance / R(sacAmort) - 1e-9)
        }
      }
    }

    const amortTotal = amort + extra
    cumA += amortTotal
    cumI += interest
    rows.push({
      period: k,
      payment,
      interest,
      amortization: amort,
      extra,
      fee,
      total: payment + extra + fee,
      balance: Math.max(balance, 0),
      cumulativeAmortization: cumA,
      cumulativeInterest: cumI,
    })
    if (rows.length > 2400) return fail('O cronograma não converge. Revise os valores.')
  }

  if (rows.length === 0) return fail('Não foi possível montar o cronograma.')
  const payments = rows.map((r) => r.payment).filter((p) => p > 0)
  const totalPaid = rows.reduce((s, r) => s + r.total, 0)
  const totalExtras = rows.reduce((s, r) => s + r.extra, 0)
  const totalFees = rows.reduce((s, r) => s + r.fee, 0)
  const totalAmortization = principal
  return ok({
    rows,
    firstPayment: payments[0] ?? 0,
    lastPayment: payments[payments.length - 1] ?? 0,
    maxPayment: Math.max(0, ...payments),
    totalPaid,
    totalInterest: rows.reduce((s, r) => s + r.payment + r.extra, 0) - totalAmortization,
    totalAmortization,
    totalExtras,
    totalFees,
    periods: rows.length,
  })
}

export interface EffectiveCost {
  /** Taxa efetiva por período do fluxo completo. */
  perPeriod: number
  /** Taxa efetiva anual equivalente. */
  annual: number
  warnings: string[]
}

/**
 * Taxa efetiva do fluxo completo do ponto de vista do tomador:
 * t0: + (valor líquido recebido); t_k: − (parcela + extra + custos).
 * NÃO é o CET regulatório: inclui apenas os custos informados.
 */
export function effectiveLoanCost(
  netReceived: number,
  rows: ScheduleRow[],
  periodMonths: number,
): Result<EffectiveCost> {
  const flows = [{ time: 0, amount: netReceived }, ...rows.map((r) => ({ time: r.period, amount: -r.total }))]
  const r = irr(flows)
  if (!r.ok) return r
  const perPeriod = r.value.irr
  return ok(
    { perPeriod, annual: convertEffective(perPeriod, monthsUnit(periodMonths), 'year'), warnings: r.warnings },
    r.warnings,
  )
}

function monthsUnit(m: number) {
  return m === 12 ? 'year' : m === 6 ? 'semester' : m === 3 ? 'quarter' : 'month'
}
