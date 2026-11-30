/**
 * Ferramentas compactas: juros simples, desconto de recebíveis,
 * equivalência de parcelamentos e perpetuidades.
 */
import { irr } from './cashflow'
import { fail, growth, ok, pvAnnuityFactor, type Result } from './types'

/* ---------------------------------------------------------------- Juros simples */

export interface SimpleInterestResult {
  interest: number
  amount: number
  /** Taxa composta equivalente por período (mesmo montante no mesmo prazo). */
  equivalentCompound: number | null
}

/** J = C·i·n ; M = C·(1 + i·n). */
export function simpleInterest(principal: number, rate: number, periods: number): Result<SimpleInterestResult> {
  if (![principal, rate, periods].every(Number.isFinite)) return fail('Preencha capital, taxa e prazo.')
  if (periods < 0) return fail('O prazo não pode ser negativo.')
  const interest = principal * rate * periods
  const amount = principal + interest
  const factor = 1 + rate * periods
  const equivalentCompound = periods > 0 && factor > 0 ? Math.expm1(Math.log(factor) / periods) : null
  return ok({ interest, amount, equivalentCompound })
}

/* ------------------------------------------------------- Desconto de recebíveis */

export type DiscountMethod = 'commercial' | 'rational' | 'compound'

export interface ReceivableInput {
  nominal: number
  days: number
  /** Taxa de desconto ao mês (decimal). Mês comercial de 30 dias. */
  monthlyRate: number
  method: DiscountMethod
  /** Tarifas e custos fixos cobrados na antecipação. */
  fees?: number
}

export interface ReceivableResult {
  months: number
  discount: number
  presentValue: number
  netReceived: number
  /** Custo efetivo da antecipação: taxa composta que leva o líquido recebido ao nominal. */
  effectiveMonthly: number
  effectiveAnnual: number
}

/**
 * Comercial (por fora): VP = N·(1 − d·n)
 * Racional simples (por dentro): VP = N / (1 + i·n)
 * Racional composto: VP = N / (1 + i)^n
 * n = dias / 30 (convenção comercial).
 */
export function discountReceivable(input: ReceivableInput): Result<ReceivableResult> {
  const { nominal, days, monthlyRate, method } = input
  const fees = input.fees ?? 0
  if (!(nominal > 0)) return fail('Informe o valor nominal.')
  if (!(days > 0)) return fail('Informe o prazo em dias.')
  if (!Number.isFinite(monthlyRate) || monthlyRate < 0) return fail('Informe uma taxa de desconto válida.')
  const n = days / 30
  let pv: number
  if (method === 'commercial') {
    if (monthlyRate * n >= 1) return fail('Com essa taxa e prazo o desconto comercial consumiria todo o valor (d·n ≥ 100%).')
    pv = nominal * (1 - monthlyRate * n)
  } else if (method === 'rational') {
    pv = nominal / (1 + monthlyRate * n)
  } else {
    pv = nominal * growth(monthlyRate, -n)
  }
  const net = pv - fees
  if (!(net > 0)) return fail('Os custos superam o valor antecipado.')
  const effectiveMonthly = Math.expm1(Math.log(nominal / net) / n)
  return ok({
    months: n,
    discount: nominal - pv,
    presentValue: pv,
    netReceived: net,
    effectiveMonthly,
    effectiveAnnual: Math.expm1(12 * Math.log1p(effectiveMonthly)),
  })
}

/* --------------------------------------------------- Equivalência de propostas */

export interface InstallmentPlan {
  /** Entrada paga na data-base (t = 0). */
  down: number
  count: number
  installment: number
  /** Períodos sem pagamento antes da primeira parcela (carência). 0 = primeira parcela em t = 1. */
  grace: number
  /** 'begin' = primeira parcela em t = 0 (antecipada), ignorando carência. */
  timing: 'end' | 'begin'
}

function planFlows(p: InstallmentPlan): { time: number; amount: number }[] {
  const first = p.timing === 'begin' ? 0 : 1 + p.grace
  const flows = []
  if (p.down) flows.push({ time: 0, amount: p.down })
  for (let k = 0; k < p.count; k++) flows.push({ time: first + k, amount: p.installment })
  return flows
}

/** Valor à vista equivalente (VP do plano) a uma taxa por período. */
export function planPresentValue(p: InstallmentPlan, rate: number): Result<number> {
  if (rate <= -1) return fail('A taxa precisa ser maior que −100%.')
  if (!(p.count >= 0)) return fail('Informe o número de parcelas.')
  const first = p.timing === 'begin' ? 0 : 1 + p.grace
  const annuity = p.installment * pvAnnuityFactor(rate, p.count) * growth(rate, -(first - 1))
  const v = p.down + annuity
  return Number.isFinite(v) ? ok(v) : fail('Resultado fora da capacidade numérica.')
}

export function planNominal(p: InstallmentPlan): number {
  return p.down + p.count * p.installment
}

/** Taxa implícita: taxa por período que iguala o preço à vista ao plano parcelado. */
export function implicitRate(cashPrice: number, p: InstallmentPlan): Result<number> {
  if (!(cashPrice > 0)) return fail('Informe o preço à vista.')
  const flows = [{ time: 0, amount: cashPrice }, ...planFlows(p).map((f) => ({ ...f, amount: -f.amount }))]
  const net = flows.filter((f) => f.time === 0).reduce((s, f) => s + f.amount, 0)
  if (net <= 0) return fail('A entrada é maior ou igual ao preço à vista: não há financiamento implícito.')
  if (Math.abs(planNominal(p) - cashPrice) < 1e-9) return ok(0)
  const r = irr(flows)
  if (!r.ok) return r
  return ok(r.value.irr, r.warnings)
}

/**
 * Desconto mínimo à vista para justificar o pagamento antecipado, dado o
 * rendimento que o dinheiro obteria (custo de oportunidade):
 *   d_min = 1 − VP(plano, i) / nominal(plano)
 */
export function minimumCashDiscount(p: InstallmentPlan, opportunityRate: number): Result<number> {
  const pv = planPresentValue(p, opportunityRate)
  if (!pv.ok) return pv
  const nominal = planNominal(p)
  if (!(nominal > 0)) return fail('Informe os valores do parcelamento.')
  return ok(1 - pv.value / nominal)
}

/* ---------------------------------------------------------------- Perpetuidade */

export interface PerpetuityInput {
  payment: number
  rate: number
  growth?: number
  /** Verdadeiro se o primeiro pagamento ocorre hoje (t = 0). */
  immediate?: boolean
}

/** VP = C / (i − g), com C pago em t = 1. Exige i > g (e i > 0 quando g = 0). */
export function perpetuity({ payment, rate, growth: g = 0, immediate = false }: PerpetuityInput): Result<number> {
  if (!Number.isFinite(payment) || !Number.isFinite(rate)) return fail('Informe o pagamento e a taxa.')
  if (rate <= -1 || g <= -1) return fail('Taxas precisam ser maiores que −100%.')
  if (rate <= g) {
    return fail(
      g === 0
        ? 'A perpetuidade só converge com taxa de desconto positiva.'
        : 'A perpetuidade com crescimento só converge se a taxa de desconto for maior que a taxa de crescimento (i > g).',
    )
  }
  const v = payment / (rate - g) + (immediate ? payment : 0)
  return ok(v)
}
