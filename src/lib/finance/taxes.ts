/**
 * Tributação sobre rendimentos de aplicações.
 *
 * Regras:
 * - O imposto incide apenas sobre o rendimento (valor resgatado − capital
 *   correspondente), nunca sobre o capital.
 * - Cada aporte é um "lote" com data própria. Os resgates consomem os lotes
 *   pelo critério PEPS (primeiro que entra, primeiro que sai): primeiro os
 *   aportes mais antigos. A alíquota de cada parcela resgatada depende do
 *   prazo daquele lote (dias corridos entre aporte e resgate).
 * - Rendimentos negativos não geram imposto nem crédito.
 */
import { irr } from './cashflow'
import { convertEffective } from './rates'
import { fail, ok, type Result } from './types'

export interface TaxBracket {
  /** Limite superior do prazo, em dias corridos (inclusive). null = acima do último limite. */
  upToDays: number | null
  rate: number
}

/** Tabela regressiva do IR sobre renda fixa (Lei nº 11.033/2004, art. 1º, I a IV). */
export const BR_REGRESSIVE_TABLE: TaxBracket[] = [
  { upToDays: 180, rate: 0.225 },
  { upToDays: 360, rate: 0.2 },
  { upToDays: 720, rate: 0.175 },
  { upToDays: null, rate: 0.15 },
]

export const BR_REGRESSIVE_SOURCE = {
  law: 'Lei nº 11.033/2004, art. 1º, incisos I a IV',
  url: 'https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2004/lei/l11033.htm',
  checkedAt: '2026-11-30',
  note: 'A MP nº 1.303/2025, que propunha alíquota única, teve a vigência encerrada sem conversão em lei (anotação no texto compilado do Planalto).',
}

export type TaxRegime =
  | { kind: 'none' }
  | { kind: 'flat'; rate: number }
  | { kind: 'regressive'; table: TaxBracket[] }

/** 'redemption' = cada resgate é tributado quando ocorre; 'maturity' = todo o imposto é recolhido no vencimento. */
export type TaxTiming = 'redemption' | 'maturity'

export function taxRateForDays(regime: TaxRegime, days: number): number {
  if (regime.kind === 'none') return 0
  if (regime.kind === 'flat') return regime.rate
  const table = [...regime.table].sort((a, b) => (a.upToDays ?? Infinity) - (b.upToDays ?? Infinity))
  for (const b of table) if (b.upToDays === null || days <= b.upToDays) return b.rate
  return table[table.length - 1]?.rate ?? 0
}

export interface InvestmentEvent {
  /** Dia (corrido) a partir da data-base. */
  day: number
  kind: 'deposit' | 'withdrawal'
  /** Valor bruto (antes do imposto). Em resgates, 'all' resgata todo o saldo. */
  amount: number | 'all'
}

export interface InvestmentInput {
  events: InvestmentEvent[]
  /** Dia do vencimento/horizonte: o saldo remanescente é resgatado nesse dia. */
  horizonDay: number
  /** Rentabilidade bruta efetiva ao ano (base 365 dias corridos). */
  annualRate: number
  /** Taxa de administração ao ano, descontada continuamente: fator anual (1+r)·(1−a). */
  adminFee?: number
  /** Custos fixos pagos no início (não investidos, não dedutíveis do IR). */
  upfrontCosts?: number
  regime: TaxRegime
  timing: TaxTiming
}

export interface LotAllocation {
  redemptionDay: number
  lotDay: number
  gross: number
  principal: number
  gain: number
  days: number
  rate: number
  tax: number
}

export interface InvestorFlow {
  day: number
  amount: number
  label: string
}

export interface SeriesPoint {
  day: number
  invested: number
  gross: number
  net: number
}

export interface InvestmentResult {
  capital: number
  upfrontCosts: number
  grossGain: number
  adminFeeCost: number
  tax: number
  netGain: number
  totalGross: number
  totalNet: number
  finalGross: number
  finalNet: number
  grossReturn: number
  netReturn: number
  grossIrrAnnual: number | null
  netIrrAnnual: number | null
  netIrrMonthly: number | null
  allocations: LotAllocation[]
  flows: InvestorFlow[]
  series: SeriesPoint[]
  horizonDay: number
}

interface Lot {
  day: number
  amount: number
  remaining: number // fração remanescente do lote
}

function simulate(input: InvestmentInput, withSeries: boolean): Result<Omit<InvestmentResult, 'adminFeeCost' | 'grossIrrAnnual' | 'netIrrAnnual' | 'netIrrMonthly'> & { grossFlows: InvestorFlow[] }> {
  const fee = input.adminFee ?? 0
  if (input.annualRate <= -1) return fail('A rentabilidade precisa ser maior que −100% a.a.')
  if (fee < 0 || fee >= 1) return fail('A taxa de administração precisa estar entre 0% e 100% a.a.')
  const yearFactor = (1 + input.annualRate) * (1 - fee)
  const lnDaily = Math.log(yearFactor) / 365
  const H = input.horizonDay
  if (!(H >= 0)) return fail('Informe o prazo da aplicação.')

  const events = input.events
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.day - b.e.day || (a.e.kind === b.e.kind ? a.i - b.i : a.e.kind === 'deposit' ? -1 : 1))
    .map((x) => x.e)
  if (events.some((e) => e.day < 0 || e.day > H)) return fail('Há movimentações fora do prazo da aplicação.')
  if (!events.some((e) => e.kind === 'deposit' && typeof e.amount === 'number' && e.amount > 0)) {
    return fail('Informe pelo menos um aporte.')
  }

  const lots: Lot[] = []
  const allocations: LotAllocation[] = []
  const flows: InvestorFlow[] = []
  const grossFlows: InvestorFlow[] = []
  let capital = 0
  let deferredTax = 0
  const costs = input.upfrontCosts ?? 0
  if (costs > 0) flows.push({ day: 0, amount: -costs, label: 'Custos iniciais' })

  const valueOf = (l: Lot, d: number) => l.amount * l.remaining * Math.exp(lnDaily * (d - l.day))
  const balance = (d: number) => lots.reduce((s, l) => s + valueOf(l, d), 0)

  const redeem = (d: number, requested: number | 'all'): string | null => {
    const bal = balance(d)
    let want = requested === 'all' ? bal : requested
    if (want > bal + 0.005) return `Resgate de ${want.toFixed(2)} no dia ${d} maior que o saldo disponível (${bal.toFixed(2)}).`
    want = Math.min(want, bal)
    let grossTotal = 0
    let taxTotal = 0
    for (const l of lots) {
      if (want <= 1e-12) break
      if (l.remaining <= 0) continue
      const v = valueOf(l, d)
      if (v <= 0) continue
      const take = Math.min(want, v)
      const f = take / v
      const principal = l.amount * l.remaining * f
      const gain = take - principal
      const days = d - l.day
      const rate = taxRateForDays(input.regime, days)
      const tax = Math.max(0, gain) * rate
      allocations.push({ redemptionDay: d, lotDay: l.day, gross: take, principal, gain, days, rate, tax })
      l.remaining *= 1 - f
      if (l.remaining < 1e-12) l.remaining = 0
      want -= take
      grossTotal += take
      taxTotal += tax
    }
    if (grossTotal <= 0) return null
    grossFlows.push({ day: d, amount: grossTotal, label: 'Resgate' })
    if (input.timing === 'redemption') {
      flows.push({ day: d, amount: grossTotal - taxTotal, label: 'Resgate líquido' })
    } else {
      flows.push({ day: d, amount: grossTotal, label: 'Resgate (bruto)' })
      deferredTax += taxTotal
    }
    return null
  }

  for (const e of events) {
    if (e.kind === 'deposit') {
      const a = e.amount === 'all' ? 0 : e.amount
      if (!(a > 0)) continue
      lots.push({ day: e.day, amount: a, remaining: 1 })
      capital += a
      flows.push({ day: e.day, amount: -a, label: 'Aporte' })
      grossFlows.push({ day: e.day, amount: -a, label: 'Aporte' })
    } else {
      if (e.amount !== 'all' && !(e.amount > 0)) continue
      const err = redeem(e.day, e.amount)
      if (err) return fail(err)
    }
  }
  // Liquidação no horizonte.
  if (balance(H) > 1e-9) redeem(H, 'all')
  if (deferredTax > 0) flows.push({ day: H, amount: -deferredTax, label: 'IR no vencimento' })

  const tax = allocations.reduce((s, a) => s + a.tax, 0)
  const grossGain = allocations.reduce((s, a) => s + a.gain, 0)
  const totalGross = allocations.reduce((s, a) => s + a.gross, 0)
  const finalGross = allocations.filter((a) => a.redemptionDay === H).reduce((s, a) => s + a.gross, 0)
  const finalTax = allocations.filter((a) => a.redemptionDay === H).reduce((s, a) => s + a.tax, 0)
  const finalNet = input.timing === 'redemption' ? finalGross - finalTax : finalGross - deferredTax

  let series: SeriesPoint[] = []
  if (withSeries) series = buildSeries(input, lnDaily, events, H)

  return ok({
    capital,
    upfrontCosts: costs,
    grossGain,
    tax,
    netGain: grossGain - tax - costs,
    totalGross,
    totalNet: totalGross - tax,
    finalGross,
    finalNet,
    grossReturn: capital > 0 ? grossGain / capital : 0,
    netReturn: capital > 0 ? (grossGain - tax - costs) / capital : 0,
    allocations,
    flows,
    grossFlows,
    series,
    horizonDay: H,
  })
}

/** Evolução do patrimônio bruto e líquido (descontando o IR latente). */
function buildSeries(input: InvestmentInput, lnDaily: number, events: InvestmentEvent[], H: number): SeriesPoint[] {
  // Reexecuta a simulação de forma incremental em uma grade de dias.
  const stepDays = Math.max(1, Math.round(H / 160))
  const days = new Set<number>()
  for (let d = 0; d <= H; d += stepDays) days.add(d)
  days.add(H)
  for (const e of events) days.add(e.day)
  const grid = [...days].sort((a, b) => a - b)
  const lots: Lot[] = []
  let invested = 0
  let ei = 0
  const out: SeriesPoint[] = []
  const valueOf = (l: Lot, d: number) => l.amount * l.remaining * Math.exp(lnDaily * (d - l.day))
  for (const d of grid) {
    while (ei < events.length && events[ei].day <= d) {
      const e = events[ei++]
      if (e.kind === 'deposit' && typeof e.amount === 'number' && e.amount > 0) {
        lots.push({ day: e.day, amount: e.amount, remaining: 1 })
        invested += e.amount
      } else if (e.kind === 'withdrawal') {
        let want = e.amount === 'all' ? Infinity : e.amount
        for (const l of lots) {
          if (want <= 0) break
          const v = valueOf(l, e.day)
          if (v <= 0) continue
          const take = Math.min(want, v)
          const f = take / v
          invested -= l.amount * l.remaining * f
          l.remaining *= 1 - f
          want -= take
        }
      }
    }
    let gross = 0
    let latent = 0
    for (const l of lots) {
      const v = valueOf(l, d)
      gross += v
      latent += Math.max(0, v - l.amount * l.remaining) * taxRateForDays(input.regime, d - l.day)
    }
    out.push({ day: d, invested: Math.max(0, invested), gross, net: gross - latent })
  }
  return out
}

function annualIrr(flows: InvestorFlow[]): { annual: number | null; warnings: string[] } {
  const r = irr(flows.map((f) => ({ time: f.day / 365, amount: f.amount })))
  if (!r.ok) return { annual: null, warnings: [] }
  return { annual: r.value.irr, warnings: r.warnings }
}

export function simulateInvestment(input: InvestmentInput): Result<InvestmentResult> {
  const main = simulate(input, true)
  if (!main.ok) return main
  const warnings: string[] = []
  let adminFeeCost = 0
  if ((input.adminFee ?? 0) > 0) {
    const noFee = simulate({ ...input, adminFee: 0 }, false)
    if (noFee.ok) adminFeeCost = noFee.value.grossGain - main.value.grossGain
  }
  const g = annualIrr(main.value.grossFlows)
  const n = annualIrr(main.value.flows)
  warnings.push(...n.warnings)
  if (main.value.allocations.some((a) => a.gain < 0)) {
    warnings.push('Há resgates com rendimento negativo: nesses casos não há imposto nem compensação de prejuízo.')
  }
  const { grossFlows: _omit, ...rest } = main.value
  void _omit
  return ok(
    {
      ...rest,
      adminFeeCost,
      grossIrrAnnual: g.annual,
      netIrrAnnual: n.annual,
      netIrrMonthly: n.annual === null ? null : convertEffective(n.annual, 'year', 'month'),
    },
    warnings,
  )
}
